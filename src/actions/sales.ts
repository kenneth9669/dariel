"use server";

import { revalidatePath } from "next/cache";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import {
  isValidCashPaymentMethod,
  isValidPaymentMethod,
  roundMoney,
  type SaleCartLineInput,
} from "@/lib/sales/calculations";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  FulfillmentStatus,
  FulfillmentType,
  Json,
  SalePaymentMethod,
} from "@/types/database";

export interface ConfirmedSaleReceipt {
  id: string;
  transaction_code: string;
  transaction_date: string;
  payment_method: SalePaymentMethod;
  total_revenue: number;
  total_cogs: number;
  gross_profit: number;
  gross_profit_margin: number;
  has_complete_cost: boolean;
  cash_received: number | null;
  change_given: number | null;
  item_count: number;
  total_quantity: number;
  items_summary: string;
  customer_id: string | null;
  customer_name_snapshot: string | null;
  is_credit: boolean;
  amount_paid: number;
  remaining_balance: number;
  due_date: string | null;
  fulfillment_type: FulfillmentType;
  fulfillment_status: FulfillmentStatus | null;
}

export interface CreateSaleActionResult {
  ok: boolean;
  error: string | null;
  receipt: ConfirmedSaleReceipt | null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DATE_YMD_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseItemsPayload(rawJson: string): {
  items: SaleCartLineInput[] | null;
  error: string | null;
} {
  if (!rawJson) {
    return { items: null, error: "Add at least one product to record a sale." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { items: null, error: "Invalid sale line items payload." };
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { items: null, error: "Add at least one product to record a sale." };
  }

  const normalized: SaleCartLineInput[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") {
      return { items: null, error: "Invalid product line item format." };
    }
    const obj = entry as Record<string, unknown>;
    const productId = String(obj.productId ?? "").trim();
    const quantity = Number(obj.quantity);

    if (
      !UUID_PATTERN.test(productId) ||
      !Number.isInteger(quantity) ||
      quantity <= 0
    ) {
      return {
        items: null,
        error:
          "Each sale item must reference a valid product and positive whole quantity.",
      };
    }

    normalized.push({ productId, quantity });
  }

  return { items: normalized, error: null };
}

export async function createSaleAction(
  _prevState: CreateSaleActionResult,
  formData: FormData
): Promise<CreateSaleActionResult> {
  await requireAuthenticatedAdmin();

  const idempotencyKey = String(formData.get("idempotencyKey") ?? "").trim();
  if (!UUID_PATTERN.test(idempotencyKey)) {
    return {
      ok: false,
      error: "Invalid transaction token. Refresh the page and try again.",
      receipt: null,
    };
  }

  const itemsResult = parseItemsPayload(
    String(formData.get("itemsJson") ?? "")
  );
  if (itemsResult.error || !itemsResult.items) {
    return {
      ok: false,
      error: itemsResult.error ?? "Add at least one product to record a sale.",
      receipt: null,
    };
  }

  const isCreditRaw = String(formData.get("isCredit") ?? "false").trim();
  const isCredit = isCreditRaw === "true" || isCreditRaw === "on";

  const customerIdRaw = String(formData.get("customerId") ?? "").trim();
  const customerId = customerIdRaw || null;
  if (customerId && !UUID_PATTERN.test(customerId)) {
    return {
      ok: false,
      error: "Invalid customer selection.",
      receipt: null,
    };
  }

  if (isCredit && !customerId) {
    return {
      ok: false,
      error: "Select a customer to record a credit (utang) transaction.",
      receipt: null,
    };
  }

  let initialPayment: number | null = null;
  if (isCredit) {
    const rawInit = String(formData.get("initialPayment") ?? "").trim();
    const parsedInit = rawInit === "" ? 0 : Number(rawInit);
    if (!Number.isFinite(parsedInit) || parsedInit < 0) {
      return {
        ok: false,
        error: "Initial payment must be 0 or greater.",
        receipt: null,
      };
    }
    initialPayment = roundMoney(parsedInit);
  }

  const dueDateRaw = String(formData.get("dueDate") ?? "").trim();
  const dueDate =
    isCredit && dueDateRaw && DATE_YMD_PATTERN.test(dueDateRaw)
      ? dueDateRaw
      : null;

  const paymentMethodRaw = String(formData.get("paymentMethod") ?? "")
    .trim()
    .toLowerCase();

  let effectivePaymentMethod: SalePaymentMethod;
  if (isCredit && (initialPayment ?? 0) === 0) {
    effectivePaymentMethod = "credit";
  } else {
    if (!isValidCashPaymentMethod(paymentMethodRaw)) {
      return {
        ok: false,
        error: "Only Cash payments are accepted.",
        receipt: null,
      };
    }
    effectivePaymentMethod = paymentMethodRaw;
  }

  let cashReceived: number | null = null;
  if (effectivePaymentMethod === "cash") {
    const rawCash = String(formData.get("cashReceived") ?? "").trim();
    const parsedCash = Number(rawCash);
    if (!rawCash || !Number.isFinite(parsedCash) || parsedCash < 0) {
      return {
        ok: false,
        error: "Enter a valid cash amount received from the customer.",
        receipt: null,
      };
    }
    cashReceived = roundMoney(parsedCash);
  }

  const fulfillmentTypeRaw = String(formData.get("fulfillmentType") ?? "")
    .trim()
    .toLowerCase();
  if (fulfillmentTypeRaw !== "delivery" && fulfillmentTypeRaw !== "pickup") {
    return {
      ok: false,
      error: "Select a valid fulfillment type (Delivery or Pickup).",
      receipt: null,
    };
  }
  const fulfillmentType: FulfillmentType = fulfillmentTypeRaw;

  const deliveryAddress =
    fulfillmentType === "delivery"
      ? String(formData.get("deliveryAddress") ?? "").trim() || null
      : null;
  const fulfillmentNotes =
    String(formData.get("fulfillmentNotes") ?? "").trim() || null;

  const notes = String(formData.get("notes") ?? "").trim() || null;

  const rpcItemsPayload: Json = itemsResult.items.map((line) => ({
    product_id: line.productId,
    quantity: line.quantity,
  }));

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("rpc_create_sale_transaction_v2", {
    p_idempotency_key: idempotencyKey,
    p_payment_method: effectivePaymentMethod,
    p_items: rpcItemsPayload,
    p_cash_received: cashReceived,
    p_notes: notes,
    p_customer_id: customerId,
    p_is_credit: isCredit,
    p_initial_payment: initialPayment,
    p_due_date: dueDate,
    p_fulfillment_type: fulfillmentType,
    p_delivery_address: deliveryAddress,
    p_fulfillment_notes: fulfillmentNotes,
  });

  if (error || !data || typeof data !== "object") {
    return {
      ok: false,
      error: error?.message ?? "Unable to confirm sale transaction.",
      receipt: null,
    };
  }

  const raw = data as Record<string, unknown>;
  const receipt: ConfirmedSaleReceipt = {
    id: String(raw.id ?? ""),
    transaction_code: String(raw.transaction_code ?? ""),
    transaction_date: String(raw.transaction_date ?? new Date().toISOString()),
    payment_method: isValidPaymentMethod(String(raw.payment_method ?? ""))
      ? (String(raw.payment_method) as SalePaymentMethod)
      : effectivePaymentMethod,
    total_revenue: Number(raw.total_revenue ?? 0),
    total_cogs: Number(raw.total_cogs ?? 0),
    gross_profit: Number(raw.gross_profit ?? 0),
    gross_profit_margin: Number(raw.gross_profit_margin ?? 0),
    has_complete_cost:
      typeof raw.has_complete_cost === "boolean" ? raw.has_complete_cost : true,
    cash_received:
      raw.cash_received === null || raw.cash_received === undefined
        ? null
        : Number(raw.cash_received),
    change_given:
      raw.change_given === null || raw.change_given === undefined
        ? null
        : Number(raw.change_given),
    item_count: Number(raw.item_count ?? 0),
    total_quantity: Number(raw.total_quantity ?? 0),
    items_summary: String(raw.items_summary ?? ""),
    customer_id:
      raw.customer_id === null || raw.customer_id === undefined
        ? null
        : String(raw.customer_id),
    customer_name_snapshot:
      raw.customer_name_snapshot === null ||
      raw.customer_name_snapshot === undefined
        ? null
        : String(raw.customer_name_snapshot),
    is_credit: Boolean(raw.is_credit),
    amount_paid: Number(raw.amount_paid ?? 0),
    remaining_balance: Number(raw.remaining_balance ?? 0),
    due_date:
      raw.due_date === null || raw.due_date === undefined
        ? null
        : String(raw.due_date),
    fulfillment_type:
      raw.fulfillment_type === "delivery" || raw.fulfillment_type === "pickup"
        ? raw.fulfillment_type
        : "walk_in",
    fulfillment_status:
      raw.fulfillment_status === "To Deliver" ||
      raw.fulfillment_status === "Delivered" ||
      raw.fulfillment_status === "For Pickup" ||
      raw.fulfillment_status === "Picked Up"
        ? raw.fulfillment_status
        : null,
  };

  revalidatePath("/sales");
  revalidatePath("/customers");
  revalidatePath("/fulfillment");
  revalidatePath("/products");
  revalidatePath("/inventory");
  revalidatePath("/");

  return {
    ok: true,
    error: null,
    receipt,
  };
}
