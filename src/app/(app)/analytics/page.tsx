import type { Metadata } from "next";
import { AnalyticsWorkspaceClient } from "@/components/analytics/analytics-workspace-client";
import { Alert } from "@/components/ui/alert";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import {
  getTodayBusinessYmd,
  normalizeStockLossRow,
} from "@/lib/finance/calculations";
import {
  isMissingMigrationError,
  normalizeProductRow,
} from "@/lib/inventory/status";
import { buildBusinessReport } from "@/lib/reports/calculations";
import {
  buildBusinessDateRangeUtc,
  normalizeSaleTransactionRow,
} from "@/lib/sales/calculations";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type {
  SaleTransaction,
  SaleTransactionItem,
  StockLoss,
} from "@/types/database";

export const metadata: Metadata = {
  title: "Business Reports & Analytics",
};

interface AnalyticsPageProps {
  searchParams: Promise<{
    from?: string;
    to?: string;
  }>;
}

const BUSINESS_TZ = "Asia/Manila";

function getWeekStartYmd(todayYmd: string): string {
  const parts = todayYmd.split("-").map(Number);
  const d = new Date(
    Date.UTC(parts[0] ?? 1970, (parts[1] ?? 1) - 1, parts[2] ?? 1)
  );
  // Monday as start of week (0=Sun -> 6, 1=Mon -> 0, ...)
  const dayOffset = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayOffset);
  return d.toISOString().slice(0, 10);
}

function getLastMonthRangeYmd(todayYmd: string): {
  startYmd: string;
  endYmd: string;
} {
  const parts = todayYmd.split("-").map(Number);
  const year = parts[0] ?? 1970;
  const month = parts[1] ?? 1; // 1-12
  const lastDayPrevMonth = new Date(Date.UTC(year, month - 1, 0));
  const firstDayPrevMonth = new Date(
    Date.UTC(
      lastDayPrevMonth.getUTCFullYear(),
      lastDayPrevMonth.getUTCMonth(),
      1
    )
  );
  return {
    startYmd: firstDayPrevMonth.toISOString().slice(0, 10),
    endYmd: lastDayPrevMonth.toISOString().slice(0, 10),
  };
}

export default async function AnalyticsPage({
  searchParams,
}: AnalyticsPageProps) {
  const params = await searchParams;
  const { settings } = await requireAuthenticatedAdmin();
  const supabase = await createSupabaseServerClient();

  const timezone = BUSINESS_TZ;
  const todayYmd = getTodayBusinessYmd(timezone);
  const weekStartYmd = getWeekStartYmd(todayYmd);
  const monthStartYmd = `${todayYmd.slice(0, 7)}-01`;
  const lastMonth = getLastMonthRangeYmd(todayYmd);

  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const rawFrom = (params.from ?? "").trim();
  const rawTo = (params.to ?? "").trim();
  const hasExplicitRange = Boolean(rawFrom || rawTo);

  // Default to "This Month" in Asia/Manila timezone when no custom range is provided
  const validFrom = hasExplicitRange
    ? datePattern.test(rawFrom)
      ? rawFrom
      : ""
    : monthStartYmd;
  const validTo = hasExplicitRange
    ? datePattern.test(rawTo)
      ? rawTo
      : ""
    : todayYmd;

  const { startUtcIso, endUtcIso } = buildBusinessDateRangeUtc(
    validFrom || undefined,
    validTo || undefined,
    timezone
  );

  let salesQuery = supabase
    .from("sales_transactions")
    .select(
      "id, transaction_code, idempotency_key, transaction_date, status, payment_method, total_revenue, total_cogs, gross_profit, gross_profit_margin, has_complete_cost, cash_received, change_given, item_count, total_quantity, items_summary, notes, customer_id, customer_name_snapshot, is_credit, amount_paid, due_date, fulfillment_type, fulfillment_status, delivery_address, fulfillment_notes, fulfilled_at, created_by, created_at, updated_at, sales_transaction_items(id, transaction_id, product_id, product_name_snapshot, brand_snapshot, variant_snapshot, sku_snapshot, quantity, unit_selling_price, unit_cost_price, cost_recorded, line_revenue, line_cogs, line_gross_profit, created_at)"
    )
    .eq("status", "confirmed")
    .order("transaction_date", { ascending: false })
    .limit(1000);

  if (startUtcIso) {
    salesQuery = salesQuery.gte("transaction_date", startUtcIso);
  }
  if (endUtcIso) {
    salesQuery = salesQuery.lte("transaction_date", endUtcIso);
  }

  let lossesQuery = supabase
    .from("stock_losses")
    .select(
      "id, loss_code, idempotency_key, product_id, product_name_snapshot, variant_snapshot, loss_type, quantity, unit_cost_snapshot, cost_recorded, loss_amount, reason, stock_movement_id, loss_date, created_by, created_at"
    )
    .order("loss_date", { ascending: false })
    .limit(1000);

  if (startUtcIso) {
    lossesQuery = lossesQuery.gte("loss_date", startUtcIso);
  }
  if (endUtcIso) {
    lossesQuery = lossesQuery.lte("loss_date", endUtcIso);
  }

  let collectionsQuery = supabase
    .from("customer_payments")
    .select("amount, payment_kind, paid_at")
    .eq("payment_kind", "utang_collection")
    .limit(1000);

  if (startUtcIso) {
    collectionsQuery = collectionsQuery.gte("paid_at", startUtcIso);
  }
  if (endUtcIso) {
    collectionsQuery = collectionsQuery.lte("paid_at", endUtcIso);
  }

  const [
    salesResult,
    openCreditResult,
    lossesResult,
    collectionsResult,
    productsResult,
  ] = await Promise.all([
    salesQuery,
    supabase
      .from("sales_transactions")
      .select(
        "id, transaction_code, idempotency_key, transaction_date, status, payment_method, total_revenue, total_cogs, gross_profit, gross_profit_margin, has_complete_cost, cash_received, change_given, item_count, total_quantity, items_summary, notes, customer_id, customer_name_snapshot, is_credit, amount_paid, due_date, fulfillment_type, fulfillment_status, delivery_address, fulfillment_notes, fulfilled_at, created_by, created_at, updated_at"
      )
      .eq("status", "confirmed")
      .eq("is_credit", true)
      .limit(1000),
    lossesQuery,
    collectionsQuery,
    supabase
      .from("products")
      .select(
        "id, category_id, sku, name, brand, flavor_or_variant, nicotine_strength, selling_price, unit_cost, on_hand_qty, reserved_qty, available_qty, low_stock_threshold, notes, is_active, created_at, updated_at"
      )
      .order("available_qty", { ascending: true })
      .limit(1000),
  ]);

  const queryError =
    salesResult.error ??
    openCreditResult.error ??
    lossesResult.error ??
    collectionsResult.error ??
    productsResult.error;

  if (queryError) {
    if (isMissingMigrationError(queryError)) {
      return (
        <div className="space-y-3.5">
          <h1 className="text-lg font-bold tracking-tight sm:text-xl">
            Reports &amp; Analytics
          </h1>
          <Alert variant="warning" title="Database Migrations Required">
            Run migrations <code className="font-mono text-xs">0001</code>–
            <code className="font-mono text-xs">0007</code> in your Supabase SQL
            Editor to enable Reports &amp; Analytics.
          </Alert>
        </div>
      );
    }

    throw new Error(queryError.message);
  }

  const transactionsInRange = (salesResult.data ?? []).map((row) => {
    const rawItems =
      (row as unknown as { sales_transaction_items?: SaleTransactionItem[] })
        .sales_transaction_items ?? [];
    return normalizeSaleTransactionRow(
      row as unknown as SaleTransaction,
      rawItems
    );
  });

  const allOpenCreditTransactions = (openCreditResult.data ?? []).map((row) =>
    normalizeSaleTransactionRow(row as unknown as SaleTransaction, [])
  );

  const lossesInRange: StockLoss[] = (lossesResult.data ?? []).map(
    normalizeStockLossRow
  );

  const collectionsInRange = (collectionsResult.data ?? []).map((row) => ({
    amount: Number(row.amount),
    payment_kind: row.payment_kind,
  }));

  const products = (productsResult.data ?? []).map(normalizeProductRow);

  const report = buildBusinessReport({
    transactionsInRange,
    allOpenCreditTransactions,
    collectionsInRange,
    lossesInRange,
    products,
    timezone,
    todayYmd,
  });

  return (
    <AnalyticsWorkspaceClient
      report={report}
      currencyCode={settings.currency_code}
      timezone={timezone}
      filters={{ from: validFrom, to: validTo }}
      presets={{
        todayYmd,
        weekStartYmd,
        monthStartYmd,
        lastMonthStartYmd: lastMonth.startYmd,
        lastMonthEndYmd: lastMonth.endYmd,
      }}
    />
  );
}
