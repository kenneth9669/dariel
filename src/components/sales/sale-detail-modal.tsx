"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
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

export interface SaleDetailModalProps {
  transaction: SaleTransactionWithItems | null;
  onClose: () => void;
  currencyCode: string;
  timezone: string;
  todayYmd: string;
  onRecordPayment?: (tx: SaleTransactionWithItems) => void;
}

export function SaleDetailModal({
  transaction,
  onClose,
  currencyCode,
  timezone,
  todayYmd,
  onRecordPayment,
}: SaleDetailModalProps) {
  if (!transaction) {
    return null;
  }

  const methodMeta = getPaymentMethodMeta(transaction.payment_method);
  const remaining = calculateRemainingBalance(
    transaction.total_revenue,
    transaction.amount_paid
  );
  const paymentStatus = getUtangPaymentStatus({
    totalRevenue: transaction.total_revenue,
    amountPaid: transaction.amount_paid,
    dueDate: transaction.due_date,
    todayYmd,
  });
  const paymentStatusMeta = getUtangStatusMeta(paymentStatus);
  const fulfillmentMeta = getFulfillmentStatusMeta(
    transaction.fulfillment_status
  );

  return (
    <Modal
      open={Boolean(transaction)}
      onClose={onClose}
      title={`Transaction ${transaction.transaction_code}`}
      description={`${formatBusinessDateTime(transaction.transaction_date, timezone)} · ${transaction.total_quantity} unit(s) sold`}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-3.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={paymentStatusMeta.variant} dot>
              {paymentStatusMeta.label}
            </Badge>
            <Badge variant={methodMeta.variant}>{methodMeta.label}</Badge>
            <Badge variant={fulfillmentMeta.variant}>
              {fulfillmentMeta.label}
            </Badge>
            {!transaction.has_complete_cost ? (
              <Badge variant="warning">Cost Incomplete (Est.)</Badge>
            ) : null}
          </div>
          <span className="font-mono text-[11px] text-slate-400">
            {transaction.item_count} SKU(s)
          </span>
        </div>

        {/* Customer & Fulfillment Metadata */}
        {transaction.customer_name_snapshot ||
        transaction.fulfillment_type !== "walk_in" ||
        transaction.due_date ? (
          <div className="bento-inset grid grid-cols-1 gap-2 p-3 sm:grid-cols-2">
            {transaction.customer_name_snapshot ? (
              <div>
                <span className="block text-[10px] font-semibold text-slate-400 uppercase">
                  Customer
                </span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {transaction.customer_name_snapshot}
                </span>
              </div>
            ) : null}

            {transaction.due_date ? (
              <div>
                <span className="block text-[10px] font-semibold text-slate-400 uppercase">
                  Credit Due Date
                </span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {transaction.due_date}
                </span>
              </div>
            ) : null}

            {transaction.delivery_address ? (
              <div className="sm:col-span-2">
                <span className="block text-[10px] font-semibold text-slate-400 uppercase">
                  Delivery Address
                </span>
                <span className="text-slate-700 dark:text-slate-300">
                  {transaction.delivery_address}
                </span>
              </div>
            ) : null}

            {transaction.fulfillment_notes ? (
              <div className="sm:col-span-2">
                <span className="block text-[10px] font-semibold text-slate-400 uppercase">
                  Fulfillment Notes
                </span>
                <span className="text-slate-700 dark:text-slate-300">
                  {transaction.fulfillment_notes}
                </span>
              </div>
            ) : null}

            {transaction.fulfilled_at ? (
              <div className="sm:col-span-2">
                <span className="block text-[10px] font-semibold text-slate-400 uppercase">
                  Fulfillment Completed
                </span>
                <span className="text-slate-700 dark:text-slate-300">
                  {formatBusinessDateTime(transaction.fulfilled_at, timezone)}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Itemized Historical Snapshot Breakdown */}
        <div className="overflow-hidden rounded-lg border border-slate-200/90 dark:border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2">Product Snapshot</th>
                <th className="px-2.5 py-2 text-right">Qty</th>
                <th className="px-2.5 py-2 text-right">Price</th>
                <th className="px-2.5 py-2 text-right">Cost</th>
                <th className="px-3 py-2 text-right">Subtotal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {transaction.items.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-3 py-3 text-slate-600 dark:text-slate-300"
                  >
                    {transaction.items_summary}
                  </td>
                </tr>
              ) : (
                transaction.items.map((item) => {
                  const sub = [
                    item.brand_snapshot,
                    item.variant_snapshot,
                    item.sku_snapshot ? `SKU ${item.sku_snapshot}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ");

                  return (
                    <tr key={item.id}>
                      <td className="px-3 py-2">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {item.product_name_snapshot}
                        </p>
                        {sub ? (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {sub}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-semibold tabular-nums">
                        {item.quantity}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                        {formatCurrency(item.unit_selling_price, currencyCode)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono text-slate-500 tabular-nums dark:text-slate-400">
                        {item.cost_recorded
                          ? formatCurrency(item.unit_cost_price, currencyCode)
                          : "Unset"}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                        <div>
                          {formatCurrency(item.line_revenue, currencyCode)}
                        </div>
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                          {item.cost_recorded
                            ? `GP ${formatCurrency(item.line_gross_profit, currencyCode)}`
                            : "Est."}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Financial & Utang Balance Summary */}
        <div className="bento-inset space-y-2 p-3 tabular-nums">
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">
              Total Sales Revenue
            </span>
            <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
              {formatCurrency(transaction.total_revenue, currencyCode)}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">
              Amount Paid
            </span>
            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
              {formatCurrency(transaction.amount_paid, currencyCode)}
            </span>
          </div>

          {remaining > 0 ? (
            <div className="flex items-center justify-between">
              <span className="font-semibold text-rose-700 dark:text-rose-400">
                Remaining Utang Balance
              </span>
              <span className="font-mono text-sm font-bold text-rose-700 dark:text-rose-400">
                {formatCurrency(remaining, currencyCode)}
              </span>
            </div>
          ) : null}

          <div className="flex items-center justify-between border-t border-slate-200/70 pt-2 dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400">
              COGS{" "}
              {!transaction.has_complete_cost ? "(Incomplete Cost Data)" : ""}
            </span>
            <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
              {formatCurrency(transaction.total_cogs, currencyCode)}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {transaction.has_complete_cost
                ? `Gross Profit (${transaction.gross_profit_margin.toFixed(2)}%)`
                : `Est. Gross Profit (${transaction.gross_profit_margin.toFixed(2)}%)`}
            </span>
            <span
              className={[
                "font-mono text-sm font-bold",
                transaction.gross_profit >= 0
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-rose-700 dark:text-rose-400",
              ].join(" ")}
            >
              {formatCurrency(transaction.gross_profit, currencyCode)}
            </span>
          </div>

          {transaction.payment_method === "cash" &&
          transaction.cash_received !== null ? (
            <div className="space-y-1 border-t border-slate-200/70 pt-2 dark:border-slate-800">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">
                  Cash Received
                </span>
                <span className="font-mono font-semibold">
                  {formatCurrency(transaction.cash_received, currencyCode)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">
                  Change Given
                </span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(transaction.change_given ?? 0, currencyCode)}
                </span>
              </div>
            </div>
          ) : null}
        </div>

        {transaction.notes ? (
          <div className="bento-inset px-3 py-2 text-slate-600 dark:text-slate-300">
            <span className="font-semibold">Note: </span>
            {transaction.notes}
          </div>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          {remaining > 0 && onRecordPayment ? (
            <Button
              type="button"
              onClick={() => {
                const tx = transaction;
                onClose();
                onRecordPayment(tx);
              }}
            >
              Record Payment
            </Button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
