import { getApprovalContext } from "@/modules/residuals/approval-context";
import {
  statementDenied,
  statementDownload,
} from "@/modules/residuals/statement-download";
import { withPartnerDb } from "@/modules/partners/database";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ month: string }> },
) {
  const query = new URL(request.url).searchParams;
  const revision = query.get("revision");
  if (
    !revision ||
    !/^[1-9]\d*$/.test(revision) ||
    [...query.keys()].some((k) => k !== "revision") ||
    query.getAll("revision").length !== 1
  )
    return statementDenied();
  const context = await getApprovalContext();
  if (!context || context.ctx.membership.role !== "standard")
    return statementDenied();
  const month = (await params).month + "-01";
  return withPartnerDb((db) =>
    statementDownload(db, context.actor, month, Number(revision)),
  );
}
