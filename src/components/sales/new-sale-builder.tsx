"use client";

import Link from "next/link";
import { useActionState, useMemo, useRef, useState } from "react";
import {
  createSaleAction,
  type ConfirmedSaleReceipt,
  type CreateSaleActionResult,
} from "@/actions/sales";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  CheckCircleIcon,
  MinusIcon,
  PlusIcon,
  ProductsIcon,
  SearchIcon,
  TransactionsIcon,
  TrashIcon,
} from "@/components/ui/icons";
import { formatCurrency } from "@/lib/format";
import { formatProductSubtitle } from "@/lib/inventory/status";
import {
  calculateCashChange,
  evaluateSaleDraft,
  getPaymentMethodMeta,
  roundMoney,
  type SaleCartLineInput,
} from "@/lib/sales/calculations";
import type {
  Customer,
  Product,
  ProductCategory,
} from "@/types/database";

export interface NewSaleBuilderProps {
  products: Product[];
  categories: ProductCategory[];
  customers: Customer[];
  currencyCode: string;
  onSaleConfirmed?: () => void;
}

const INITIAL_ACTION_STATE: CreateSaleActionResult = {
  ok: false,
  error: null,
  receipt: null,
};

const FULFILLMENT_TYPES: ReadonlyArray<{
  value: "delivery" | "pickup";
  label: string;
}> = [
  { value: "delivery", label: "Delivery" },
  { value: "pickup", label: "Pickup" },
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

export function NewSaleBuilder({
  products,
  categories,
  customers,
  currencyCode,
  onSaleConfirmed,
}: NewSaleBuilderProps) {
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [cartLines, setCartLines] = useState<SaleCartLineInput[]>([]);

  // Payment & Credit (Utang) State
  const [isCredit, setIsCredit] = useState<boolean>(false);
  const [customerId, setCustomerId] = useState<string>("");
  const [initialPaymentText, setInitialPaymentText] = useState<string>("0");
  const [dueDate, setDueDate] = useState<string>("");
  const [paymentMethod] = useState<"cash">("cash");
  const [cashReceivedText, setCashReceivedText] = useState<string>("");

  // Fulfillment State
  const [fulfillmentType, setFulfillmentType] = useState<"delivery" | "pickup">(
    "delivery"
  );
  const [deliveryAddress, setDeliveryAddress] = useState<string>("");
  const [fulfillmentNotes, setFulfillmentNotes] = useState<string>("");

  const [notes, setNotes] = useState<string>("");
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    createUuidToken()
  );
  const [lastReceipt, setLastReceipt] =
    useState<ConfirmedSaleReceipt | null>(null);
  const [stockNotice, setStockNotice] = useState<string | null>(null);

  const submitLockRef = useRef<boolean>(false);
  const checkoutSectionRef = useRef<HTMLDivElement | null>(null);

  const activeProducts = useMemo(
    () => products.filter((p) => p.is_active),
    [products]
  );

  const activeCustomers = useMemo(
    () => customers.filter((c) => c.is_active),
    [customers]
  );

  const catalogById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const customerById = useMemo(
    () => new Map(customers.map((c) => [c.id, c])),
    [customers]
  );

  const cartQtyByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of cartLines) {
      map.set(line.productId, line.quantity);
    }
    return map;
  }, [cartLines]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeProducts.filter((prod) => {
      if (categoryFilter !== "all" && prod.category_id !== categoryFilter) {
        return false;
      }
      if (!q) {
        return true;
      }
      const haystack = [
        prod.name,
        prod.brand,
        prod.flavor_or_variant,
        prod.nicotine_strength,
        prod.sku,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [activeProducts, categoryFilter, searchQuery]);

  const draftEvaluation = useMemo(() => {
    if (cartLines.length === 0) {
      return { totals: null, error: null };
    }
    return evaluateSaleDraft(cartLines, catalogById);
  }, [cartLines, catalogById]);

  const totalAmount = draftEvaluation.totals?.totalRevenue ?? 0;

  // Amount due right now (full total if paid sale; initialPayment if credit sale)
  const parsedInitialPayment = useMemo(() => {
    if (!isCredit) {
      return totalAmount;
    }
    const trimmed = initialPaymentText.trim();
    if (!trimmed) {
      return 0;
    }
    const num = Number(trimmed);
    return Number.isFinite(num) && num >= 0 ? roundMoney(num) : -1;
  }, [isCredit, initialPaymentText, totalAmount]);

  const isInitialPaymentInvalid =
    isCredit &&
    (parsedInitialPayment < 0 || parsedInitialPayment > totalAmount);

  const amountDueNow = isCredit
    ? Math.max(0, parsedInitialPayment)
    : totalAmount;
  const creditBalanceCreated = isCredit
    ? Math.max(0, roundMoney(totalAmount - amountDueNow))
    : 0;

  const needsPaymentMethod = !isCredit || amountDueNow > 0;

  const cashSummary = useMemo(
    () => calculateCashChange(amountDueNow, cashReceivedText),
    [amountDueNow, cashReceivedText]
  );

  const quickCashBills = useMemo(() => {
    if (amountDueNow <= 0) {
      return [];
    }
    const candidates = [
      amountDueNow,
      Math.ceil(amountDueNow / 100) * 100,
      Math.ceil(amountDueNow / 500) * 500,
      1000,
    ];
    const unique: number[] = [];
    for (const amount of candidates) {
      if (amount >= amountDueNow && !unique.includes(amount)) {
        unique.push(amount);
      }
    }
    return unique.slice(0, 4);
  }, [amountDueNow]);

  const [actionState, formAction, isPending] = useActionState(
    async (prevState: CreateSaleActionResult, formData: FormData) => {
      try {
        const result = await createSaleAction(prevState, formData);
        if (result.ok && result.receipt) {
          setLastReceipt(result.receipt);
          setCartLines([]);
          setIsCredit(false);
          setCustomerId("");
          setInitialPaymentText("0");
          setDueDate("");
          setCashReceivedText("");
          setFulfillmentType("delivery");
          setDeliveryAddress("");
          setFulfillmentNotes("");
          setNotes("");
          setStockNotice(null);
          setIdempotencyKey(createUuidToken());
          onSaleConfirmed?.();
        }
        return result;
      } finally {
        submitLockRef.current = false;
      }
    },
    INITIAL_ACTION_STATE
  );

  function handleCustomerSelect(nextCustomerId: string) {
    setCustomerId(nextCustomerId);
    const cust = customerById.get(nextCustomerId);
    if (cust?.address && !deliveryAddress.trim()) {
      setDeliveryAddress(cust.address);
    }
  }

  function addProductToCart(product: Product) {
    setStockNotice(null);
    if (product.available_qty <= 0) {
      setStockNotice(`"${product.name}" is currently out of stock.`);
      return;
    }

    const currentQty = cartQtyByProductId.get(product.id) ?? 0;
    if (currentQty >= product.available_qty) {
      setStockNotice(
        `Maximum available stock (${product.available_qty}) reached for "${product.name}".`
      );
      return;
    }

    setCartLines((prev) => {
      const existing = prev.find((l) => l.productId === product.id);
      if (existing) {
        return prev.map((l) =>
          l.productId === product.id ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [...prev, { productId: product.id, quantity: 1 }];
    });
  }

  function updateLineQuantity(productId: string, nextQuantity: number) {
    setStockNotice(null);
    const prod = catalogById.get(productId);
    if (!prod) {
      return;
    }

    if (nextQuantity <= 0) {
      removeLine(productId);
      return;
    }

    if (nextQuantity > prod.available_qty) {
      setStockNotice(
        `Only ${prod.available_qty} unit(s) of "${prod.name}" available.`
      );
      setCartLines((prev) =>
        prev.map((l) =>
          l.productId === productId
            ? { ...l, quantity: Math.max(1, prod.available_qty) }
            : l
        )
      );
      return;
    }

    setCartLines((prev) =>
      prev.map((l) =>
        l.productId === productId ? { ...l, quantity: nextQuantity } : l
      )
    );
  }

  function removeLine(productId: string) {
    setStockNotice(null);
    setCartLines((prev) => prev.filter((l) => l.productId !== productId));
  }

  const isCashInvalid =
    needsPaymentMethod &&
    paymentMethod === "cash" &&
    (cashReceivedText.trim() === "" || !cashSummary.isSufficient);

  const isCreditMissingCustomer = isCredit && !customerId;

  const canConfirmSale =
    !isPending &&
    cartLines.length > 0 &&
    Boolean(draftEvaluation.totals) &&
    !draftEvaluation.error &&
    !isInitialPaymentInvalid &&
    !isCreditMissingCustomer &&
    !isCashInvalid;

  const itemsJson = useMemo(() => JSON.stringify(cartLines), [cartLines]);

  return (
    <div className="space-y-3.5">
      {/* Confirmed Sale Receipt Banner */}
      {lastReceipt ? (
        <Card className="border-emerald-300/90 bg-emerald-50/70 p-3.5 dark:border-emerald-800/80 dark:bg-emerald-950/35">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <CheckCircleIcon className="mt-0.5 h-4.5 w-4.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
              <div className="text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-emerald-950 dark:text-emerald-100">
                    {lastReceipt.is_credit
                      ? "Credit Sale Confirmed"
                      : "Sale Confirmed"}{" "}
                    · {lastReceipt.transaction_code}
                  </span>
                  <Badge
                    variant={
                      getPaymentMethodMeta(lastReceipt.payment_method).variant
                    }
                  >
                    {getPaymentMethodMeta(lastReceipt.payment_method).label}
                  </Badge>
                  {lastReceipt.fulfillment_status ? (
                    <Badge variant="warning">
                      {lastReceipt.fulfillment_status}
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-0.5 text-emerald-900/90 tabular-nums dark:text-emerald-200/90">
                  Total{" "}
                  <strong>
                    {formatCurrency(lastReceipt.total_revenue, currencyCode)}
                  </strong>
                  {lastReceipt.is_credit
                    ? ` · Paid ${formatCurrency(lastReceipt.amount_paid, currencyCode)} · Utang ${formatCurrency(lastReceipt.remaining_balance, currencyCode)}`
                    : ""}
                  {lastReceipt.payment_method === "cash" &&
                  lastReceipt.change_given !== null
                    ? ` · Change Due ${formatCurrency(lastReceipt.change_given, currencyCode)}`
                    : ""}
                  {" · "}
                  {lastReceipt.has_complete_cost
                    ? "Gross Profit"
                    : "Est. Gross Profit"}{" "}
                  <strong>
                    {formatCurrency(lastReceipt.gross_profit, currencyCode)} (
                    {lastReceipt.gross_profit_margin.toFixed(1)}%)
                  </strong>
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setLastReceipt(null)}
            >
              Dismiss
            </Button>
          </div>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-start">
        {/* Left Bento Column (7 cols): Product Picker */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <div className="flex items-center gap-2">
              <ProductsIcon className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <h2 className="text-sm font-bold tracking-tight">
                Select Products
              </h2>
            </div>
            <span className="font-mono text-[11px] text-slate-400">
              {filteredProducts.length} SKU(s)
            </span>
          </CardHeader>

          <CardContent className="space-y-3">
            <div className="space-y-2">
              <div className="relative">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search product, brand, flavor, nicotine, SKU..."
                  aria-label="Search products to sell"
                  className="block min-h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 py-2 pr-3 pl-9 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-emerald-400"
                />
              </div>

              {categories.length > 0 ? (
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter("all")}
                    className={[
                      "shrink-0 cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
                      categoryFilter === "all"
                        ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300",
                    ].join(" ")}
                  >
                    All
                  </button>
                  {categories
                    .filter((c) => c.is_active)
                    .map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setCategoryFilter(cat.id)}
                        className={[
                          "shrink-0 cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
                          categoryFilter === cat.id
                            ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300",
                        ].join(" ")}
                      >
                        {cat.name}
                      </button>
                    ))}
                </div>
              ) : null}
            </div>

            {stockNotice ? (
              <Alert variant="warning">{stockNotice}</Alert>
            ) : null}

            {activeProducts.length === 0 ? (
              <EmptyState
                icon={<ProductsIcon className="h-4 w-4" />}
                title="No active products in catalog"
                description="Add products and stock in the Products or Inventory module before recording sales."
              />
            ) : filteredProducts.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No products match your search filter.
              </p>
            ) : (
              <div className="grid max-h-136 grid-cols-1 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-2">
                {filteredProducts.map((prod) => {
                  const subtitle = formatProductSubtitle(prod);
                  const inCartQty = cartQtyByProductId.get(prod.id) ?? 0;
                  const remainingAvail = prod.available_qty - inCartQty;
                  const isOut = prod.available_qty <= 0;

                  return (
                    <button
                      key={prod.id}
                      type="button"
                      disabled={isOut || isPending}
                      onClick={() => addProductToCart(prod)}
                      className={[
                        "flex flex-col justify-between rounded-lg border p-3 text-left transition-colors",
                        isOut
                          ? "cursor-not-allowed border-slate-200/60 bg-slate-50/50 opacity-55 dark:border-slate-800/60 dark:bg-slate-950/30"
                          : inCartQty > 0
                            ? "cursor-pointer border-emerald-500 bg-emerald-50/40 hover:bg-emerald-50/70 dark:border-emerald-500/80 dark:bg-emerald-950/25"
                            : "cursor-pointer border-slate-200/90 bg-white hover:border-slate-400 hover:bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-slate-700",
                      ].join(" ")}
                    >
                      <div className="flex w-full items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
                            {prod.name}
                          </p>
                          {subtitle ? (
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {subtitle}
                            </p>
                          ) : null}
                        </div>
                        {inCartQty > 0 ? (
                          <Badge variant="success">×{inCartQty}</Badge>
                        ) : null}
                      </div>

                      <div className="mt-2.5 flex w-full items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs tabular-nums dark:border-slate-800/80">
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {formatCurrency(prod.selling_price, currencyCode)}
                        </span>
                        <Badge
                          variant={
                            isOut
                              ? "danger"
                              : remainingAvail <= prod.low_stock_threshold
                                ? "warning"
                                : "neutral"
                          }
                        >
                          {isOut ? "0 Avail" : `${prod.available_qty} Avail`}
                        </Badge>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Right Bento Column (5 cols): Transaction, Credit/Utang & Fulfillment */}
        <div
          ref={checkoutSectionRef}
          className="lg:sticky lg:top-5 lg:col-span-5"
        >
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <TransactionsIcon className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                <h2 className="text-sm font-bold tracking-tight">
                  Current Transaction
                </h2>
              </div>
              {cartLines.length > 0 ? (
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => {
                    setCartLines([]);
                    setCashReceivedText("");
                    setInitialPaymentText("0");
                    setStockNotice(null);
                  }}
                  className="cursor-pointer text-xs font-semibold text-rose-600 hover:text-rose-700 dark:text-rose-400"
                >
                  Clear All
                </button>
              ) : null}
            </CardHeader>

            <CardContent>
              <form
                action={formAction}
                onSubmit={(event) => {
                  if (submitLockRef.current || !canConfirmSale) {
                    event.preventDefault();
                    return;
                  }
                  submitLockRef.current = true;
                }}
                className="space-y-3"
                noValidate
              >
                <input
                  type="hidden"
                  name="idempotencyKey"
                  value={idempotencyKey}
                />
                <input
                  type="hidden"
                  name="paymentMethod"
                  value={paymentMethod}
                />
                <input type="hidden" name="itemsJson" value={itemsJson} />
                <input
                  type="hidden"
                  name="isCredit"
                  value={isCredit ? "true" : "false"}
                />
                <input
                  type="hidden"
                  name="fulfillmentType"
                  value={fulfillmentType}
                />

                {actionState.error ? (
                  <Alert variant="error" title="Sale not recorded">
                    {actionState.error}
                  </Alert>
                ) : null}

                {draftEvaluation.error ? (
                  <Alert variant="error">{draftEvaluation.error}</Alert>
                ) : null}

                {/* Selected Items List */}
                {cartLines.length === 0 ? (
                  <div className="bento-inset px-4 py-6 text-center">
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      No items in transaction
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Tap products on the left to add them to this sale.
                    </p>
                  </div>
                ) : (
                  <ul className="max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200/80 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/40">
                    {cartLines.map((line) => {
                      const prod = catalogById.get(line.productId);
                      if (!prod) {
                        return null;
                      }
                      const subtitle = formatProductSubtitle(prod);
                      const lineSubtotal = prod.selling_price * line.quantity;

                      return (
                        <li
                          key={line.productId}
                          className="space-y-1.5 px-3 py-2 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                                {prod.name}
                              </p>
                              <p className="truncate text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                                {subtitle ? `${subtitle} · ` : ""}
                                {formatCurrency(prod.selling_price, currencyCode)}{" "}
                                ea · Avail {prod.available_qty}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={isPending}
                              onClick={() => removeLine(line.productId)}
                              aria-label={`Remove ${prod.name}`}
                              className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                            >
                              <TrashIcon className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() =>
                                  updateLineQuantity(
                                    line.productId,
                                    line.quantity - 1
                                  )
                                }
                                aria-label="Decrease quantity"
                                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center text-slate-600 hover:text-slate-900 dark:text-slate-300"
                              >
                                <MinusIcon className="h-3 w-3" />
                              </button>
                              <input
                                type="number"
                                min={1}
                                max={prod.available_qty}
                                step={1}
                                inputMode="numeric"
                                aria-label={`${prod.name} quantity`}
                                value={line.quantity}
                                disabled={isPending}
                                onChange={(e) => {
                                  const parsed = Number(e.target.value);
                                  if (Number.isInteger(parsed) && parsed > 0) {
                                    updateLineQuantity(line.productId, parsed);
                                  }
                                }}
                                className="h-7 w-11 border-x border-slate-200 bg-white text-center font-mono text-xs font-bold tabular-nums focus:outline-none dark:border-slate-800 dark:bg-slate-950"
                              />
                              <button
                                type="button"
                                disabled={
                                  isPending ||
                                  line.quantity >= prod.available_qty
                                }
                                onClick={() =>
                                  updateLineQuantity(
                                    line.productId,
                                    line.quantity + 1
                                  )
                                }
                                aria-label="Increase quantity"
                                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center text-slate-600 hover:text-slate-900 disabled:opacity-40 dark:text-slate-300"
                              >
                                <PlusIcon className="h-3 w-3" />
                              </button>
                            </div>

                            <span className="font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-slate-100">
                              {formatCurrency(lineSubtotal, currencyCode)}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {draftEvaluation.totals &&
                !draftEvaluation.totals.hasCompleteCost ? (
                  <Alert variant="warning">
                    {draftEvaluation.totals.uncostedLineCount} item(s) lack unit
                    cost in Products; profit figure is an{" "}
                    <strong>estimate</strong>.
                  </Alert>
                ) : null}

                {/* Payment Option: Cash vs Utang */}
                <div className="space-y-1">
                  <p className="text-xs font-semibold tracking-tight text-slate-700 dark:text-slate-300">
                    Payment Option
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => setIsCredit(false)}
                      className={[
                        "min-h-9 cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                        !isCredit
                          ? "border-slate-900 bg-slate-900 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200",
                      ].join(" ")}
                    >
                      Cash
                    </button>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => setIsCredit(true)}
                      className={[
                        "min-h-9 cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                        isCredit
                          ? "border-amber-600 bg-amber-500 text-slate-950 dark:border-amber-400 dark:bg-amber-400 dark:text-slate-950"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200",
                      ].join(" ")}
                    >
                      Utang
                    </button>
                  </div>
                </div>

                {/* Customer Selector (Required for Credit, Optional for Paid) */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="sale-customer-select"
                      className="text-xs font-semibold tracking-tight text-slate-700 dark:text-slate-300"
                    >
                      Customer {isCredit ? "*" : "(Optional)"}
                    </label>
                    <Link
                      href="/customers"
                      className="text-[11px] font-semibold text-slate-600 hover:underline dark:text-emerald-400"
                    >
                      Manage Customers →
                    </Link>
                  </div>
                  <select
                    id="sale-customer-select"
                    name="customerId"
                    value={customerId}
                    onChange={(e) => handleCustomerSelect(e.target.value)}
                    disabled={isPending}
                    className={[
                      "block min-h-10 w-full rounded-lg border px-3 py-2 text-base sm:text-[13px]",
                      "bg-white text-slate-900 dark:bg-slate-950/70 dark:text-slate-100",
                      isCreditMissingCustomer && cartLines.length > 0
                        ? "border-amber-400 dark:border-amber-500/70"
                        : "border-slate-200 dark:border-slate-800",
                    ].join(" ")}
                  >
                    <option value="">
                      {isCredit
                        ? "Select customer for utang..."
                        : "Unassigned"}
                    </option>
                    {activeCustomers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.contact_number ? ` (${c.contact_number})` : ""}
                      </option>
                    ))}
                  </select>
                  {isCredit && activeCustomers.length === 0 ? (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300">
                      Add a customer on the{" "}
                      <Link href="/customers" className="underline">
                        Customers
                      </Link>{" "}
                      page before creating a credit sale.
                    </p>
                  ) : null}
                </div>

                {/* Credit Details (Initial Payment & Due Date) */}
                {isCredit ? (
                  <div className="bento-inset grid grid-cols-1 gap-2.5 p-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="initial-payment-input"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Initial Payment ({currencyCode})
                      </label>
                      <input
                        id="initial-payment-input"
                        name="initialPayment"
                        type="number"
                        min={0}
                        max={totalAmount > 0 ? totalAmount : undefined}
                        step="0.01"
                        inputMode="decimal"
                        value={initialPaymentText}
                        onChange={(e) => setInitialPaymentText(e.target.value)}
                        disabled={isPending}
                        className="mt-1 block min-h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-sm font-semibold tabular-nums dark:border-slate-800 dark:bg-slate-950"
                      />
                      <p className="mt-0.5 text-[10px] text-slate-500 tabular-nums">
                        Utang balance:{" "}
                        <strong className="text-rose-600 dark:text-rose-400">
                          {formatCurrency(creditBalanceCreated, currencyCode)}
                        </strong>
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="utang-due-date"
                        className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                      >
                        Due Date (Optional)
                      </label>
                      <input
                        id="utang-due-date"
                        name="dueDate"
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        disabled={isPending}
                        className="mt-1 block min-h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                      />
                    </div>

                    {isInitialPaymentInvalid ? (
                      <p className="text-[11px] font-medium text-rose-600 sm:col-span-2 dark:text-rose-400">
                        Initial payment must be between 0 and{" "}
                        {formatCurrency(totalAmount, currencyCode)}.
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {/* Cash Tender (Shown when paying full Cash or partial initial Cash payment on Utang) */}
                {needsPaymentMethod ? (
                  <>
                    {paymentMethod === "cash" ? (
                      <div className="bento-inset space-y-2 p-3">
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="cash-received-input"
                            className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                          >
                            Cash Received ({currencyCode})
                          </label>
                          {quickCashBills.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {quickCashBills.map((bill, idx) => (
                                <button
                                  key={bill}
                                  type="button"
                                  disabled={isPending}
                                  onClick={() =>
                                    setCashReceivedText(String(bill))
                                  }
                                  className="cursor-pointer rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                                >
                                  {idx === 0 && bill === amountDueNow
                                    ? "Exact"
                                    : formatCurrency(bill, currencyCode)}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>

                        <input
                          id="cash-received-input"
                          name="cashReceived"
                          type="number"
                          min={0}
                          step="0.01"
                          inputMode="decimal"
                          placeholder="0.00"
                          value={cashReceivedText}
                          onChange={(e) => setCashReceivedText(e.target.value)}
                          disabled={isPending}
                          className="block min-h-10 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-base font-semibold tabular-nums focus:border-slate-900 focus:outline-none sm:text-sm dark:border-slate-800 dark:bg-slate-950 dark:focus:border-emerald-400"
                        />

                        {amountDueNow > 0 && cashReceivedText.trim() !== "" ? (
                          <div className="flex items-center justify-between pt-0.5 text-xs tabular-nums">
                            <span className="font-medium text-slate-600 dark:text-slate-300">
                              {cashSummary.isSufficient
                                ? "Change Due"
                                : "Amount Short"}
                            </span>
                            <span
                              className={[
                                "font-mono text-sm font-bold",
                                cashSummary.isSufficient
                                  ? "text-emerald-700 dark:text-emerald-400"
                                  : "text-rose-600 dark:text-rose-400",
                              ].join(" ")}
                            >
                              {formatCurrency(
                                cashSummary.isSufficient
                                  ? cashSummary.changeGiven
                                  : cashSummary.shortfall,
                                currencyCode
                              )}
                            </span>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                ) : null}

                {/* Fulfillment Selector (Delivery / Pickup) */}
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold tracking-tight text-slate-700 dark:text-slate-300">
                    Fulfillment Type
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {FULFILLMENT_TYPES.map((ft) => {
                      const active = fulfillmentType === ft.value;
                      return (
                        <button
                          key={ft.value}
                          type="button"
                          disabled={isPending}
                          onClick={() => setFulfillmentType(ft.value)}
                          className={[
                            "min-h-8 cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors",
                            active
                              ? "border-slate-900 bg-slate-900 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
                              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-200",
                          ].join(" ")}
                        >
                          {ft.label}
                        </button>
                      );
                    })}
                  </div>

                  {fulfillmentType === "delivery" ? (
                    <div className="bento-inset space-y-2 p-2.5">
                      <input
                        name="deliveryAddress"
                        type="text"
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                        disabled={isPending}
                        placeholder="Delivery address / meetup landmark (optional)..."
                        aria-label="Delivery address"
                        className="block min-h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                      />
                      <input
                        name="fulfillmentNotes"
                        type="text"
                        value={fulfillmentNotes}
                        onChange={(e) => setFulfillmentNotes(e.target.value)}
                        disabled={isPending}
                        placeholder="Delivery schedule / notes (optional)..."
                        aria-label="Delivery notes"
                        className="block min-h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                      />
                    </div>
                  ) : fulfillmentType === "pickup" ? (
                    <div className="bento-inset p-2.5">
                      <input
                        name="fulfillmentNotes"
                        type="text"
                        value={fulfillmentNotes}
                        onChange={(e) => setFulfillmentNotes(e.target.value)}
                        disabled={isPending}
                        placeholder="Pickup time / notes (optional)..."
                        aria-label="Pickup notes"
                        className="block min-h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                      />
                    </div>
                  ) : null}
                </div>

                {/* Optional Transaction Note */}
                <div>
                  <input
                    name="notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    disabled={isPending}
                    placeholder="Optional transaction note..."
                    aria-label="Transaction note"
                    className="block min-h-9 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-base placeholder:text-slate-400 focus:border-slate-900 focus:outline-none sm:text-xs dark:border-slate-800 dark:bg-slate-950/70 dark:focus:border-emerald-400"
                  />
                </div>

                {/* Totals & Profit Breakdown */}
                <div className="bento-inset space-y-1.5 p-3 text-xs tabular-nums">
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span>
                      Items ({draftEvaluation.totals?.totalQuantity ?? 0} units)
                    </span>
                    <span className="font-mono">
                      {formatCurrency(totalAmount, currencyCode)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span>
                      {draftEvaluation.totals?.hasCompleteCost === false
                        ? "Est. Profit (Incomplete Cost)"
                        : "Gross Profit"}{" "}
                      (
                      {(
                        draftEvaluation.totals?.grossProfitMargin ?? 0
                      ).toFixed(1)}
                      %)
                    </span>
                    <span className="font-mono text-emerald-700 dark:text-emerald-400">
                      {formatCurrency(
                        draftEvaluation.totals?.grossProfit ?? 0,
                        currencyCode
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-200/80 pt-2 dark:border-slate-800">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Total Amount
                    </span>
                    <span className="font-mono text-lg font-extrabold text-slate-900 dark:text-emerald-400">
                      {formatCurrency(totalAmount, currencyCode)}
                    </span>
                  </div>
                </div>

                <Button
                  type="submit"
                  size="lg"
                  fullWidth
                  isLoading={isPending}
                  disabled={!canConfirmSale}
                >
                  {isPending
                    ? "Recording Sale..."
                    : isCredit
                      ? `Confirm Credit Sale · ${formatCurrency(totalAmount, currencyCode)}`
                      : `Confirm Sale · ${formatCurrency(totalAmount, currencyCode)}`}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Mobile Floating Quick-Jump Bar when Cart has Items */}
      {cartLines.length > 0 ? (
        <div className="fixed inset-x-3.5 bottom-15 z-20 flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-white shadow-lg lg:hidden dark:border-emerald-500/40 dark:bg-slate-900">
          <div className="text-xs tabular-nums">
            <span className="font-semibold">
              {draftEvaluation.totals?.totalQuantity ?? 0} unit(s)
            </span>
            <span className="mx-1.5 opacity-50">·</span>
            <span className="font-mono font-bold text-emerald-400">
              {formatCurrency(totalAmount, currencyCode)}
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              checkoutSectionRef.current?.scrollIntoView({ behavior: "smooth" })
            }
            className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950"
          >
            Review &amp; Confirm
          </button>
        </div>
      ) : null}
    </div>
  );
}
