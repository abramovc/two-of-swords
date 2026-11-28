import { parseMonthView } from "@/modules/residuals/merchant-return";
import { getApprovalContext } from "@/modules/residuals/approval-context";
import { approvalIdentity } from "@/modules/residuals/approval-identity";
import type { ApprovalCommand } from "@/modules/residuals/approval-contracts";
import { withPartnerDb } from "@/modules/partners/database";
import { readMonthResults } from "@/modules/residuals/results-queries";
import { readIntake } from "@/modules/residuals/intake-queries";
import { validMonth } from "@/modules/residuals/intake-contracts";
import { ResidualMonthPage } from "@/components/residuals/residual-month-page";
import { notFound } from "next/navigation";
import { readMyPublishedMonth } from "@/modules/residuals/published-queries";
import {
  ResidualStandardMonth,
  ResidualStandardMonthUnavailable,
} from "@/components/residuals/residual-standard-month";
export const dynamic = "force-dynamic";
export default async function MonthPage({
  params,
  searchParams,
}: {
  params: Promise<{ month: string }>;
  searchParams: Promise<{ tab?: string; view?: string | string[] }>;
}) {
  const month = (await params).month + "-01";
  if (!validMonth(month)) notFound();
  const context = await getApprovalContext();
  if (!context) notFound();
  const { ctx, actor } = context;
  const requested = await searchParams;
  const savedView = parseMonthView(requested.view);
  if (ctx.membership.role !== "admin") {
    const result = await withPartnerDb((db) =>
      readMyPublishedMonth(db, actor, month),
    );
    if (!result.ok) {
      if (result.error === "denied") notFound();
      return <ResidualStandardMonthUnavailable month={month} />;
    }
    const initialView = savedView?.basis === "published" &&
      savedView.revision === result.value.month.publication?.revision &&
      savedView.tab === "results" && savedView.provider === "all" &&
      savedView.partner === "all" && savedView.show === "all" &&
      savedView.sort && ["name", "accounts", "earnings"].includes(savedView.sort.key)
        ? savedView : undefined;
    return <ResidualStandardMonth key={month} {...result.value} initialView={initialView} />;
  }
  const data = await withPartnerDb((db) =>
    readIntake(
      db,
      { organizationId: ctx.organization.id, userId: ctx.user.id },
      month,
    ),
  );
  if (!data?.view) notFound();
  const results = await withPartnerDb((db) =>
    readMonthResults(
      db,
      { organizationId: ctx.organization.id, userId: ctx.user.id },
      month,
    ),
  );
  if (!results) notFound();
  const approval = await withPartnerDb(async (db) => {
    const identity = await approvalIdentity(db, actor);
    const pending = results.draft
      ? ((
          await db.query<{ input: ApprovalCommand }>(
            `select input from residual_mutation_receipts where organization_id=$1 and actor_user_id=$2 and operation='prepareApproval' and input->>'revisionId'=$3 and input->>'calculationRequestId'=$4 and input->>'dependencyDigest'=$5 order by created_at desc limit 1`,
            [
              actor.organizationId,
              actor.userId,
              results.draft.revisionId,
              results.draft.calculationRequestId,
              results.draft.dependencyDigest,
            ],
          )
        ).rows[0]?.input ?? null)
      : null;
    return {
      name: ctx.user.name ?? ctx.user.email,
      authorized: !!identity,
      pending,
    };
  });
  const requestedTab = requested.tab;
  const savedRevision = savedView && data.view[savedView.basis];
  const savedResult = savedView && results[savedView.basis];
  const initialView = savedView && savedRevision?.revision === savedView.revision &&
    (savedView.provider === "all" || savedResult?.evidence.some(e =>
      e.provider === savedView.provider ||
      (savedView.provider === "category:other-processors" && e.catalogId === "other-processors"))) &&
    (savedView.partner === "all" || savedResult?.recipients.some(p => p.payeeId === savedView.partner))
      ? savedView : undefined;
  return (
    <ResidualMonthPage
      key={month}
      view={data.view}
      initialView={initialView}
      results={results}
      approval={approval}
      initialTab={
        requestedTab === "files"
          ? "files"
          : requestedTab === "results" ||
              results.draft?.evidence.length ||
              results.published
            ? "results"
            : "files"
      }
    />
  );
}
