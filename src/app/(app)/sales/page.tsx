import type { Metadata } from "next";
import { SalesWorkspaceClient } from "@/components/sales/sales-workspace-client";
import { Alert } from "@/components/ui/alert";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import {
  isMissingMigrationError,
  normalizeProductRow,
} from "@/lib/inventory/status";
import {
  buildBusinessDateRangeUtc,
  isValidPaymentMethod,
  normalizeSaleTransactionRow,
  parseSalesDashboardSummary,
  type SaleTransactionWithItems,
} from "@/lib/sales/calculations";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { SaleTransaction, SaleTransactionItem } from "@/types/database";

export const metadata: Metadata = {
  title: "Sales",
};

const HISTORY_PAGE_SIZE = 15;

interface SalesPageProps {
  searchParams: Promise<{
    view?: string;
    q?: string;
    method?: string;
    from?: string;
    to?: string;
    page?: string;
  }>;
}

function getBusinessTodayAndMonthStart(timezone: string): {
  todayYmd: string;
  monthStartYmd: string;
} {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const todayYmd = formatter.format(new Date());
  const monthStartYmd = `${todayYmd.slice(0, 7)}-01`;
  return { todayYmd, monthStartYmd };
}

function sanitizePostgrestSearchTerm(raw: string): string {
  return raw.replace(/[,%()'"\\]/g, " ").trim();
}

export default async function SalesPage({ searchParams }: SalesPageProps) {
  const params = await searchParams;
  const { settings } = await requireAuthenticatedAdmin();
  const supabase = await createSupabaseServerClient();

  const rawSearch = (params.q ?? "").trim();
  const cleanSearch = sanitizePostgrestSearchTerm(rawSearch);
  const methodFilter =
    params.method && isValidPaymentMethod(params.method)
      ? params.method
      : "all";
  const fromFilter = (params.from ?? "").trim();
  const toFilter = (params.to ?? "").trim();
  const pageNumber = Math.max(1, Number.parseInt(params.page ?? "1", 10) || 1);
  const offset = (pageNumber - 1) * HISTORY_PAGE_SIZE;

  const hasHistoryParams = Boolean(
    params.view === "history" ||
      rawSearch ||
      methodFilter !== "all" ||
      fromFilter ||
      toFilter ||
      params.page
  );

  const { startUtcIso, endUtcIso } = buildBusinessDateRangeUtc(
    fromFilter || undefined,
    toFilter || undefined,
    settings.timezone
  );

  let historyQuery = supabase
    .from("sales_transactions")
    .select(
      "id, transaction_code, idempotency_key, transaction_date, status, payment_method, total_revenue, total_cogs, gross_profit, gross_profit_margin, has_complete_cost, cash_received, change_given, item_count, total_quantity, items_summary, notes, customer_id, customer_name_snapshot, is_credit, amount_paid, due_date, fulfillment_type, fulfillment_status, delivery_address, fulfillment_notes, fulfilled_at, created_by, created_at, updated_at, sales_transaction_items(id, transaction_id, product_id, product_name_snapshot, brand_snapshot, variant_snapshot, sku_snapshot, quantity, unit_selling_price, unit_cost_price, cost_recorded, line_revenue, line_cogs, line_gross_profit, created_at)",
      { count: "exact" }
    )
    .eq("status", "confirmed");

  if (methodFilter !== "all") {
    historyQuery = historyQuery.eq("payment_method", methodFilter);
  }
  if (startUtcIso) {
    historyQuery = historyQuery.gte("transaction_date", startUtcIso);
  }
  if (endUtcIso) {
    historyQuery = historyQuery.lte("transaction_date", endUtcIso);
  }
  if (cleanSearch) {
    historyQuery = historyQuery.or(
      `transaction_code.ilike.%${cleanSearch}%,items_summary.ilike.%${cleanSearch}%,customer_name_snapshot.ilike.%${cleanSearch}%,notes.ilike.%${cleanSearch}%`
    );
  }

  const [
    productsResult,
    categoriesResult,
    customersResult,
    historyResult,
    summaryResult,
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
      .from("customers")
      .select(
        "id, name, contact_number, address, notes, is_active, created_at, updated_at"
      )
      .order("name", { ascending: true })
      .limit(500),
    historyQuery
      .order("transaction_date", { ascending: false })
      .range(offset, offset + HISTORY_PAGE_SIZE - 1),
    supabase.rpc("rpc_get_sales_dashboard_summary", {
      p_timezone: settings.timezone,
    }),
  ]);

  const queryError =
    productsResult.error ??
    categoriesResult.error ??
    customersResult.error ??
    historyResult.error ??
    summaryResult.error;

  if (queryError) {
    if (isMissingMigrationError(queryError)) {
      return (
        <div className="space-y-3.5">
          <h1 className="text-lg font-bold tracking-tight sm:text-xl">Sales</h1>
          <Alert
            variant="warning"
            title="Milestone 4 Database Migration Required"
          >
            Run{" "}
            <code className="font-mono text-xs">
              supabase/migrations/0004_financial_management.sql
            </code>{" "}
            in your Supabase SQL Editor (after{" "}
            <code className="font-mono text-xs">0001</code>–
            <code className="font-mono text-xs">0003</code>) to enable credit
            sales, customer tracking, and fulfillment.
          </Alert>
        </div>
      );
    }

    throw new Error(queryError.message);
  }

  const products = (productsResult.data ?? []).map(normalizeProductRow);
  const categories = categoriesResult.data ?? [];
  const customers = customersResult.data ?? [];
  const salesSummary = parseSalesDashboardSummary(summaryResult.data);

  const historyTransactions: SaleTransactionWithItems[] = (
    historyResult.data ?? []
  ).map((row) => {
    const rawItems = Array.isArray(row.sales_transaction_items)
      ? (row.sales_transaction_items as SaleTransactionItem[])
      : [];
    const { sales_transaction_items: _ignored, ...txHeader } = row;
    void _ignored;
    return normalizeSaleTransactionRow(txHeader as SaleTransaction, rawItems);
  });

  const { todayYmd, monthStartYmd } = getBusinessTodayAndMonthStart(
    settings.timezone
  );

  return (
    <SalesWorkspaceClient
      initialTab={hasHistoryParams ? "history" : "record"}
      products={products}
      categories={categories}
      customers={customers}
      salesSummary={salesSummary}
      historyTransactions={historyTransactions}
      historyTotalCount={historyResult.count ?? historyTransactions.length}
      historyPageSize={HISTORY_PAGE_SIZE}
      historyFilters={{
        q: rawSearch,
        method: methodFilter,
        from: fromFilter,
        to: toFilter,
        page: pageNumber,
      }}
      todayYmd={todayYmd}
      monthStartYmd={monthStartYmd}
      currencyCode={settings.currency_code}
      timezone={settings.timezone}
    />
  );
}
