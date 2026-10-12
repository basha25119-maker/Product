"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUserSession } from "@/lib/guards";
import { writeAuditLog } from "@/lib/audit";
import { safeSalesReturnPath } from "@/lib/return-path";
import { assertBranchOwnedByTenant, assertWorkerOwnedByTenant } from "@/lib/ownership";

export type ActionState = { error?: string; success?: string } | undefined;

const entrySchema = z.object({
  branchId: z.string().min(1, "Branch is required."),
  workerId: z.string().min(1, "Worker is required."),
  date: z.string().min(1, "Date is required."),
  reference: z.string().optional(),
  notes: z.string().optional(),
});

const AMOUNT_PREFIX = "amount_";

/** Pulls every `amount_<paymentMethodId>` field out of the submitted form. */
function extractAmounts(formData: FormData): { paymentMethodId: string; amount: number }[] {
  const amounts: { paymentMethodId: string; amount: number }[] = [];
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith(AMOUNT_PREFIX)) continue;
    const paymentMethodId = key.slice(AMOUNT_PREFIX.length);
    const amount = parseFloat(String(value));
    if (!isNaN(amount) && amount > 0) {
      amounts.push({ paymentMethodId, amount });
    }
  }
  return amounts;
}

async function verifyRelations(tenantId: string, branchId: string, workerId: string, paymentMethodIds: string[]) {
  await assertBranchOwnedByTenant(branchId, tenantId);
  const worker = await assertWorkerOwnedByTenant(workerId, tenantId);
  if (worker.branchId && worker.branchId !== branchId) {
    throw new Error("Selected worker does not belong to the selected branch.");
  }
  const validMethods = await prisma.paymentMethod.count({
    where: { tenantId, id: { in: paymentMethodIds } },
  });
  if (validMethods !== paymentMethodIds.length) {
    throw new Error("One or more payment methods are invalid.");
  }
}

/**
 * Records one worker's sales for a single day in one submission: every
 * active payment method (Cash, Card/Machine, plus any custom ones) gets its
 * own amount field, and each non-zero amount becomes its own Sale row
 * sharing the same date/branch/worker — so the owner enters once instead of
 * creating a separate "sale" per payment method.
 */
export async function createSaleEntryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireUserSession();
  const parsed = entrySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.errors[0].message };

  const amounts = extractAmounts(formData);
  if (amounts.length === 0) return { error: "Enter an amount for at least one payment method." };

  try {
    await verifyRelations(
      session.tenantId,
      parsed.data.branchId,
      parsed.data.workerId,
      amounts.map((a) => a.paymentMethodId)
    );
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Invalid selection." };
  }

  const date = new Date(parsed.data.date);
  const sales = await prisma.$transaction(
    amounts.map((a) =>
      prisma.sale.create({
        data: {
          tenantId: session.tenantId,
          branchId: parsed.data.branchId,
          workerId: parsed.data.workerId,
          date,
          amount: a.amount,
          paymentMethodId: a.paymentMethodId,
          reference: parsed.data.reference || null,
          notes: parsed.data.notes || null,
        },
      })
    )
  );

  await writeAuditLog({
    tenantId: session.tenantId,
    userId: session.userId,
    userEmail: session.email,
    action: "SALE_CREATED",
    entityType: "Sale",
    entityId: sales[0]?.id,
    metadata: { count: sales.length, total: amounts.reduce((sum, a) => sum + a.amount, 0) },
  });

  revalidatePath("/sales");
  revalidatePath("/dashboard");
  return { success: "Sale recorded." };
}

const originalKeySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  branchId: z.string().min(1),
  workerId: z.string().min(1),
  returnTo: z.string().optional(),
});

/**
 * Edits one pivoted row of the Sales table (one worker, one day). That row can
 * be several Sale records (one per payment method), so editing means "set each
 * method's amount": existing records are updated in place, methods that gain
 * an amount get a new record, and methods that were cleared are soft-deleted.
 * `original` identifies the row being edited; the lookup is always scoped to
 * the caller's tenant, so it cannot reach another tenant's sales.
 */
export async function updateSaleEntryAction(
  original: { date: string; branchId: string; workerId: string; returnTo?: string },
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const session = await requireUserSession();
  const key = originalKeySchema.safeParse(original);
  if (!key.success) return { error: "Invalid sale entry." };

  const parsed = entrySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.errors[0].message };

  const amounts = extractAmounts(formData);
  if (amounts.length === 0) {
    return { error: "Enter an amount for at least one payment method. To remove this entry, use Delete on the Sales page." };
  }

  try {
    await verifyRelations(
      session.tenantId,
      parsed.data.branchId,
      parsed.data.workerId,
      amounts.map((a) => a.paymentMethodId)
    );
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Invalid selection." };
  }

  const existing = await prisma.sale.findMany({
    where: {
      tenantId: session.tenantId,
      branchId: key.data.branchId,
      workerId: key.data.workerId,
      date: new Date(key.data.date),
      deletedAt: null,
    },
    orderBy: { createdAt: "asc" },
  });
  if (existing.length === 0) return { error: "This sale entry no longer exists." };

  const shared = {
    branchId: parsed.data.branchId,
    workerId: parsed.data.workerId,
    date: new Date(parsed.data.date),
    reference: parsed.data.reference || null,
    notes: parsed.data.notes || null,
  };
  const softDelete = (id: string) =>
    prisma.sale.update({ where: { id }, data: { deletedAt: new Date(), deletedBy: session.userId } });

  const rowsByMethod = new Map<string, typeof existing>();
  for (const sale of existing) {
    rowsByMethod.set(sale.paymentMethodId, [...(rowsByMethod.get(sale.paymentMethodId) ?? []), sale]);
  }
  const keptMethods = new Set(amounts.map((a) => a.paymentMethodId));

  const operations = [];
  for (const a of amounts) {
    const rows = rowsByMethod.get(a.paymentMethodId) ?? [];
    if (rows.length === 0) {
      operations.push(
        prisma.sale.create({
          data: { tenantId: session.tenantId, ...shared, amount: a.amount, paymentMethodId: a.paymentMethodId },
        })
      );
    } else {
      // If the same method was recorded more than once that day, fold it into one record.
      operations.push(prisma.sale.update({ where: { id: rows[0].id }, data: { ...shared, amount: a.amount } }));
      for (const extra of rows.slice(1)) operations.push(softDelete(extra.id));
    }
  }
  for (const [methodId, rows] of rowsByMethod) {
    if (!keptMethods.has(methodId)) for (const row of rows) operations.push(softDelete(row.id));
  }

  await prisma.$transaction(operations);

  await writeAuditLog({
    tenantId: session.tenantId,
    userId: session.userId,
    userEmail: session.email,
    action: "SALE_UPDATED",
    entityType: "Sale",
    entityId: existing[0].id,
    metadata: { total: amounts.reduce((sum, a) => sum + a.amount, 0), methods: amounts.length },
  });

  revalidatePath("/sales");
  revalidatePath("/dashboard");
  redirect(safeSalesReturnPath(key.data.returnTo));
}

/** Deletes every Sale row in a pivoted table row at once (one row can represent multiple underlying Sale records, one per payment method). */
export async function deleteSaleGroupAction(saleIds: string[]) {
  const session = await requireUserSession();
  if (saleIds.length === 0) return;

  const result = await prisma.sale.updateMany({
    where: { id: { in: saleIds }, tenantId: session.tenantId, deletedAt: null },
    data: { deletedAt: new Date(), deletedBy: session.userId },
  });
  if (result.count === 0) return;

  await writeAuditLog({
    tenantId: session.tenantId,
    userId: session.userId,
    userEmail: session.email,
    action: "SALE_DELETED",
    entityType: "Sale",
    metadata: { saleIds },
  });

  revalidatePath("/sales");
  revalidatePath("/dashboard");
}
