"use client";

import { useActionState, useMemo, useState } from "react";
import {
  createPurchaseAction,
  type PurchaseActionResult,
} from "@/actions/purchases";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Select, Textarea } from "@/components/ui/form-controls";
import { PlusIcon, TrashIcon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { evaluatePurchaseDraft } from "@/lib/finance/calculations";
import { formatCurrency } from "@/lib/format";
import { formatProductSubtitle } from "@/lib/inventory/status";
import type { Product, Supplier } from "@/types/database";

export interface NewPurchaseModalProps {
  open: boolean;
  onClose: () => void;
  products: Product[];
  suppliers: Supplier[];
  currencyCode: string;
}

interface DraftPurchaseLine {
  productId: string;
  quantityText: string;
  unitCostText: string;
}

const INITIAL_RESULT: PurchaseActionResult = {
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

function NewPurchaseForm({
  onClose,
  products,
  suppliers,
  currencyCode,
}: Omit<NewPurchaseModalProps, "open">) {
  const activeProducts = products.filter((p) => p.is_active);
  const activeSuppliers = suppliers.filter((s) => s.is_active);

  const [idempotencyKey] = useState<string>(() => createUuidToken());
  const [supplierId, setSupplierId] = useState<string>(
    activeSuppliers[0]?.id ?? ""
  );
  const [receiveImmediately, setReceiveImmediately] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>("");
  const [lines, setLines] = useState<DraftPurchaseLine[]>(() => {
    const first = activeProducts[0];
    if (!first) {
      return [];
    }
    return [
      {
        productId: first.id,
        quantityText: "10",
        unitCostText:
          first.unit_cost !== null ? String(first.unit_cost) : "0",
      },
    ];
  });

  const parsedLines = useMemo(
    () =>
      lines.map((l) => ({
        productId: l.productId,
        quantity: Number(l.quantityText),
        unitCost: Number(l.unitCostText),
      })),
    [lines]
  );

  const evaluation = useMemo(
    () => evaluatePurchaseDraft(parsedLines),
    [parsedLines]
  );

  const [state, formAction, isPending] = useActionState(
    async (prevState: PurchaseActionResult, formData: FormData) => {
      const result = await createPurchaseAction(prevState, formData);
      if (result.ok) {
        onClose();
      }
      return result;
    },
    INITIAL_RESULT
  );

  if (activeProducts.length === 0) {
    return (
      <div className="space-y-3.5">
        <Alert variant="info" title="No active products in catalog">
          Add products in the Products module before recording supplier
          purchases.
        </Alert>
        <Button type="button" variant="outline" fullWidth onClick={onClose}>
          Close
        </Button>
      </div>
    );
  }

  function addLine() {
    const unused =
      activeProducts.find(
        (p) => !lines.some((l) => l.productId === p.id)
      ) ?? activeProducts[0];
    if (!unused) {
      return;
    }
    setLines((prev) => [
      ...prev,
      {
        productId: unused.id,
        quantityText: "10",
        unitCostText:
          unused.unit_cost !== null ? String(unused.unit_cost) : "0",
      },
    ]);
  }

  function updateLine(index: number, patch: Partial<DraftPurchaseLine>) {
    setLines((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  }

  function removeLine(index: number) {
    setLines((prev) => prev.filter((_, idx) => idx !== index));
  }

  const itemsJson = JSON.stringify(parsedLines);

  return (
    <form action={formAction} className="space-y-3.5" noValidate>
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <input type="hidden" name="itemsJson" value={itemsJson} />
      <input
        type="hidden"
        name="receiveImmediately"
        value={receiveImmediately ? "true" : "false"}
      />

      {state.error ? (
        <Alert variant="error" title="Purchase not recorded">
          {state.error}
        </Alert>
      ) : null}

      <Select
        name="supplierId"
        label="Supplier (Optional)"
        value={supplierId}
        onChange={(e) => setSupplierId(e.target.value)}
        disabled={isPending}
      >
        <option value="">No supplier selected</option>
        {activeSuppliers.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </Select>

      {/* Multi-Product Purchase Line Items */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold tracking-tight text-slate-700 dark:text-slate-300">
            Purchase Items ({lines.length})
          </p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={addLine}
            disabled={isPending}
          >
            <PlusIcon className="h-3.5 w-3.5" />
            Add Item
          </Button>
        </div>

        <div className="max-h-72 space-y-2 overflow-y-auto pr-0.5">
          {lines.map((line, index) => {
            const lineSubtotal =
              Number(line.quantityText || 0) * Number(line.unitCostText || 0);

            return (
              <div
                key={`${index}-${line.productId}`}
                className="bento-inset space-y-2 p-2.5 text-xs"
              >
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Purchase item product"
                    value={line.productId}
                    disabled={isPending}
                    onChange={(e) => {
                      const nextProd = activeProducts.find(
                        (p) => p.id === e.target.value
                      );
                      updateLine(index, {
                        productId: e.target.value,
                        unitCostText:
                          nextProd && nextProd.unit_cost !== null
                            ? String(nextProd.unit_cost)
                            : line.unitCostText,
                      });
                    }}
                    className="min-h-9 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {activeProducts.map((p) => {
                      const sub = formatProductSubtitle(p);
                      return (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {sub ? ` (${sub})` : ""}
                        </option>
                      );
                    })}
                  </select>

                  {lines.length > 1 ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => removeLine(index)}
                      aria-label="Remove item"
                      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>

                <div className="grid grid-cols-3 items-end gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 uppercase">
                      Qty
                    </label>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      inputMode="numeric"
                      value={line.quantityText}
                      disabled={isPending}
                      onChange={(e) =>
                        updateLine(index, { quantityText: e.target.value })
                      }
                      className="mt-0.5 block min-h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs font-semibold tabular-nums dark:border-slate-800 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 uppercase">
                      Unit Cost ({currencyCode})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      value={line.unitCostText}
                      disabled={isPending}
                      onChange={(e) =>
                        updateLine(index, { unitCostText: e.target.value })
                      }
                      className="mt-0.5 block min-h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs font-semibold tabular-nums dark:border-slate-800 dark:bg-slate-950"
                    />
                  </div>
                  <div className="text-right">
                    <span className="block text-[10px] text-slate-400 uppercase">
                      Subtotal
                    </span>
                    <span className="font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-slate-100">
                      {formatCurrency(
                        Number.isFinite(lineSubtotal) ? lineSubtotal : 0,
                        currencyCode
                      )}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Receive Immediately Option */}
      <label className="bento-inset flex cursor-pointer items-start gap-2.5 p-3 text-xs">
        <input
          type="checkbox"
          checked={receiveImmediately}
          onChange={(e) => setReceiveImmediately(e.target.checked)}
          disabled={isPending}
          className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 accent-slate-900 dark:border-slate-700 dark:accent-emerald-500"
        />
        <div>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            Receive stock immediately
          </span>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {receiveImmediately
              ? "Stock will be added to inventory and product unit costs updated via MWAC right away."
              : "Saves as Ordered without adding stock until you click Receive Stock."}
          </p>
        </div>
      </label>

      <Textarea
        name="notes"
        label="Notes (Optional)"
        placeholder="Invoice number, batch details, or supplier notes..."
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        disabled={isPending}
      />

      <div className="bento-inset flex items-center justify-between p-3 text-xs tabular-nums">
        <span className="font-semibold text-slate-700 dark:text-slate-300">
          Purchase Total ({evaluation.totalQuantity} units)
        </span>
        <span className="font-mono text-base font-extrabold text-slate-900 dark:text-emerald-400">
          {formatCurrency(evaluation.totalCost, currencyCode)}
        </span>
      </div>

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
          disabled={Boolean(evaluation.error)}
        >
          {isPending
            ? "Saving..."
            : receiveImmediately
              ? "Confirm & Receive Stock"
              : "Save Purchase Order"}
        </Button>
      </div>
    </form>
  );
}

export function NewPurchaseModal({
  open,
  onClose,
  products,
  suppliers,
  currencyCode,
}: NewPurchaseModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record Supplier Purchase"
      description="Inventory increases only when stock is confirmed as received."
      maxWidthClass="max-w-xl"
    >
      {open ? (
        <NewPurchaseForm
          onClose={onClose}
          products={products}
          suppliers={suppliers}
          currencyCode={currencyCode}
        />
      ) : null}
    </Modal>
  );
}
