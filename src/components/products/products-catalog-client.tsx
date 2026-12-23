"use client";

import { useMemo, useState } from "react";
import { StockAdjustmentModal } from "@/components/inventory/stock-adjustment-modal";
import { CategoryManagerModal } from "@/components/products/category-manager-modal";
import { ProductFormModal } from "@/components/products/product-form-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, StatCard } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  EditIcon,
  PlusIcon,
  ProductsIcon,
  SearchIcon,
  SlidersIcon,
  TagIcon,
} from "@/components/ui/icons";
import { formatCurrency } from "@/lib/format";
import {
  formatProductSubtitle,
  getProductStockHealth,
  getStockHealthBadge,
  type StockHealthState,
} from "@/lib/inventory/status";
import type { Product, ProductCategory } from "@/types/database";

export interface ProductsCatalogClientProps {
  products: Product[];
  categories: ProductCategory[];
  currencyCode: string;
  defaultLowStockThreshold: number;
}

type VisibilityFilter = "active" | "archived" | "all";
type StockFilter = "all" | "in_stock" | "low_stock" | "out_of_stock";

const STOCK_FILTER_PILLS: ReadonlyArray<{
  value: StockFilter;
  label: string;
}> = [
  { value: "all", label: "All" },
  { value: "in_stock", label: "Available" },
  { value: "low_stock", label: "Low" },
  { value: "out_of_stock", label: "Out" },
];

export function ProductsCatalogClient({
  products,
  categories,
  currencyCode,
  defaultLowStockThreshold,
}: ProductsCatalogClientProps) {
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");
  const [visibilityFilter, setVisibilityFilter] =
    useState<VisibilityFilter>("active");

  const [productModalOpen, setProductModalOpen] = useState<boolean>(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [categoryModalOpen, setCategoryModalOpen] = useState<boolean>(false);
  const [adjustModalOpen, setAdjustModalOpen] = useState<boolean>(false);
  const [adjustProductId, setAdjustProductId] = useState<string | null>(null);

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const cat of categories) {
      map.set(cat.id, cat.name);
    }
    return map;
  }, [categories]);

  const summary = useMemo(() => {
    let activeCount = 0;
    let lowCount = 0;
    let outCount = 0;
    let costedActiveCount = 0;
    let availableUnits = 0;
    let onHandUnits = 0;
    let reservedUnits = 0;

    for (const prod of products) {
      if (!prod.is_active) {
        continue;
      }
      activeCount += 1;
      availableUnits += prod.available_qty;
      onHandUnits += prod.on_hand_qty;
      reservedUnits += prod.reserved_qty;

      const health = getProductStockHealth(prod);
      if (health === "low_stock") {
        lowCount += 1;
      } else if (health === "out_of_stock") {
        outCount += 1;
      }
      if (prod.unit_cost !== null) {
        costedActiveCount += 1;
      }
    }

    return {
      activeCount,
      lowCount,
      outCount,
      attentionCount: lowCount + outCount,
      costedActiveCount,
      uncostedActiveCount: activeCount - costedActiveCount,
      availableUnits,
      onHandUnits,
      reservedUnits,
      activeCategoryCount: categories.filter((c) => c.is_active).length,
    };
  }, [products, categories]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return products.filter((prod) => {
      if (visibilityFilter === "active" && !prod.is_active) {
        return false;
      }
      if (visibilityFilter === "archived" && prod.is_active) {
        return false;
      }
      if (categoryFilter === "uncategorized" && prod.category_id !== null) {
        return false;
      }
      if (
        categoryFilter !== "all" &&
        categoryFilter !== "uncategorized" &&
        prod.category_id !== categoryFilter
      ) {
        return false;
      }

      const health: StockHealthState = getProductStockHealth(prod);
      if (stockFilter !== "all" && health !== stockFilter) {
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
        prod.category_id ? categoryNameById.get(prod.category_id) : "",
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [
    products,
    searchQuery,
    visibilityFilter,
    categoryFilter,
    stockFilter,
    categoryNameById,
  ]);

  function openAddProduct() {
    setEditingProduct(null);
    setProductModalOpen(true);
  }

  function openEditProduct(prod: Product) {
    setEditingProduct(prod);
    setProductModalOpen(true);
  }

  function openAdjustStock(productId: string | null) {
    setAdjustProductId(productId);
    setAdjustModalOpen(true);
  }

  return (
    <div className="space-y-3.5">
      {/* Compact Command Header & Primary Actions */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.05em] text-slate-500 uppercase dark:text-slate-400">
            Catalog Management
          </p>
          <h1 className="mt-0.5 text-lg font-bold tracking-tight sm:text-xl">
            Products
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setCategoryModalOpen(true)}
          >
            <TagIcon className="h-3.5 w-3.5" />
            <span>Categories</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => openAdjustStock(null)}
          >
            <SlidersIcon className="h-3.5 w-3.5" />
            <span>Adjust Stock</span>
          </Button>
          <Button type="button" onClick={openAddProduct}>
            <PlusIcon className="h-3.5 w-3.5" />
            <span>Add Product</span>
          </Button>
        </div>
      </div>

      {/* 4-Tile Bento KPI Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Active SKUs"
          value={String(summary.activeCount)}
          footerSlot={
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span>{products.length} total</span>
              <span>{summary.activeCategoryCount} categories</span>
            </div>
          }
        />
        <StatCard
          label="Available Units"
          value={String(summary.availableUnits)}
          metricKind="actual"
          footerSlot={
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span>OH: {summary.onHandUnits}</span>
              <span>Res: {summary.reservedUnits}</span>
            </div>
          }
        />
        <StatCard
          label="Restock Alerts"
          value={String(summary.attentionCount)}
          accentTone={
            summary.attentionCount === 0
              ? "emerald"
              : summary.outCount > 0
                ? "rose"
                : "amber"
          }
          footerSlot={
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span>Out: {summary.outCount}</span>
              <span>Low: {summary.lowCount}</span>
            </div>
          }
        />
        <StatCard
          label="Cost Coverage"
          value={`${summary.costedActiveCount}/${summary.activeCount}`}
          footerSlot={
            <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
              <span>
                {summary.uncostedActiveCount === 0
                  ? "All active SKUs costed"
                  : `${summary.uncostedActiveCount} missing cost`}
              </span>
            </div>
          }
        />
      </section>

      {/* Compact Bento Search & Filter Toolbar */}
      <Card className="p-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, brand, flavor, nicotine, SKU..."
              aria-label="Search products"
              className="block min-h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 py-2 pr-3 pl-9 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100 dark:focus:border-emerald-400"
            />
          </div>

          {/* 1-Tap Quick Stock Health Segment */}
          <div className="inline-flex rounded-lg border border-slate-200/80 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950/70">
            {STOCK_FILTER_PILLS.map((pill) => {
              const active = stockFilter === pill.value;
              return (
                <button
                  key={pill.value}
                  type="button"
                  onClick={() => setStockFilter(pill.value)}
                  className={[
                    "min-h-8 flex-1 cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
                    active
                      ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-emerald-400"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200",
                  ].join(" ")}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="min-h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-base text-slate-800 sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100"
            >
              <option value="all">All Categories</option>
              <option value="uncategorized">Uncategorized</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by visibility"
              value={visibilityFilter}
              onChange={(e) =>
                setVisibilityFilter(e.target.value as VisibilityFilter)
              }
              className="min-h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-base text-slate-800 sm:text-[13px] dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-100"
            >
              <option value="active">Active Only</option>
              <option value="archived">Archived Only</option>
              <option value="all">All Statuses</option>
            </select>
          </div>
        </div>
      </Card>

      {/* Product Listing */}
      {filteredProducts.length === 0 ? (
        <EmptyState
          icon={<ProductsIcon className="h-4 w-4" />}
          title={
            products.length === 0
              ? "Your product catalog is empty"
              : "No products match your filters"
          }
          description={
            products.length === 0
              ? "Add your first disposable, pod, e-liquid, or device to start tracking stock movements."
              : "Clear your search text or switch your category and stock filters."
          }
          action={
            products.length === 0 ? (
              <Button type="button" onClick={openAddProduct}>
                <PlusIcon className="h-3.5 w-3.5" />
                Add First Product
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          {/* Compact Bento Mobile Cards (< md) */}
          <div className="space-y-2.5 md:hidden">
            {filteredProducts.map((prod) => {
              const subtitle = formatProductSubtitle(prod);
              const health = getProductStockHealth(prod);
              const healthBadge = getStockHealthBadge(health);
              const catName = prod.category_id
                ? categoryNameById.get(prod.category_id)
                : null;

              return (
                <Card key={prod.id} className="space-y-2.5 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {catName ? (
                          <span className="font-medium">{catName}</span>
                        ) : null}
                        {prod.sku ? (
                          <span className="font-mono text-[10px] text-slate-400">
                            {catName ? "· " : ""}
                            {prod.sku}
                          </span>
                        ) : null}
                      </div>
                      <h3 className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">
                        {prod.name}
                      </h3>
                      {subtitle ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {subtitle}
                        </p>
                      ) : null}
                    </div>
                    <Badge variant={healthBadge.variant} dot>
                      {healthBadge.label}
                    </Badge>
                  </div>

                  <div className="bento-inset grid grid-cols-3 divide-x divide-slate-200/70 py-2 text-center text-xs dark:divide-slate-800">
                    <div>
                      <span className="block text-[10px] font-medium text-slate-500 uppercase dark:text-slate-400">
                        Avail
                      </span>
                      <span className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                        {prod.available_qty}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-medium text-slate-500 uppercase dark:text-slate-400">
                        Reserved
                      </span>
                      <span className="font-mono text-sm font-semibold text-slate-600 tabular-nums dark:text-slate-300">
                        {prod.reserved_qty}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-medium text-slate-500 uppercase dark:text-slate-400">
                        On-Hand
                      </span>
                      <span className="font-mono text-sm font-semibold text-slate-700 tabular-nums dark:text-slate-300">
                        {prod.on_hand_qty}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="text-xs tabular-nums">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {formatCurrency(prod.selling_price, currencyCode)}
                      </span>
                      <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">
                        {prod.unit_cost !== null
                          ? `Cost ${formatCurrency(prod.unit_cost, currencyCode)}`
                          : "Cost unset"}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => openAdjustStock(prod.id)}
                      >
                        <SlidersIcon className="h-3.5 w-3.5" />
                        Adjust
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openEditProduct(prod)}
                      >
                        <EditIcon className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* High-Density Fintech Desktop Table (md+) */}
          <Card className="hidden overflow-hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-semibold tracking-[0.05em] text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Product</th>
                    <th className="px-3 py-2.5">Category</th>
                    <th className="px-3 py-2.5 text-right">Price</th>
                    <th className="px-3 py-2.5 text-right">Unit Cost</th>
                    <th className="px-3 py-2.5 text-right">On-Hand</th>
                    <th className="px-3 py-2.5 text-right">Reserved</th>
                    <th className="px-3 py-2.5 text-right">Available</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredProducts.map((prod) => {
                    const subtitle = formatProductSubtitle(prod);
                    const health = getProductStockHealth(prod);
                    const healthBadge = getStockHealthBadge(health);
                    const catName = prod.category_id
                      ? categoryNameById.get(prod.category_id)
                      : "—";

                    return (
                      <tr
                        key={prod.id}
                        className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/35"
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {prod.name}
                            </span>
                            {prod.sku ? (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                {prod.sku}
                              </span>
                            ) : null}
                          </div>
                          {subtitle ? (
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {subtitle}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                          {catName}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                          {formatCurrency(prod.selling_price, currencyCode)}
                        </td>
                        <td className="px-3 py-2.5 text-right text-xs tabular-nums">
                          {prod.unit_cost !== null ? (
                            <span className="text-slate-600 dark:text-slate-300">
                              {formatCurrency(prod.unit_cost, currencyCode)}
                            </span>
                          ) : (
                            <span className="text-amber-700 dark:text-amber-400">
                              Unset
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs font-medium tabular-nums">
                          {prod.on_hand_qty}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                          {prod.reserved_qty}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-xs font-bold tabular-nums">
                          {prod.available_qty}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge variant={healthBadge.variant} dot>
                            {healthBadge.label}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => openAdjustStock(prod.id)}
                            >
                              Adjust
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => openEditProduct(prod)}
                              aria-label={`Edit ${prod.name}`}
                            >
                              <EditIcon className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      <ProductFormModal
        open={productModalOpen}
        onClose={() => setProductModalOpen(false)}
        product={editingProduct}
        categories={categories}
        currencyCode={currencyCode}
        defaultLowStockThreshold={defaultLowStockThreshold}
      />

      <CategoryManagerModal
        open={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        categories={categories}
      />

      <StockAdjustmentModal
        open={adjustModalOpen}
        onClose={() => {
          setAdjustModalOpen(false);
          setAdjustProductId(null);
        }}
        products={products}
        initialProductId={adjustProductId}
        currencyCode={currencyCode}
      />
    </div>
  );
}
