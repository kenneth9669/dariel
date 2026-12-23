"use client";

import { useMemo, useState } from "react";
import { StockAdjustmentModal } from "@/components/inventory/stock-adjustment-modal";
import { StockLossModal } from "@/components/inventory/stock-loss-modal";
import { CategoryManagerModal } from "@/components/products/category-manager-modal";
import { ProductFormModal } from "@/components/products/product-form-modal";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, StatCard } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  InventoryIcon,
  PlusIcon,
  SearchIcon,
  SlidersIcon,
  TagIcon,
} from "@/components/ui/icons";
import { getStockLossTypeMeta } from "@/lib/finance/calculations";
import { formatBusinessDateTime, formatCurrency } from "@/lib/format";
import {
  formatProductSubtitle,
  getMovementTypeMeta,
  getProductStockHealth,
  getReferenceTypeLabel,
  getStockHealthBadge,
} from "@/lib/inventory/status";
import type {
  InventoryReconciliationRow,
  Product,
  ProductCategory,
  StockLoss,
  StockMovement,
  StockMovementType,
} from "@/types/database";

export interface StockMovementWithProduct extends StockMovement {
  product: {
    name: string;
    brand: string | null;
    flavor_or_variant: string | null;
    nicotine_strength: string | null;
    sku: string | null;
  } | null;
}

export interface InventoryWorkspaceClientProps {
  products: Product[];
  categories: ProductCategory[];
  movements: StockMovementWithProduct[];
  losses: StockLoss[];
  lossesMigrationPending?: boolean;
  driftedRows: InventoryReconciliationRow[];
  currencyCode: string;
  timezone: string;
  defaultLowStockThreshold: number;
}

export function InventoryWorkspaceClient({
  products,
  categories,
  movements,
  losses,
  lossesMigrationPending = false,
  driftedRows,
  currencyCode,
  timezone,
  defaultLowStockThreshold,
}: InventoryWorkspaceClientProps) {
  const [adjustModalOpen, setAdjustModalOpen] = useState<boolean>(false);
  const [lossModalOpen, setLossModalOpen] = useState<boolean>(false);
  const [selectedProductIdForModal, setSelectedProductIdForModal] = useState<
    string | null
  >(null);
  const [productModalOpen, setProductModalOpen] = useState<boolean>(false);
  const [categoryModalOpen, setCategoryModalOpen] = useState<boolean>(false);

  const [movementSearch, setMovementSearch] = useState<string>("");
  const [productFilter, setProductFilter] = useState<string>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | StockMovementType>("all");
  const [showAllStockBalances, setShowAllStockBalances] =
    useState<boolean>(false);

  const totals = useMemo(() => {
    let onHand = 0;
    let reserved = 0;
    let available = 0;
    let lowCount = 0;
    let outCount = 0;

    for (const prod of products) {
      if (!prod.is_active) {
        continue;
      }
      onHand += prod.on_hand_qty;
      reserved += prod.reserved_qty;
      available += prod.available_qty;

      const health = getProductStockHealth(prod);
      if (health === "low_stock") {
        lowCount += 1;
      } else if (health === "out_of_stock") {
        outCount += 1;
      }
    }

    return {
      onHand,
      reserved,
      available,
      lowCount,
      outCount,
      lowOrOutCount: lowCount + outCount,
    };
  }, [products]);

  const stockDisplayProducts = useMemo(() => {
    const active = products.filter((p) => p.is_active);
    if (showAllStockBalances) {
      return active;
    }
    return active.filter((p) => {
      const h = getProductStockHealth(p);
      return h === "out_of_stock" || h === "low_stock";
    });
  }, [products, showAllStockBalances]);

  const filteredMovements = useMemo(() => {
    const q = movementSearch.trim().toLowerCase();

    return movements.filter((m) => {
      if (productFilter !== "all" && m.product_id !== productFilter) {
        return false;
      }
      if (typeFilter !== "all" && m.movement_type !== typeFilter) {
        return false;
      }
      if (!q) {
        return true;
      }

      const haystack = [
        m.product?.name,
        m.product?.brand,
        m.product?.flavor_or_variant,
        m.product?.sku,
        m.reason,
        m.movement_type,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [movements, productFilter, typeFilter, movementSearch]);

  function openAdjustmentFor(productId: string | null) {
    setSelectedProductIdForModal(productId);
    setAdjustModalOpen(true);
  }

  function openLossFor(productId: string | null) {
    setSelectedProductIdForModal(productId);
    setLossModalOpen(true);
  }

  const totalLossRecorded = useMemo(() => {
    let sum = 0;
    for (const loss of losses) {
      if (loss.cost_recorded) {
        sum += Number(loss.loss_amount);
      }
    }
    return Math.round(sum * 100) / 100;
  }, [losses]);

  return (
    <div className="space-y-3.5">
      {/* Compact Command Header & Primary Actions */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold tracking-[0.05em] text-slate-500 uppercase dark:text-slate-400">
              Dual-Delta Stock Ledger
            </span>
            <Badge
              variant={driftedRows.length === 0 ? "success" : "danger"}
              dot
            >
              {driftedRows.length === 0
                ? "Reconciled · 0 Drift"
                : `${driftedRows.length} Drift`}
            </Badge>
          </div>
          <h1 className="mt-0.5 text-lg font-bold tracking-tight sm:text-xl">
            Inventory &amp; Movements
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setCategoryModalOpen(true)}
          >
            <TagIcon className="h-3.5 w-3.5" />
            <span>Categories</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setProductModalOpen(true)}
          >
            <PlusIcon className="h-3.5 w-3.5" />
            <span>Add Product</span>
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={() => openLossFor(null)}
            disabled={lossesMigrationPending}
          >
            <span>Record Loss (Lugi)</span>
          </Button>
          <Button type="button" onClick={() => openAdjustmentFor(null)}>
            <SlidersIcon className="h-3.5 w-3.5" />
            <span>Adjust Stock</span>
          </Button>
        </div>
      </div>

      {driftedRows.length > 0 ? (
        <Alert variant="error" title="Inventory Reconciliation Alert">
          Detected stock balance mismatch on{" "}
          {driftedRows.map((r) => r.name).join(", ")}. Verify ledger records in
          Supabase.
        </Alert>
      ) : null}

      {/* 4-Tile Bento KPI Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Available Stock"
          value={`${totals.available}`}
          metricKind="actual"
          helperText="On-Hand minus Reserved"
        />
        <StatCard
          label="Physical On-Hand"
          value={`${totals.onHand}`}
          metricKind="actual"
          helperText="Units physically in possession"
        />
        <StatCard
          label="Reserved Stock"
          value={`${totals.reserved}`}
          metricKind="actual"
          helperText="Allocated to pending fulfillment"
        />
        <StatCard
          label="Restock Alerts"
          value={`${totals.lowOrOutCount}`}
          accentTone={
            totals.lowOrOutCount === 0
              ? "emerald"
              : totals.outCount > 0
                ? "rose"
                : "amber"
          }
          footerSlot={
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span>Out: {totals.outCount}</span>
              <span>Low: {totals.lowCount}</span>
            </div>
          }
        />
      </section>

      {/* Asymmetric Bento Workspace: Watchlist (4 cols) + Ledger (8 cols) */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-start">
        {/* Left Bento Tile: Watchlist & Balances */}
        <Card className="lg:col-span-4">
          <CardHeader>
            <h2 className="text-sm font-bold tracking-tight">
              {showAllStockBalances ? "Active Stock" : "Restock Watchlist"}
            </h2>
            <button
              type="button"
              onClick={() => setShowAllStockBalances((prev) => !prev)}
              className="cursor-pointer text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-emerald-400"
            >
              {showAllStockBalances
                ? `Alerts (${totals.lowOrOutCount})`
                : `All (${products.filter((p) => p.is_active).length})`}
            </button>
          </CardHeader>
          <CardContent className="p-0 sm:p-0">
            {stockDisplayProducts.length === 0 ? (
              <div className="p-3.5">
                <div className="bento-inset px-3 py-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                  {products.length === 0
                    ? "Add products first to track stock levels."
                    : "All active products are above threshold."}
                </div>
              </div>
            ) : (
              <ul className="max-h-128 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
                {stockDisplayProducts.map((prod) => {
                  const subtitle = formatProductSubtitle(prod);
                  const health = getProductStockHealth(prod);
                  const badge = getStockHealthBadge(health);
                  return (
                    <li
                      key={prod.id}
                      className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                            {prod.name}
                          </span>
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                        </div>
                        {subtitle ? (
                          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {subtitle}
                          </p>
                        ) : null}
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                          OH {prod.on_hand_qty} · Res {prod.reserved_qty} ·{" "}
                          <strong className="text-slate-800 dark:text-slate-200">
                            Avail {prod.available_qty}
                          </strong>
                        </p>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => openAdjustmentFor(prod.id)}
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

        {/* Right Bento Tile: Immutable Stock Movement History Ledger */}
        <div className="space-y-3 lg:col-span-8">
          <Card className="p-3">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="text-sm font-bold tracking-tight">
                Stock Movement History ({filteredMovements.length})
              </h2>
              <span className="font-mono text-[11px] text-slate-400">
                Latest {movements.length}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="relative">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={movementSearch}
                  onChange={(e) => setMovementSearch(e.target.value)}
                  placeholder="Search product or reason..."
                  aria-label="Search stock movements"
                  className="block min-h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 py-2 pr-3 pl-9 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-emerald-400"
                />
              </div>

              <select
                aria-label="Filter movements by product"
                value={productFilter}
                onChange={(e) => setProductFilter(e.target.value)}
                className="min-h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-base text-slate-800 sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100"
              >
                <option value="all">All Products</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter movements by category"
                value={typeFilter}
                onChange={(e) =>
                  setTypeFilter(e.target.value as "all" | StockMovementType)
                }
                className="min-h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-base text-slate-800 sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100"
              >
                <option value="all">All Movement Types</option>
                <option value="stock_in">Stock-In</option>
                <option value="stock_out">Stock-Out</option>
                <option value="reservation_allocated">Reserved</option>
                <option value="reservation_released">
                  Reservation Released
                </option>
                <option value="adjustment">Count Adjustment</option>
                <option value="damaged">Damaged</option>
                <option value="missing">Missing</option>
                <option value="reversal_in">Reversal Stock-In</option>
                <option value="reversal_out">Reversal Stock-Out</option>
              </select>
            </div>
          </Card>

          {filteredMovements.length === 0 ? (
            <EmptyState
              icon={<InventoryIcon className="h-4 w-4" />}
              title={
                movements.length === 0
                  ? "No stock movements recorded yet"
                  : "No movements match your filters"
              }
              description={
                movements.length === 0
                  ? "Every opening stock entry, manual adjustment, damaged/missing write-off, purchase receipt, and sale appears here."
                  : "Adjust your product or movement-type filter to inspect other ledger entries."
              }
              action={
                products.length > 0 && movements.length === 0 ? (
                  <Button
                    type="button"
                    onClick={() => openAdjustmentFor(null)}
                  >
                    <SlidersIcon className="h-3.5 w-3.5" />
                    Record First Movement
                  </Button>
                ) : null
              }
            />
          ) : (
            <>
              {/* Compact Mobile Movement Cards (< md) */}
              <div className="space-y-2.5 md:hidden">
                {filteredMovements.map((m) => {
                  const meta = getMovementTypeMeta(m.movement_type);
                  const subtitle = m.product
                    ? formatProductSubtitle(m.product)
                    : null;
                  const availAfter = m.on_hand_after - m.reserved_after;

                  return (
                    <Card key={m.id} className="space-y-2 p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold tracking-tight">
                            {m.product?.name ?? "Product"}
                          </p>
                          {subtitle ? (
                            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                              {subtitle}
                            </p>
                          ) : null}
                        </div>
                        <Badge variant={meta.variant} dot>
                          {meta.label}
                        </Badge>
                      </div>

                      <div className="bento-inset flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 font-mono text-xs tabular-nums">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">
                            OH Δ{" "}
                          </span>
                          <strong
                            className={
                              m.on_hand_delta > 0
                                ? "text-emerald-700 dark:text-emerald-400"
                                : m.on_hand_delta < 0
                                  ? "text-rose-700 dark:text-rose-400"
                                  : ""
                            }
                          >
                            {m.on_hand_delta > 0
                              ? `+${m.on_hand_delta}`
                              : m.on_hand_delta}
                          </strong>
                          {m.reserved_delta !== 0 ? (
                            <span className="ml-2">
                              <span className="text-slate-500">Res Δ </span>
                              <strong>
                                {m.reserved_delta > 0
                                  ? `+${m.reserved_delta}`
                                  : m.reserved_delta}
                              </strong>
                            </span>
                          ) : null}
                        </div>
                        <div className="text-slate-600 dark:text-slate-300">
                          After: <strong>{m.on_hand_after}</strong> OH ·{" "}
                          <strong>{availAfter}</strong> Avail
                        </div>
                      </div>

                      {m.reason ? (
                        <p className="text-xs text-slate-700 dark:text-slate-300">
                          {m.reason}
                        </p>
                      ) : null}

                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>
                          {formatBusinessDateTime(m.created_at, timezone)} ·{" "}
                          {getReferenceTypeLabel(m.reference_type)}
                        </span>
                        {m.unit_cost_snapshot !== null ? (
                          <span className="tabular-nums">
                            Cost{" "}
                            {formatCurrency(
                              Number(m.unit_cost_snapshot),
                              currencyCode
                            )}
                          </span>
                        ) : null}
                      </div>
                    </Card>
                  );
                })}
              </div>

              {/* Compact Fintech Desktop Ledger Table (md+) */}
              <Card className="hidden overflow-hidden md:block">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[13px]">
                    <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-semibold tracking-[0.05em] text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                      <tr>
                        <th className="px-3.5 py-2.5">Timestamp</th>
                        <th className="px-3 py-2.5">Product</th>
                        <th className="px-3 py-2.5">Type</th>
                        <th className="px-3 py-2.5 text-right">OH Δ</th>
                        <th className="px-3 py-2.5 text-right">Balance After</th>
                        <th className="px-3.5 py-2.5">Reason / Source</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {filteredMovements.map((m) => {
                        const meta = getMovementTypeMeta(m.movement_type);
                        const subtitle = m.product
                          ? formatProductSubtitle(m.product)
                          : null;
                        const availAfter = m.on_hand_after - m.reserved_after;

                        return (
                          <tr
                            key={m.id}
                            className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/35"
                          >
                            <td className="whitespace-nowrap px-3.5 py-2.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                              {formatBusinessDateTime(m.created_at, timezone)}
                            </td>
                            <td className="px-3 py-2.5">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {m.product?.name ?? "Product"}
                              </div>
                              {subtitle ? (
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {subtitle}
                                </div>
                              ) : null}
                            </td>
                            <td className="px-3 py-2.5">
                              <Badge variant={meta.variant} dot>
                                {meta.label}
                              </Badge>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-xs font-bold tabular-nums">
                              <span
                                className={
                                  m.on_hand_delta > 0
                                    ? "text-emerald-700 dark:text-emerald-400"
                                    : m.on_hand_delta < 0
                                      ? "text-rose-700 dark:text-rose-400"
                                      : "text-slate-400"
                                }
                              >
                                {m.on_hand_delta > 0
                                  ? `+${m.on_hand_delta}`
                                  : m.on_hand_delta}
                              </span>
                              {m.reserved_delta !== 0 ? (
                                <span className="ml-1 text-[11px] text-slate-400">
                                  (R{" "}
                                  {m.reserved_delta > 0
                                    ? `+${m.reserved_delta}`
                                    : m.reserved_delta}
                                  )
                                </span>
                              ) : null}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums">
                              <span className="text-slate-600 dark:text-slate-300">
                                {m.on_hand_after} OH
                              </span>
                              {m.reserved_after > 0 ? (
                                <span className="text-slate-400">
                                  {" "}
                                  · {m.reserved_after} R
                                </span>
                              ) : null}{" "}
                              ·{" "}
                              <strong className="text-emerald-700 dark:text-emerald-400">
                                {availAfter} Avail
                              </strong>
                            </td>
                            <td className="px-3.5 py-2.5 text-xs">
                              <div className="text-slate-800 dark:text-slate-200">
                                {m.reason ?? "—"}
                              </div>
                              <div className="text-[11px] text-slate-400 tabular-nums">
                                {getReferenceTypeLabel(m.reference_type)}
                                {m.unit_cost_snapshot !== null
                                  ? ` · Cost ${formatCurrency(Number(m.unit_cost_snapshot), currencyCode)}`
                                  : ""}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
        </div>
      </div>

      {/* Stock Losses (Lugi) History */}
      <section id="stock-losses" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold tracking-tight">
              Stock Losses (Lugi) History
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Unsold damaged, expired, missing, and lost write-offs at
              acquisition cost (separate from Gross Profit).
            </p>
          </div>
          {!lossesMigrationPending && losses.length > 0 ? (
            <Badge variant="danger">
              {losses.length} record(s) ·{" "}
              {formatCurrency(totalLossRecorded, currencyCode)}
            </Badge>
          ) : null}
        </div>

        {lossesMigrationPending ? (
          <Alert
            variant="warning"
            title="Milestone 4 Database Migration Required"
          >
            Run{" "}
            <code className="font-mono text-xs">
              supabase/migrations/0004_financial_management.sql
            </code>{" "}
            in your Supabase SQL Editor to enable Stock Adjustments &amp; Lugi
            Tracking.
          </Alert>
        ) : losses.length === 0 ? (
          <Card>
            <CardContent className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No stock losses (lugi) recorded yet. Use{" "}
              <strong>Record Loss (Lugi)</strong> to write off damaged, expired,
              missing, or lost inventory.
            </CardContent>
          </Card>
        ) : (
          <>
            {/* Mobile Loss Cards */}
            <div className="space-y-2 md:hidden">
              {losses.map((loss) => {
                const meta = getStockLossTypeMeta(loss.loss_type);
                return (
                  <Card key={loss.id} className="space-y-2 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {loss.loss_code}
                          </span>
                          <Badge variant={meta.variant} dot>
                            {meta.label}
                          </Badge>
                        </div>
                        <div className="mt-0.5 truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {loss.product_name_snapshot}
                        </div>
                        {loss.variant_snapshot ? (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {loss.variant_snapshot}
                          </div>
                        ) : null}
                      </div>

                      <div className="text-right tabular-nums">
                        {loss.cost_recorded ? (
                          <div className="font-mono text-xs font-bold text-rose-700 dark:text-rose-400">
                            {formatCurrency(
                              Number(loss.loss_amount),
                              currencyCode
                            )}
                          </div>
                        ) : (
                          <Badge variant="warning">Cost Unset</Badge>
                        )}
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          -{loss.quantity} unit(s)
                        </div>
                      </div>
                    </div>

                    <p className="text-xs text-slate-700 dark:text-slate-300">
                      {loss.reason}
                    </p>

                    <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                      <span>
                        {formatBusinessDateTime(loss.created_at, timezone)}
                      </span>
                      <span>
                        {loss.cost_recorded &&
                        loss.unit_cost_snapshot !== null
                          ? `Unit Cost ${formatCurrency(Number(loss.unit_cost_snapshot), currencyCode)}`
                          : "No acquisition cost"}
                      </span>
                    </div>
                  </Card>
                );
              })}
            </div>

            {/* Desktop Loss Table */}
            <Card className="hidden overflow-hidden md:block">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-semibold tracking-[0.05em] text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                    <tr>
                      <th className="px-3.5 py-2.5">Ref / Date</th>
                      <th className="px-3 py-2.5">Product</th>
                      <th className="px-3 py-2.5">Type</th>
                      <th className="px-3 py-2.5 text-right">Qty</th>
                      <th className="px-3 py-2.5 text-right">Acq. Cost</th>
                      <th className="px-3 py-2.5 text-right">Loss (Lugi)</th>
                      <th className="px-3.5 py-2.5">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {losses.map((loss) => {
                      const meta = getStockLossTypeMeta(loss.loss_type);
                      return (
                        <tr
                          key={loss.id}
                          className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/35"
                        >
                          <td className="whitespace-nowrap px-3.5 py-2.5 text-xs tabular-nums">
                            <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                              {loss.loss_code}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {formatBusinessDateTime(
                                loss.created_at,
                                timezone
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {loss.product_name_snapshot}
                            </div>
                            {loss.variant_snapshot ? (
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {loss.variant_snapshot}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge variant={meta.variant} dot>
                              {meta.label}
                            </Badge>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-xs font-bold text-rose-700 tabular-nums dark:text-rose-400">
                            -{loss.quantity}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                            {loss.cost_recorded &&
                            loss.unit_cost_snapshot !== null
                              ? formatCurrency(
                                  Number(loss.unit_cost_snapshot),
                                  currencyCode
                                )
                              : "—"}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {loss.cost_recorded ? (
                              <span className="font-mono text-xs font-bold text-rose-700 dark:text-rose-400">
                                {formatCurrency(
                                  Number(loss.loss_amount),
                                  currencyCode
                                )}
                              </span>
                            ) : (
                              <Badge variant="warning">Cost Unset</Badge>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300">
                            {loss.reason}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        )}
      </section>

      <StockAdjustmentModal
        open={adjustModalOpen}
        onClose={() => {
          setAdjustModalOpen(false);
          setSelectedProductIdForModal(null);
        }}
        products={products}
        initialProductId={selectedProductIdForModal}
        currencyCode={currencyCode}
      />

      <StockLossModal
        open={lossModalOpen}
        onClose={() => {
          setLossModalOpen(false);
          setSelectedProductIdForModal(null);
        }}
        products={products}
        initialProductId={selectedProductIdForModal}
        currencyCode={currencyCode}
      />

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
    </div>
  );
}
