"use server";

import { revalidatePath } from "next/cache";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import { isValidFulfillmentTransition } from "@/lib/finance/calculations";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { FulfillmentType } from "@/types/database";

export interface FulfillmentActionResult {
  ok: boolean;
  error: string | null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function updateFulfillmentStatusAction(
  _prevState: FulfillmentActionResult,
  formData: FormData
): Promise<FulfillmentActionResult> {
  await requireAuthenticatedAdmin();

  const transactionId = String(formData.get("transactionId") ?? "").trim();
  if (!UUID_PATTERN.test(transactionId)) {
    return { ok: false, error: "Invalid transaction ID." };
  }

  const fulfillmentTypeRaw = String(formData.get("fulfillmentType") ?? "").trim();
  const fulfillmentType: FulfillmentType | null =
    fulfillmentTypeRaw === "delivery" || fulfillmentTypeRaw === "pickup"
      ? fulfillmentTypeRaw
      : null;

  if (!fulfillmentType) {
    return { ok: false, error: "Invalid fulfillment type." };
  }

  const newStatus = String(formData.get("newStatus") ?? "").trim();
  if (!isValidFulfillmentTransition(fulfillmentType, newStatus)) {
    return { ok: false, error: "Invalid fulfillment status transition." };
  }

  const deliveryAddress =
    String(formData.get("deliveryAddress") ?? "").trim() || null;
  const fulfillmentNotes =
    String(formData.get("fulfillmentNotes") ?? "").trim() || null;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("rpc_update_fulfillment_status", {
    p_transaction_id: transactionId,
    p_new_status: newStatus,
    p_delivery_address: deliveryAddress,
    p_fulfillment_notes: fulfillmentNotes,
  });

  if (error) {
    return {
      ok: false,
      error: error.message || "Unable to update fulfillment status.",
    };
  }

  revalidatePath("/fulfillment");
  revalidatePath("/sales");
  revalidatePath("/customers");
  revalidatePath("/");

  return { ok: true, error: null };
}

export async function createFulfillmentOrderAction(
  _prevState: FulfillmentActionResult,
  formData: FormData
): Promise<FulfillmentActionResult> {
  await requireAuthenticatedAdmin();

  const idempotencyKey = String(formData.get("idempotencyKey") ?? "").trim();
  if (!UUID_PATTERN.test(idempotencyKey)) {
    return { ok: false, error: "Invalid submission token. Refresh and try again." };
  }

  const fulfillmentTypeRaw = String(formData.get("fulfillmentType") ?? "")
    .trim()
    .toLowerCase();
  if (fulfillmentTypeRaw !== "delivery" && fulfillmentTypeRaw !== "pickup") {
    return { ok: false, error: "Select Delivery or Pickup." };
  }

  const paymentOptionRaw = String(formData.get("paymentOption") ?? "")
    .trim()
    .toLowerCase();
  if (paymentOptionRaw !== "cash" && paymentOptionRaw !== "utang") {
    return { ok: false, error: "Select Cash or Utang." };
  }

  const productId = String(formData.get("productId") ?? "").trim();
  if (!UUID_PATTERN.test(productId)) {
    return { ok: false, error: "Select a valid product." };
  }

  const qty = Number(String(formData.get("quantity") ?? "").trim());
  if (!Number.isInteger(qty) || qty <= 0) {
    return { ok: false, error: "Quantity must be a positive whole number." };
  }

  const customerIdRaw = String(formData.get("customerId") ?? "").trim();
  const customerId = customerIdRaw || null;
  if (customerId && !UUID_PATTERN.test(customerId)) {
    return { ok: false, error: "Invalid customer selection." };
  }

  const customerName = String(formData.get("customerName") ?? "").trim() || null;
  if (paymentOptionRaw === "utang" && !customerId) {
    return { ok: false, error: "Select an existing customer for Utang orders." };
  }
  if (!customerId && !customerName) {
    return { ok: false, error: "Customer name is required." };
  }

  const dueDateRaw = String(formData.get("dueDate") ?? "").trim();
  const dueDate =
    paymentOptionRaw === "utang" && /^\d{4}-\d{2}-\d{2}$/.test(dueDateRaw)
      ? dueDateRaw
      : null;

  const deliveryAddress =
    fulfillmentTypeRaw === "delivery"
      ? String(formData.get("deliveryAddress") ?? "").trim() || null
      : null;
  const notes = String(formData.get("notes") ?? "").trim() || null;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("rpc_create_fulfillment_order", {
    p_idempotency_key: idempotencyKey,
    p_fulfillment_type: fulfillmentTypeRaw,
    p_payment_option: paymentOptionRaw,
    p_product_id: productId,
    p_quantity: qty,
    p_customer_id: customerId,
    p_customer_name: customerName,
    p_due_date: dueDate,
    p_delivery_address: deliveryAddress,
    p_notes: notes,
  });

  if (error) {
    return {
      ok: false,
      error: error.message || "Unable to create fulfillment order.",
    };
  }

  revalidatePath("/fulfillment");
  revalidatePath("/");

  return { ok: true, error: null };
}

export async function completeFulfillmentOrderAction(
  _prevState: FulfillmentActionResult,
  formData: FormData
): Promise<FulfillmentActionResult> {
  await requireAuthenticatedAdmin();

  const orderId = String(formData.get("orderId") ?? "").trim();
  if (!UUID_PATTERN.test(orderId)) {
    return { ok: false, error: "Invalid fulfillment order ID." };
  }

  const saleIdempotencyKey = String(
    formData.get("saleIdempotencyKey") ?? ""
  ).trim();
  if (!UUID_PATTERN.test(saleIdempotencyKey)) {
    return { ok: false, error: "Invalid confirmation token. Try again." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("rpc_complete_fulfillment_order", {
    p_order_id: orderId,
    p_sale_idempotency_key: saleIdempotencyKey,
  });

  if (error) {
    return {
      ok: false,
      error: error.message || "Unable to complete fulfillment order.",
    };
  }

  revalidatePath("/fulfillment");
  revalidatePath("/sales");
  revalidatePath("/customers");
  revalidatePath("/inventory");
  revalidatePath("/products");
  revalidatePath("/analytics");
  revalidatePath("/");

  return { ok: true, error: null };
}

export async function cancelFulfillmentOrderAction(
  _prevState: FulfillmentActionResult,
  formData: FormData
): Promise<FulfillmentActionResult> {
  await requireAuthenticatedAdmin();

  const orderId = String(formData.get("orderId") ?? "").trim();
  if (!UUID_PATTERN.test(orderId)) {
    return { ok: false, error: "Invalid fulfillment order ID." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("rpc_cancel_fulfillment_order", {
    p_order_id: orderId,
  });

  if (error) {
    return {
      ok: false,
      error: error.message || "Unable to cancel fulfillment order.",
    };
  }

  revalidatePath("/fulfillment");
  revalidatePath("/");

  return { ok: true, error: null };
}
