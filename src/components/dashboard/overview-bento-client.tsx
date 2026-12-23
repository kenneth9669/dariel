"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { StockMovementWithProduct } from "@/components/inventory/inventory-workspace-client";
import { StockAdjustmentModal } from "@/components/inventory/stock-adjustment-modal";
import { CategoryManagerModal } from "@/components/products/category-manager-modal";
import { ProductFormModal } from "@/components/products/product-form-modal";
import { SaleDetailModal } from "@/components/sales/sale-detail-modal";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, StatCard } from "@/components/ui/card";
import {
  EyeIcon,
  FulfillmentIcon,
  InventoryIcon,
  PlusIcon,
  ProductsIcon,
  PurchasesIcon,
  SlidersIcon,
  TagIcon,
  TransactionsIcon,
} from "@/components/ui/icons";
import {
  calculateRemainingBalance,
  getFulfillmentStatusMeta,
  getUtangPaymentStatus,
  getUtangStatusMeta,
  type BusinessPerformanceSummary,
} from "@/lib/finance/calculations";
import { formatBusinessDateTime, formatCurrency } from "@/lib/format";
import {
  formatProductSubtitle,
  getMovementTypeMeta,
  getProductStockHealth,
  getStockHealthBadge,
} from "@/lib/inventory/status";
import {
  getPaymentMethodMeta,
  type SaleTransactionWithItems,
} from "@/lib/sales/calculations";
import type {
  InventoryReconciliationRow,
  Product,
  ProductCategory,
} from "@/types/database";

export interface OverviewBentoClientProps {
  adminName: string;
  todayLabel: string;
  todayYmd: string;
  timezone: string;
  currencyCode: string;
  defaultLowStockThreshold: number;
  catalogMigrationPending: boolean;
  financeMigrationPending: boolean;
  products: Product[];
  categories: ProductCategory[];
  recentMovements: StockMovementWithProduct[];
  driftedRows: InventoryReconciliationRow[];
  performance: BusinessPerformanceSummary;
  recentTransactions: SaleTransactionWithItems[];
}

export function OverviewBentoClient({
  adminName,
  todayLabel,
  todayYmd,
  timezone,
  currencyCode,
  defaultLowStockThreshold,
  catalogMigrationPending,
  financeMigrationPending,
  products,
  categories,
  recentMovements,
  driftedRows,
  performance,
  recentTransactions,
}: OverviewBentoClientProps) {
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [adjustModalOpen, setAdjustModalOpen] = useState(false);
  const [adjustProductId, setAdjustProductId] = useState<string | null>(null);
  const [selectedTransaction, setSelectedTransaction] =
    useState<SaleTransactionWithItems | null>(null);

  const inventoryMetrics = useMemo(() => {
    let activeCount = 0;
    let onHandUnits = 0;
    let reservedUnits = 0;
    let availableUnits = 0;
    let lowCount = 0;
    let outCount = 0;

    for (const prod of products) {
      if (!prod.is_active) {
        continue;
      }
      activeCount += 1;
      onHandUnits += prod.on_hand_qty;
      reservedUnits += prod.reserved_qty;
      availableUnits += prod.available_qty;

      const health = getProductStockHealth(prod);
      if (health === "out_of_stock") {
        outCount += 1;
      } else if (health === "low_stock") {
        lowCount += 1;
      }
    }

    return {
      activeCount,
      onHandUnits,
      reservedUnits,
      availableUnits,
      lowCount,
      outCount,
      alertCount: lowCount + outCount,
    };
  }, [products]);

  const watchlistProducts = useMemo(() => {
    return products
      .filter((p) => {
        if (!p.is_active) {
          return false;
        }
        const h = getProductStockHealth(p);
        return h === "out_of_stock" || h === "low_stock";
      })
      .sort((a, b) => a.available_qty - b.available_qty)
      .slice(0, 5);
  }, [products]);

  function openAdjustForProduct(productId: string | null) {
    setAdjustProductId(productId);
    setAdjustModalOpen(true);
  }

  // Costed profit display guardrails (never treat missing product costs as zero)
  const todayProfitUnavailable =
    !financeMigrationPending &&
    performance.todayTxCount > 0 &&
    !performance.todayAnyCosted;
  const todayProfitEstimated =
    !financeMigrationPending &&
    performance.todayTxCount > 0 &&
    !performance.todayAllCosted;

  const monthProfitUnavailable =
    !financeMigrationPending &&
    performance.monthTxCount > 0 &&
    !performance.monthAnyCosted;
  const monthProfitEstimated =
    !financeMigrationPending &&
    performance.monthTxCount > 0 &&
    !performance.monthAllCosted;

  return (
    <div className="space-y-3.5">
      {/* Compact Command Header with Immediate Primary Actions */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold tracking-[0.04em] text-slate-500 uppercase dark:text-slate-400">
              {todayLabel} ·{" "}
              {timezone === "Asia/Manila" ? "Carcanmadcarlan" : timezone}
            </span>
            {!catalogMigrationPending ? (
              <Badge
                variant={driftedRows.length === 0 ? "success" : "danger"}
                dot
              >
                {driftedRows.length === 0
                  ? "Ledger Reconciled"
                  : `${driftedRows.length} Drift`}
              </Badge>
            ) : null}
          </div>
          <h1 className="mt-0.5 text-lg font-bold tracking-tight sm:text-xl">
            Overview · {adminName}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="md"
            disabled={catalogMigrationPending}
            onClick={() => setCategoryModalOpen(true)}
          >
            <TagIcon className="h-3.5 w-3.5" />
            <span>Categories</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="md"
            disabled={catalogMigrationPending}
            onClick={() => openAdjustForProduct(null)}
          >
            <SlidersIcon className="h-3.5 w-3.5" />
            <span>Adjust Stock</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="md"
            disabled={catalogMigrationPending}
            onClick={() => setProductModalOpen(true)}
          >
            <PlusIcon className="h-3.5 w-3.5" />
            <span>Add Product</span>
          </Button>
          <Link
            href="/sales"
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-900 bg-slate-900 px-3.5 py-2 text-[13px] font-semibold tracking-tight text-white shadow-2xs hover:bg-slate-800 dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
          >
            <TransactionsIcon className="h-3.5 w-3.5" />
            <span>Record Sale</span>
          </Link>
        </div>
      </div>

      {catalogMigrationPending ? (
        <Alert variant="warning" title="Milestone 2 Migration Pending">
          Run{" "}
          <code className="font-mono text-xs">
            supabase/migrations/0002_catalog_and_inventory_ledger.sql
          </code>{" "}
          in your Supabase SQL Editor.
        </Alert>
      ) : financeMigrationPending ? (
        <Alert variant="warning" title="Milestone 4 Migration Pending">
          Run{" "}
          <code className="font-mono text-xs">
            supabase/migrations/0004_financial_management.sql
          </code>{" "}
          in your Supabase SQL Editor to activate Customers, Utang, Fulfillment,
          Purchases, and Business Performance metrics.
        </Alert>
      ) : null}

      {/* Row 1: Revenue & Gross Profit Bento Strip */}
      <section
        aria-label="Sales revenue and gross profit"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <StatCard
          label="Today's Revenue"
          value={
            financeMigrationPending
              ? "—"
              : formatCurrency(performance.todayRevenue, currencyCode)
          }
          metricKind="actual"
          helperText={
            financeMigrationPending
              ? "Pending migration"
              : `${performance.todayTxCount} sale(s) today`
          }
        />

        <StatCard
          label="Today's Gross Profit"
          value={
            financeMigrationPending
              ? "—"
              : todayProfitUnavailable
                ? "Cost Unavailable"
                : formatCurrency(performance.todayGrossProfit, currencyCode)
          }
          metricKind={todayProfitEstimated ? "estimated" : undefined}
          accentTone={
            financeMigrationPending || todayProfitUnavailable
              ? "default"
              : performance.todayGrossProfit >= 0
                ? "emerald"
                : "rose"
          }
          helperText={
            financeMigrationPending
              ? "Pending migration"
              : todayProfitUnavailable
                ? "Set product costs to calculate"
                : `Margin ${performance.todayMarginPct.toFixed(1)}%`
          }
        />

        <StatCard
          label="Monthly Revenue"
          value={
            financeMigrationPending
              ? "—"
              : formatCurrency(performance.monthRevenue, currencyCode)
          }
          metricKind="actual"
          helperText={
            financeMigrationPending
              ? "Current month"
              : `${performance.monthTxCount} sale(s) this month`
          }
        />

        <StatCard
          label="Monthly Gross Profit"
          value={
            financeMigrationPending
              ? "—"
              : monthProfitUnavailable
                ? "Cost Unavailable"
                : formatCurrency(performance.monthGrossProfit, currencyCode)
          }
          metricKind={monthProfitEstimated ? "estimated" : undefined}
          accentTone={
            financeMigrationPending || monthProfitUnavailable
              ? "default"
              : performance.monthGrossProfit >= 0
                ? "emerald"
                : "rose"
          }
          helperText={
            financeMigrationPending
              ? "Current month"
              : monthProfitUnavailable
                ? "Set product costs to calculate"
                : `Margin ${performance.monthMarginPct.toFixed(1)}%`
          }
        />
      </section>

      {/* Row 2: Utang, Collections, Purchase Costs & Costed Inventory Valuation */}
      <section
        aria-label="Business performance metrics"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <StatCard
          label="Outstanding Utang"
          value={
            financeMigrationPending
              ? "—"
              : formatCurrency(performance.totalOutstandingUtang, currencyCode)
          }
          metricKind="actual"
          accentTone={
            !financeMigrationPending && performance.totalOutstandingUtang > 0
              ? "amber"
              : "emerald"
          }
          footerSlot={
            <div className="flex items-center justify-between text-[11px] tabular-nums">
              <span className="text-slate-500 dark:text-slate-400">
                {performance.openUtangCount} open
              </span>
              <span
                className={
                  performance.overdueUtangBalance > 0
                    ? "font-semibold text-rose-600 dark:text-rose-400"
                    : "text-slate-500 dark:text-slate-400"
                }
              >
                Overdue:{" "}
                {formatCurrency(performance.overdueUtangBalance, currencyCode)}
              </span>
            </div>
          }
        />

        <StatCard
          label="Utang Collections"
          value={
            financeMigrationPending
              ? "—"
              : formatCurrency(performance.collectionsMonth, currencyCode)
          }
          metricKind="actual"
          footerSlot={
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span>Today:</span>
              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                {formatCurrency(performance.collectionsToday, currencyCode)}
              </span>
            </div>
          }
        />

        <StatCard
          label="Purchase Costs (Month)"
          value={
            financeMigrationPending
              ? "—"
              : formatCurrency(performance.purchaseCostsMonth, currencyCode)
          }
          metricKind="actual"
          footerSlot={
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span>
                All-time:{" "}
                {formatCurrency(performance.purchaseCostsAllTime, currencyCode)}
              </span>
              <span>{performance.pendingPurchasesCount} ordered</span>
            </div>
          }
        />

        <StatCard
          label="Inventory Valuation"
          value={
            financeMigrationPending || performance.costedProductsCount === 0
              ? "Cost Unset"
              : formatCurrency(performance.inventoryValuation, currencyCode)
          }
          metricKind={
            performance.costedProductsCount > 0 ? "estimated" : undefined
          }
          footerSlot={
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span>
                {performance.costedProductsCount}/
                {performance.activeProductsCount} SKUs costed
              </span>
            </div>
          }
        />
      </section>

      {/* Row 3: Pending Operations Strip (Deliveries, Pickups, Restock Alerts, Stock Losses / Lugi) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          href="/fulfillment"
          className="bento-surface flex items-center justify-between p-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
        >
          <div className="flex items-center gap-2.5">
            <FulfillmentIcon className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="text-xs font-bold">Pending Deliveries</p>
              <p className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                {performance.completedDeliveries} delivered
              </p>
            </div>
          </div>
          <Badge
            variant={performance.pendingDeliveries > 0 ? "warning" : "success"}
          >
            {performance.pendingDeliveries}
          </Badge>
        </Link>

        <Link
          href="/fulfillment"
          className="bento-surface flex items-center justify-between p-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
        >
          <div className="flex items-center gap-2.5">
            <FulfillmentIcon className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <div>
              <p className="text-xs font-bold">Pending Pickups</p>
              <p className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                {performance.completedPickups} picked up
              </p>
            </div>
          </div>
          <Badge
            variant={performance.pendingPickups > 0 ? "accent" : "success"}
          >
            {performance.pendingPickups}
          </Badge>
        </Link>

        <Link
          href="/purchases"
          className="bento-surface flex items-center justify-between p-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
        >
          <div className="flex items-center gap-2.5">
            <PurchasesIcon className="h-4 w-4 text-slate-600 dark:text-slate-300" />
            <div>
              <p className="text-xs font-bold">Pending Stock Receipts</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Ordered purchases
              </p>
            </div>
          </div>
          <Badge
            variant={
              performance.pendingPurchasesCount > 0 ? "warning" : "neutral"
            }
          >
            {performance.pendingPurchasesCount}
          </Badge>
        </Link>

        <Link
          href="/inventory#stock-losses"
          className="bento-surface flex items-center justify-between p-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <InventoryIcon className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <div className="min-w-0">
              <p className="text-xs font-bold">Stock Losses (Lugi)</p>
              <p className="truncate text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                {financeMigrationPending
                  ? "Pending migration"
                  : `Active ${formatCurrency(performance.activeLugiAmount, currencyCode)} (${performance.activeLugiQty}u) · ${performance.lossesCountMonth} mo`}
              </p>
            </div>
          </div>
          <Badge
            variant={
              !financeMigrationPending &&
              (performance.lossesMonth > 0 || performance.lossesCountMonth > 0)
                ? "danger"
                : "neutral"
            }
          >
            {financeMigrationPending
              ? "—"
              : !performance.lossesAllCostedMonth &&
                  performance.lossesCountMonth > 0 &&
                  performance.lossesMonth === 0
                ? "Cost Unset"
                : formatCurrency(performance.lossesMonth, currencyCode)}
          </Badge>
        </Link>
      </div>

      {/* Row 4: Recent Transactions (7 cols) + Stock Health & Watchlist (5 cols) */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <Card className="flex flex-col lg:col-span-7">
          <CardHeader>
            <div className="flex items-center gap-2">
              <TransactionsIcon className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <h2 className="text-sm font-bold tracking-tight">
                Recent Transactions
              </h2>
            </div>
            <Link
              href="/sales?view=history"
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-emerald-400 dark:hover:text-emerald-300"
            >
              Sales History →
            </Link>
          </CardHeader>

          <CardContent className="flex-1 p-0 sm:p-0">
            {recentTransactions.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  No sales transactions recorded yet
                </p>
                <p className="mt-0.5 max-w-xs text-[11px] text-slate-400">
                  Record a paid or credit sale to automatically deduct stock and
                  track revenue.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {recentTransactions.map((tx) => {
                  const methodMeta = getPaymentMethodMeta(tx.payment_method);
                  const rem = calculateRemainingBalance(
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
                    <li
                      key={tx.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-slate-50/70 sm:px-4 dark:hover:bg-slate-800/30"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            {tx.transaction_code}
                          </span>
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
                        <p className="mt-0.5 truncate text-[11px] text-slate-600 dark:text-slate-300">
                          {tx.customer_name_snapshot
                            ? `${tx.customer_name_snapshot} · `
                            : ""}
                          {tx.items_summary}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {formatBusinessDateTime(tx.transaction_date, timezone)}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <div className="text-right tabular-nums">
                          <p className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                            {formatCurrency(tx.total_revenue, currencyCode)}
                          </p>
                          <p
                            className={[
                              "font-mono text-[10px] font-semibold",
                              rem > 0
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-emerald-700 dark:text-emerald-400",
                            ].join(" ")}
                          >
                            {rem > 0
                              ? `Bal ${formatCurrency(rem, currencyCode)}`
                              : `GP ${formatCurrency(tx.gross_profit, currencyCode)}`}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedTransaction(tx)}
                          aria-label={`View ${tx.transaction_code}`}
                          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <EyeIcon className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Stock Health & Watchlist Tile */}
        <Card className="flex flex-col lg:col-span-5">
          <CardHeader>
            <div className="flex items-center gap-2">
              <ProductsIcon className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <h2 className="text-sm font-bold tracking-tight">
                Stock Health &amp; Watchlist
              </h2>
            </div>
            <Link
              href="/products"
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-emerald-400 dark:hover:text-emerald-300"
            >
              Catalog ({inventoryMetrics.activeCount}) →
            </Link>
          </CardHeader>

          <CardContent className="flex-1 space-y-3">
            <div className="bento-inset grid grid-cols-3 divide-x divide-slate-200/70 py-2 text-center text-xs dark:divide-slate-800">
              <div>
                <span className="block text-[10px] font-medium text-slate-500 uppercase">
                  Available
                </span>
                <span className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {catalogMigrationPending ? "—" : inventoryMetrics.availableUnits}
                </span>
              </div>
              <div>
                <span className="block text-[10px] font-medium text-slate-500 uppercase">
                  On-Hand
                </span>
                <span className="font-mono text-sm font-semibold text-slate-700 tabular-nums dark:text-slate-300">
                  {catalogMigrationPending ? "—" : inventoryMetrics.onHandUnits}
                </span>
              </div>
              <div>
                <span className="block text-[10px] font-medium text-slate-500 uppercase">
                  Alerts
                </span>
                <span
                  className={[
                    "font-mono text-sm font-bold tabular-nums",
                    inventoryMetrics.alertCount === 0
                      ? "text-emerald-700 dark:text-emerald-400"
                      : inventoryMetrics.outCount > 0
                        ? "text-rose-700 dark:text-rose-400"
                        : "text-amber-700 dark:text-amber-400",
                  ].join(" ")}
                >
                  {catalogMigrationPending ? "—" : inventoryMetrics.alertCount}
                </span>
              </div>
            </div>

            {products.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                Add products to monitor low-stock thresholds.
              </p>
            ) : watchlistProducts.length === 0 ? (
              <div className="bento-inset flex items-center justify-between px-3 py-2.5 text-xs">
                <span className="font-medium text-emerald-800 dark:text-emerald-300">
                  All active SKUs are above low-stock floor
                </span>
                <Badge variant="success" dot>
                  Healthy
                </Badge>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {watchlistProducts.map((prod) => {
                  const health = getProductStockHealth(prod);
                  const badge = getStockHealthBadge(health);
                  const subtitle = formatProductSubtitle(prod);

                  return (
                    <li
                      key={prod.id}
                      className="flex items-center justify-between gap-2 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                            {prod.name}
                          </span>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                        </div>
                        <p className="truncate text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                          {subtitle ? `${subtitle} · ` : ""}Avail{" "}
                          <strong>{prod.available_qty}</strong> / Min{" "}
                          {prod.low_stock_threshold}
                        </p>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => openAdjustForProduct(prod.id)}
                      >
                        Adjust
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 5: Recent Stock Movements */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <InventoryIcon className="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <h2 className="text-sm font-bold tracking-tight">
              Recent Stock Movements
            </h2>
          </div>
          <Link
            href="/inventory"
            className="text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-emerald-400 dark:hover:text-emerald-300"
          >
            Full Ledger →
          </Link>
        </CardHeader>
        <CardContent className="p-0 sm:p-0">
          {recentMovements.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-slate-500">
              No stock movements logged yet.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {recentMovements.slice(0, 5).map((m) => {
                const meta = getMovementTypeMeta(m.movement_type);
                const availAfter = m.on_hand_after - m.reserved_after;
                return (
                  <li
                    key={m.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs sm:px-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-semibold">
                          {m.product?.name ?? "Product"}
                        </span>
                        <Badge variant={meta.variant} dot>
                          {meta.label}
                        </Badge>
                      </div>
                      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {[
                          m.reason,
                          formatBusinessDateTime(m.created_at, timezone),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <span
                        className={
                          m.on_hand_delta > 0
                            ? "font-bold text-emerald-700 dark:text-emerald-400"
                            : "font-bold text-rose-700 dark:text-rose-400"
                        }
                      >
                        {m.on_hand_delta > 0
                          ? `+${m.on_hand_delta}`
                          : m.on_hand_delta}
                      </span>
                      <span className="block font-sans text-[10px] text-slate-400">
                        {availAfter} avail
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Quick-Action & Receipt Modals */}
      <ProductFormModal
        open={productModalOpen}
        onClose={() => setProductModalOpen(false)}
        product={null}
        categories={categories}
        currencyCode={currencyCode}
        defaultLowStockThreshold={defaultLowStockThreshold}
      />

      <CategoryManagerModal
        open={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        categories={categories}
      />

      <StockAdjustmentModal
        open={adjustModalOpen}
        onClose={() => {
          setAdjustModalOpen(false);
          setAdjustProductId(null);
        }}
        products={products}
        initialProductId={adjustProductId}
        currencyCode={currencyCode}
      />

      <SaleDetailModal
        transaction={selectedTransaction}
        onClose={() => setSelectedTransaction(null)}
        currencyCode={currencyCode}
        timezone={timezone}
        todayYmd={todayYmd}
      />
    </div>
  );
}
