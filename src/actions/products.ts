"use server";

import { revalidatePath } from "next/cache";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AllowedProductCategory, Json } from "@/types/database";

export interface CatalogActionResult {
  ok: boolean;
  error: string | null;
  savedId?: string;
}

const ALLOWED_CATEGORY_NAMES = new Set<string>(["Dispo", "Battery", "Pods"]);

function isAllowedCategoryName(value: string): value is AllowedProductCategory {
  return ALLOWED_CATEGORY_NAMES.has(value);
}

function parseNonNegativeCurrency(
  raw: FormDataEntryValue | null,
  fieldLabel: string,
  allowBlankNull: boolean
): { value: number | null; error: string | null } {
  const str = String(raw ?? "").trim();
  if (!str) {
    return allowBlankNull
      ? { value: null, error: null }
      : { value: null, error: `${fieldLabel} is required.` };
  }

  const parsed = Number(str);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return {
      value: null,
      error: `${fieldLabel} must be a valid non-negative amount.`,
    };
  }

  return { value: Math.round(parsed * 100) / 100, error: null };
}

function parseNonNegativeInt(
  raw: FormDataEntryValue | null,
  fieldLabel: string,
  defaultValue: number
): { value: number; error: string | null } {
  const str = String(raw ?? "").trim();
  if (!str) {
    return { value: defaultValue, error: null };
  }

  const parsed = Number(str);
  if (!Number.isInteger(parsed) || parsed < 0) {
    return {
      value: defaultValue,
      error: `${fieldLabel} must be a whole number (0 or greater).`,
    };
  }

  return { value: parsed, error: null };
}

export async function createProductFlavorsAction(
  _prevState: CatalogActionResult,
  formData: FormData
): Promise<CatalogActionResult> {
  const { settings } = await requireAuthenticatedAdmin();

  const name = String(formData.get("name") ?? "").trim();
  if (!name) {
    return { ok: false, error: "Product name is required." };
  }

  const categoryName = String(formData.get("categoryName") ?? "").trim();
  if (!isAllowedCategoryName(categoryName)) {
    return {
      ok: false,
      error: "Select a valid category: Dispo, Battery, or Pods.",
    };
  }

  let parsedFlavors: unknown;
  try {
    parsedFlavors = JSON.parse(String(formData.get("flavorsJson") ?? "[]"));
  } catch {
    return {
      ok: false,
      error: "Invalid flavor list. Please check your entries and try again.",
    };
  }

  if (!Array.isArray(parsedFlavors) || parsedFlavors.length === 0) {
    return {
      ok: false,
      error: "Add at least one flavor with a quantity.",
    };
  }

  const cleanedFlavors: Array<{ flavor: string; quantity: number }> = [];
  for (const row of parsedFlavors) {
    if (!row || typeof row !== "object") {
      continue;
    }
    const flavor = String(
      (row as Record<string, unknown>).flavor ?? ""
    ).trim();
    const rawQty = (row as Record<string, unknown>).quantity;
    const qty = Number(rawQty);

    if (!flavor) {
      return {
        ok: false,
        error: "Every flavor row must have a flavor name.",
      };
    }
    if (!Number.isInteger(qty) || qty < 0) {
      return {
        ok: false,
        error: `Quantity for "${flavor}" must be a whole number (0 or greater).`,
      };
    }

    cleanedFlavors.push({ flavor, quantity: qty });
  }

  if (cleanedFlavors.length === 0) {
    return {
      ok: false,
      error: "Add at least one flavor with a quantity.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("rpc_create_product_flavors", {
    p_name: name,
    p_category_name: categoryName,
    p_flavors: cleanedFlavors as unknown as Json,
    p_low_stock_threshold: settings.default_low_stock_threshold,
  });

  if (error) {
    return {
      ok: false,
      error: error.message || "Unable to add product.",
    };
  }

  revalidatePath("/products");
  revalidatePath("/inventory");
  revalidatePath("/sales");
  revalidatePath("/");

  const savedId =
    data &&
    typeof data === "object" &&
    Array.isArray((data as Record<string, unknown>).product_ids)
      ? String((data as Record<string, unknown>).product_ids)
      : undefined;

  return {
    ok: true,
    error: null,
    savedId,
  };
}

export async function saveProductAction(
  _prevState: CatalogActionResult,
  formData: FormData
): Promise<CatalogActionResult> {
  const { settings } = await requireAuthenticatedAdmin();

  const productIdRaw = String(formData.get("productId") ?? "").trim();
  const productId = productIdRaw || null;
  const categoryIdRaw = String(formData.get("categoryId") ?? "").trim();
  const categoryId = categoryIdRaw || null;

  const name = String(formData.get("name") ?? "").trim();
  if (!name) {
    return { ok: false, error: "Product name is required." };
  }

  const sellingPriceResult = parseNonNegativeCurrency(
    formData.get("sellingPrice"),
    "Selling price",
    false
  );
  if (sellingPriceResult.error || sellingPriceResult.value === null) {
    return {
      ok: false,
      error: sellingPriceResult.error ?? "Selling price is required.",
    };
  }

  const unitCostResult = parseNonNegativeCurrency(
    formData.get("unitCost"),
    "Unit cost",
    true
  );
  if (unitCostResult.error) {
    return { ok: false, error: unitCostResult.error };
  }

  const thresholdResult = parseNonNegativeInt(
    formData.get("lowStockThreshold"),
    "Low-stock threshold",
    settings.default_low_stock_threshold
  );
  if (thresholdResult.error) {
    return { ok: false, error: thresholdResult.error };
  }

  const openingQtyResult = parseNonNegativeInt(
    formData.get("initialOnHandQty"),
    "Opening stock quantity",
    0
  );
  if (openingQtyResult.error) {
    return { ok: false, error: openingQtyResult.error };
  }

  const isActiveRaw = formData.get("isActive");
  const isActive =
    isActiveRaw === null
      ? true
      : isActiveRaw === "true" || isActiveRaw === "on";

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("rpc_save_product", {
    p_product_id: productId,
    p_category_id: categoryId,
    p_sku: String(formData.get("sku") ?? "").trim() || null,
    p_name: name,
    p_brand: String(formData.get("brand") ?? "").trim() || null,
    p_flavor_or_variant:
      String(formData.get("flavorOrVariant") ?? "").trim() || null,
    p_nicotine_strength:
      String(formData.get("nicotineStrength") ?? "").trim() || null,
    p_selling_price: sellingPriceResult.value,
    p_unit_cost: unitCostResult.value,
    p_low_stock_threshold: thresholdResult.value,
    p_notes: String(formData.get("notes") ?? "").trim() || null,
    p_is_active: isActive,
    p_initial_on_hand_qty: productId ? 0 : openingQtyResult.value,
    p_initial_stock_reason:
      String(formData.get("initialStockReason") ?? "").trim() ||
      "Initial opening stock",
  });

  if (error) {
    return {
      ok: false,
      error: error.message || "Unable to save product.",
    };
  }

  revalidatePath("/products");
  revalidatePath("/inventory");
  revalidatePath("/");

  return {
    ok: true,
    error: null,
    savedId: data,
  };
}

export async function saveCategoryAction(
  _prevState: CatalogActionResult,
  formData: FormData
): Promise<CatalogActionResult> {
  await requireAuthenticatedAdmin();

  const categoryIdRaw = String(formData.get("categoryId") ?? "").trim();
  const categoryId = categoryIdRaw || null;
  const name = String(formData.get("name") ?? "").trim();

  if (!name) {
    return { ok: false, error: "Category name is required." };
  }

  const sortOrderRaw = String(formData.get("sortOrder") ?? "0").trim();
  const sortOrder = Number.isInteger(Number(sortOrderRaw))
    ? Number(sortOrderRaw)
    : 0;

  const isActiveRaw = formData.get("isActive");
  const isActive =
    isActiveRaw === null
      ? true
      : isActiveRaw === "true" || isActiveRaw === "on";

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("rpc_save_category", {
    p_category_id: categoryId,
    p_name: name,
    p_sort_order: sortOrder,
    p_is_active: isActive,
  });

  if (error) {
    return {
      ok: false,
      error: error.message || "Unable to save category.",
    };
  }

  revalidatePath("/products");
  revalidatePath("/inventory");

  return {
    ok: true,
    error: null,
    savedId: data,
  };
}

export async function deleteProductAction(
  _prevState: CatalogActionResult,
  formData: FormData
): Promise<CatalogActionResult> {
  await requireAuthenticatedAdmin();

  const productId = String(formData.get("productId") ?? "").trim();
  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(productId)) {
    return { ok: false, error: "Invalid product ID." };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("rpc_delete_product", {
    p_product_id: productId,
  });

  if (error) {
    return {
      ok: false,
      error:
        error.message ||
        "Unable to delete product. It may have historical records.",
    };
  }

  revalidatePath("/products");
  revalidatePath("/inventory");
  revalidatePath("/sales");
  revalidatePath("/fulfillment");
  revalidatePath("/analytics");
  revalidatePath("/");

  return {
    ok: true,
    error: null,
    savedId: productId,
  };
}
