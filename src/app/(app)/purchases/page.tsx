import type { Metadata } from "next";
import { PurchasesWorkspaceClient } from "@/components/purchases/purchases-workspace-client";
import { Alert } from "@/components/ui/alert";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import {
  normalizePurchaseRow,
  type PurchaseWithItems,
} from "@/lib/finance/calculations";
import {
  isMissingMigrationError,
  normalizeProductRow,
} from "@/lib/inventory/status";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Purchase, PurchaseItem } from "@/types/database";

export const metadata: Metadata = {
  title: "Suppliers & Purchases",
};

export default async function PurchasesPage() {
  const { settings } = await requireAuthenticatedAdmin();
  const supabase = await createSupabaseServerClient();

  const [purchasesResult, suppliersResult, productsResult] = await Promise.all([
    supabase
      .from("purchases")
      .select(
        "id, purchase_code, idempotency_key, supplier_id, supplier_name_snapshot, status, purchase_date, received_at, received_idempotency_key, total_cost, item_count, total_quantity, items_summary, notes, created_by, created_at, updated_at, purchase_items(id, purchase_id, product_id, product_name_snapshot, variant_snapshot, quantity, unit_cost, line_total, created_at)"
      )
      .order("purchase_date", { ascending: false })
      .limit(200),
    supabase
      .from("suppliers")
      .select(
        "id, name, contact_person, contact_number, address, notes, is_active, created_at, updated_at"
      )
      .order("name", { ascending: true })
      .limit(300),
    supabase
      .from("products")
      .select(
        "id, category_id, sku, name, brand, flavor_or_variant, nicotine_strength, selling_price, unit_cost, on_hand_qty, reserved_qty, available_qty, low_stock_threshold, notes, is_active, created_at, updated_at"
      )
      .order("name", { ascending: true })
      .limit(500),
  ]);

  const queryError =
    purchasesResult.error ?? suppliersResult.error ?? productsResult.error;

  if (queryError) {
    if (isMissingMigrationError(queryError)) {
      return (
        <div className="space-y-3.5">
          <h1 className="text-lg font-bold tracking-tight sm:text-xl">
            Suppliers &amp; Purchases
          </h1>
          <Alert
            variant="warning"
            title="Milestone 4 Database Migration Required"
          >
            Run{" "}
            <code className="font-mono text-xs">
              supabase/migrations/0004_financial_management.sql
            </code>{" "}
            in your Supabase SQL Editor to enable supplier records, purchase
            entry, and stock receiving.
          </Alert>
        </div>
      );
    }

    throw new Error(queryError.message);
  }

  const purchases: PurchaseWithItems[] = (purchasesResult.data ?? []).map(
    (row) => {
      const rawItems = Array.isArray(row.purchase_items)
        ? (row.purchase_items as PurchaseItem[])
        : [];
      const { purchase_items: _ignored, ...header } = row;
      void _ignored;
      return normalizePurchaseRow(header as Purchase, rawItems);
    }
  );

  const suppliers = suppliersResult.data ?? [];
  const products = (productsResult.data ?? []).map(normalizeProductRow);

  return (
    <PurchasesWorkspaceClient
      purchases={purchases}
      suppliers={suppliers}
      products={products}
      currencyCode={settings.currency_code}
      timezone={settings.timezone}
    />
  );
}
