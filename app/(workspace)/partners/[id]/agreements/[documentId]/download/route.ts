import { getCurrentAppContext } from "@/lib/app-context";
import { withPartnerDb } from "@/modules/partners/database";
import { readableAgreement, agreementBytes } from "@/modules/partners/storage";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string; documentId: string }> },
) {
  const { id, documentId } = await params;
  const ctx = await getCurrentAppContext();
  const actor = { organizationId: ctx.organization.id, userId: ctx.user.id };
  return withPartnerDb(async (db) => {
    const row = await readableAgreement(db, actor, id, documentId);
    if (!row) return new Response(null, { status: 404 });
    try {
      const body = await agreementBytes(row);
      if (!body) return new Response(null, { status: 503 });
      if (!(await readableAgreement(db, actor, id, documentId)))
        return new Response(null, { status: 404 });
      return new Response(new Uint8Array(body), {
        headers: {
          "Cache-Control": "private, no-store",
          "Content-Type": "application/pdf",
          "X-Content-Type-Options": "nosniff",
          "Content-Length": String(body.length),
          "Content-Disposition": `attachment; filename="agreement.pdf"; filename*=UTF-8''${encodeURIComponent(row.filename)}`,
        },
      });
    } catch {
      return new Response(null, {
        status: 503,
        headers: { "Cache-Control": "private, no-store" },
      });
    }
  });
}
