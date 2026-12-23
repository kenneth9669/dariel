import type { Metadata } from "next";
import { ProductsCatalogClient } from "@/components/products/products-catalog-client";
import { Alert } from "@/components/ui/alert";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import {
  isMissingMigrationError,
  normalizeProductRow,
} from "@/lib/inventory/status";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Products",
};

export default async function ProductsPage() {
  const { settings } = await requireAuthenticatedAdmin();
  const supabase = await createSupabaseServerClient();

  const [productsResult, categoriesResult] = await Promise.all([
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
  ]);

  const queryError = productsResult.error ?? categoriesResult.error;

  if (queryError) {
    if (isMissingMigrationError(queryError)) {
      return (
        <div className="space-y-4">
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
            Products
          </h1>
          <Alert
            variant="warning"
            title="Milestone 2 Database Migration Required"
          >
            Run{" "}
            <code className="font-mono text-xs">
              supabase/migrations/0002_catalog_and_inventory_ledger.sql
            </code>{" "}
            in your Supabase SQL Editor to enable product categories, catalog
            items, and stock ledger tracking.
          </Alert>
        </div>
      );
    }

    throw new Error(queryError.message);
  }

  const products = (productsResult.data ?? []).map(normalizeProductRow);
  const categories = categoriesResult.data ?? [];

  return (
    <ProductsCatalogClient
      products={products}
      categories={categories}
      currencyCode={settings.currency_code}
      defaultLowStockThreshold={settings.default_low_stock_threshold}
    />
  );
}
