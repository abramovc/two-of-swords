import { getCurrentAppContext } from "@/lib/app-context";
import { withPartnerDb } from "@/modules/partners/database";
import { uuid } from "@/modules/merchants/accounts";
import {
  uploadAgreement,
  cleanupAgreement,
  AGREEMENT_MAX_BYTES,
} from "@/modules/partners/storage";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return Response.json({ ok: false, error: "denied" }, { status: 403 });
  const ctx = await getCurrentAppContext();
  if (ctx.membership.role !== "admin")
    return Response.json({ ok: false, error: "denied" }, { status: 403 });
  if (
    Number(request.headers.get("content-length")) >
    AGREEMENT_MAX_BYTES + 100_000
  )
    return Response.json({ ok: false, error: "invalid" }, { status: 413 });
  const { id } = await params;
  if (!uuid(id)) return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  try {
    const data = await request.formData();
    const actor = { organizationId: ctx.organization.id, userId: ctx.user.id };
    const result = await withPartnerDb(async (db) => {
      if (data.get("operation") === "cleanup") {
        if (!uuid(String(data.get("artifactId")))) return { ok: false, error: "invalid" };
        const owned = (
          await db.query(
            `select id from residual_artifacts where id=$1 and payee_id=$2 and organization_id=$3`,
            [data.get("artifactId"), id, actor.organizationId],
          )
        ).rows.length;
        return owned
          ? cleanupAgreement(db, actor, String(data.get("artifactId")))
          : { ok: false, error: "denied" };
      }
      const file = data.get("file");
      if (!(file instanceof File) || file.size > AGREEMENT_MAX_BYTES)
        return { ok: false, error: "invalid" };
      return uploadAgreement(db, actor, {
        requestId: String(data.get("requestId")),
        payeeId: id,
        evidence: JSON.parse(String(data.get("evidence"))),
        filename: file.name,
        bytes: Buffer.from(await file.arrayBuffer()),
      });
    });
    return Response.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return Response.json(
      { ok: false, error: "unconfirmed" },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
