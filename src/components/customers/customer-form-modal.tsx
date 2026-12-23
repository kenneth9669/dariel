"use client";

import { useActionState, useState } from "react";
import {
  saveCustomerAction,
  type CustomerActionResult,
} from "@/actions/customers";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/form-controls";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import type { Customer } from "@/types/database";

export interface CustomerFormModalProps {
  open: boolean;
  onClose: () => void;
  customer: Customer | null;
}

const INITIAL_RESULT: CustomerActionResult = {
  ok: false,
  error: null,
};

function CustomerFormBody({
  onClose,
  customer,
}: {
  onClose: () => void;
  customer: Customer | null;
}) {
  const [isActive, setIsActive] = useState<boolean>(
    customer ? customer.is_active : true
  );

  const [state, formAction, isPending] = useActionState(
    async (prevState: CustomerActionResult, formData: FormData) => {
      const result = await saveCustomerAction(prevState, formData);
      if (result.ok) {
        onClose();
      }
      return result;
    },
    INITIAL_RESULT
  );

  return (
    <form action={formAction} className="space-y-3.5" noValidate>
      {customer ? (
        <input type="hidden" name="customerId" value={customer.id} />
      ) : null}

      {state.error ? (
        <Alert variant="error" title="Unable to save customer">
          {state.error}
        </Alert>
      ) : null}

      <Input
        name="name"
        label="Customer Name *"
        placeholder="e.g., Juan Dela Cruz"
        defaultValue={customer?.name ?? ""}
        required
        disabled={isPending}
      />

      <Input
        name="contactNumber"
        label="Contact Number (Optional)"
        placeholder="e.g., 0917 123 4567"
        defaultValue={customer?.contact_number ?? ""}
        disabled={isPending}
      />

      <Textarea
        name="address"
        label="Address / Meetup Landmark (Optional)"
        placeholder="Street, Barangay, or preferred delivery landmark..."
        defaultValue={customer?.address ?? ""}
        disabled={isPending}
      />

      <Textarea
        name="notes"
        label="Notes (Optional)"
        placeholder="Payment preferences or credit notes..."
        defaultValue={customer?.notes ?? ""}
        disabled={isPending}
      />

      {customer ? (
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
              Active customer record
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
            : customer
              ? "Save Changes"
              : "Create Customer"}
        </Button>
      </div>
    </form>
  );
}

export function CustomerFormModal({
  open,
  onClose,
  customer,
}: CustomerFormModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={customer ? "Edit Customer" : "Add Customer"}
      description="Manage customer contact details for credit (utang) and fulfillment tracking."
    >
      {open ? (
        <CustomerFormBody
          key={customer?.id ?? "create-customer"}
          onClose={onClose}
          customer={customer}
        />
      ) : null}
    </Modal>
  );
}
