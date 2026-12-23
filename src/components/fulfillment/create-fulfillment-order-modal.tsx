"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import {
  createFulfillmentOrderAction,
  type FulfillmentActionResult,
} from "@/actions/fulfillment";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form-controls";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { formatCurrency } from "@/lib/format";
import type { Customer, Product } from "@/types/database";

export interface CreateFulfillmentOrderModalProps {
  open: boolean;
  onClose: () => void;
  products: Product[];
  customers: Customer[];
  currencyCode: string;
}

const INITIAL_RESULT: FulfillmentActionResult = {
  ok: false,
  error: null,
};

function generateUuid(): string {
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

function CreateOrderForm({
  onClose,
  products,
  customers,
  currencyCode,
}: Omit<CreateFulfillmentOrderModalProps, "open">) {
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    generateUuid()
  );
  const [fulfillmentType, setFulfillmentType] = useState<"delivery" | "pickup">(
    "delivery"
  );
  const [paymentOption, setPaymentOption] = useState<"cash" | "utang">("cash");
  const [productId, setProductId] = useState<string>(products[0]?.id ?? "");
  const [quantityText, setQuantityText] = useState<string>("1");
  const [customerId, setCustomerId] = useState<string>("");
  const [customerName, setCustomerName] = useState<string>("");
  const [dueDate, setDueDate] = useState<string>("");
  const [deliveryAddress, setDeliveryAddress] = useState<string>("");
  const [notes, setNotes] = useState<string>("");

  const selectedProduct = products.find((p) => p.id === productId);
  const parsedQty = Number.isInteger(Number(quantityText))
    ? Math.max(0, Number(quantityText))
    : 0;
  const estimatedTotal = selectedProduct
    ? Math.round(parsedQty * Number(selectedProduct.selling_price) * 100) / 100
    : 0;

  const [state, formAction, isPending] = useActionState(
    async (prev: FulfillmentActionResult, formData: FormData) => {
      const res = await createFulfillmentOrderAction(prev, formData);
      if (res.ok) {
        setIdempotencyKey(generateUuid());
        onClose();
      }
      return res;
    },
    INITIAL_RESULT
  );

  const hasCustomer =
    paymentOption === "utang"
      ? Boolean(customerId)
      : Boolean(customerId || customerName.trim());

  const canSubmit =
    Boolean(selectedProduct) && parsedQty > 0 && hasCustomer && !isPending;

  return (
    <form action={formAction} className="space-y-3.5" noValidate>
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <input type="hidden" name="fulfillmentType" value={fulfillmentType} />
      <input type="hidden" name="paymentOption" value={paymentOption} />

      {state.error ? (
        <Alert variant="error" title="Could not schedule order">
          {state.error}
        </Alert>
      ) : null}

      <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
        Stock is validated and deducted <strong>only when fulfilled</strong>{" "}
        (Delivered or Picked Up). Cancelling a pending order does not deduct
        inventory or record a sale.
      </div>

      {/* Fulfillment Type & Payment Option */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
            Fulfillment Type
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {(["delivery", "pickup"] as const).map((type) => (
              <button
                key={type}
                type="button"
                disabled={isPending}
                onClick={() => setFulfillmentType(type)}
                className={[
                  "min-h-9 cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                  fulfillmentType === type
                    ? "border-slate-900 bg-slate-900 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200",
                ].join(" ")}
              >
                {type === "delivery" ? "Delivery" : "Pickup"}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1">
          <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
            Payment Option
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {(["cash", "utang"] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                disabled={isPending}
                onClick={() => setPaymentOption(opt)}
                className={[
                  "min-h-9 cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                  paymentOption === opt
                    ? opt === "utang"
                      ? "border-amber-600 bg-amber-500 text-slate-950 dark:border-amber-400 dark:bg-amber-400"
                      : "border-slate-900 bg-slate-900 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200",
                ].join(" ")}
              >
                {opt === "cash" ? "Cash" : "Utang"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Customer */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label
            htmlFor="fo-customer-select"
            className="text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            Customer {paymentOption === "utang" ? "*" : "(Select or enter name)"}
          </label>
          <Link
            href="/customers"
            className="text-[11px] font-semibold text-slate-600 hover:underline dark:text-emerald-400"
          >
            Customers →
          </Link>
        </div>
        <select
          id="fo-customer-select"
          name="customerId"
          value={customerId}
          onChange={(e) => {
            const val = e.target.value;
            setCustomerId(val);
            const found = customers.find((c) => c.id === val);
            if (found) {
              setCustomerName(found.name);
              if (found.address && !deliveryAddress) {
                setDeliveryAddress(found.address);
              }
            }
          }}
          disabled={isPending}
          className="block min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950"
        >
          <option value="">
            {paymentOption === "utang"
              ? "Select customer for Utang..."
              : "Walk-in / enter name below"}
          </option>
          {customers
            .filter((c) => c.is_active)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.contact_number ? ` (${c.contact_number})` : ""}
              </option>
            ))}
        </select>

        {paymentOption === "cash" && !customerId ? (
          <Input
            id="fo-customer-name"
            name="customerName"
            label="Customer Name *"
            placeholder="e.g., Juan Dela Cruz"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            disabled={isPending}
            required
          />
        ) : (
          <input type="hidden" name="customerName" value={customerName} />
        )}
      </div>

      {/* Product & Quantity */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
        <div className="sm:col-span-9">
          <Select
            id="fo-product-select"
            name="productId"
            label="Product & Flavor *"
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            disabled={isPending || products.length === 0}
            required
          >
            {products.length === 0 ? (
              <option value="">No active Dispo/Battery/Pods products</option>
            ) : (
              products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.flavor_or_variant ? ` · ${p.flavor_or_variant}` : ""} —{" "}
                  {formatCurrency(p.selling_price, currencyCode)} ({p.available_qty}{" "}
                  avail)
                </option>
              ))
            )}
          </Select>
        </div>
        <div className="sm:col-span-3">
          <Input
            id="fo-qty-input"
            name="quantity"
            type="number"
            min={1}
            step={1}
            label="Qty *"
            value={quantityText}
            onChange={(e) => setQuantityText(e.target.value)}
            disabled={isPending}
            required
          />
        </div>
      </div>

      {selectedProduct ? (
        <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs tabular-nums dark:border-slate-800 dark:bg-slate-900/50">
          <span className="text-slate-600 dark:text-slate-300">
            Current stock:{" "}
            <strong
              className={
                selectedProduct.available_qty < parsedQty
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-emerald-700 dark:text-emerald-400"
              }
            >
              {selectedProduct.available_qty} avail
            </strong>
          </span>
          <div className="flex items-center gap-2">
            <span className="text-slate-500 dark:text-slate-400">Est. Total:</span>
            <Badge variant="success">
              {formatCurrency(estimatedTotal, currencyCode)}
            </Badge>
          </div>
        </div>
      ) : null}

      {paymentOption === "utang" ? (
        <Input
          id="fo-due-date"
          name="dueDate"
          type="date"
          label="Payment Due Date (Optional)"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          disabled={isPending}
        />
      ) : null}

      {fulfillmentType === "delivery" ? (
        <Input
          id="fo-delivery-address"
          name="deliveryAddress"
          label="Delivery Address (Optional)"
          placeholder="Street / barangay / meetup landmark..."
          value={deliveryAddress}
          onChange={(e) => setDeliveryAddress(e.target.value)}
          disabled={isPending}
        />
      ) : null}

      <Input
        id="fo-notes"
        name="notes"
        label="Notes (Optional)"
        placeholder="Delivery time, special instructions..."
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        disabled={isPending}
      />

      <div className="flex flex-col-reverse gap-2 border-t border-slate-200 pt-3 sm:flex-row sm:justify-end dark:border-slate-800">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" isLoading={isPending} disabled={!canSubmit}>
          {isPending
            ? "Saving..."
            : `Add ${fulfillmentType === "delivery" ? "Delivery" : "Pickup"} Order`}
        </Button>
      </div>
    </form>
  );
}

export function CreateFulfillmentOrderModal({
  open,
  onClose,
  products,
  customers,
  currencyCode,
}: CreateFulfillmentOrderModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New Delivery or Pickup Order"
      description="Schedule a Cash or Utang order. Inventory deducts only when fulfilled."
      maxWidthClass="max-w-xl"
    >
      {open ? (
        <CreateOrderForm
          key="create-fulfillment-order"
          onClose={onClose}
          products={products}
          customers={customers}
          currencyCode={currencyCode}
        />
      ) : null}
    </Modal>
  );
}
