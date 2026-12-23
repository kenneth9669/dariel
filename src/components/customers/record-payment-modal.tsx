"use client";

import { useActionState, useState } from "react";
import {
  recordUtangPaymentAction,
  type UtangPaymentActionResult,
} from "@/actions/customers";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { calculateRemainingBalance } from "@/lib/finance/calculations";
import { formatCurrency } from "@/lib/format";
import { roundMoney, type SaleTransactionWithItems } from "@/lib/sales/calculations";

export interface RecordUtangPaymentModalProps {
  transaction: SaleTransactionWithItems | null;
  onClose: () => void;
  currencyCode: string;
}

const INITIAL_RESULT: UtangPaymentActionResult = {
  ok: false,
  error: null,
};

const METHODS: ReadonlyArray<{ value: "cash"; label: string }> = [
  { value: "cash", label: "Cash" },
];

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

function RecordPaymentForm({
  transaction,
  onClose,
  currencyCode,
}: {
  transaction: SaleTransactionWithItems;
  onClose: () => void;
  currencyCode: string;
}) {
  const remaining = calculateRemainingBalance(
    transaction.total_revenue,
    transaction.amount_paid
  );

  const [amountText, setAmountText] = useState<string>(String(remaining));
  const [paymentMethod, setPaymentMethod] = useState<"cash">("cash");
  const [notes, setNotes] = useState<string>("");
  const [idempotencyKey] = useState<string>(() => createUuidToken());

  const parsedAmount = Number(amountText);
  const isOverpayment =
    Number.isFinite(parsedAmount) && roundMoney(parsedAmount) > remaining;
  const isInvalidAmount =
    !amountText.trim() ||
    !Number.isFinite(parsedAmount) ||
    parsedAmount <= 0 ||
    isOverpayment;

  const [state, formAction, isPending] = useActionState(
    async (prevState: UtangPaymentActionResult, formData: FormData) => {
      const result = await recordUtangPaymentAction(prevState, formData);
      if (result.ok) {
        onClose();
      }
      return result;
    },
    INITIAL_RESULT
  );

  return (
    <form action={formAction} className="space-y-3.5" noValidate>
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <input type="hidden" name="transactionId" value={transaction.id} />
      <input type="hidden" name="paymentMethod" value={paymentMethod} />

      {state.error ? (
        <Alert variant="error" title="Payment not recorded">
          {state.error}
        </Alert>
      ) : null}

      <div className="bento-inset space-y-1.5 p-3 text-xs tabular-nums">
        <div className="flex items-center justify-between">
          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
            {transaction.transaction_code}
          </span>
          {transaction.customer_name_snapshot ? (
            <Badge variant="neutral">{transaction.customer_name_snapshot}</Badge>
          ) : null}
        </div>
        <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
          <span>Original Total</span>
          <span className="font-mono">
            {formatCurrency(transaction.total_revenue, currencyCode)}
          </span>
        </div>
        <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
          <span>Already Paid</span>
          <span className="font-mono text-emerald-700 dark:text-emerald-400">
            {formatCurrency(transaction.amount_paid, currencyCode)}
          </span>
        </div>
        <div className="flex items-center justify-between border-t border-slate-200/70 pt-1.5 dark:border-slate-800">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            Remaining Balance
          </span>
          <span className="font-mono text-sm font-bold text-rose-700 dark:text-rose-400">
            {formatCurrency(remaining, currencyCode)}
          </span>
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <label
            htmlFor="utang-payment-amount"
            className="text-xs font-semibold tracking-tight text-slate-700 dark:text-slate-300"
          >
            Payment Amount ({currencyCode}) *
          </label>
          <button
            type="button"
            disabled={isPending}
            onClick={() => setAmountText(String(remaining))}
            className="cursor-pointer rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Full Settlement ({formatCurrency(remaining, currencyCode)})
          </button>
        </div>
        <input
          id="utang-payment-amount"
          name="amount"
          type="number"
          min={0.01}
          max={remaining}
          step="0.01"
          inputMode="decimal"
          value={amountText}
          onChange={(e) => setAmountText(e.target.value)}
          required
          disabled={isPending}
          className="block min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-base font-semibold tabular-nums focus:border-slate-900 focus:outline-none sm:text-sm dark:border-slate-800 dark:bg-slate-950/70 dark:focus:border-emerald-400"
        />
        {isOverpayment ? (
          <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
            Amount cannot exceed remaining balance (
            {formatCurrency(remaining, currencyCode)}).
          </p>
        ) : null}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold tracking-tight text-slate-700 dark:text-slate-300">
            Payment Method
          </p>
          <Badge variant="success" dot>
            Cash Only
          </Badge>
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          {METHODS.map((m) => (
            <button
              key={m.value}
              type="button"
              disabled={isPending}
              onClick={() => setPaymentMethod(m.value)}
              className="min-h-9 cursor-pointer rounded-lg border border-slate-900 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <Input
        name="notes"
        label="Notes (Optional)"
        placeholder="Partial payment note, receipt note..."
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        disabled={isPending}
      />

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          isLoading={isPending}
          disabled={isInvalidAmount || remaining <= 0}
        >
          {isPending ? "Recording..." : "Confirm Payment"}
        </Button>
      </div>
    </form>
  );
}

export function RecordUtangPaymentModal({
  transaction,
  onClose,
  currencyCode,
}: RecordUtangPaymentModalProps) {
  return (
    <Modal
      open={Boolean(transaction)}
      onClose={onClose}
      title="Record Utang Payment"
      description="Applies a partial or full payment to this credit balance without altering sales revenue or stock."
    >
      {transaction ? (
        <RecordPaymentForm
          key={transaction.id}
          transaction={transaction}
          onClose={onClose}
          currencyCode={currencyCode}
        />
      ) : null}
    </Modal>
  );
}
