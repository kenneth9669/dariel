import type { BadgeVariant } from "@/components/ui/badge";
import type {
  Product,
  StockMovementType,
  StockReferenceType,
} from "@/types/database";

export type StockHealthState =
  | "in_stock"
  | "low_stock"
  | "out_of_stock"
  | "archived";

export function getProductStockHealth(product: {
  available_qty: number;
  low_stock_threshold: number;
  is_active: boolean;
}): StockHealthState {
  if (!product.is_active) {
    return "archived";
  }
  if (product.available_qty <= 0) {
    return "out_of_stock";
  }
  if (product.available_qty <= product.low_stock_threshold) {
    return "low_stock";
  }
  return "in_stock";
}

export function getStockHealthBadge(state: StockHealthState): {
  label: string;
  variant: BadgeVariant;
} {
  switch (state) {
    case "in_stock":
      return { label: "Available", variant: "success" };
    case "low_stock":
      return { label: "Low Stock", variant: "warning" };
    case "out_of_stock":
      return { label: "Out of Stock", variant: "danger" };
    case "archived":
      return { label: "Archived", variant: "neutral" };
  }
}

export function getMovementTypeMeta(type: StockMovementType): {
  label: string;
  variant: BadgeVariant;
} {
  switch (type) {
    case "stock_in":
      return { label: "Stock-In", variant: "success" };
    case "stock_out":
      return { label: "Stock-Out", variant: "info" };
    case "reservation_allocated":
      return { label: "Reserved", variant: "accent" };
    case "reservation_released":
      return { label: "Reservation Released", variant: "neutral" };
    case "reversal_in":
      return { label: "Reversal Stock-In", variant: "info" };
    case "reversal_out":
      return { label: "Reversal Stock-Out", variant: "warning" };
    case "adjustment":
      return { label: "Count Adjustment", variant: "warning" };
    case "damaged":
      return { label: "Damaged", variant: "danger" };
    case "expired":
      return { label: "Expired", variant: "danger" };
    case "missing":
      return { label: "Missing", variant: "danger" };
    case "lost":
      return { label: "Lost", variant: "danger" };
  }
}

export function getReferenceTypeLabel(refType: StockReferenceType): string {
  switch (refType) {
    case "purchase":
      return "Purchase";
    case "sale_transaction":
      return "Sale";
    case "stock_loss":
      return "Lugi / Loss";
    case "manual":
      return "Manual";
  }
}

export function formatProductSubtitle(product: {
  brand: string | null;
  flavor_or_variant: string | null;
  nicotine_strength: string | null;
}): string | null {
  const parts = [
    product.brand,
    product.flavor_or_variant,
    product.nicotine_strength,
  ].filter((part): part is string => Boolean(part && part.trim()));

  return parts.length > 0 ? parts.join(" · ") : null;
}

export function normalizeProductRow(raw: Product): Product {
  return {
    ...raw,
    selling_price: Number(raw.selling_price),
    unit_cost: raw.unit_cost === null ? null : Number(raw.unit_cost),
    on_hand_qty: Number(raw.on_hand_qty),
    reserved_qty: Number(raw.reserved_qty),
    available_qty: Number(raw.available_qty),
    low_stock_threshold: Number(raw.low_stock_threshold),
  };
}

/**
 * Detects whether a Supabase/PostgREST error indicates Migration 0002 has not
 * been applied to the connected database yet.
 */
export function isMissingMigrationError(
  error: { code?: string; message?: string } | null
): boolean {
  if (!error) {
    return false;
  }
  const code = error.code ?? "";
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "PGRST202" ||
    code === "42883" ||
    msg.includes("schema cache") ||
    msg.includes("does not exist")
  );
}
