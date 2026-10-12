import { notFound } from "next/navigation";
import { requireUserSession } from "@/lib/guards";
import { prisma } from "@/lib/prisma";
import { DashboardShell } from "@/components/layout/DashboardShell";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/Card";
import { BackLink } from "@/components/ui/BackLink";
import { SaleForm } from "../SaleForm";
import { toNumber } from "@/lib/utils";
import { safeSalesReturnPath } from "@/lib/return-path";

export default async function EditSalePage({
  searchParams,
}: {
  searchParams: { date?: string; branch?: string; worker?: string; back?: string };
}) {
  const session = await requireUserSession();
  const { date, branch, worker } = searchParams;
  const backHref = safeSalesReturnPath(searchParams.back);
  if (!date || !branch || !worker || !/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();

  // Scoped by tenantId: another tenant's branch/worker ids simply match nothing and render a 404.
  const sales = await prisma.sale.findMany({
    where: {
      tenantId: session.tenantId,
      branchId: branch,
      workerId: worker,
      date: new Date(date),
      deletedAt: null,
    },
    orderBy: { createdAt: "asc" },
  });
  if (sales.length === 0) notFound();

  const amounts: Record<string, number> = {};
  for (const s of sales) amounts[s.paymentMethodId] = (amounts[s.paymentMethodId] ?? 0) + toNumber(s.amount);
  const usedMethodIds = Object.keys(amounts);

  // Include the current branch/worker/payment methods even if they've since been deactivated, so the entry stays editable.
  const [user, tenant, branches, workers, paymentMethods] = await Promise.all([
    prisma.user.findUnique({ where: { id: session.userId } }),
    prisma.tenant.findUnique({ where: { id: session.tenantId } }),
    prisma.branch.findMany({
      where: { tenantId: session.tenantId, OR: [{ status: "ACTIVE" }, { id: branch }] },
      orderBy: { name: "asc" },
    }),
    prisma.worker.findMany({
      where: { tenantId: session.tenantId, OR: [{ status: "ACTIVE" }, { id: worker }] },
      orderBy: { firstName: "asc" },
    }),
    prisma.paymentMethod.findMany({
      where: { tenantId: session.tenantId, OR: [{ isActive: true }, { id: { in: usedMethodIds } }] },
      orderBy: { name: "asc" },
    }),
  ]);

  return (
    <DashboardShell businessName={tenant?.name ?? ""} userEmail={user?.email ?? ""}>
      <BackLink href={backHref}>Back to Sales</BackLink>
      <h1 className="mb-6 text-2xl font-bold tracking-tight">Edit Sale</h1>
      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>Edit sale entry</CardTitle>
        </CardHeader>
        <CardContent>
          <SaleForm
            branches={branches}
            workers={workers}
            paymentMethods={paymentMethods}
            currency={tenant?.currency ?? "GBP"}
            backHref={backHref}
            edit={{
              original: { date, branchId: branch, workerId: worker, returnTo: backHref },
              initial: {
                reference: sales.find((s) => s.reference)?.reference ?? "",
                notes: sales.find((s) => s.notes)?.notes ?? "",
                amounts: Object.fromEntries(Object.entries(amounts).map(([id, v]) => [id, v.toFixed(2)])),
              },
            }}
          />
        </CardContent>
      </Card>
    </DashboardShell>
  );
}
