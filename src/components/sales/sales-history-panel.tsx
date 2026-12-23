"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { RecordUtangPaymentModal } from "@/components/customers/record-payment-modal";
import { SaleDetailModal } from "@/components/sales/sale-detail-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  EyeIcon,
  SearchIcon,
  TransactionsIcon,
} from "@/components/ui/icons";
import {
  calculateRemainingBalance,
  getFulfillmentStatusMeta,
  getUtangPaymentStatus,
  getUtangStatusMeta,
} from "@/lib/finance/calculations";
import { formatBusinessDateTime, formatCurrency } from "@/lib/format";
import {
  getPaymentMethodMeta,
  type SaleTransactionWithItems,
} from "@/lib/sales/calculations";

export interface SalesHistoryFilters {
  q: string;
  method: string;
  from: string;
  to: string;
  page: number;
}

export interface SalesHistoryPanelProps {
  transactions: SaleTransactionWithItems[];
  totalCount: number;
  pageSize: number;
  filters: SalesHistoryFilters;
  todayYmd: string;
  monthStartYmd: string;
  currencyCode: string;
  timezone: string;
  onSwitchToRecordSale?: () => void;
}

export function SalesHistoryPanel({
  transactions,
  totalCount,
  pageSize,
  filters,
  todayYmd,
  monthStartYmd,
  currencyCode,
  timezone,
  onSwitchToRecordSale,
}: SalesHistoryPanelProps) {
  const router = useRouter();
  const [isNavigating, startTransition] = useTransition();

  const [searchInput, setSearchInput] = useState<string>(filters.q);
  const [methodInput, setMethodInput] = useState<string>(filters.method);
  const [fromInput, setFromInput] = useState<string>(filters.from);
  const [toInput, setToInput] = useState<string>(filters.to);
  const [selectedTx, setSelectedTx] =
    useState<SaleTransactionWithItems | null>(null);
  const [paymentTx, setPaymentTx] = useState<SaleTransactionWithItems | null>(
    null
  );

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const currentPage = Math.min(Math.max(1, filters.page), totalPages);
  const startRow = totalCount === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endRow = Math.min(totalCount, currentPage * pageSize);

  function pushHistoryUrl(next: Partial<SalesHistoryFilters>) {
    const params = new URLSearchParams();
    params.set("view", "history");

    const q = (next.q ?? searchInput).trim();
    const method = next.method ?? methodInput;
    const from = next.from ?? fromInput;
    const to = next.to ?? toInput;
    const page = next.page ?? 1;

    if (q) {
      params.set("q", q);
    }
    if (method && method !== "all") {
      params.set("method", method);
    }
    if (from) {
      params.set("from", from);
    }
    if (to) {
      params.set("to", to);
    }
    if (page > 1) {
      params.set("page", String(page));
    }

    startTransition(() => {
      router.push(`/sales?${params.toString()}`);
    });
  }

  function applyQuickPreset(from: string, to: string) {
    setFromInput(from);
    setToInput(to);
    pushHistoryUrl({ from, to, page: 1 });
  }

  function resetAllFilters() {
    setSearchInput("");
    setMethodInput("all");
    setFromInput("");
    setToInput("");
    startTransition(() => {
      router.push("/sales?view=history");
    });
  }

  const hasActiveFilters = Boolean(
    filters.q ||
      (filters.method && filters.method !== "all") ||
      filters.from ||
      filters.to
  );

  return (
    <div className="space-y-3">
      {/* Search, Payment Method & Date Range Bento Filter Bar */}
      <Card className="p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            pushHistoryUrl({ page: 1 });
          }}
          className="space-y-2.5"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-12">
            <div className="relative lg:col-span-4">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search TXN code, customer, product..."
                aria-label="Search transactions"
                className="block min-h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 py-2 pr-3 pl-9 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-emerald-400"
              />
            </div>

            <div className="lg:col-span-2">
              <select
                aria-label="Filter by payment method"
                value={methodInput}
                onChange={(e) => {
                  setMethodInput(e.target.value);
                  pushHistoryUrl({ method: e.target.value, page: 1 });
                }}
                className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-base text-slate-800 sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100"
              >
                <option value="all">All Methods</option>
                <option value="cash">Cash</option>
                <option value="credit">Credit (Unpaid)</option>
              </select>
            </div>

            <div className="lg:col-span-2">
              <input
                type="date"
                aria-label="From date"
                value={fromInput}
                onChange={(e) => setFromInput(e.target.value)}
                className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-base text-slate-800 sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100"
              />
            </div>

            <div className="lg:col-span-2">
              <input
                type="date"
                aria-label="To date"
                value={toInput}
                onChange={(e) => setToInput(e.target.value)}
                className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-base text-slate-800 sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center gap-1.5 lg:col-span-2">
              <Button
                type="submit"
                size="md"
                fullWidth
                isLoading={isNavigating}
              >
                Apply
              </Button>
              {hasActiveFilters ? (
                <Button
                  type="button"
                  size="md"
                  variant="ghost"
                  onClick={resetAllFilters}
                  disabled={isNavigating}
                >
                  Reset
                </Button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-400">
                Quick range:
              </span>
              <button
                type="button"
                onClick={() => applyQuickPreset(todayYmd, todayYmd)}
                className="cursor-pointer rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => applyQuickPreset(monthStartYmd, todayYmd)}
                className="cursor-pointer rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                This Month
              </button>
              <button
                type="button"
                onClick={() => applyQuickPreset("", "")}
                className="cursor-pointer rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                All Dates
              </button>
            </div>

            <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              {totalCount === 0
                ? "0 records"
                : `Showing ${startRow}–${endRow} of ${totalCount}`}
            </span>
          </div>
        </form>
      </Card>

      {/* Transaction Listing */}
      {transactions.length === 0 ? (
        <EmptyState
          icon={<TransactionsIcon className="h-4 w-4" />}
          title={
            hasActiveFilters
              ? "No sales match your search or date range"
              : "No sales recorded yet"
          }
          description={
            hasActiveFilters
              ? "Clear or adjust your date range, payment method, or search query."
              : "Completed sales transactions will appear here with historical pricing, COGS, and gross profit."
          }
          action={
            !hasActiveFilters && onSwitchToRecordSale ? (
              <Button type="button" onClick={onSwitchToRecordSale}>
                Record First Sale
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          {/* Mobile Transaction Cards (< md) */}
          <div className="space-y-2.5 md:hidden">
            {transactions.map((tx) => {
              const methodMeta = getPaymentMethodMeta(tx.payment_method);
              const remaining = calculateRemainingBalance(
                tx.total_revenue,
                tx.amount_paid
              );
              const payStatus = getUtangPaymentStatus({
                totalRevenue: tx.total_revenue,
                amountPaid: tx.amount_paid,
                dueDate: tx.due_date,
                todayYmd,
              });
              const payStatusMeta = getUtangStatusMeta(payStatus);
              const fulfillmentMeta = getFulfillmentStatusMeta(
                tx.fulfillment_status
              );

              return (
                <Card key={tx.id} className="space-y-2.5 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                        {tx.transaction_code}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatBusinessDateTime(tx.transaction_date, timezone)}
                        {tx.customer_name_snapshot
                          ? ` · ${tx.customer_name_snapshot}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-end gap-1">
                      <Badge variant={payStatusMeta.variant} dot>
                        {payStatusMeta.label}
                      </Badge>
                      {tx.fulfillment_type !== "walk_in" ? (
                        <Badge variant={fulfillmentMeta.variant}>
                          {fulfillmentMeta.label}
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  <p className="line-clamp-2 text-xs text-slate-700 dark:text-slate-300">
                    {tx.items_summary}
                  </p>

                  <div className="bento-inset flex items-center justify-between px-3 py-2 text-xs tabular-nums">
                    <div>
                      <span className="block text-[10px] text-slate-500 uppercase">
                        Total · {methodMeta.label}
                      </span>
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        {formatCurrency(tx.total_revenue, currencyCode)}
                      </span>
                    </div>
                    <div className="text-right">
                      {remaining > 0 ? (
                        <>
                          <span className="block text-[10px] text-rose-500 uppercase">
                            Balance Due
                          </span>
                          <span className="font-mono font-bold text-rose-700 dark:text-rose-400">
                            {formatCurrency(remaining, currencyCode)}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="block text-[10px] text-slate-500 uppercase">
                            Gross Profit
                          </span>
                          <span
                            className={[
                              "font-mono font-bold",
                              tx.gross_profit >= 0
                                ? "text-emerald-700 dark:text-emerald-400"
                                : "text-rose-700 dark:text-rose-400",
                            ].join(" ")}
                          >
                            {formatCurrency(tx.gross_profit, currencyCode)} (
                            {tx.gross_profit_margin.toFixed(1)}%)
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex justify-end gap-1.5">
                    {remaining > 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => setPaymentTx(tx)}
                      >
                        Collect Payment
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setSelectedTx(tx)}
                    >
                      <EyeIcon className="h-3.5 w-3.5" />
                      Details
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Desktop Fintech Table (md+) */}
          <Card className="hidden overflow-hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-semibold tracking-[0.05em] text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Reference</th>
                    <th className="px-3 py-2.5">Customer &amp; Date</th>
                    <th className="px-3 py-2.5">Products Sold</th>
                    <th className="px-3 py-2.5">Payment / Fulfillment</th>
                    <th className="px-3 py-2.5 text-right">Total / Bal</th>
                    <th className="px-3 py-2.5 text-right">Gross Profit</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {transactions.map((tx) => {
                    const methodMeta = getPaymentMethodMeta(tx.payment_method);
                    const remaining = calculateRemainingBalance(
                      tx.total_revenue,
                      tx.amount_paid
                    );
                    const payStatus = getUtangPaymentStatus({
                      totalRevenue: tx.total_revenue,
                      amountPaid: tx.amount_paid,
                      dueDate: tx.due_date,
                      todayYmd,
                    });
                    const payStatusMeta = getUtangStatusMeta(payStatus);
                    const fulfillmentMeta = getFulfillmentStatusMeta(
                      tx.fulfillment_status
                    );

                    return (
                      <tr
                        key={tx.id}
                        className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/35"
                      >
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                          {tx.transaction_code}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">
                            {tx.customer_name_snapshot ?? "Walk-in"}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                            {formatBusinessDateTime(
                              tx.transaction_date,
                              timezone
                            )}
                          </div>
                        </td>
                        <td className="max-w-xs px-3 py-2.5">
                          <p className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
                            {tx.items_summary}
                          </p>
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            {tx.total_quantity} unit(s) · {tx.item_count} SKU(s)
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            <Badge variant={payStatusMeta.variant} dot>
                              {payStatusMeta.label}
                            </Badge>
                            <Badge variant={methodMeta.variant}>
                              {methodMeta.label}
                            </Badge>
                            {tx.fulfillment_type !== "walk_in" ? (
                              <Badge variant={fulfillmentMeta.variant}>
                                {fulfillmentMeta.label}
                              </Badge>
                            ) : null}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                          <div className="font-bold">
                            {formatCurrency(tx.total_revenue, currencyCode)}
                          </div>
                          {remaining > 0 ? (
                            <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                              Bal {formatCurrency(remaining, currencyCode)}
                            </div>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                          <span
                            className={[
                              "font-bold",
                              tx.gross_profit >= 0
                                ? "text-emerald-700 dark:text-emerald-400"
                                : "text-rose-700 dark:text-rose-400",
                            ].join(" ")}
                          >
                            {formatCurrency(tx.gross_profit, currencyCode)}
                          </span>
                          <span className="ml-1 text-[11px] text-slate-400">
                            ({tx.gross_profit_margin.toFixed(1)}%)
                            {!tx.has_complete_cost ? " Est." : ""}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            {remaining > 0 ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => setPaymentTx(tx)}
                              >
                                Pay
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setSelectedTx(tx)}
                            >
                              <EyeIcon className="h-3.5 w-3.5" />
                              View
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Pagination Bar */}
          {totalPages > 1 ? (
            <Card className="flex items-center justify-between px-3.5 py-2.5 text-xs">
              <span className="font-mono text-slate-500 tabular-nums dark:text-slate-400">
                Page {currentPage} of {totalPages}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={currentPage <= 1 || isNavigating}
                  onClick={() => pushHistoryUrl({ page: currentPage - 1 })}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={currentPage >= totalPages || isNavigating}
                  onClick={() => pushHistoryUrl({ page: currentPage + 1 })}
                >
                  Next
                </Button>
              </div>
            </Card>
          ) : null}
        </>
      )}

      <SaleDetailModal
        transaction={selectedTx}
        onClose={() => setSelectedTx(null)}
        currencyCode={currencyCode}
        timezone={timezone}
        todayYmd={todayYmd}
        onRecordPayment={(tx) => setPaymentTx(tx)}
      />

      <RecordUtangPaymentModal
        transaction={paymentTx}
        onClose={() => setPaymentTx(null)}
        currencyCode={currencyCode}
      />
    </div>
  );
}
