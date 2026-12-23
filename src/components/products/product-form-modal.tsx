"use client";

import { useActionState, useState } from "react";
import {
  createProductFlavorsAction,
  deleteProductAction,
  saveProductAction,
  type CatalogActionResult,
} from "@/actions/products";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, Textarea } from "@/components/ui/form-controls";
import { PlusIcon, TrashIcon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import type {
  AllowedProductCategory,
  Product,
  ProductCategory,
} from "@/types/database";

const CATEGORY_TABS: ReadonlyArray<AllowedProductCategory> = [
  "Dispo",
  "Battery",
  "Pods",
];

interface FlavorRow {
  id: number;
  flavor: string;
  quantity: string;
}

export interface ProductFormModalProps {
  open: boolean;
  onClose: () => void;
  product: Product | null;
  categories: ProductCategory[];
  currencyCode: string;
  defaultLowStockThreshold: number;
}

const INITIAL_RESULT: CatalogActionResult = {
  ok: false,
  error: null,
};

function SimplifiedAddProductForm({
  onClose,
}: {
  onClose: () => void;
}) {
  const [categoryName, setCategoryName] =
    useState<AllowedProductCategory>("Dispo");
  const [productName, setProductName] = useState<string>("");
  const [nextRowId, setNextRowId] = useState<number>(2);
  const [flavorRows, setFlavorRows] = useState<FlavorRow[]>([
    { id: 1, flavor: "", quantity: "" },
  ]);

  const [state, formAction, isPending] = useActionState(
    async (prevState: CatalogActionResult, formData: FormData) => {
      const result = await createProductFlavorsAction(prevState, formData);
      if (result.ok) {
        onClose();
      }
      return result;
    },
    INITIAL_RESULT
  );

  let totalQuantity = 0;
  for (const row of flavorRows) {
    const qty = Number(row.quantity);
    if (Number.isInteger(qty) && qty > 0) {
      totalQuantity += qty;
    }
  }

  const flavorsPayload = JSON.stringify(
    flavorRows.map((row) => ({
      flavor: row.flavor.trim(),
      quantity: row.quantity.trim() === "" ? 0 : Number(row.quantity),
    }))
  );

  const hasValidRow =
    flavorRows.length > 0 &&
    flavorRows.every((row) => {
      const qty = row.quantity.trim() === "" ? -1 : Number(row.quantity);
      return row.flavor.trim().length > 0 && Number.isInteger(qty) && qty >= 0;
    });

  function handleAddFlavorRow() {
    setFlavorRows((prev) => [
      ...prev,
      { id: nextRowId, flavor: "", quantity: "" },
    ]);
    setNextRowId((id) => id + 1);
  }

  function handleRemoveFlavorRow(id: number) {
    setFlavorRows((prev) =>
      prev.length > 1 ? prev.filter((row) => row.id !== id) : prev
    );
  }

  function handleUpdateFlavorRow(
    id: number,
    field: "flavor" | "quantity",
    value: string
  ) {
    setFlavorRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  }

  const canSubmit =
    productName.trim().length > 0 && hasValidRow && !isPending;

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <input type="hidden" name="categoryName" value={categoryName} />
      <input type="hidden" name="flavorsJson" value={flavorsPayload} />

      {state.error ? (
        <Alert variant="error" title="Unable to add product">
          {state.error}
        </Alert>
      ) : null}

      {/* Category Tabs: Dispo | Battery | Pods */}
      <div className="space-y-1.5">
        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
          Category
        </span>
        <div
          role="tablist"
          aria-label="Product category"
          className="grid grid-cols-3 gap-1.5"
        >
          {CATEGORY_TABS.map((tab) => {
            const active = categoryName === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={isPending}
                onClick={() => setCategoryName(tab)}
                className={[
                  "min-h-10 cursor-pointer rounded-lg border px-3 py-2 text-xs font-bold transition-colors",
                  active
                    ? "border-slate-900 bg-slate-900 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200 dark:hover:bg-slate-800",
                ].join(" ")}
              >
                {tab}
              </button>
            );
          })}
        </div>
      </div>

      {/* Product Name */}
      <Input
        id="simple-product-name"
        name="name"
        label="Product Name *"
        placeholder="e.g., Sample Disposable"
        value={productName}
        onChange={(e) => setProductName(e.target.value)}
        required
        disabled={isPending}
      />

      {/* Available Flavors & Individual Stock Quantities */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Available Flavors &amp; Quantity *
          </span>
          <Badge variant="success">Total quantity: {totalQuantity}</Badge>
        </div>

        <div className="space-y-2">
          {flavorRows.map((row, idx) => (
            <div
              key={row.id}
              className="grid grid-cols-12 items-end gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2 dark:border-slate-800 dark:bg-slate-900/50"
            >
              <div className="col-span-7 sm:col-span-8">
                <Input
                  id={`flavor-name-${row.id}`}
                  label={idx === 0 ? "Flavor" : `Flavor ${idx + 1}`}
                  placeholder="e.g., Strawberry, Mango, Grape"
                  value={row.flavor}
                  onChange={(e) =>
                    handleUpdateFlavorRow(row.id, "flavor", e.target.value)
                  }
                  disabled={isPending}
                  required
                />
              </div>

              <div className="col-span-3">
                <Input
                  id={`flavor-qty-${row.id}`}
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  label="Qty"
                  placeholder="0"
                  value={row.quantity}
                  onChange={(e) =>
                    handleUpdateFlavorRow(row.id, "quantity", e.target.value)
                  }
                  disabled={isPending}
                  required
                />
              </div>

              <div className="col-span-2 sm:col-span-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="Remove flavor row"
                  disabled={isPending || flavorRows.length === 1}
                  onClick={() => handleRemoveFlavorRow(row.id)}
                  className="h-10 w-full px-0 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400"
                >
                  <TrashIcon className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleAddFlavorRow}
          disabled={isPending}
        >
          <PlusIcon className="h-3.5 w-3.5" />
          <span>Add Flavor</span>
        </Button>
      </div>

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
            : `Add Product (${totalQuantity} unit${totalQuantity === 1 ? "" : "s"})`}
        </Button>
      </div>
    </form>
  );
}

function ProductFormBody({
  onClose,
  product,
  categories,
  currencyCode,
  defaultLowStockThreshold,
}: Omit<ProductFormModalProps, "open">) {
  const isEditing = Boolean(product);
  const [isActive, setIsActive] = useState<boolean>(
    product ? product.is_active : true
  );
  const [openingQty, setOpeningQty] = useState<string>("0");
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState<boolean>(false);

  const [deleteState, deleteFormAction, isDeleting] = useActionState(
    async (prevState: CatalogActionResult, formData: FormData) => {
      const result = await deleteProductAction(prevState, formData);
      if (result.ok) {
        setConfirmDeleteOpen(false);
        onClose();
      }
      return result;
    },
    INITIAL_RESULT
  );

  const [state, formAction, isPending] = useActionState(
    async (prevState: CatalogActionResult, formData: FormData) => {
      const result = await saveProductAction(prevState, formData);
      if (result.ok) {
        onClose();
      }
      return result;
    },
    INITIAL_RESULT
  );

  const availableCategories = categories.filter(
    (cat) => cat.is_active || cat.id === product?.category_id
  );

  const hasOpeningQty = !isEditing && Number(openingQty) > 0;
  const cannotArchiveDueToReservations = Boolean(
    product && product.reserved_qty > 0
  );

  return (
    <>
      <form action={formAction} className="space-y-3.5" noValidate>
      {product ? (
        <input type="hidden" name="productId" value={product.id} />
      ) : null}

      {state.error ? (
        <Alert variant="error" title="Unable to save product">
          {state.error}
        </Alert>
      ) : null}

      <Input
        name="name"
        label="Product Name *"
        placeholder="e.g., RELX Infinity Pod, OXVA Xlim Pro"
        defaultValue={product?.name ?? ""}
        required
        disabled={isPending}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          name="categoryId"
          label="Category"
          defaultValue={product?.category_id ?? ""}
          disabled={isPending}
        >
          <option value="">Uncategorized</option>
          {availableCategories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
              {!cat.is_active ? " (Archived)" : ""}
            </option>
          ))}
        </Select>

        <Input
          name="brand"
          label="Brand"
          placeholder="e.g., RELX, OXVA, Geekvape"
          defaultValue={product?.brand ?? ""}
          disabled={isPending}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          name="flavorOrVariant"
          label="Flavor / Variant"
          placeholder="e.g., Watermelon Ice, 0.6Ω, Black"
          defaultValue={product?.flavor_or_variant ?? ""}
          disabled={isPending}
        />

        <Input
          name="nicotineStrength"
          label="Nicotine Strength"
          placeholder="e.g., 5%, 3%, 3mg, 30mg"
          defaultValue={product?.nicotine_strength ?? ""}
          disabled={isPending}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          name="sellingPrice"
          type="number"
          min={0}
          step="0.01"
          inputMode="decimal"
          label={`Selling Price (${currencyCode}) *`}
          defaultValue={product ? String(product.selling_price) : ""}
          placeholder="0.00"
          required
          disabled={isPending}
        />

        <Input
          name="unitCost"
          type="number"
          min={0}
          step="0.01"
          inputMode="decimal"
          label={`Unit Cost (${currencyCode}, Optional)`}
          defaultValue={
            product && product.unit_cost !== null
              ? String(product.unit_cost)
              : ""
          }
          placeholder="Leave blank if unknown"
          hint="Blank preserves profitability guardrail"
          disabled={isPending}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          name="sku"
          label="SKU / Code (Optional)"
          placeholder="e.g., RLX-WMI-5"
          defaultValue={product?.sku ?? ""}
          disabled={isPending}
        />

        <Input
          name="lowStockThreshold"
          type="number"
          min={0}
          step={1}
          inputMode="numeric"
          label="Low-Stock Alert Threshold"
          defaultValue={String(
            product?.low_stock_threshold ?? defaultLowStockThreshold
          )}
          disabled={isPending}
        />
      </div>

      {!isEditing ? (
        <div className="bento-inset space-y-2.5 p-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Initial Opening Inventory (Optional)
            </p>
            <Badge variant="info">Logs Stock-In</Badge>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Input
              name="initialOnHandQty"
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              label="Opening On-Hand Units"
              value={openingQty}
              onChange={(e) => setOpeningQty(e.target.value)}
              disabled={isPending}
            />
            {hasOpeningQty ? (
              <Input
                name="initialStockReason"
                label="Opening Stock Note"
                defaultValue="Initial opening stock"
                disabled={isPending}
              />
            ) : null}
          </div>
        </div>
      ) : product ? (
        <div className="bento-inset space-y-2 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Ledger Balance (Use Adjust Stock to modify)
            </span>
            <div className="flex items-center gap-1.5 font-mono">
              <Badge variant="neutral">OH: {product.on_hand_qty}</Badge>
              <Badge variant="info">Res: {product.reserved_qty}</Badge>
              <Badge variant="success">Avail: {product.available_qty}</Badge>
            </div>
          </div>

          <input
            type="hidden"
            name="isActive"
            value={isActive ? "true" : "false"}
          />
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              disabled={isPending || cannotArchiveDueToReservations}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-900 dark:border-slate-700 dark:accent-emerald-500"
            />
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Active in product catalog
            </span>
          </label>
          {cannotArchiveDueToReservations ? (
            <p className="text-[11px] text-amber-700 dark:text-amber-300">
              Cannot archive while {product.reserved_qty} units are reserved for
              pending fulfillment.
            </p>
          ) : null}
        </div>
      ) : null}

      <Textarea
        name="notes"
        label="Notes (Optional)"
        placeholder="Pod compatibility, coil specs, or internal remarks..."
        defaultValue={product?.notes ?? ""}
        disabled={isPending}
      />

      <div className="flex flex-col-reverse gap-2 pt-1.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          {product ? (
            <Button
              type="button"
              variant="danger"
              onClick={() => setConfirmDeleteOpen(true)}
              disabled={isPending || isDeleting}
            >
              <TrashIcon className="h-3.5 w-3.5" />
              <span>Delete Product</span>
            </Button>
          ) : null}
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isPending || isDeleting}
          >
            Cancel
          </Button>
          <Button type="submit" isLoading={isPending} disabled={isDeleting}>
            {isPending
              ? "Saving..."
              : isEditing
                ? "Save Changes"
                : "Create Product"}
          </Button>
        </div>
      </div>
    </form>

      {product ? (
        <Modal
          open={confirmDeleteOpen}
          onClose={() => {
            if (!isDeleting) {
              setConfirmDeleteOpen(false);
            }
          }}
          title="Delete Product Permanently?"
          description={`Confirm permanent deletion of "${product.name}${product.flavor_or_variant ? ` (${product.flavor_or_variant})` : ""}".`}
        >
          <form action={deleteFormAction} className="space-y-3.5">
            <input type="hidden" name="productId" value={product.id} />

            {deleteState.error ? (
              <Alert variant="error" title="Deletion Blocked">
                {deleteState.error}
              </Alert>
            ) : null}

            <div className="rounded-lg border border-rose-200/80 bg-rose-50/70 p-3 text-xs text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
              <p className="font-semibold">
                This action cannot be undone.
              </p>
              <p className="mt-1">
                <strong>
                  {product.name}
                  {product.flavor_or_variant
                    ? ` · ${product.flavor_or_variant}`
                    : ""}
                </strong>{" "}
                can only be deleted if it has no on-hand/reserved stock, sales,
                stock movements, stock losses (Lugi), purchases, or fulfillment
                orders. Historical records are never cascade-deleted.
              </p>
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmDeleteOpen(false)}
                disabled={isDeleting}
              >
                Keep Product
              </Button>
              <Button
                type="submit"
                variant="danger"
                isLoading={isDeleting}
                disabled={isDeleting}
              >
                {isDeleting ? "Deleting..." : "Confirm Delete"}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </>
  );
}

export function ProductFormModal({
  open,
  onClose,
  product,
  categories,
  currencyCode,
  defaultLowStockThreshold,
}: ProductFormModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={product ? "Edit Product" : "Add New Product"}
      description={
        product
          ? "Update catalog details, pricing, and alert threshold."
          : "Select a category, enter the product name, and add flavors with quantities."
      }
      maxWidthClass="max-w-xl"
    >
      {open ? (
        product ? (
          <ProductFormBody
            key={product.id}
            onClose={onClose}
            product={product}
            categories={categories}
            currencyCode={currencyCode}
            defaultLowStockThreshold={defaultLowStockThreshold}
          />
        ) : (
          <SimplifiedAddProductForm key="create-product" onClose={onClose} />
        )
      ) : null}
    </Modal>
  );
}
