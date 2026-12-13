"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUserSession } from "@/lib/guards";
import { assertWorkerOwnedByTenant } from "@/lib/ownership";
import { writeAuditLog } from "@/lib/audit";

const markSchema = z.object({
  workerId: z.string().min(1),
  date: z.string().min(1),
  status: z.enum(["FULL_DAY", "HALF_DAY", "ABSENT"]),
});

export async function markAttendanceAction(input: {
  workerId: string;
  date: string;
  status: "FULL_DAY" | "HALF_DAY" | "ABSENT";
}) {
  const session = await requireUserSession();
  const parsed = markSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid attendance data." };

  // The branch comes from the worker record, not the client; unassigned workers have none.
  let branchId: string | null;
  try {
    branchId = (await assertWorkerOwnedByTenant(parsed.data.workerId, session.tenantId)).branchId;
  } catch {
    return { error: "Invalid worker." };
  }

  const date = new Date(parsed.data.date);
  await prisma.attendance.upsert({
    where: { workerId_date: { workerId: parsed.data.workerId, date } },
    update: { status: parsed.data.status, branchId },
    create: {
      tenantId: session.tenantId,
      branchId,
      workerId: parsed.data.workerId,
      date,
      status: parsed.data.status,
    },
  });

  await writeAuditLog({
    tenantId: session.tenantId,
    userId: session.userId,
    userEmail: session.email,
    action: "ATTENDANCE_MARKED",
    entityType: "Attendance",
    entityId: parsed.data.workerId,
    metadata: { date: parsed.data.date, status: parsed.data.status },
  });

  revalidatePath("/wages");
  return { success: true };
}

export async function clearAttendanceAction(workerId: string, date: string) {
  const session = await requireUserSession();
  await assertWorkerOwnedByTenant(workerId, session.tenantId);

  await prisma.attendance.deleteMany({
    where: { tenantId: session.tenantId, workerId, date: new Date(date) },
  });

  await writeAuditLog({
    tenantId: session.tenantId,
    userId: session.userId,
    userEmail: session.email,
    action: "ATTENDANCE_CLEARED",
    entityType: "Attendance",
    entityId: workerId,
    metadata: { date },
  });

  revalidatePath("/wages");
}
