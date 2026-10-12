"use client";

import { useFormState, useFormStatus } from "react-dom";
import { useMemo, useState } from "react";
import { createSaleEntryAction, updateSaleEntryAction, type ActionState } from "@/actions/sales";
import { Input, Label, FieldGroup, Select, Textarea } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { BackButton } from "@/components/ui/BackLink";
import { FormMessage } from "@/components/ui/FormMessage";
import { formatMoney } from "@/lib/utils";

type Branch = { id: string; name: string };
type Worker = { id: string; firstName: string; lastName: string; branchId: string | null };
type PaymentMethod = { id: string; name: string };

export type SaleEdit = {
  /** Identifies the table row being edited (one worker, one day). */
  original: { date: string; branchId: string; workerId: string; returnTo?: string };
  initial: { reference: string; notes: string; amounts: Record<string, string> };
};

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Saving..." : label}
    </Button>
  );
}

export function SaleForm({
  branches,
  workers,
  paymentMethods,
  currency = "GBP",
  backHref = "/sales",
  edit,
}: {
  branches: Branch[];
  workers: Worker[];
  paymentMethods: PaymentMethod[];
  currency?: string;
  backHref?: string;
  edit?: SaleEdit;
}) {
  const action = edit ? updateSaleEntryAction.bind(null, edit.original) : createSaleEntryAction;
  const [state, formAction] = useFormState(action as (s: ActionState, f: FormData) => Promise<ActionState>, undefined);
  const [branchId, setBranchId] = useState(edit?.original.branchId ?? "");
  const [amounts, setAmounts] = useState<Record<string, string>>(edit?.initial.amounts ?? {});
  const filteredWorkers = branchId ? workers.filter((w) => !w.branchId || w.branchId === branchId) : workers;
  const today = new Date().toISOString().slice(0, 10);

  const total = useMemo(
    () => Object.values(amounts).reduce((sum, v) => sum + (parseFloat(v) || 0), 0),
    [amounts]
  );

  return (
    <form action={formAction}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FieldGroup>
          <Label htmlFor="branchId">Branch</Label>
          <Select id="branchId" name="branchId" value={branchId} onChange={(e) => setBranchId(e.target.value)} required>
            <option value="">Select branch</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </FieldGroup>
        <FieldGroup>
          <Label htmlFor="workerId">Worker</Label>
          <Select id="workerId" name="workerId" defaultValue={edit?.original.workerId ?? ""} required>
            <option value="">Select worker</option>
            {filteredWorkers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.firstName} {w.lastName}
              </option>
            ))}
          </Select>
        </FieldGroup>
        <FieldGroup>
          <Label htmlFor="date">Date</Label>
          <Input id="date" name="date" type="date" defaultValue={edit?.original.date ?? today} required />
        </FieldGroup>
        <FieldGroup>
          <Label htmlFor="reference">Reference (optional)</Label>
          <Input id="reference" name="reference" defaultValue={edit?.initial.reference ?? ""} />
        </FieldGroup>
      </div>

      <FieldGroup>
        <Label>Amount by Payment Method</Label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {paymentMethods.map((p) => (
            <div key={p.id}>
              <label htmlFor={`amount_${p.id}`} className="mb-1 block text-xs font-medium text-muted-foreground">
                {p.name}
              </label>
              <Input
                id={`amount_${p.id}`}
                name={`amount_${p.id}`}
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={amounts[p.id] ?? ""}
                onChange={(e) => setAmounts((prev) => ({ ...prev, [p.id]: e.target.value }))}
              />
            </div>
          ))}
        </div>
        {paymentMethods.length === 0 && (
          <p className="text-sm text-muted-foreground">
            No active payment methods. Add one in Settings first.
          </p>
        )}
        {edit && (
          <p className="mt-2 text-xs text-muted-foreground">Leave a method empty to remove its amount from this entry.</p>
        )}
      </FieldGroup>

      <div className="mb-4 flex items-center justify-between rounded-lg bg-muted px-4 py-2.5 text-sm font-semibold">
        <span>Total</span>
        <span>{formatMoney(total, currency)}</span>
      </div>

      <FieldGroup>
        <Label htmlFor="notes">Notes</Label>
        <Textarea id="notes" name="notes" defaultValue={edit?.initial.notes ?? ""} />
      </FieldGroup>
      <FormMessage error={state?.error} success={state?.success} />
      <div className="flex flex-wrap gap-2">
        <SubmitButton label={edit ? "Save Changes" : "Record Sale"} />
        {edit ? (
          <BackButton href={backHref}>Cancel</BackButton>
        ) : (
          state?.success && <BackButton href={backHref}>Back to Sales</BackButton>
        )}
      </div>
    </form>
  );
}
