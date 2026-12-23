"use client";

import { useActionState, useState } from "react";
import {
  adjustInventoryAction,
  type InventoryActionResult,
} from "@/actions/inventory";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form-controls";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { formatProductSubtitle } from "@/lib/inventory/status";
import type { ManualStockMovementType, Product } from "@/types/database";

export interface StockAdjustmentModalProps {
  open: boolean;
  onClose: () => void;
  products: Product[];
  initialProductId?: string | null;
  currencyCode: string;
}

const INITIAL_RESULT: InventoryActionResult = {
  ok: false,
  error: null,
};

const MOVEMENT_TYPE_OPTIONS: ReadonlyArray<{
  value: ManualStockMovementType;
  label: string;
  helper: string;
}> = [
  {
    value: "stock_in",
    label: "Stock-In",
    helper: "Manual stock addition or opening restock (+)",
  },
  {
    value: "adjustment",
    label: "Adjustment",
    helper: "Physical recount gain (+) or shrinkage (-)",
  },
  {
    value: "damaged",
    label: "Damaged",
    helper: "Defective, leaking, or broken units (-)",
  },
  {
    value: "missing",
    label: "Missing",
    helper: "Unaccounted or lost units (-)",
  },
];

const QUICK_REASONS: Record<ManualStockMovementType, string[]> = {
  stock_in: ["Manual restock", "Opening inventory count", "Promo / sample stock"],
  adjustment: ["Physical audit recount", "Count correction"],
  damaged: ["Defective / leaking unit", "Damaged packaging"],
  missing: ["Audit shortage", "Missing during stock check"],
};

function StockAdjustmentForm({
  onClose,
  products,
  initialProductId,
  currencyCode,
}: Omit<StockAdjustmentModalProps, "open">) {
  const selectableProducts = products.filter(
    (p) => p.is_active || p.id === initialProductId
  );

  const defaultProdId = initialProductId ?? selectableProducts[0]?.id ?? "";

  const [selectedProductId, setSelectedProductId] =
    useState<string>(defaultProdId);
  const [movementType, setMovementType] =
    useState<ManualStockMovementType>("stock_in");
  const [adjustmentDirection, setAdjustmentDirection] = useState<
    "add" | "deduct"
  >("add");
  const [quantityText, setQuantityText] = useState<string>("1");
  const [reason, setReason] = useState<string>("");

  const selectedProduct = selectableProducts.find(
    (p) => p.id === selectedProductId
  );

  const parsedQty = Number.isInteger(Number(quantityText))
    ? Math.max(0, Number(quantityText))
    : 0;

  const signedDelta =
    movementType === "stock_in"
      ? parsedQty
      : movementType === "damaged" || movementType === "missing"
        ? -parsedQty
        : adjustmentDirection === "deduct"
          ? -parsedQty
          : parsedQty;

  const projectedOnHand = selectedProduct
    ? selectedProduct.on_hand_qty + signedDelta
    : 0;
  const projectedAvailable = selectedProduct
    ? projectedOnHand - selectedProduct.reserved_qty
    : 0;
  const violatesAvailableFloor = selectedProduct
    ? projectedAvailable < 0 || projectedOnHand < 0
    : false;

  const [state, formAction, isPending] = useActionState(
    async (prevState: InventoryActionResult, formData: FormData) => {
      const result = await adjustInventoryAction(prevState, formData);
      if (result.ok) {
        onClose();
      }
      return result;
    },
    INITIAL_RESULT
  );

  if (selectableProducts.length === 0) {
    return (
      <div className="space-y-3.5">
        <Alert variant="info" title="No active products yet">
          Add at least one product to the catalog before recording stock
          movements.
        </Alert>
        <Button type="button" variant="outline" fullWidth onClick={onClose}>
          Close
        </Button>
      </div>
    );
  }

  const activeMeta = MOVEMENT_TYPE_OPTIONS.find(
    (opt) => opt.value === movementType
  );

  return (
    <form action={formAction} className="space-y-3.5" noValidate>
      {state.error ? (
        <Alert variant="error" title="Unable to record movement">
          {state.error}
        </Alert>
      ) : null}

      <Select
        name="productId"
        label="Product"
        value={selectedProductId}
        onChange={(e) => setSelectedProductId(e.target.value)}
        disabled={isPending}
      >
        {selectableProducts.map((prod) => {
          const subtitle = formatProductSubtitle(prod);
          return (
            <option key={prod.id} value={prod.id}>
              {prod.name}
              {subtitle ? ` (${subtitle})` : ""} — Avail: {prod.available_qty}
            </option>
          );
        })}
      </Select>

      <div className="space-y-1">
        <p className="text-xs font-semibold tracking-tight text-slate-700 dark:text-slate-300">
          Movement Category
        </p>
        <input type="hidden" name="movementType" value={movementType} />
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {MOVEMENT_TYPE_OPTIONS.map((opt) => {
            const active = opt.value === movementType;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={isPending}
                onClick={() => setMovementType(opt.value)}
                className={[
                  "min-h-9 cursor-pointer rounded-lg border px-2.5 py-1.5 text-center text-xs font-semibold transition-colors",
                  active
                    ? "border-slate-900 bg-slate-900 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200 dark:hover:bg-slate-800",
                ].join(" ")}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
        {activeMeta ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {activeMeta.helper}
          </p>
        ) : null}
      </div>

      {movementType === "adjustment" ? (
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-tight text-slate-700 dark:text-slate-300">
            Adjustment Direction
          </p>
          <input
            type="hidden"
            name="adjustmentDirection"
            value={adjustmentDirection}
          />
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={isPending}
              onClick={() => setAdjustmentDirection("add")}
              className={[
                "min-h-9 cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold",
                adjustmentDirection === "add"
                  ? "border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-300"
                  : "border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-300",
              ].join(" ")}
            >
              + Increase On-Hand
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => setAdjustmentDirection("deduct")}
              className={[
                "min-h-9 cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold",
                adjustmentDirection === "deduct"
                  ? "border-rose-600 bg-rose-50 text-rose-800 dark:border-rose-500 dark:bg-rose-950/60 dark:text-rose-300"
                  : "border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-300",
              ].join(" ")}
            >
              − Decrease On-Hand
            </button>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          name="quantity"
          type="number"
          min={1}
          step={1}
          inputMode="numeric"
          label="Quantity (Units)"
          value={quantityText}
          onChange={(e) => setQuantityText(e.target.value)}
          required
          disabled={isPending}
        />

        {movementType === "stock_in" ? (
          <Input
            key={selectedProduct?.id ?? "cost"}
            name="unitCost"
            type="number"
            min={0}
            step="0.01"
            inputMode="decimal"
            label={`Unit Cost (${currencyCode}, Optional)`}
            defaultValue={
              selectedProduct?.unit_cost !== null &&
              selectedProduct?.unit_cost !== undefined
                ? String(selectedProduct.unit_cost)
                : ""
            }
            placeholder="Blank keeps current"
            hint="Updates Moving Weighted Average Cost"
            disabled={isPending}
          />
        ) : null}
      </div>

      {selectedProduct ? (
        <div
          className={[
            "rounded-lg border p-3 text-xs",
            violatesAvailableFloor
              ? "border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200"
              : "bento-inset text-slate-700 dark:text-slate-300",
          ].join(" ")}
        >
          <div className="flex items-center justify-between font-semibold">
            <span>Projected Balance</span>
            <span className="font-mono">
              {signedDelta >= 0 ? `+${signedDelta}` : signedDelta} u
            </span>
          </div>
          <div className="mt-1.5 grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
            <div>
              <span className="block font-sans text-[10px] text-slate-500 uppercase dark:text-slate-400">
                On-Hand
              </span>
              <span className="font-bold">
                {selectedProduct.on_hand_qty} → {projectedOnHand}
              </span>
            </div>
            <div>
              <span className="block font-sans text-[10px] text-slate-500 uppercase dark:text-slate-400">
                Reserved
              </span>
              <span className="font-semibold">
                {selectedProduct.reserved_qty}
              </span>
            </div>
            <div>
              <span className="block font-sans text-[10px] text-slate-500 uppercase dark:text-slate-400">
                Available
              </span>
              <span className="font-bold">
                {selectedProduct.available_qty} → {projectedAvailable}
              </span>
            </div>
          </div>
          {violatesAvailableFloor ? (
            <p className="mt-1.5 text-[11px] font-medium text-rose-700 dark:text-rose-300">
              Cannot reduce stock below reserved units (available stock would
              become negative).
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-1.5">
        <Input
          name="reason"
          type="text"
          label="Traceable Reason"
          placeholder="Explain why stock is changing..."
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
          disabled={isPending}
        />
        <div className="flex flex-wrap gap-1.5">
          {QUICK_REASONS[movementType].map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={isPending}
              onClick={() => setReason(preset)}
              className="cursor-pointer rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col-reverse gap-2 pt-1.5 sm:flex-row sm:justify-end">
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
          disabled={violatesAvailableFloor || parsedQty <= 0}
        >
          {isPending ? "Recording..." : "Confirm Movement"}
        </Button>
      </div>
    </form>
  );
}

export function StockAdjustmentModal({
  open,
  onClose,
  products,
  initialProductId,
  currencyCode,
}: StockAdjustmentModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record Stock Movement"
      description="Atomically updates product balances and appends an immutable ledger entry."
    >
      {open ? (
        <StockAdjustmentForm
          key={initialProductId ?? "default"}
          onClose={onClose}
          products={products}
          initialProductId={initialProductId}
          currencyCode={currencyCode}
        />
      ) : null}
    </Modal>
  );
}
