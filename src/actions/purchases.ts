"use server";

import { revalidatePath } from "next/cache";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import {
  evaluatePurchaseDraft,
  type PurchaseLineInput,
} from "@/lib/finance/calculations";
import { roundMoney } from "@/lib/sales/calculations";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

export interface SupplierActionResult {
  ok: boolean;
  error: string | null;
  savedId?: string;
}

export interface PurchaseActionResult {
  ok: boolean;
  error: string | null;
  purchaseCode?: string;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parsePurchaseItems(rawJson: string): {
  items: PurchaseLineInput[] | null;
  error: string | null;
} {
  if (!rawJson) {
    return { items: null, error: "Add at least one product to the purchase." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { items: null, error: "Invalid purchase items payload." };
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { items: null, error: "Add at least one product to the purchase." };
  }

  const lines: PurchaseLineInput[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object") {
      return { items: null, error: "Invalid purchase item format." };
    }
    const obj = entry as Record<string, unknown>;
    const productId = String(obj.productId ?? "").trim();
    const quantity = Number(obj.quantity);
    const unitCost = Number(obj.unitCost);

    if (!UUID_PATTERN.test(productId)) {
      return { items: null, error: "Invalid product selected in purchase." };
    }

    lines.push({
      productId,
      quantity,
      unitCost: roundMoney(unitCost),
    });
  }

  const evalResult = evaluatePurchaseDraft(lines);
  if (evalResult.error) {
    return { items: null, error: evalResult.error };
  }

  return { items: lines, error: null };
}

export async function saveSupplierAction(
  _prevState: SupplierActionResult,
  formData: FormData
): Promise<SupplierActionResult> {
  await requireAuthenticatedAdmin();

  const supplierIdRaw = String(formData.get("supplierId") ?? "").trim();
  const supplierId = supplierIdRaw || null;
  if (supplierId && !UUID_PATTERN.test(supplierId)) {
    return { ok: false, error: "Invalid supplier ID." };
  }

  const name = String(formData.get("name") ?? "").trim();
  if (!name) {
    return { ok: false, error: "Supplier name is required." };
  }

  const isActiveRaw = formData.get("isActive");
  const isActive =
    isActiveRaw === null
      ? true
      : isActiveRaw === "true" || isActiveRaw === "on";

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("rpc_save_supplier", {
    p_supplier_id: supplierId,
    p_name: name,
    p_contact_person:
      String(formData.get("contactPerson") ?? "").trim() || null,
    p_contact_number:
      String(formData.get("contactNumber") ?? "").trim() || null,
    p_address: String(formData.get("address") ?? "").trim() || null,
    p_notes: String(formData.get("notes") ?? "").trim() || null,
    p_is_active: isActive,
  });

  if (error) {
    return {
      ok: false,
      error: error.message || "Unable to save supplier.",
    };
  }

  revalidatePath("/purchases");

  return {
    ok: true,
    error: null,
    savedId: data,
  };
}

export async function createPurchaseAction(
  _prevState: PurchaseActionResult,
  formData: FormData
): Promise<PurchaseActionResult> {
  await requireAuthenticatedAdmin();

  const idempotencyKey = String(formData.get("idempotencyKey") ?? "").trim();
  if (!UUID_PATTERN.test(idempotencyKey)) {
    return {
      ok: false,
      error: "Invalid submission token. Refresh and try again.",
    };
  }

  const supplierIdRaw = String(formData.get("supplierId") ?? "").trim();
  const supplierId = supplierIdRaw || null;
  if (supplierId && !UUID_PATTERN.test(supplierId)) {
    return { ok: false, error: "Invalid supplier selection." };
  }

  const itemsResult = parsePurchaseItems(
    String(formData.get("itemsJson") ?? "")
  );
  if (itemsResult.error || !itemsResult.items) {
    return {
      ok: false,
      error: itemsResult.error ?? "Add at least one product to the purchase.",
    };
  }

  const receiveImmediatelyRaw = String(
    formData.get("receiveImmediately") ?? "false"
  ).trim();
  const receiveImmediately =
    receiveImmediatelyRaw === "true" || receiveImmediatelyRaw === "on";

  const notes = String(formData.get("notes") ?? "").trim() || null;

  const rpcPayload: Json = itemsResult.items.map((line) => ({
    product_id: line.productId,
    quantity: line.quantity,
    unit_cost: line.unitCost,
  }));

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("rpc_create_purchase", {
    p_idempotency_key: idempotencyKey,
    p_supplier_id: supplierId,
    p_items: rpcPayload,
    p_receive_immediately: receiveImmediately,
    p_notes: notes,
  });

  if (error || !data || typeof data !== "object") {
    return {
      ok: false,
      error: error?.message ?? "Unable to record purchase.",
    };
  }

  const raw = data as Record<string, unknown>;

  revalidatePath("/purchases");
  revalidatePath("/inventory");
  revalidatePath("/products");
  revalidatePath("/");

  return {
    ok: true,
    error: null,
    purchaseCode: String(raw.purchase_code ?? ""),
  };
}

export async function receivePurchaseAction(
  _prevState: PurchaseActionResult,
  formData: FormData
): Promise<PurchaseActionResult> {
  await requireAuthenticatedAdmin();

  const purchaseId = String(formData.get("purchaseId") ?? "").trim();
  if (!UUID_PATTERN.test(purchaseId)) {
    return { ok: false, error: "Invalid purchase ID." };
  }

  const idempotencyKey = String(formData.get("idempotencyKey") ?? "").trim();
  if (!UUID_PATTERN.test(idempotencyKey)) {
    return {
      ok: false,
      error: "Invalid receive token. Refresh and try again.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("rpc_receive_purchase", {
    p_purchase_id: purchaseId,
    p_idempotency_key: idempotencyKey,
  });

  if (error || !data || typeof data !== "object") {
    return {
      ok: false,
      error: error?.message ?? "Unable to receive purchase stock.",
    };
  }

  const raw = data as Record<string, unknown>;

  revalidatePath("/purchases");
  revalidatePath("/inventory");
  revalidatePath("/products");
  revalidatePath("/");

  return {
    ok: true,
    error: null,
    purchaseCode: String(raw.purchase_code ?? ""),
  };
}
