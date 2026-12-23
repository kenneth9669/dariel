"use server";

import { revalidatePath } from "next/cache";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ManualStockMovementType } from "@/types/database";

export interface InventoryActionResult {
  ok: boolean;
  error: string | null;
  movementId?: string;
}

const VALID_MANUAL_MOVEMENT_TYPES: ReadonlyArray<ManualStockMovementType> = [
  "stock_in",
  "adjustment",
  "damaged",
  "missing",
];

function isManualMovementType(
  value: string
): value is ManualStockMovementType {
  return (VALID_MANUAL_MOVEMENT_TYPES as ReadonlyArray<string>).includes(value);
}

export async function adjustInventoryAction(
  _prevState: InventoryActionResult,
  formData: FormData
): Promise<InventoryActionResult> {
  await requireAuthenticatedAdmin();

  const productId = String(formData.get("productId") ?? "").trim();
  if (!productId) {
    return { ok: false, error: "Select a product." };
  }

  const movementTypeRaw = String(formData.get("movementType") ?? "").trim();
  if (!isManualMovementType(movementTypeRaw)) {
    return { ok: false, error: "Select a valid stock movement type." };
  }

  const quantityStr = String(formData.get("quantity") ?? "").trim();
  const parsedQuantity = Number(quantityStr);

  if (!quantityStr || !Number.isInteger(parsedQuantity) || parsedQuantity <= 0) {
    return {
      ok: false,
      error: "Quantity must be a positive whole number.",
    };
  }

  const adjustmentDirection = String(
    formData.get("adjustmentDirection") ?? "add"
  ).trim();

  let onHandDelta: number;
  if (movementTypeRaw === "stock_in") {
    onHandDelta = parsedQuantity;
  } else if (movementTypeRaw === "damaged" || movementTypeRaw === "missing") {
    onHandDelta = -parsedQuantity;
  } else {
    onHandDelta =
      adjustmentDirection === "deduct" ? -parsedQuantity : parsedQuantity;
  }

  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 3) {
    return {
      ok: false,
      error: "Provide a brief traceable reason (at least 3 characters).",
    };
  }

  const unitCostStr = String(formData.get("unitCost") ?? "").trim();
  let unitCost: number | null = null;
  if (unitCostStr) {
    const parsedCost = Number(unitCostStr);
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      return {
        ok: false,
        error: "Unit cost must be a valid non-negative amount.",
      };
    }
    unitCost = Math.round(parsedCost * 100) / 100;
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("rpc_adjust_inventory", {
    p_product_id: productId,
    p_movement_type: movementTypeRaw,
    p_on_hand_delta: onHandDelta,
    p_reason: reason,
    p_unit_cost: movementTypeRaw === "stock_in" ? unitCost : null,
  });

  if (error) {
    return {
      ok: false,
      error: error.message || "Unable to record inventory movement.",
    };
  }

  revalidatePath("/inventory");
  revalidatePath("/products");
  revalidatePath("/");

  return {
    ok: true,
    error: null,
    movementId: data,
  };
}

export interface StockLossActionResult {
  ok: boolean;
  error: string | null;
  lossCode?: string;
  lossAmount?: number;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_LOSS_TYPES: ReadonlyArray<"damaged" | "expired" | "missing" | "lost"> = [
  "damaged",
  "expired",
  "missing",
  "lost",
];

export async function recordStockLossAction(
  _prevState: StockLossActionResult,
  formData: FormData
): Promise<StockLossActionResult> {
  await requireAuthenticatedAdmin();

  const idempotencyKey = String(formData.get("idempotencyKey") ?? "").trim();
  if (!UUID_PATTERN.test(idempotencyKey)) {
    return {
      ok: false,
      error: "Invalid loss submission token. Refresh and try again.",
    };
  }

  const productId = String(formData.get("productId") ?? "").trim();
  if (!UUID_PATTERN.test(productId)) {
    return { ok: false, error: "Select a valid product." };
  }

  const lossTypeRaw = String(formData.get("lossType") ?? "")
    .trim()
    .toLowerCase();
  const lossType = VALID_LOSS_TYPES.find((t) => t === lossTypeRaw);
  if (!lossType) {
    return {
      ok: false,
      error: "Select a valid loss category (Damaged, Expired, Missing, or Lost).",
    };
  }

  const quantityStr = String(formData.get("quantity") ?? "").trim();
  const quantity = Number(quantityStr);
  if (!quantityStr || !Number.isInteger(quantity) || quantity <= 0) {
    return {
      ok: false,
      error: "Loss quantity must be a positive whole number.",
    };
  }

  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 3) {
    return {
      ok: false,
      error: "Provide a brief traceable reason (at least 3 characters).",
    };
  }

  const unitCostStr = String(formData.get("unitCost") ?? "").trim();
  let unitCost: number | null = null;
  if (unitCostStr) {
    const parsedCost = Number(unitCostStr);
    if (!Number.isFinite(parsedCost) || parsedCost < 0) {
      return {
        ok: false,
        error: "Acquisition cost must be a valid non-negative amount.",
      };
    }
    unitCost = Math.round(parsedCost * 100) / 100;
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("rpc_record_stock_loss", {
    p_idempotency_key: idempotencyKey,
    p_product_id: productId,
    p_loss_type: lossType,
    p_quantity: quantity,
    p_reason: reason,
    p_unit_cost: unitCost,
  });

  if (error || !data || typeof data !== "object") {
    return {
      ok: false,
      error: error?.message ?? "Unable to record stock loss.",
    };
  }

  const raw = data as Record<string, unknown>;

  revalidatePath("/inventory");
  revalidatePath("/products");
  revalidatePath("/sales");
  revalidatePath("/");

  return {
    ok: true,
    error: null,
    lossCode: String(raw.loss_code ?? ""),
    lossAmount: Number(raw.loss_amount ?? 0),
  };
}
