import type { Metadata } from "next";
import { CustomersWorkspaceClient } from "@/components/customers/customers-workspace-client";
import { Alert } from "@/components/ui/alert";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import {
  getTodayBusinessYmd,
  normalizeCustomerPaymentRow,
} from "@/lib/finance/calculations";
import { isMissingMigrationError } from "@/lib/inventory/status";
import {
  normalizeSaleTransactionRow,
  type SaleTransactionWithItems,
} from "@/lib/sales/calculations";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { SaleTransaction, SaleTransactionItem } from "@/types/database";

export const metadata: Metadata = {
  title: "Customers & Utang",
};

export default async function CustomersPage() {
  const { settings } = await requireAuthenticatedAdmin();
  const supabase = await createSupabaseServerClient();

  const [customersResult, transactionsResult, paymentsResult] =
    await Promise.all([
      supabase
        .from("customers")
        .select(
          "id, name, contact_number, address, notes, is_active, created_at, updated_at"
        )
        .order("name", { ascending: true })
        .limit(500),
      supabase
        .from("sales_transactions")
        .select(
          "id, transaction_code, idempotency_key, transaction_date, status, payment_method, total_revenue, total_cogs, gross_profit, gross_profit_margin, has_complete_cost, cash_received, change_given, item_count, total_quantity, items_summary, notes, customer_id, customer_name_snapshot, is_credit, amount_paid, due_date, fulfillment_type, fulfillment_status, delivery_address, fulfillment_notes, fulfilled_at, created_by, created_at, updated_at, sales_transaction_items(id, transaction_id, product_id, product_name_snapshot, brand_snapshot, variant_snapshot, sku_snapshot, quantity, unit_selling_price, unit_cost_price, cost_recorded, line_revenue, line_cogs, line_gross_profit, created_at)"
        )
        .eq("status", "confirmed")
        .not("customer_id", "is", null)
        .order("transaction_date", { ascending: false })
        .limit(500),
      supabase
        .from("customer_payments")
        .select(
          "id, payment_code, idempotency_key, transaction_id, customer_id, payment_kind, amount, payment_method, paid_at, notes, created_by, created_at"
        )
        .order("paid_at", { ascending: false })
        .limit(500),
    ]);

  const queryError =
    customersResult.error ??
    transactionsResult.error ??
    paymentsResult.error;

  if (queryError) {
    if (isMissingMigrationError(queryError)) {
      return (
        <div className="space-y-3.5">
          <h1 className="text-lg font-bold tracking-tight sm:text-xl">
            Customers &amp; Utang
          </h1>
          <Alert
            variant="warning"
            title="Milestone 4 Database Migration Required"
          >
            Run{" "}
            <code className="font-mono text-xs">
              supabase/migrations/0004_financial_management.sql
            </code>{" "}
            in your Supabase SQL Editor to enable customer records, credit
            (utang) tracking, and payment history.
          </Alert>
        </div>
      );
    }

    throw new Error(queryError.message);
  }

  const customers = customersResult.data ?? [];
  const transactions: SaleTransactionWithItems[] = (
    transactionsResult.data ?? []
  ).map((row) => {
    const rawItems = Array.isArray(row.sales_transaction_items)
      ? (row.sales_transaction_items as SaleTransactionItem[])
      : [];
    const { sales_transaction_items: _ignored, ...txHeader } = row;
    void _ignored;
    return normalizeSaleTransactionRow(txHeader as SaleTransaction, rawItems);
  });

  const payments = (paymentsResult.data ?? []).map(normalizeCustomerPaymentRow);
  const todayYmd = getTodayBusinessYmd(settings.timezone);

  return (
    <CustomersWorkspaceClient
      customers={customers}
      transactions={transactions}
      payments={payments}
      todayYmd={todayYmd}
      currencyCode={settings.currency_code}
      timezone={settings.timezone}
    />
  );
}
