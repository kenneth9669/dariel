"use client";

import { useMemo, useState } from "react";
import { CustomerFormModal } from "@/components/customers/customer-form-modal";
import { RecordUtangPaymentModal } from "@/components/customers/record-payment-modal";
import { SaleDetailModal } from "@/components/sales/sale-detail-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, StatCard } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  EditIcon,
  EyeIcon,
  PeopleIcon,
  PlusIcon,
  SearchIcon,
} from "@/components/ui/icons";
import {
  calculateRemainingBalance,
  getUtangPaymentStatus,
  getUtangStatusMeta,
} from "@/lib/finance/calculations";
import { formatBusinessDateTime, formatCurrency } from "@/lib/format";
import {
  getPaymentMethodMeta,
  roundMoney,
  type SaleTransactionWithItems,
} from "@/lib/sales/calculations";
import type { Customer, CustomerPayment } from "@/types/database";

export interface CustomersWorkspaceClientProps {
  customers: Customer[];
  transactions: SaleTransactionWithItems[];
  payments: CustomerPayment[];
  todayYmd: string;
  currencyCode: string;
  timezone: string;
}

type FilterMode = "all" | "with_utang" | "overdue";

export function CustomersWorkspaceClient({
  customers,
  transactions,
  payments,
  todayYmd,
  currencyCode,
  timezone,
}: CustomersWorkspaceClientProps) {
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    () => customers[0]?.id ?? null
  );

  const [customerModalOpen, setCustomerModalOpen] = useState<boolean>(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [paymentTx, setPaymentTx] = useState<SaleTransactionWithItems | null>(
    null
  );
  const [detailTx, setDetailTx] = useState<SaleTransactionWithItems | null>(
    null
  );
  const [detailTab, setDetailTab] = useState<"transactions" | "payments">(
    "transactions"
  );

  const customerSummaries = useMemo(() => {
    const txByCustomer = new Map<string, SaleTransactionWithItems[]>();
    const paymentsByCustomer = new Map<string, CustomerPayment[]>();

    for (const tx of transactions) {
      if (!tx.customer_id) {
        continue;
      }
      const list = txByCustomer.get(tx.customer_id) ?? [];
      list.push(tx);
      txByCustomer.set(tx.customer_id, list);
    }

    for (const p of payments) {
      const list = paymentsByCustomer.get(p.customer_id) ?? [];
      list.push(p);
      paymentsByCustomer.set(p.customer_id, list);
    }

    let globalOutstanding = 0;
    let globalOverdue = 0;
    let openUtangCustomers = 0;

    const rows: Array<{
      customer: Customer;
      transactions: SaleTransactionWithItems[];
      payments: CustomerPayment[];
      totalPurchases: number;
      totalPaid: number;
      outstandingBalance: number;
      overdueBalance: number;
      openCount: number;
    }> = [];

    for (const customer of customers) {
      const custTxs = txByCustomer.get(customer.id) ?? [];
      const custPayments = paymentsByCustomer.get(customer.id) ?? [];

      let totalPurchases = 0;
      let totalPaid = 0;
      let outstandingBalance = 0;
      let overdueBalance = 0;
      let openCount = 0;

      for (const tx of custTxs) {
        totalPurchases = roundMoney(totalPurchases + tx.total_revenue);
        totalPaid = roundMoney(totalPaid + tx.amount_paid);
        const rem = calculateRemainingBalance(tx.total_revenue, tx.amount_paid);
        if (rem > 0) {
          outstandingBalance = roundMoney(outstandingBalance + rem);
          openCount += 1;
          const st = getUtangPaymentStatus({
            totalRevenue: tx.total_revenue,
            amountPaid: tx.amount_paid,
            dueDate: tx.due_date,
            todayYmd,
          });
          if (st === "overdue") {
            overdueBalance = roundMoney(overdueBalance + rem);
          }
        }
      }

      if (outstandingBalance > 0) {
        openUtangCustomers += 1;
        globalOutstanding = roundMoney(globalOutstanding + outstandingBalance);
      }
      if (overdueBalance > 0) {
        globalOverdue = roundMoney(globalOverdue + overdueBalance);
      }

      rows.push({
        customer,
        transactions: custTxs,
        payments: custPayments,
        totalPurchases,
        totalPaid,
        outstandingBalance,
        overdueBalance,
        openCount,
      });
    }

    return {
      rows,
      globalOutstanding,
      globalOverdue,
      openUtangCustomers,
      activeCustomersCount: customers.filter((c) => c.is_active).length,
    };
  }, [customers, transactions, payments, todayYmd]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return customerSummaries.rows.filter((row) => {
      if (filterMode === "with_utang" && row.outstandingBalance <= 0) {
        return false;
      }
      if (filterMode === "overdue" && row.overdueBalance <= 0) {
        return false;
      }
      if (!q) {
        return true;
      }

      const haystack = [
        row.customer.name,
        row.customer.contact_number,
        row.customer.address,
        row.customer.notes,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [customerSummaries.rows, filterMode, searchQuery]);

  const activeDetail = useMemo(() => {
    if (selectedCustomerId) {
      const match = customerSummaries.rows.find(
        (r) => r.customer.id === selectedCustomerId
      );
      if (match) {
        return match;
      }
    }
    return filteredRows[0] ?? null;
  }, [selectedCustomerId, customerSummaries.rows, filteredRows]);

  const txCodeById = useMemo(() => {
    const map = new Map<string, string>();
    for (const tx of transactions) {
      map.set(tx.id, tx.transaction_code);
    }
    return map;
  }, [transactions]);

  return (
    <div className="space-y-3.5">
      {/* Compact Command Header */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.05em] text-slate-500 uppercase dark:text-slate-400">
            Directory &amp; Utang Receivables
          </p>
          <h1 className="mt-0.5 text-lg font-bold tracking-tight sm:text-xl">
            Customers &amp; Utang
          </h1>
        </div>

        <Button
          type="button"
          onClick={() => {
            setEditingCustomer(null);
            setCustomerModalOpen(true);
          }}
        >
          <PlusIcon className="h-3.5 w-3.5" />
          <span>Add Customer</span>
        </Button>
      </div>

      {/* 4-Tile Bento KPI Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Active Customers"
          value={String(customerSummaries.activeCustomersCount)}
          helperText={`${customers.length} total records`}
        />
        <StatCard
          label="Total Outstanding Utang"
          value={formatCurrency(
            customerSummaries.globalOutstanding,
            currencyCode
          )}
          metricKind="actual"
          accentTone={
            customerSummaries.globalOutstanding > 0 ? "amber" : "emerald"
          }
          helperText={`${customerSummaries.openUtangCustomers} customer(s) with balance`}
        />
        <StatCard
          label="Overdue Balances"
          value={formatCurrency(customerSummaries.globalOverdue, currencyCode)}
          metricKind="actual"
          accentTone={
            customerSummaries.globalOverdue > 0 ? "rose" : "emerald"
          }
          helperText="Past agreed due date"
        />
        <StatCard
          label="Recorded Payments"
          value={String(payments.length)}
          metricKind="actual"
          helperText="Traceable payment entries"
        />
      </section>

      {/* Search & Filter Toolbar */}
      <Card className="p-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search customer name, contact number, address..."
              aria-label="Search customers"
              className="block min-h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 py-2 pr-3 pl-9 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-emerald-400"
            />
          </div>

          <div className="inline-flex rounded-lg border border-slate-200/80 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950/70">
            {(
              [
                { value: "all", label: "All" },
                { value: "with_utang", label: "With Utang" },
                { value: "overdue", label: "Overdue" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => setFilterMode(tab.value)}
                className={[
                  "min-h-8 cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                  filterMode === tab.value
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-emerald-400"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400",
                ].join(" ")}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {customers.length === 0 ? (
        <EmptyState
          icon={<PeopleIcon className="h-4 w-4" />}
          title="No customers added yet"
          description="Add customer profiles to record credit (utang) sales, partial payments, and delivery details."
          action={
            <Button
              type="button"
              onClick={() => {
                setEditingCustomer(null);
                setCustomerModalOpen(true);
              }}
            >
              <PlusIcon className="h-3.5 w-3.5" />
              Add First Customer
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-start">
          {/* Left Column (5 cols): Searchable Customer Directory */}
          <Card className="lg:col-span-5">
            <CardHeader>
              <h2 className="text-sm font-bold tracking-tight">
                Customers ({filteredRows.length})
              </h2>
            </CardHeader>
            <CardContent className="p-0 sm:p-0">
              {filteredRows.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-slate-500">
                  No customers match your filter.
                </p>
              ) : (
                <ul className="max-h-140 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
                  {filteredRows.map((row) => {
                    const isSelected =
                      activeDetail?.customer.id === row.customer.id;
                    return (
                      <li key={row.customer.id}>
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedCustomerId(row.customer.id)
                          }
                          className={[
                            "flex w-full cursor-pointer items-center justify-between gap-2.5 px-3.5 py-2.5 text-left transition-colors",
                            isSelected
                              ? "bg-slate-900/5 dark:bg-emerald-500/10"
                              : "hover:bg-slate-50 dark:hover:bg-slate-800/35",
                          ].join(" ")}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[13px] font-bold text-slate-900 dark:text-slate-100">
                                {row.customer.name}
                              </span>
                              {!row.customer.is_active ? (
                                <Badge variant="neutral">Archived</Badge>
                              ) : null}
                              {row.overdueBalance > 0 ? (
                                <Badge variant="danger" dot>
                                  Overdue
                                </Badge>
                              ) : null}
                            </div>
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {[
                                row.customer.contact_number,
                                `${row.transactions.length} tx`,
                                `Total ${formatCurrency(row.totalPurchases, currencyCode)}`,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          </div>

                          <div className="shrink-0 text-right tabular-nums">
                            <p
                              className={[
                                "font-mono text-xs font-bold",
                                row.outstandingBalance > 0
                                  ? "text-rose-700 dark:text-rose-400"
                                  : "text-emerald-700 dark:text-emerald-400",
                              ].join(" ")}
                            >
                              {formatCurrency(
                                row.outstandingBalance,
                                currencyCode
                              )}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {row.outstandingBalance > 0
                                ? `${row.openCount} open`
                                : "Settled"}
                            </p>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* Right Column (7 cols): Selected Customer Ledger & Payment History */}
          <div className="space-y-3 lg:col-span-7">
            {activeDetail ? (
              <Card>
                <CardHeader>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-base font-bold tracking-tight">
                        {activeDetail.customer.name}
                      </h2>
                      {activeDetail.outstandingBalance > 0 ? (
                        <Badge
                          variant={
                            activeDetail.overdueBalance > 0
                              ? "danger"
                              : "warning"
                          }
                          dot
                        >
                          {activeDetail.overdueBalance > 0
                            ? "Has Overdue"
                            : "Open Utang"}
                        </Badge>
                      ) : (
                        <Badge variant="success" dot>
                          Settled
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {[
                        activeDetail.customer.contact_number ?? "No phone",
                        activeDetail.customer.address ?? "No address",
                      ].join(" · ")}
                    </p>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditingCustomer(activeDetail.customer);
                      setCustomerModalOpen(true);
                    }}
                  >
                    <EditIcon className="h-3.5 w-3.5" />
                    Edit
                  </Button>
                </CardHeader>

                <CardContent className="space-y-3.5">
                  <div className="bento-inset grid grid-cols-3 divide-x divide-slate-200/70 py-2.5 text-center text-xs dark:divide-slate-800">
                    <div>
                      <span className="block text-[10px] font-medium text-slate-500 uppercase">
                        Total Purchases
                      </span>
                      <span className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                        {formatCurrency(
                          activeDetail.totalPurchases,
                          currencyCode
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-medium text-slate-500 uppercase">
                        Amount Paid
                      </span>
                      <span className="font-mono text-sm font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                        {formatCurrency(activeDetail.totalPaid, currencyCode)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-medium text-slate-500 uppercase">
                        Outstanding
                      </span>
                      <span
                        className={[
                          "font-mono text-sm font-bold tabular-nums",
                          activeDetail.outstandingBalance > 0
                            ? "text-rose-700 dark:text-rose-400"
                            : "text-slate-700 dark:text-slate-300",
                        ].join(" ")}
                      >
                        {formatCurrency(
                          activeDetail.outstandingBalance,
                          currencyCode
                        )}
                      </span>
                    </div>
                  </div>

                  {/* History Sub-tabs */}
                  <div className="inline-flex rounded-lg border border-slate-200/80 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950/70">
                    <button
                      type="button"
                      onClick={() => setDetailTab("transactions")}
                      className={[
                        "min-h-8 cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                        detailTab === "transactions"
                          ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-emerald-400"
                          : "text-slate-600 dark:text-slate-400",
                      ].join(" ")}
                    >
                      Transactions ({activeDetail.transactions.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailTab("payments")}
                      className={[
                        "min-h-8 cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                        detailTab === "payments"
                          ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-emerald-400"
                          : "text-slate-600 dark:text-slate-400",
                      ].join(" ")}
                    >
                      Payment History ({activeDetail.payments.length})
                    </button>
                  </div>

                  {detailTab === "transactions" ? (
                    activeDetail.transactions.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">
                        No transactions recorded for this customer yet.
                      </p>
                    ) : (
                      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200/80 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/40">
                        {activeDetail.transactions.map((tx) => {
                          const rem = calculateRemainingBalance(
                            tx.total_revenue,
                            tx.amount_paid
                          );
                          const st = getUtangPaymentStatus({
                            totalRevenue: tx.total_revenue,
                            amountPaid: tx.amount_paid,
                            dueDate: tx.due_date,
                            todayYmd,
                          });
                          const stMeta = getUtangStatusMeta(st);

                          return (
                            <li key={tx.id} className="space-y-2 p-3 text-xs">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono font-bold">
                                      {tx.transaction_code}
                                    </span>
                                    <Badge variant={stMeta.variant} dot>
                                      {stMeta.label}
                                    </Badge>
                                  </div>
                                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                    {formatBusinessDateTime(
                                      tx.transaction_date,
                                      timezone
                                    )}
                                    {tx.due_date
                                      ? ` · Due ${tx.due_date}`
                                      : ""}
                                  </p>
                                </div>

                                <div className="flex items-center gap-1.5">
                                  {rem > 0 ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="primary"
                                      onClick={() => setPaymentTx(tx)}
                                    >
                                      Collect
                                    </Button>
                                  ) : null}
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setDetailTx(tx)}
                                  >
                                    <EyeIcon className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </div>

                              <p className="truncate text-[11px] text-slate-600 dark:text-slate-300">
                                {tx.items_summary}
                              </p>

                              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
                                <span className="text-slate-500">
                                  Orig{" "}
                                  <strong className="text-slate-800 dark:text-slate-200">
                                    {formatCurrency(
                                      tx.total_revenue,
                                      currencyCode
                                    )}
                                  </strong>{" "}
                                  · Paid{" "}
                                  <strong className="text-emerald-700 dark:text-emerald-400">
                                    {formatCurrency(
                                      tx.amount_paid,
                                      currencyCode
                                    )}
                                  </strong>
                                </span>
                                <span
                                  className={
                                    rem > 0
                                      ? "font-bold text-rose-700 dark:text-rose-400"
                                      : "text-emerald-700 dark:text-emerald-400"
                                  }
                                >
                                  Bal {formatCurrency(rem, currencyCode)}
                                </span>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )
                  ) : activeDetail.payments.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-500">
                      No payments recorded for this customer yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200/80 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/40">
                      {activeDetail.payments.map((p) => {
                        const methodMeta = getPaymentMethodMeta(
                          p.payment_method
                        );
                        const txCode = txCodeById.get(p.transaction_id);

                        return (
                          <li
                            key={p.id}
                            className="flex items-center justify-between gap-3 p-3 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-bold">
                                  {p.payment_code}
                                </span>
                                <Badge variant={methodMeta.variant}>
                                  {methodMeta.label}
                                </Badge>
                                <Badge variant="neutral">
                                  {p.payment_kind === "initial_payment"
                                    ? "Initial"
                                    : "Collection"}
                                </Badge>
                              </div>
                              <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                                {[
                                  txCode ? `For ${txCode}` : null,
                                  formatBusinessDateTime(p.paid_at, timezone),
                                  p.notes,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            </div>

                            <span className="shrink-0 font-mono text-sm font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                              +{formatCurrency(p.amount, currencyCode)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </CardContent>
              </Card>
            ) : null}
          </div>
        </div>
      )}

      <CustomerFormModal
        open={customerModalOpen}
        onClose={() => setCustomerModalOpen(false)}
        customer={editingCustomer}
      />

      <RecordUtangPaymentModal
        transaction={paymentTx}
        onClose={() => setPaymentTx(null)}
        currencyCode={currencyCode}
      />

      <SaleDetailModal
        transaction={detailTx}
        onClose={() => setDetailTx(null)}
        currencyCode={currencyCode}
        timezone={timezone}
        todayYmd={todayYmd}
        onRecordPayment={(tx) => setPaymentTx(tx)}
      />
    </div>
  );
}
