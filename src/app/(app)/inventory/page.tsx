import type { Metadata } from "next";
import {
  InventoryWorkspaceClient,
  type StockMovementWithProduct,
} from "@/components/inventory/inventory-workspace-client";
import { Alert } from "@/components/ui/alert";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import { normalizeStockLossRow } from "@/lib/finance/calculations";
import {
  isMissingMigrationError,
  normalizeProductRow,
} from "@/lib/inventory/status";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { StockLoss } from "@/types/database";

export const metadata: Metadata = {
  title: "Inventory & Stock Ledger",
};

export default async function InventoryPage() {
  const { settings } = await requireAuthenticatedAdmin();
  const supabase = await createSupabaseServerClient();

  const [
    productsResult,
    categoriesResult,
    movementsResult,
    reconciliationResult,
    lossesResult,
  ] = await Promise.all([
    supabase
      .from("products")
      .select(
        "id, category_id, sku, name, brand, flavor_or_variant, nicotine_strength, selling_price, unit_cost, on_hand_qty, reserved_qty, available_qty, low_stock_threshold, notes, is_active, created_at, updated_at"
      )
      .order("available_qty", { ascending: true })
      .order("name", { ascending: true })
      .limit(500),
    supabase
      .from("product_categories")
      .select("id, name, sort_order, is_active, created_at")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("stock_movements")
      .select(
        "id, product_id, movement_type, on_hand_delta, reserved_delta, on_hand_after, reserved_after, unit_cost_snapshot, reference_type, reference_id, reason, created_by, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("v_inventory_reconciliation")
      .select(
        "product_id, name, sku, on_hand_qty, reserved_qty, available_qty, ledger_on_hand_qty, ledger_reserved_qty, on_hand_drift, reserved_drift, is_reconciled"
      )
      .eq("is_reconciled", false),
    supabase
      .from("stock_losses")
      .select(
        "id, loss_code, idempotency_key, product_id, product_name_snapshot, variant_snapshot, loss_type, quantity, unit_cost_snapshot, cost_recorded, loss_amount, reason, stock_movement_id, loss_date, created_by, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  const queryError =
    productsResult.error ??
    categoriesResult.error ??
    movementsResult.error ??
    reconciliationResult.error;

  if (queryError) {
    if (isMissingMigrationError(queryError)) {
      return (
        <div className="space-y-3.5">
          <h1 className="text-lg font-bold tracking-tight sm:text-xl">
            Inventory &amp; Stock Ledger
          </h1>
          <Alert
            variant="warning"
            title="Milestone 2 Database Migration Required"
          >
            Run{" "}
            <code className="font-mono text-xs">
              supabase/migrations/0002_catalog_and_inventory_ledger.sql
            </code>{" "}
            in your Supabase SQL Editor to enable dual-delta inventory tracking,
            stock movement history, and reconciliation checks.
          </Alert>
        </div>
      );
    }

    throw new Error(queryError.message);
  }

  const products = (productsResult.data ?? []).map(normalizeProductRow);
  const categories = categoriesResult.data ?? [];
  const productMap = new Map(products.map((p) => [p.id, p]));

  const movements: StockMovementWithProduct[] = (
    movementsResult.data ?? []
  ).map((m) => {
    const prod = productMap.get(m.product_id);
    return {
      ...m,
      unit_cost_snapshot:
        m.unit_cost_snapshot === null ? null : Number(m.unit_cost_snapshot),
      product: prod
        ? {
            name: prod.name,
            brand: prod.brand,
            flavor_or_variant: prod.flavor_or_variant,
            nicotine_strength: prod.nicotine_strength,
            sku: prod.sku,
          }
        : null,
    };
  });

  const lossesMigrationPending = Boolean(
    lossesResult.error && isMissingMigrationError(lossesResult.error)
  );
  if (lossesResult.error && !lossesMigrationPending) {
    throw new Error(lossesResult.error.message);
  }
  const losses: StockLoss[] = lossesMigrationPending
    ? []
    : (lossesResult.data ?? []).map(normalizeStockLossRow);

  return (
    <InventoryWorkspaceClient
      products={products}
      categories={categories}
      movements={movements}
      losses={losses}
      lossesMigrationPending={lossesMigrationPending}
      driftedRows={reconciliationResult.data ?? []}
      currencyCode={settings.currency_code}
      timezone={settings.timezone}
      defaultLowStockThreshold={settings.default_low_stock_threshold}
    />
  );
}
