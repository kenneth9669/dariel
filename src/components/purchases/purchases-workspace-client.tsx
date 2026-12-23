"use client";

import { useActionState, useMemo, useState } from "react";
import {
  receivePurchaseAction,
  type PurchaseActionResult,
} from "@/actions/purchases";
import { NewPurchaseModal } from "@/components/purchases/new-purchase-modal";
import { SupplierFormModal } from "@/components/purchases/supplier-form-modal";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, StatCard } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  CheckCircleIcon,
  EditIcon,
  PlusIcon,
  PurchasesIcon,
  SearchIcon,
} from "@/components/ui/icons";
import {
  getPurchaseStatusMeta,
  type PurchaseWithItems,
} from "@/lib/finance/calculations";
import { formatBusinessDateTime, formatCurrency } from "@/lib/format";
import { roundMoney } from "@/lib/sales/calculations";
import type { Product, Supplier } from "@/types/database";

export interface PurchasesWorkspaceClientProps {
  purchases: PurchaseWithItems[];
  suppliers: Supplier[];
  products: Product[];
  currencyCode: string;
  timezone: string;
}

const INITIAL_RECEIVE_STATE: PurchaseActionResult = {
  ok: false,
  error: null,
};

function createUuidToken(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const rand = Math.floor(Math.random() * 16);
    const val = ch === "x" ? rand : (rand & 0x3) | 0x8;
    return val.toString(16);
  });
}

function ReceiveStockButton({
  purchaseId,
  onError,
}: {
  purchaseId: string;
  onError: (msg: string) => void;
}) {
  const [token] = useState<string>(() => createUuidToken());
  const [, formAction, isPending] = useActionState(
    async (prev: PurchaseActionResult, formData: FormData) => {
      const res = await receivePurchaseAction(prev, formData);
      if (!res.ok && res.error) {
        onError(res.error);
      }
      return res;
    },
    INITIAL_RECEIVE_STATE
  );

  return (
    <form action={formAction}>
      <input type="hidden" name="purchaseId" value={purchaseId} />
      <input type="hidden" name="idempotencyKey" value={token} />
      <Button type="submit" size="sm" isLoading={isPending}>
        <CheckCircleIcon className="h-3.5 w-3.5" />
        <span>{isPending ? "Receiving..." : "Receive Stock"}</span>
      </Button>
    </form>
  );
}

export function PurchasesWorkspaceClient({
  purchases,
  suppliers,
  products,
  currencyCode,
  timezone,
}: PurchasesWorkspaceClientProps) {
  const [activeTab, setActiveTab] = useState<"purchases" | "suppliers">(
    "purchases"
  );
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "ordered" | "received"
  >("all");

  const [purchaseModalOpen, setPurchaseModalOpen] = useState<boolean>(false);
  const [supplierModalOpen, setSupplierModalOpen] = useState<boolean>(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const metrics = useMemo(() => {
    let receivedCost = 0;
    let orderedCount = 0;
    let receivedCount = 0;

    for (const po of purchases) {
      if (po.status === "received") {
        receivedCost = roundMoney(receivedCost + po.total_cost);
        receivedCount += 1;
      } else if (po.status === "ordered") {
        orderedCount += 1;
      }
    }

    return {
      receivedCost,
      orderedCount,
      receivedCount,
      activeSuppliers: suppliers.filter((s) => s.is_active).length,
    };
  }, [purchases, suppliers]);

  const filteredPurchases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return purchases.filter((po) => {
      if (statusFilter !== "all" && po.status !== statusFilter) {
        return false;
      }
      if (!q) {
        return true;
      }
      const haystack = [
        po.purchase_code,
        po.supplier_name_snapshot,
        po.items_summary,
        po.notes,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [purchases, statusFilter, searchQuery]);

  const filteredSuppliers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return suppliers;
    }
    return suppliers.filter((s) => {
      const haystack = [
        s.name,
        s.contact_person,
        s.contact_number,
        s.address,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [suppliers, searchQuery]);

  const spendBySupplier = useMemo(() => {
    const map = new Map<string, { orders: number; totalSpent: number }>();
    for (const po of purchases) {
      if (!po.supplier_id || po.status !== "received") {
        continue;
      }
      const prev = map.get(po.supplier_id) ?? { orders: 0, totalSpent: 0 };
      map.set(po.supplier_id, {
        orders: prev.orders + 1,
        totalSpent: roundMoney(prev.totalSpent + po.total_cost),
      });
    }
    return map;
  }, [purchases]);

  return (
    <div className="space-y-3.5">
      {/* Compact Command Header */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.05em] text-slate-500 uppercase dark:text-slate-400">
            Procurement &amp; Restock Receiving
          </p>
          <h1 className="mt-0.5 text-lg font-bold tracking-tight sm:text-xl">
            Suppliers &amp; Purchases
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setEditingSupplier(null);
              setSupplierModalOpen(true);
            }}
          >
            <PlusIcon className="h-3.5 w-3.5" />
            <span>Add Supplier</span>
          </Button>
          <Button type="button" onClick={() => setPurchaseModalOpen(true)}>
            <PlusIcon className="h-3.5 w-3.5" />
            <span>Record Purchase</span>
          </Button>
        </div>
      </div>

      {/* 4-Tile Bento KPI Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Received Purchase Costs"
          value={formatCurrency(metrics.receivedCost, currencyCode)}
          metricKind="actual"
          helperText={`${metrics.receivedCount} received order(s)`}
        />
        <StatCard
          label="Pending Receiving"
          value={String(metrics.orderedCount)}
          accentTone={metrics.orderedCount > 0 ? "amber" : "emerald"}
          helperText="Awaiting stock receipt"
        />
        <StatCard
          label="Total Purchases"
          value={String(purchases.length)}
          helperText="All purchase records"
        />
        <StatCard
          label="Active Suppliers"
          value={String(metrics.activeSuppliers)}
          helperText={`${suppliers.length} total contacts`}
        />
      </section>

      {actionError ? (
        <Alert variant="error" title="Receive Stock Failed">
          {actionError}
        </Alert>
      ) : null}

      {/* Tabs & Search Toolbar */}
      <Card className="p-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="inline-flex rounded-lg border border-slate-200/80 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950/70">
            <button
              type="button"
              onClick={() => setActiveTab("purchases")}
              className={[
                "min-h-8 cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                activeTab === "purchases"
                  ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-emerald-400"
                  : "text-slate-600 dark:text-slate-400",
              ].join(" ")}
            >
              Purchases ({purchases.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("suppliers")}
              className={[
                "min-h-8 cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                activeTab === "suppliers"
                  ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-emerald-400"
                  : "text-slate-600 dark:text-slate-400",
              ].join(" ")}
            >
              Suppliers ({suppliers.length})
            </button>
          </div>

          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === "purchases"
                  ? "Search purchase code, supplier, product..."
                  : "Search supplier name, contact, address..."
              }
              aria-label="Search purchases or suppliers"
              className="block min-h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 py-2 pr-3 pl-9 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-emerald-400"
            />
          </div>

          {activeTab === "purchases" ? (
            <select
              aria-label="Filter purchases by status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as "all" | "ordered" | "received"
                )
              }
              className="min-h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-base text-slate-800 sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100"
            >
              <option value="all">All Statuses</option>
              <option value="ordered">Ordered (Pending)</option>
              <option value="received">Received</option>
            </select>
          ) : null}
        </div>
      </Card>

      {activeTab === "purchases" ? (
        filteredPurchases.length === 0 ? (
          <EmptyState
            icon={<PurchasesIcon className="h-4 w-4" />}
            title="No purchase orders found"
            description="Record supplier restock purchases here. Inventory increases only when stock is confirmed as received."
            action={
              <Button type="button" onClick={() => setPurchaseModalOpen(true)}>
                <PlusIcon className="h-3.5 w-3.5" />
                Record First Purchase
              </Button>
            }
          />
        ) : (
          <div className="space-y-2.5">
            {filteredPurchases.map((po) => {
              const statusMeta = getPurchaseStatusMeta(po.status);
              return (
                <Card key={po.id} className="space-y-2.5 p-4 text-xs">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {po.purchase_code}
                        </span>
                        <Badge variant={statusMeta.variant} dot>
                          {statusMeta.label}
                        </Badge>
                        {po.supplier_name_snapshot ? (
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            {po.supplier_name_snapshot}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        Ordered{" "}
                        {formatBusinessDateTime(po.purchase_date, timezone)}
                        {po.received_at
                          ? ` · Received ${formatBusinessDateTime(po.received_at, timezone)}`
                          : ""}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-3 sm:justify-end">
                      <div className="text-right tabular-nums">
                        <p className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                          {formatCurrency(po.total_cost, currencyCode)}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {po.total_quantity} unit(s) · {po.item_count} SKU(s)
                        </p>
                      </div>

                      {po.status === "ordered" ? (
                        <ReceiveStockButton
                          purchaseId={po.id}
                          onError={(msg) => setActionError(msg)}
                        />
                      ) : null}
                    </div>
                  </div>

                  {/* Line Items Summary */}
                  <div className="bento-inset divide-y divide-slate-200/60 dark:divide-slate-800">
                    {po.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px] tabular-nums"
                      >
                        <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                          {item.product_name_snapshot}
                          {item.variant_snapshot
                            ? ` (${item.variant_snapshot})`
                            : ""}
                        </span>
                        <span className="shrink-0 font-mono text-slate-600 dark:text-slate-300">
                          {item.quantity} ×{" "}
                          {formatCurrency(item.unit_cost, currencyCode)} ={" "}
                          <strong className="text-slate-900 dark:text-slate-100">
                            {formatCurrency(item.line_total, currencyCode)}
                          </strong>
                        </span>
                      </div>
                    ))}
                  </div>

                  {po.notes ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Note: {po.notes}
                    </p>
                  ) : null}
                </Card>
              );
            })}
          </div>
        )
      ) : filteredSuppliers.length === 0 ? (
        <EmptyState
          icon={<PurchasesIcon className="h-4 w-4" />}
          title="No suppliers added yet"
          description="Add supplier profiles to organize restock purchases and acquisition costs."
          action={
            <Button
              type="button"
              onClick={() => {
                setEditingSupplier(null);
                setSupplierModalOpen(true);
              }}
            >
              <PlusIcon className="h-3.5 w-3.5" />
              Add First Supplier
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredSuppliers.map((sup) => {
            const stats = spendBySupplier.get(sup.id) ?? {
              orders: 0,
              totalSpent: 0,
            };
            return (
              <Card key={sup.id} className="space-y-2.5 p-4 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {sup.name}
                      </h3>
                      <Badge
                        variant={sup.is_active ? "success" : "neutral"}
                        dot
                      >
                        {sup.is_active ? "Active" : "Archived"}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {[sup.contact_person, sup.contact_number]
                        .filter(Boolean)
                        .join(" · ") || "No contact info"}
                    </p>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditingSupplier(sup);
                      setSupplierModalOpen(true);
                    }}
                  >
                    <EditIcon className="h-3.5 w-3.5" />
                    Edit
                  </Button>
                </div>

                {sup.address ? (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    {sup.address}
                  </p>
                ) : null}

                <div className="bento-inset flex items-center justify-between px-3 py-2 tabular-nums">
                  <span className="text-slate-500 dark:text-slate-400">
                    {stats.orders} received order(s)
                  </span>
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                    {formatCurrency(stats.totalSpent, currencyCode)}
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <NewPurchaseModal
        open={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        products={products}
        suppliers={suppliers}
        currencyCode={currencyCode}
      />

      <SupplierFormModal
        open={supplierModalOpen}
        onClose={() => setSupplierModalOpen(false)}
        supplier={editingSupplier}
      />
    </div>
  );
}
