"use client";

import { useActionState, useState } from "react";
import {
  saveSupplierAction,
  type SupplierActionResult,
} from "@/actions/purchases";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form-controls";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import type { Supplier } from "@/types/database";

export interface SupplierFormModalProps {
  open: boolean;
  onClose: () => void;
  supplier: Supplier | null;
}

const INITIAL_RESULT: SupplierActionResult = {
  ok: false,
  error: null,
};

function SupplierFormBody({
  onClose,
  supplier,
}: {
  onClose: () => void;
  supplier: Supplier | null;
}) {
  const [isActive, setIsActive] = useState<boolean>(
    supplier ? supplier.is_active : true
  );

  const [state, formAction, isPending] = useActionState(
    async (prevState: SupplierActionResult, formData: FormData) => {
      const result = await saveSupplierAction(prevState, formData);
      if (result.ok) {
        onClose();
      }
      return result;
    },
    INITIAL_RESULT
  );

  return (
    <form action={formAction} className="space-y-3.5" noValidate>
      {supplier ? (
        <input type="hidden" name="supplierId" value={supplier.id} />
      ) : null}

      {state.error ? (
        <Alert variant="error" title="Unable to save supplier">
          {state.error}
        </Alert>
      ) : null}

      <Input
        name="name"
        label="Supplier Name *"
        placeholder="e.g., Metro Vape Wholesale"
        defaultValue={supplier?.name ?? ""}
        required
        disabled={isPending}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          name="contactPerson"
          label="Contact Person (Optional)"
          placeholder="e.g., Mark Reyes"
          defaultValue={supplier?.contact_person ?? ""}
          disabled={isPending}
        />

        <Input
          name="contactNumber"
          label="Contact Number (Optional)"
          placeholder="e.g., 0917 555 0199"
          defaultValue={supplier?.contact_number ?? ""}
          disabled={isPending}
        />
      </div>

      <Textarea
        name="address"
        label="Address (Optional)"
        placeholder="Warehouse or meetup address..."
        defaultValue={supplier?.address ?? ""}
        disabled={isPending}
      />

      <Textarea
        name="notes"
        label="Notes (Optional)"
        placeholder="Lead time, bank details, or supplier terms..."
        defaultValue={supplier?.notes ?? ""}
        disabled={isPending}
      />

      {supplier ? (
        <>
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
              disabled={isPending}
              className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-900 dark:border-slate-700 dark:accent-emerald-500"
            />
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              Active supplier record
            </span>
          </label>
        </>
      ) : null}

      <div className="flex flex-col-reverse gap-2 pt-1.5 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" isLoading={isPending}>
          {isPending
            ? "Saving..."
            : supplier
              ? "Save Changes"
              : "Create Supplier"}
        </Button>
      </div>
    </form>
  );
}

export function SupplierFormModal({
  open,
  onClose,
  supplier,
}: SupplierFormModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={supplier ? "Edit Supplier" : "Add Supplier"}
      description="Manage supplier contacts for purchase orders and stock receiving."
    >
      {open ? (
        <SupplierFormBody
          key={supplier?.id ?? "create-supplier"}
          onClose={onClose}
          supplier={supplier}
        />
      ) : null}
    </Modal>
  );
}
