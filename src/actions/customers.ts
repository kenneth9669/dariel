"use server";

import { revalidatePath } from "next/cache";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import { isValidCashPaymentMethod, roundMoney } from "@/lib/sales/calculations";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface CustomerActionResult {
  ok: boolean;
  error: string | null;
  savedId?: string;
}

export interface UtangPaymentActionResult {
  ok: boolean;
  error: string | null;
  paymentCode?: string;
  remainingBalance?: number;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function saveCustomerAction(
  _prevState: CustomerActionResult,
  formData: FormData
): Promise<CustomerActionResult> {
  await requireAuthenticatedAdmin();

  const customerIdRaw = String(formData.get("customerId") ?? "").trim();
  const customerId = customerIdRaw || null;
  if (customerId && !UUID_PATTERN.test(customerId)) {
    return { ok: false, error: "Invalid customer ID." };
  }

  const name = String(formData.get("name") ?? "").trim();
  if (!name) {
    return { ok: false, error: "Customer name is required." };
  }

  const isActiveRaw = formData.get("isActive");
  const isActive =
    isActiveRaw === null
      ? true
      : isActiveRaw === "true" || isActiveRaw === "on";

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("rpc_save_customer", {
    p_customer_id: customerId,
    p_name: name,
    p_contact_number:
      String(formData.get("contactNumber") ?? "").trim() || null,
    p_address: String(formData.get("address") ?? "").trim() || null,
    p_notes: String(formData.get("notes") ?? "").trim() || null,
    p_is_active: isActive,
  });

  if (error) {
    return {
      ok: false,
      error: error.message || "Unable to save customer.",
    };
  }

  revalidatePath("/customers");
  revalidatePath("/sales");
  revalidatePath("/");

  return {
    ok: true,
    error: null,
    savedId: data,
  };
}

export async function recordUtangPaymentAction(
  _prevState: UtangPaymentActionResult,
  formData: FormData
): Promise<UtangPaymentActionResult> {
  await requireAuthenticatedAdmin();

  const idempotencyKey = String(formData.get("idempotencyKey") ?? "").trim();
  if (!UUID_PATTERN.test(idempotencyKey)) {
    return {
      ok: false,
      error: "Invalid payment submission token. Refresh and try again.",
    };
  }

  const transactionId = String(formData.get("transactionId") ?? "").trim();
  if (!UUID_PATTERN.test(transactionId)) {
    return { ok: false, error: "Select a valid credit transaction." };
  }

  const paymentMethodRaw = String(formData.get("paymentMethod") ?? "")
    .trim()
    .toLowerCase();
  if (!isValidCashPaymentMethod(paymentMethodRaw)) {
    return {
      ok: false,
      error: "Only Cash payments are accepted.",
    };
  }

  const rawAmount = String(formData.get("amount") ?? "").trim();
  const parsedAmount = Number(rawAmount);
  if (!rawAmount || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return {
      ok: false,
      error: "Enter a payment amount greater than zero.",
    };
  }

  const amount = roundMoney(parsedAmount);
  const paidDateRaw = String(formData.get("paidDate") ?? "").trim();
  let paidAtIso: string | null = null;
  if (paidDateRaw) {
    const parsedDate = new Date(paidDateRaw);
    if (!Number.isNaN(parsedDate.getTime())) {
      paidAtIso = parsedDate.toISOString();
    }
  }

  const notes = String(formData.get("notes") ?? "").trim() || null;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("rpc_record_utang_payment", {
    p_idempotency_key: idempotencyKey,
    p_transaction_id: transactionId,
    p_amount: amount,
    p_payment_method: paymentMethodRaw,
    p_paid_at: paidAtIso,
    p_notes: notes,
  });

  if (error || !data || typeof data !== "object") {
    return {
      ok: false,
      error: error?.message ?? "Unable to record utang payment.",
    };
  }

  const raw = data as Record<string, unknown>;

  revalidatePath("/customers");
  revalidatePath("/sales");
  revalidatePath("/fulfillment");
  revalidatePath("/");

  return {
    ok: true,
    error: null,
    paymentCode: String(raw.payment_code ?? ""),
    remainingBalance: Number(raw.remaining_balance ?? 0),
  };
}
