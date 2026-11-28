import { getApprovalContext } from "@/modules/residuals/approval-context";
import { approvedDownload } from "@/modules/residuals/approval-storage";
import { withPartnerDb } from "@/modules/partners/database";
import { uuid } from "@/modules/merchants/accounts";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ month: string }> },
) {
  const context = await getApprovalContext(),
    revision = new URL(request.url).searchParams.get("revision");
  if (!context || !uuid(revision)) return new Response(null, { status: 404 });
  const month = (await params).month + "-01";
  return withPartnerDb(async (db) => {
    const exists = await db.query(
      `select 1 from residual_revisions r join residual_months m on m.id=r.month_id where r.id=$1 and r.organization_id=$2 and m.reporting_month::text=$3`,
      [revision, context.actor.organizationId, month],
    );
    return exists.rows.length
      ? approvedDownload(db, context.actor, revision!)
      : new Response(null, { status: 404 });
  });
}
