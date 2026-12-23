"use client";

import { useActionState, useMemo, useState } from "react";
import {
  cancelFulfillmentOrderAction,
  completeFulfillmentOrderAction,
  updateFulfillmentStatusAction,
  type FulfillmentActionResult,
} from "@/actions/fulfillment";
import { CreateFulfillmentOrderModal } from "@/components/fulfillment/create-fulfillment-order-modal";
import { SaleDetailModal } from "@/components/sales/sale-detail-modal";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, StatCard } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  CheckCircleIcon,
  EyeIcon,
  FulfillmentIcon,
  PlusIcon,
  SearchIcon,
} from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import {
  getFulfillmentStatusMeta,
  getUtangPaymentStatus,
  getUtangStatusMeta,
} from "@/lib/finance/calculations";
import { formatBusinessDateTime, formatCurrency } from "@/lib/format";
import type { SaleTransactionWithItems } from "@/lib/sales/calculations";
import type {
  Customer,
  FulfillmentOrder,
  FulfillmentStatus,
  Product,
} from "@/types/database";

export interface FulfillmentWorkspaceClientProps {
  transactions: SaleTransactionWithItems[];
  fulfillmentOrders: FulfillmentOrder[];
  ordersMigrationPending?: boolean;
  products: Product[];
  customers: Customer[];
  todayYmd: string;
  currencyCode: string;
  timezone: string;
}

const INITIAL_RESULT: FulfillmentActionResult = {
  ok: false,
  error: null,
};

function generateConfirmUuid(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function CompleteScheduledOrderButton({
  orderId,
  label,
  onError,
}: {
  orderId: string;
  label: string;
  onError: (msg: string) => void;
}) {
  const [saleKey] = useState<string>(() => generateConfirmUuid());
  const [, formAction, isPending] = useActionState(
    async (prev: FulfillmentActionResult, formData: FormData) => {
      const res = await completeFulfillmentOrderAction(prev, formData);
      if (!res.ok && res.error) {
        onError(res.error);
      }
      return res;
    },
    INITIAL_RESULT
  );

  return (
    <form action={formAction}>
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="saleIdempotencyKey" value={saleKey} />
      <Button type="submit" size="sm" isLoading={isPending}>
        <CheckCircleIcon className="h-3.5 w-3.5" />
        <span>{label}</span>
      </Button>
    </form>
  );
}

function CancelScheduledOrderButton({
  orderId,
  onError,
}: {
  orderId: string;
  onError: (msg: string) => void;
}) {
  const [, formAction, isPending] = useActionState(
    async (prev: FulfillmentActionResult, formData: FormData) => {
      const res = await cancelFulfillmentOrderAction(prev, formData);
      if (!res.ok && res.error) {
        onError(res.error);
      }
      return res;
    },
    INITIAL_RESULT
  );

  return (
    <form action={formAction}>
      <input type="hidden" name="orderId" value={orderId} />
      <Button type="submit" size="sm" variant="danger" isLoading={isPending}>
        Cancel
      </Button>
    </form>
  );
}

function FulfillmentActionButton({
  transactionId,
  fulfillmentType,
  nextStatus,
  label,
  variant = "primary",
  onError,
}: {
  transactionId: string;
  fulfillmentType: "delivery" | "pickup";
  nextStatus: FulfillmentStatus;
  label: string;
  variant?: "primary" | "outline";
  onError: (msg: string) => void;
}) {
  const [, formAction, isPending] = useActionState(
    async (prev: FulfillmentActionResult, formData: FormData) => {
      const res = await updateFulfillmentStatusAction(prev, formData);
      if (!res.ok && res.error) {
        onError(res.error);
      }
      return res;
    },
    INITIAL_RESULT
  );

  return (
    <form action={formAction}>
      <input type="hidden" name="transactionId" value={transactionId} />
      <input type="hidden" name="fulfillmentType" value={fulfillmentType} />
      <input type="hidden" name="newStatus" value={nextStatus} />
      <Button type="submit" size="sm" variant={variant} isLoading={isPending}>
        <CheckCircleIcon className="h-3.5 w-3.5" />
        <span>{label}</span>
      </Button>
    </form>
  );
}

export function FulfillmentWorkspaceClient({
  transactions,
  fulfillmentOrders,
  ordersMigrationPending = false,
  products,
  customers,
  todayYmd,
  currencyCode,
  timezone,
}: FulfillmentWorkspaceClientProps) {
  const [queueTab, setQueueTab] = useState<
    "pending" | "completed" | "cancelled"
  >("pending");
  const [typeFilter, setTypeFilter] = useState<"all" | "delivery" | "pickup">(
    "all"
  );
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState<boolean>(false);
  const [detailTx, setDetailTx] = useState<SaleTransactionWithItems | null>(
    null
  );
  const [detailOrder, setDetailOrder] = useState<FulfillmentOrder | null>(null);

  const counts = useMemo(() => {
    let toDeliver = 0;
    let forPickup = 0;
    let delivered = 0;
    let pickedUp = 0;
    let cancelled = 0;

    for (const tx of transactions) {
      if (tx.fulfillment_status === "To Deliver") {
        toDeliver += 1;
      } else if (tx.fulfillment_status === "For Pickup") {
        forPickup += 1;
      } else if (tx.fulfillment_status === "Delivered") {
        delivered += 1;
      } else if (tx.fulfillment_status === "Picked Up") {
        pickedUp += 1;
      }
    }

    for (const ord of fulfillmentOrders) {
      if (ord.status === "To Deliver") {
        toDeliver += 1;
      } else if (ord.status === "For Pickup") {
        forPickup += 1;
      } else if (ord.status === "Cancelled") {
        cancelled += 1;
      }
    }

    return {
      toDeliver,
      forPickup,
      delivered,
      pickedUp,
      cancelled,
      pendingTotal: toDeliver + forPickup,
      completedTotal: delivered + pickedUp,
    };
  }, [transactions, fulfillmentOrders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return fulfillmentOrders.filter((ord) => {
      const isPending =
        ord.status === "To Deliver" || ord.status === "For Pickup";
      const isCompleted =
        ord.status === "Delivered" || ord.status === "Picked Up";
      const isCancelled = ord.status === "Cancelled";

      if (queueTab === "pending" && !isPending) {
        return false;
      }
      if (queueTab === "completed" && !isCompleted) {
        return false;
      }
      if (queueTab === "cancelled" && !isCancelled) {
        return false;
      }
      if (typeFilter !== "all" && ord.fulfillment_type !== typeFilter) {
        return false;
      }
      if (!q) {
        return true;
      }

      const haystack = [
        ord.order_code,
        ord.customer_name_snapshot,
        ord.product_name_snapshot,
        ord.variant_snapshot,
        ord.delivery_address,
        ord.notes,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [fulfillmentOrders, queueTab, typeFilter, searchQuery]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return transactions.filter((tx) => {
      const isPending =
        tx.fulfillment_status === "To Deliver" ||
        tx.fulfillment_status === "For Pickup";

      if (queueTab === "pending" && !isPending) {
        return false;
      }
      if (queueTab === "completed" && isPending) {
        return false;
      }
      if (queueTab === "cancelled") {
        return false;
      }
      if (typeFilter !== "all" && tx.fulfillment_type !== typeFilter) {
        return false;
      }

      if (!q) {
        return true;
      }

      const haystack = [
        tx.transaction_code,
        tx.customer_name_snapshot,
        tx.delivery_address,
        tx.fulfillment_notes,
        tx.items_summary,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [transactions, queueTab, typeFilter, searchQuery]);

  return (
    <div className="space-y-3.5">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.05em] text-slate-500 uppercase dark:text-slate-400">
            Personal Dispatch &amp; Handover
          </p>
          <h1 className="mt-0.5 text-lg font-bold tracking-tight sm:text-xl">
            Delivery &amp; Pickup
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            disabled={ordersMigrationPending}
            onClick={() => {
              setActionError(null);
              setCreateModalOpen(true);
            }}
          >
            <PlusIcon className="h-3.5 w-3.5" />
            <span>Add Delivery / Pickup</span>
          </Button>

          <div className="inline-flex rounded-lg border border-slate-200/90 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setQueueTab("pending")}
              className={[
                "min-h-8 cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                queueTab === "pending"
                  ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-300",
              ].join(" ")}
            >
              Pending ({counts.pendingTotal})
            </button>
            <button
              type="button"
              onClick={() => setQueueTab("completed")}
              className={[
                "min-h-8 cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                queueTab === "completed"
                  ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-300",
              ].join(" ")}
            >
              Completed ({counts.completedTotal})
            </button>
            <button
              type="button"
              onClick={() => setQueueTab("cancelled")}
              className={[
                "min-h-8 cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                queueTab === "cancelled"
                  ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-300",
              ].join(" ")}
            >
              Cancelled ({counts.cancelled})
            </button>
          </div>
        </div>
      </div>

      {ordersMigrationPending ? (
        <Alert
          variant="warning"
          title="Milestone 6 Database Migration Required"
        >
          Run{" "}
          <code className="font-mono text-xs">
            supabase/migrations/0006_delivery_and_pickup.sql
          </code>{" "}
          in your Supabase SQL Editor to schedule standalone Delivery &amp;
          Pickup orders.
        </Alert>
      ) : null}

      {/* 4-Tile Bento KPI Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Pending Deliveries"
          value={String(counts.toDeliver)}
          accentTone={counts.toDeliver > 0 ? "amber" : "emerald"}
          helperText="To Deliver"
        />
        <StatCard
          label="Pending Pickups"
          value={String(counts.forPickup)}
          accentTone={counts.forPickup > 0 ? "amber" : "emerald"}
          helperText="For Pickup"
        />
        <StatCard
          label="Completed Deliveries"
          value={String(counts.delivered)}
          metricKind="actual"
          helperText="Delivered"
        />
        <StatCard
          label="Completed Pickups"
          value={String(counts.pickedUp)}
          metricKind="actual"
          helperText="Picked Up"
        />
      </section>

      {actionError ? (
        <Alert variant="error" title="Unable to update fulfillment">
          {actionError}
        </Alert>
      ) : null}

      {/* Filter Toolbar */}
      <Card className="p-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search TXN code, customer, address, items..."
              aria-label="Search fulfillment orders"
              className="block min-h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 py-2 pr-3 pl-9 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-emerald-400"
            />
          </div>

          <div className="inline-flex rounded-lg border border-slate-200/80 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950/70">
            {(
              [
                { value: "all", label: "All" },
                { value: "delivery", label: "Delivery" },
                { value: "pickup", label: "Pickup" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setTypeFilter(opt.value)}
                className={[
                  "min-h-8 cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                  typeFilter === opt.value
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-emerald-400"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400",
                ].join(" ")}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {filteredTransactions.length === 0 ? (
        <EmptyState
          icon={<FulfillmentIcon className="h-4 w-4" />}
          title={
            queueTab === "pending"
              ? "No pending deliveries or pickups"
              : "No completed fulfillments yet"
          }
          description={
            queueTab === "pending"
              ? "Delivery and pickup orders created from Sales will appear here independently of payment status."
              : "Orders marked Delivered or Picked Up will appear here with completion timestamps."
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredTransactions.map((tx) => {
            const fulfillmentMeta = getFulfillmentStatusMeta(
              tx.fulfillment_status
            );
            const payStatus = getUtangPaymentStatus({
              totalRevenue: tx.total_revenue,
              amountPaid: tx.amount_paid,
              dueDate: tx.due_date,
              todayYmd,
            });
            const payStatusMeta = getUtangStatusMeta(payStatus);

            const isDelivery = tx.fulfillment_type === "delivery";
            const isPending =
              tx.fulfillment_status === "To Deliver" ||
              tx.fulfillment_status === "For Pickup";

            return (
              <Card key={tx.id} className="flex flex-col justify-between p-4">
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                          {tx.transaction_code}
                        </span>
                        <Badge variant={fulfillmentMeta.variant} dot>
                          {fulfillmentMeta.label}
                        </Badge>
                        <Badge variant={payStatusMeta.variant}>
                          {payStatusMeta.label}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {tx.customer_name_snapshot ?? "Customer not specified"}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Ordered{" "}
                        {formatBusinessDateTime(tx.transaction_date, timezone)}
                      </p>
                    </div>

                    <span className="font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-slate-100">
                      {formatCurrency(tx.total_revenue, currencyCode)}
                    </span>
                  </div>

                  <p className="text-xs text-slate-700 dark:text-slate-300">
                    {tx.items_summary}
                  </p>

                  {tx.delivery_address || tx.fulfillment_notes ? (
                    <div className="bento-inset space-y-1 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                      {tx.delivery_address ? (
                        <p>
                          <strong className="text-slate-800 dark:text-slate-200">
                            Address:
                          </strong>{" "}
                          {tx.delivery_address}
                        </p>
                      ) : null}
                      {tx.fulfillment_notes ? (
                        <p>
                          <strong className="text-slate-800 dark:text-slate-200">
                            Notes:
                          </strong>{" "}
                          {tx.fulfillment_notes}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800/80">
                  <div className="text-[11px] text-slate-400">
                    {tx.fulfilled_at
                      ? `Completed ${formatBusinessDateTime(tx.fulfilled_at, timezone)}`
                      : isDelivery
                        ? "Personal delivery"
                        : "Personal pickup"}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setDetailTx(tx)}
                    >
                      <EyeIcon className="h-3.5 w-3.5" />
                      View
                    </Button>
                    {isPending ? (
                      <FulfillmentActionButton
                        transactionId={tx.id}
                        fulfillmentType={isDelivery ? "delivery" : "pickup"}
                        nextStatus={isDelivery ? "Delivered" : "Picked Up"}
                        label={
                          isDelivery ? "Mark Delivered" : "Mark Picked Up"
                        }
                        onError={(msg) => setActionError(msg)}
                      />
                    ) : null}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Scheduled Delivery & Pickup Orders (Milestone 6) */}
      {!ordersMigrationPending && filteredOrders.length > 0 ? (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold tracking-[0.05em] text-slate-500 uppercase dark:text-slate-400">
              Scheduled Orders ({filteredOrders.length})
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {filteredOrders.map((ord) => {
              const isPending =
                ord.status === "To Deliver" || ord.status === "For Pickup";
              const statusVariant =
                ord.status === "Delivered" || ord.status === "Picked Up"
                  ? "success"
                  : ord.status === "Cancelled"
                    ? "danger"
                    : "warning";

              return (
                <Card key={ord.id} className="space-y-2.5 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                          {ord.order_code}
                        </span>
                        <Badge variant={statusVariant} dot>
                          {ord.status}
                        </Badge>
                        <Badge
                          variant={
                            ord.payment_option === "utang"
                              ? "warning"
                              : "success"
                          }
                        >
                          {ord.payment_option === "utang" ? "Utang" : "Cash"}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {ord.customer_name_snapshot}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {ord.product_name_snapshot}
                        {ord.variant_snapshot ? ` · ${ord.variant_snapshot}` : ""}{" "}
                        × {ord.quantity}
                      </p>
                    </div>
                    <div className="text-right font-mono text-xs font-bold tabular-nums">
                      {formatCurrency(ord.estimated_total, currencyCode)}
                    </div>
                  </div>

                  {ord.delivery_address ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Address: {ord.delivery_address}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800/80">
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {formatBusinessDateTime(ord.created_at, timezone)}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setDetailOrder(ord)}
                      >
                        <EyeIcon className="h-3.5 w-3.5" />
                        <span>Details</span>
                      </Button>
                      {isPending ? (
                        <>
                          <CompleteScheduledOrderButton
                            orderId={ord.id}
                            label={
                              ord.fulfillment_type === "delivery"
                                ? "Mark Delivered"
                                : "Mark Picked Up"
                            }
                            onError={(msg) => setActionError(msg)}
                          />
                          <CancelScheduledOrderButton
                            orderId={ord.id}
                            onError={(msg) => setActionError(msg)}
                          />
                        </>
                      ) : null}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </section>
      ) : null}

      <CreateFulfillmentOrderModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        products={products}
        customers={customers}
        currencyCode={currencyCode}
      />

      <Modal
        open={Boolean(detailOrder)}
        onClose={() => setDetailOrder(null)}
        title={detailOrder ? `Order ${detailOrder.order_code}` : "Order Details"}
        description={
          detailOrder
            ? `${detailOrder.fulfillment_type === "delivery" ? "Delivery" : "Pickup"} · ${detailOrder.payment_option === "utang" ? "Utang" : "Cash"}`
            : undefined
        }
      >
        {detailOrder ? (
          <div className="space-y-2.5 text-xs tabular-nums">
            <div className="flex justify-between">
              <span className="text-slate-500">Customer</span>
              <span className="font-semibold">
                {detailOrder.customer_name_snapshot}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Product</span>
              <span className="font-semibold">
                {detailOrder.product_name_snapshot}
                {detailOrder.variant_snapshot
                  ? ` · ${detailOrder.variant_snapshot}`
                  : ""}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Quantity</span>
              <span className="font-mono font-semibold">
                {detailOrder.quantity}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Estimated Total</span>
              <span className="font-mono font-bold">
                {formatCurrency(detailOrder.estimated_total, currencyCode)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Status</span>
              <Badge
                variant={
                  detailOrder.status === "Delivered" ||
                  detailOrder.status === "Picked Up"
                    ? "success"
                    : detailOrder.status === "Cancelled"
                      ? "danger"
                      : "warning"
                }
              >
                {detailOrder.status}
              </Badge>
            </div>
            {detailOrder.due_date ? (
              <div className="flex justify-between">
                <span className="text-slate-500">Due Date</span>
                <span className="font-mono">{detailOrder.due_date}</span>
              </div>
            ) : null}
            {detailOrder.delivery_address ? (
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Address</span>
                <span className="text-right">{detailOrder.delivery_address}</span>
              </div>
            ) : null}
            {detailOrder.notes ? (
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Notes</span>
                <span className="text-right">{detailOrder.notes}</span>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <SaleDetailModal
        transaction={detailTx}
        onClose={() => setDetailTx(null)}
        currencyCode={currencyCode}
        timezone={timezone}
        todayYmd={todayYmd}
      />
    </div>
  );
}
