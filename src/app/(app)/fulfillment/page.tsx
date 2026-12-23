import type { Metadata } from "next";
import { FulfillmentWorkspaceClient } from "@/components/fulfillment/fulfillment-workspace-client";
import { Alert } from "@/components/ui/alert";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import { getTodayBusinessYmd } from "@/lib/finance/calculations";
import {
  isMissingMigrationError,
  normalizeProductRow,
} from "@/lib/inventory/status";
import {
  normalizeSaleTransactionRow,
  type SaleTransactionWithItems,
} from "@/lib/sales/calculations";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  Customer,
  FulfillmentOrder,
  Product,
  SaleTransaction,
  SaleTransactionItem,
} from "@/types/database";

export const metadata: Metadata = {
  title: "Delivery & Pickup",
};

const ALLOWED_CATEGORY_NAMES = new Set(["Dispo", "Battery", "Pods"]);

export default async function FulfillmentPage() {
  const { settings } = await requireAuthenticatedAdmin();
  const supabase = await createSupabaseServerClient();

  const [
    salesResult,
    ordersResult,
    productsResult,
    categoriesResult,
    customersResult,
  ] = await Promise.all([
    supabase
      .from("sales_transactions")
      .select(
        "id, transaction_code, idempotency_key, transaction_date, status, payment_method, total_revenue, total_cogs, gross_profit, gross_profit_margin, has_complete_cost, cash_received, change_given, item_count, total_quantity, items_summary, notes, customer_id, customer_name_snapshot, is_credit, amount_paid, due_date, fulfillment_type, fulfillment_status, delivery_address, fulfillment_notes, fulfilled_at, created_by, created_at, updated_at, sales_transaction_items(id, transaction_id, product_id, product_name_snapshot, brand_snapshot, variant_snapshot, sku_snapshot, quantity, unit_selling_price, unit_cost_price, cost_recorded, line_revenue, line_cogs, line_gross_profit, created_at)"
      )
      .eq("status", "confirmed")
      .in("fulfillment_type", ["delivery", "pickup"])
      .order("transaction_date", { ascending: false })
      .limit(200),
    supabase
      .from("fulfillment_orders")
      .select(
        "id, order_code, idempotency_key, customer_id, customer_name_snapshot, product_id, product_name_snapshot, variant_snapshot, quantity, unit_selling_price_snapshot, unit_cost_snapshot, estimated_total, fulfillment_type, payment_option, due_date, delivery_address, notes, status, sale_transaction_id, fulfilled_at, cancelled_at, created_by, created_at, updated_at"
      )
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("products")
      .select(
        "id, category_id, sku, name, brand, flavor_or_variant, nicotine_strength, selling_price, unit_cost, on_hand_qty, reserved_qty, available_qty, low_stock_threshold, notes, is_active, created_at, updated_at"
      )
      .eq("is_active", true)
      .order("name", { ascending: true })
      .limit(500),
    supabase
      .from("product_categories")
      .select("id, name, sort_order, is_active, created_at"),
    supabase
      .from("customers")
      .select(
        "id, name, contact_number, address, notes, is_active, created_at, updated_at"
      )
      .order("name", { ascending: true })
      .limit(500),
  ]);

  if (salesResult.error) {
    if (isMissingMigrationError(salesResult.error)) {
      return (
        <div className="space-y-3.5">
          <h1 className="text-lg font-bold tracking-tight sm:text-xl">
            Delivery &amp; Pickup
          </h1>
          <Alert
            variant="warning"
            title="Milestone 4 Database Migration Required"
          >
            Run{" "}
            <code className="font-mono text-xs">
              supabase/migrations/0004_financial_management.sql
            </code>{" "}
            in your Supabase SQL Editor to enable delivery and pickup
            fulfillment tracking.
          </Alert>
        </div>
      );
    }

    throw new Error(salesResult.error.message);
  }

  const ordersMigrationPending = Boolean(
    ordersResult.error && isMissingMigrationError(ordersResult.error)
  );
  if (ordersResult.error && !ordersMigrationPending) {
    throw new Error(ordersResult.error.message);
  }

  const transactions: SaleTransactionWithItems[] = (salesResult.data ?? []).map(
    (row) => {
      const rawItems = Array.isArray(row.sales_transaction_items)
        ? (row.sales_transaction_items as SaleTransactionItem[])
        : [];
      const { sales_transaction_items: _ignored, ...txHeader } = row;
      void _ignored;
      return normalizeSaleTransactionRow(txHeader as SaleTransaction, rawItems);
    }
  );

  const allowedCategoryIds = new Set(
    (categoriesResult.data ?? [])
      .filter((c) => ALLOWED_CATEGORY_NAMES.has(c.name))
      .map((c) => c.id)
  );

  const products: Product[] = (productsResult.data ?? [])
    .map(normalizeProductRow)
    .filter((p) => !p.category_id || allowedCategoryIds.has(p.category_id));

  const customers: Customer[] = customersResult.data ?? [];

  const fulfillmentOrders: FulfillmentOrder[] = ordersMigrationPending
    ? []
    : (ordersResult.data ?? []).map((o) => ({
        ...o,
        quantity: Number(o.quantity),
        unit_selling_price_snapshot: Number(o.unit_selling_price_snapshot),
        unit_cost_snapshot:
          o.unit_cost_snapshot === null ? null : Number(o.unit_cost_snapshot),
        estimated_total: Number(o.estimated_total),
      }));

  const todayYmd = getTodayBusinessYmd(settings.timezone);

  return (
    <FulfillmentWorkspaceClient
      transactions={transactions}
      fulfillmentOrders={fulfillmentOrders}
      ordersMigrationPending={ordersMigrationPending}
      products={products}
      customers={customers}
      todayYmd={todayYmd}
      currencyCode={settings.currency_code}
      timezone={settings.timezone}
    />
  );
}
