import { getCurrentAppContext } from "@/lib/app-context";
import { withPartnerDb } from "@/modules/partners/database";
import { draftDownload } from "@/modules/residuals/draft-download";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ month: string }> },
) {
  const ctx = await getCurrentAppContext();
  const month = (await params).month + "-01";
  return withPartnerDb((db) =>
    draftDownload(
      db,
      { organizationId: ctx.organization.id, userId: ctx.user.id },
      month,
      new URL(request.url).searchParams,
    ),
  );
}
