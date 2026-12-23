"use client";

import { useActionState, useState } from "react";
import {
  saveCategoryAction,
  type CatalogActionResult,
} from "@/actions/products";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EditIcon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import type { ProductCategory } from "@/types/database";

export interface CategoryManagerModalProps {
  open: boolean;
  onClose: () => void;
  categories: ProductCategory[];
}

const INITIAL_RESULT: CatalogActionResult = {
  ok: false,
  error: null,
};

function CategoryManagerBody({
  categories,
}: {
  categories: ProductCategory[];
}) {
  const [editingCategory, setEditingCategory] =
    useState<ProductCategory | null>(null);
  const [name, setName] = useState<string>("");
  const [sortOrder, setSortOrder] = useState<string>(
    String((categories.length + 1) * 10)
  );
  const [isActive, setIsActive] = useState<boolean>(true);

  function resetToCreate() {
    setEditingCategory(null);
    setName("");
    setSortOrder(String((categories.length + 1) * 10));
    setIsActive(true);
  }

  function selectForEdit(cat: ProductCategory) {
    setEditingCategory(cat);
    setName(cat.name);
    setSortOrder(String(cat.sort_order));
    setIsActive(cat.is_active);
  }

  const [state, formAction, isPending] = useActionState(
    async (prevState: CatalogActionResult, formData: FormData) => {
      const result = await saveCategoryAction(prevState, formData);
      if (result.ok) {
        resetToCreate();
      }
      return result;
    },
    INITIAL_RESULT
  );

  return (
    <div className="space-y-4">
      <form
        action={formAction}
        className="bento-inset space-y-3 p-3"
        noValidate
      >
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-semibold tracking-[0.05em] text-slate-600 uppercase dark:text-slate-300">
            {editingCategory ? "Edit Category" : "New Category"}
          </p>
          {editingCategory ? (
            <button
              type="button"
              onClick={resetToCreate}
              className="cursor-pointer text-xs font-semibold text-slate-600 underline hover:text-slate-900 dark:text-slate-400"
            >
              Switch to New
            </button>
          ) : null}
        </div>

        {editingCategory ? (
          <input type="hidden" name="categoryId" value={editingCategory.id} />
        ) : null}

        {state.error ? <Alert variant="error">{state.error}</Alert> : null}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Input
              name="name"
              label="Category Name"
              placeholder="e.g., Disposables"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              disabled={isPending}
            />
          </div>
          <Input
            name="sortOrder"
            type="number"
            step={1}
            inputMode="numeric"
            label="Order"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value)}
            disabled={isPending}
          />
        </div>

        <input
          type="hidden"
          name="isActive"
          value={isActive ? "true" : "false"}
        />
        {editingCategory ? (
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              disabled={isPending}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-900 dark:border-slate-700 dark:accent-emerald-500"
            />
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Active category
            </span>
          </label>
        ) : null}

        <div className="flex justify-end">
          <Button type="submit" size="sm" isLoading={isPending}>
            {editingCategory ? "Update Category" : "Add Category"}
          </Button>
        </div>
      </form>

      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold tracking-[0.05em] text-slate-500 uppercase">
          Categories ({categories.length})
        </p>
        {categories.length === 0 ? (
          <p className="text-xs text-slate-500">No categories created yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200/90 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {categories.map((cat) => (
              <li
                key={cat.id}
                className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]"
              >
                <div className="min-w-0">
                  <span className="font-semibold">{cat.name}</span>
                  <span className="ml-2 font-mono text-[11px] text-slate-400">
                    #{cat.sort_order}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge variant={cat.is_active ? "success" : "neutral"} dot>
                    {cat.is_active ? "Active" : "Archived"}
                  </Badge>
                  <button
                    type="button"
                    onClick={() => selectForEdit(cat)}
                    aria-label={`Edit ${cat.name}`}
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <EditIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function CategoryManagerModal({
  open,
  onClose,
  categories,
}: CategoryManagerModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Product Categories"
      description="Group products cleanly for fast filtering and analytics."
    >
      {open ? <CategoryManagerBody categories={categories} /> : null}
    </Modal>
  );
}
