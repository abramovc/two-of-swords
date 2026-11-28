import { getReadOnlyCurrentAppContext } from "@/lib/read-only-app-context";
import { withPartnerDb } from "@/modules/partners/database";
import { ORIGINAL_MAX_BYTES, validMonth } from "@/modules/residuals/intake-contracts";
import { previewUpload } from "@/modules/residuals/upload-preview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ month: string }> }) {
  const headers = { "Cache-Control": "private, no-store" };
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return Response.json({ ok: false, error: "denied" }, { status: 403, headers });
  const month = (await params).month + "-01";
  if (!validMonth(month))
    return Response.json({ ok: false, error: "invalid" }, { status: 400, headers });
  const context = await getReadOnlyCurrentAppContext();
  if (!context || context.membership.role !== "admin" || context.membership.status !== "active")
    return Response.json({ ok: false, error: "denied" }, { status: 403, headers });
  if (Number(request.headers.get("content-length")) > ORIGINAL_MAX_BYTES + 100_000)
    return Response.json({ ok: false, error: "invalid" }, { status: 413, headers });
  try {
    const data = await request.formData(), file = data.get("file");
    if (!(file instanceof File) || !file.size || file.size > ORIGINAL_MAX_BYTES)
      return Response.json({ ok: false, error: "invalid" }, { status: 400, headers });
    const bytes = Buffer.from(await file.arrayBuffer());
    const result = await withPartnerDb((db) => previewUpload(db, {
      organizationId: context.organization.id, userId: context.user.id,
    }, month, {
      revisionId: String(data.get("revisionId")), sourceId: String(data.get("sourceId")),
      expectedGeneration: Number(data.get("expectedGeneration")), filename: file.name, bytes,
    }));
    return Response.json(result, { headers });
  } catch {
    return Response.json({ ok: false, error: "unconfirmed" }, { status: 503, headers });
  }
}
