"use client";

import { useState } from "react";
import { NewSaleBuilder } from "@/components/sales/new-sale-builder";
import {
  SalesHistoryPanel,
  type SalesHistoryFilters,
} from "@/components/sales/sales-history-panel";
import { StatCard } from "@/components/ui/card";
import { formatCurrency } from "@/lib/format";
import type {
  SalesDashboardSummary,
  SaleTransactionWithItems,
} from "@/lib/sales/calculations";
import type { Customer, Product, ProductCategory } from "@/types/database";

export interface SalesWorkspaceClientProps {
  initialTab: "record" | "history";
  products: Product[];
  categories: ProductCategory[];
  customers: Customer[];
  salesSummary: SalesDashboardSummary;
  historyTransactions: SaleTransactionWithItems[];
  historyTotalCount: number;
  historyPageSize: number;
  historyFilters: SalesHistoryFilters;
  todayYmd: string;
  monthStartYmd: string;
  currencyCode: string;
  timezone: string;
}

export function SalesWorkspaceClient({
  initialTab,
  products,
  categories,
  customers,
  salesSummary,
  historyTransactions,
  historyTotalCount,
  historyPageSize,
  historyFilters,
  todayYmd,
  monthStartYmd,
  currencyCode,
  timezone,
}: SalesWorkspaceClientProps) {
  const [activeTab, setActiveTab] = useState<"record" | "history">(initialTab);

  return (
    <div className="space-y-3.5">
      {/* Compact Command Header & Mode Switcher */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.05em] text-slate-500 uppercase dark:text-slate-400">
            Sales, Credit &amp; Fulfillment
          </p>
          <h1 className="mt-0.5 text-lg font-bold tracking-tight sm:text-xl">
            Sales
          </h1>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200/90 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveTab("record")}
            className={[
              "min-h-8 cursor-pointer rounded-md px-3.5 py-1 text-xs font-semibold transition-colors",
              activeTab === "record"
                ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white",
            ].join(" ")}
          >
            Record Sale
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={[
              "min-h-8 cursor-pointer rounded-md px-3.5 py-1 text-xs font-semibold transition-colors",
              activeTab === "history"
                ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white",
            ].join(" ")}
          >
            Sales History ({historyTotalCount})
          </button>
        </div>
      </div>

      {/* 4-Tile Sales KPI Bento Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Today's Revenue"
          value={formatCurrency(salesSummary.todayRevenue, currencyCode)}
          metricKind="actual"
          footerSlot={
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span>{salesSummary.todayTxCount} sale(s) today</span>
            </div>
          }
        />
        <StatCard
          label="Today's Gross Profit"
          value={formatCurrency(salesSummary.todayGrossProfit, currencyCode)}
          metricKind={salesSummary.todayAllCosted ? undefined : "estimated"}
          accentTone={salesSummary.todayGrossProfit >= 0 ? "emerald" : "rose"}
          footerSlot={
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span>Margin {salesSummary.todayMarginPct.toFixed(1)}%</span>
              <span>
                COGS {formatCurrency(salesSummary.todayCogs, currencyCode)}
              </span>
            </div>
          }
        />
        <StatCard
          label="Monthly Revenue"
          value={formatCurrency(salesSummary.monthRevenue, currencyCode)}
          metricKind="actual"
          footerSlot={
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span>{salesSummary.monthTxCount} sale(s) this month</span>
            </div>
          }
        />
        <StatCard
          label="Monthly Gross Profit"
          value={formatCurrency(salesSummary.monthGrossProfit, currencyCode)}
          metricKind={salesSummary.monthAllCosted ? undefined : "estimated"}
          accentTone={salesSummary.monthGrossProfit >= 0 ? "emerald" : "rose"}
          footerSlot={
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span>Margin {salesSummary.monthMarginPct.toFixed(1)}%</span>
              <span>
                COGS {formatCurrency(salesSummary.monthCogs, currencyCode)}
              </span>
            </div>
          }
        />
      </section>

      {activeTab === "record" ? (
        <NewSaleBuilder
          products={products}
          categories={categories}
          customers={customers}
          currencyCode={currencyCode}
        />
      ) : (
        <SalesHistoryPanel
          key={`${historyFilters.q}-${historyFilters.method}-${historyFilters.from}-${historyFilters.to}-${historyFilters.page}`}
          transactions={historyTransactions}
          totalCount={historyTotalCount}
          pageSize={historyPageSize}
          filters={historyFilters}
          todayYmd={todayYmd}
          monthStartYmd={monthStartYmd}
          currencyCode={currencyCode}
          timezone={timezone}
          onSwitchToRecordSale={() => setActiveTab("record")}
        />
      )}
    </div>
  );
}
