"use client";

import { useActionState, useState } from "react";
import {
  recordStockLossAction,
  type StockLossActionResult,
} from "@/actions/inventory";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form-controls";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { formatCurrency } from "@/lib/format";
import { formatProductSubtitle } from "@/lib/inventory/status";
import type { Product, StockLossType } from "@/types/database";

export interface StockLossModalProps {
  open: boolean;
  onClose: () => void;
  products: Product[];
  initialProductId?: string | null;
  currencyCode: string;
}

const INITIAL_RESULT: StockLossActionResult = {
  ok: false,
  error: null,
};

const LOSS_TYPE_OPTIONS: ReadonlyArray<{
  value: StockLossType;
  label: string;
  helper: string;
}> = [
  {
    value: "damaged",
    label: "Damaged",
    helper: "Defective, leaking, or broken item",
  },
  {
    value: "expired",
    label: "Expired",
    helper: "Past shelf life / unsellable stock",
  },
  {
    value: "missing",
    label: "Missing",
    helper: "Unaccounted shortage during audit",
  },
  {
    value: "lost",
    label: "Lost",
    helper: "Misplaced or confirmed lost unit",
  },
];

const QUICK_LOSS_REASONS: Record<StockLossType, string[]> = {
  damaged: ["Defective / leaking pod", "Damaged in handling"],
  expired: ["Expired stock write-off", "Past best-before date"],
  missing: ["Audit shortage", "Missing during stock check"],
  lost: ["Lost / misplaced item", "Unrecovered item"],
};

function generateIdempotencyKey(): string {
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

function StockLossForm({
  onClose,
  products,
  initialProductId,
  currencyCode,
}: Omit<StockLossModalProps, "open">) {
  const selectableProducts = products.filter(
    (p) => p.is_active || p.id === initialProductId
  );

  const defaultProdId = initialProductId ?? selectableProducts[0]?.id ?? "";

  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    generateIdempotencyKey()
  );
  const [selectedProductId, setSelectedProductId] =
    useState<string>(defaultProdId);
  const [lossType, setLossType] = useState<StockLossType>("damaged");
  const [quantityText, setQuantityText] = useState<string>("1");
  const [unitCostOverride, setUnitCostOverride] = useState<string>("");
  const [reason, setReason] = useState<string>("");

  const selectedProduct = selectableProducts.find(
    (p) => p.id === selectedProductId
  );

  const parsedQty = Number.isInteger(Number(quantityText))
    ? Math.max(0, Number(quantityText))
    : 0;

  const projectedOnHand = selectedProduct
    ? selectedProduct.on_hand_qty - parsedQty
    : 0;
  const projectedAvailable = selectedProduct
    ? selectedProduct.available_qty - parsedQty
    : 0;
  const exceedsAvailable = Boolean(
    selectedProduct && parsedQty > selectedProduct.available_qty
  );

  const productHasCost =
    selectedProduct !== undefined &&
    selectedProduct.unit_cost !== null &&
    Number.isFinite(Number(selectedProduct.unit_cost));

  const trimmedOverride = unitCostOverride.trim();
  const parsedOverride =
    trimmedOverride !== "" && Number.isFinite(Number(trimmedOverride))
      ? Number(trimmedOverride)
      : null;
  const overrideValid = parsedOverride === null || parsedOverride >= 0;

  const effectiveCost =
    parsedOverride !== null && parsedOverride >= 0
      ? parsedOverride
      : productHasCost
        ? Number(selectedProduct.unit_cost)
        : null;

  const estimatedLossAmount =
    effectiveCost !== null && parsedQty > 0
      ? Math.round(parsedQty * effectiveCost * 100) / 100
      : null;

  const [state, formAction, isPending] = useActionState<
    StockLossActionResult,
    FormData
  >(async (prev, formData) => {
    const res = await recordStockLossAction(prev, formData);
    if (res.ok) {
      setIdempotencyKey(generateIdempotencyKey());
      onClose();
    }
    return res;
  }, INITIAL_RESULT);

  const canSubmit =
    Boolean(selectedProduct) &&
    parsedQty > 0 &&
    !exceedsAvailable &&
    overrideValid &&
    reason.trim().length >= 3 &&
    !isPending;

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <input type="hidden" name="lossType" value={lossType} />

      {state.error ? (
        <Alert variant="error" title="Could not record stock loss">
          {state.error}
        </Alert>
      ) : null}

      <div className="rounded-lg border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
        Losses (lugi) are recorded at <strong>acquisition cost</strong> for
        unsold items only. They deduct stock once, log to the inventory ledger,
        and stay separate from Gross Profit so losses are never double-counted.
      </div>

      <Select
        id="loss-product"
        name="productId"
        label="Product"
        value={selectedProductId}
        onChange={(e) => {
          setSelectedProductId(e.target.value);
          setUnitCostOverride("");
        }}
        disabled={isPending || selectableProducts.length === 0}
        required
      >
        {selectableProducts.length === 0 ? (
          <option value="">No active products available</option>
        ) : (
          selectableProducts.map((p) => {
            const subtitle = formatProductSubtitle(p);
            return (
              <option key={p.id} value={p.id}>
                {p.name}
                {subtitle ? ` (${subtitle})` : ""} — {p.available_qty} avail
              </option>
            );
          })
        )}
      </Select>

      <div>
        <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
          Loss Type
        </span>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {LOSS_TYPE_OPTIONS.map((opt) => {
            const active = lossType === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setLossType(opt.value)}
                disabled={isPending}
                className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                  active
                    ? "border-rose-500 bg-rose-50 text-rose-900 dark:border-rose-500 dark:bg-rose-950/40 dark:text-rose-100"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                }`}
              >
                <div className="text-xs font-bold">{opt.label}</div>
                <div className="mt-0.5 text-[10px] leading-tight text-slate-500 dark:text-slate-400">
                  {opt.helper}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          id="loss-quantity"
          name="quantity"
          label="Quantity to Write Off"
          type="number"
          min={1}
          step={1}
          value={quantityText}
          onChange={(e) => setQuantityText(e.target.value)}
          disabled={isPending}
          required
        />

        <div>
          <Input
            id="loss-unit-cost"
            name="unitCost"
            label="Acquisition Cost / Unit (Optional)"
            type="number"
            min={0}
            step="0.01"
            placeholder={
              productHasCost
                ? String(Number(selectedProduct.unit_cost).toFixed(2))
                : "Not set on product"
            }
            value={unitCostOverride}
            onChange={(e) => setUnitCostOverride(e.target.value)}
            disabled={isPending}
          />
          {!overrideValid ? (
            <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
              Unit cost must be 0 or greater.
            </p>
          ) : null}
        </div>
      </div>

      {selectedProduct ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5 tabular-nums">
              <div className="text-slate-600 dark:text-slate-300">
                Current: <strong>{selectedProduct.on_hand_qty}</strong> OH ·{" "}
                <strong>{selectedProduct.reserved_qty}</strong> Res ·{" "}
                <strong>{selectedProduct.available_qty}</strong> Avail
              </div>
              <div
                className={
                  exceedsAvailable
                    ? "font-semibold text-rose-600 dark:text-rose-400"
                    : "text-slate-700 dark:text-slate-200"
                }
              >
                After loss: <strong>{projectedOnHand}</strong> OH ·{" "}
                <strong>{projectedAvailable}</strong> Avail
              </div>
            </div>

            <div className="text-right tabular-nums">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Recorded Loss (Lugi)
              </div>
              {estimatedLossAmount !== null ? (
                <div className="font-mono text-sm font-bold text-rose-700 dark:text-rose-400">
                  {formatCurrency(estimatedLossAmount, currencyCode)}
                </div>
              ) : (
                <Badge variant="warning">Cost Unset</Badge>
              )}
            </div>
          </div>

          {exceedsAvailable ? (
            <p className="mt-2 font-semibold text-rose-600 dark:text-rose-400">
              Quantity exceeds available stock ({selectedProduct.available_qty}
              ). Negative stock or deducting reserved units is not allowed.
            </p>
          ) : null}
        </div>
      ) : null}

      <div>
        <Input
          id="loss-reason"
          name="reason"
          label="Reason / Notes"
          type="text"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Describe why this stock is being written off (min. 3 characters)"
          disabled={isPending}
          minLength={3}
          maxLength={240}
          required
        />
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {QUICK_LOSS_REASONS[lossType].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setReason(preset)}
              disabled={isPending}
              className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[11px] text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" variant="danger" disabled={!canSubmit}>
          {isPending ? "Recording Loss..." : "Confirm Stock Loss"}
        </Button>
      </div>
    </form>
  );
}

export function StockLossModal({
  open,
  onClose,
  products,
  initialProductId,
  currencyCode,
}: StockLossModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record Stock Loss (Lugi)"
      description="Write off damaged, expired, missing, or lost inventory at acquisition cost."
    >
      {open ? (
        <StockLossForm
          key={`${initialProductId ?? "none"}-${open ? "open" : "closed"}`}
          onClose={onClose}
          products={products}
          initialProductId={initialProductId}
          currencyCode={currencyCode}
        />
      ) : null}
    </Modal>
  );
}
