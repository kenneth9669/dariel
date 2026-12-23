import type { Metadata } from "next";
import { OverviewBentoClient } from "@/components/dashboard/overview-bento-client";
import type { StockMovementWithProduct } from "@/components/inventory/inventory-workspace-client";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import {
  getTodayBusinessYmd,
  parseBusinessPerformanceSummary,
} from "@/lib/finance/calculations";
import { formatBusinessDate } from "@/lib/format";
import {
  isMissingMigrationError,
  normalizeProductRow,
} from "@/lib/inventory/status";
import {
  normalizeSaleTransactionRow,
  type SaleTransactionWithItems,
} from "@/lib/sales/calculations";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { SaleTransaction, SaleTransactionItem } from "@/types/database";

export const metadata: Metadata = {
  title: "Overview",
};

export default async function OverviewPage() {
  const { profile, settings } = await requireAuthenticatedAdmin();
  const supabase = await createSupabaseServerClient();
  const todayLabel = formatBusinessDate(new Date(), settings.timezone);
  const todayYmd = getTodayBusinessYmd(settings.timezone);

  const [
    productsResult,
    categoriesResult,
    movementsResult,
    reconciliationResult,
    performanceResult,
    recentSalesResult,
  ] = await Promise.all([
    supabase
      .from("products")
      .select(
        "id, category_id, sku, name, brand, flavor_or_variant, nicotine_strength, selling_price, unit_cost, on_hand_qty, reserved_qty, available_qty, low_stock_threshold, notes, is_active, created_at, updated_at"
      )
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
      .limit(5),
    supabase
      .from("v_inventory_reconciliation")
      .select(
        "product_id, name, sku, on_hand_qty, reserved_qty, available_qty, ledger_on_hand_qty, ledger_reserved_qty, on_hand_drift, reserved_drift, is_reconciled"
      )
      .eq("is_reconciled", false),
    supabase.rpc("rpc_get_business_performance_summary", {
      p_timezone: settings.timezone,
    }),
    supabase
      .from("sales_transactions")
      .select(
        "id, transaction_code, idempotency_key, transaction_date, status, payment_method, total_revenue, total_cogs, gross_profit, gross_profit_margin, has_complete_cost, cash_received, change_given, item_count, total_quantity, items_summary, notes, customer_id, customer_name_snapshot, is_credit, amount_paid, due_date, fulfillment_type, fulfillment_status, delivery_address, fulfillment_notes, fulfilled_at, created_by, created_at, updated_at, sales_transaction_items(id, transaction_id, product_id, product_name_snapshot, brand_snapshot, variant_snapshot, sku_snapshot, quantity, unit_selling_price, unit_cost_price, cost_recorded, line_revenue, line_cogs, line_gross_profit, created_at)"
      )
      .eq("status", "confirmed")
      .order("transaction_date", { ascending: false })
      .limit(6),
  ]);

  const catalogError =
    productsResult.error ??
    categoriesResult.error ??
    movementsResult.error ??
    reconciliationResult.error;

  const catalogMigrationPending = isMissingMigrationError(catalogError);
  if (catalogError && !catalogMigrationPending) {
    throw new Error(catalogError.message);
  }

  const financeError = performanceResult.error ?? recentSalesResult.error;
  const financeMigrationPending = isMissingMigrationError(financeError);
  if (financeError && !financeMigrationPending) {
    throw new Error(financeError.message);
  }

  const products =
    !catalogMigrationPending && productsResult.data
      ? productsResult.data.map(normalizeProductRow)
      : [];
  const categories =
    !catalogMigrationPending && categoriesResult.data
      ? categoriesResult.data
      : [];

  const productMap = new Map(products.map((p) => [p.id, p]));

  const recentMovements: StockMovementWithProduct[] =
    !catalogMigrationPending && movementsResult.data
      ? movementsResult.data.map((m) => {
          const prod = productMap.get(m.product_id);
          return {
            ...m,
            unit_cost_snapshot:
              m.unit_cost_snapshot === null
                ? null
                : Number(m.unit_cost_snapshot),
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
        })
      : [];

  const performance = parseBusinessPerformanceSummary(
    !financeMigrationPending ? performanceResult.data : null
  );

  const recentTransactions: SaleTransactionWithItems[] =
    !financeMigrationPending && recentSalesResult.data
      ? recentSalesResult.data.map((row) => {
          const rawItems = Array.isArray(row.sales_transaction_items)
            ? (row.sales_transaction_items as SaleTransactionItem[])
            : [];
          const { sales_transaction_items: _ignored, ...txHeader } = row;
          void _ignored;
          return normalizeSaleTransactionRow(
            txHeader as SaleTransaction,
            rawItems
          );
        })
      : [];

  return (
    <OverviewBentoClient
      adminName={profile.display_name}
      todayLabel={todayLabel}
      todayYmd={todayYmd}
      timezone={settings.timezone}
      currencyCode={settings.currency_code}
      defaultLowStockThreshold={settings.default_low_stock_threshold}
      catalogMigrationPending={catalogMigrationPending}
      financeMigrationPending={financeMigrationPending}
      products={products}
      categories={categories}
      recentMovements={recentMovements}
      driftedRows={
        !catalogMigrationPending && reconciliationResult.data
          ? reconciliationResult.data
          : []
      }
      performance={performance}
      recentTransactions={recentTransactions}
    />
  );
}
