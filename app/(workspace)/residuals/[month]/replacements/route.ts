import { getCurrentAppContext } from "@/lib/app-context";
import { withPartnerDb } from "@/modules/partners/database";
import {
  ORIGINAL_MAX_BYTES,
  validMonth,
} from "@/modules/residuals/intake-contracts";
import {
  stageReplacement,
  prepareReplacement,
  confirmReplacement,
  replacementDetails,
} from "@/modules/residuals/replacement";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ month: string }> },
) {
  const headers = { "Cache-Control": "private, no-store" };
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return Response.json(
      { ok: false, error: "denied" },
      { status: 403, headers },
    );
  const month = (await params).month + "-01";
  if (!validMonth(month))
    return Response.json(
      { ok: false, error: "invalid" },
      { status: 400, headers },
    );
  const ctx = await getCurrentAppContext();
  if (ctx.membership.role !== "admin")
    return Response.json(
      { ok: false, error: "denied" },
      { status: 403, headers },
    );
  if (
    Number(request.headers.get("content-length")) >
    ORIGINAL_MAX_BYTES + 100_000
  )
    return Response.json(
      { ok: false, error: "invalid" },
      { status: 413, headers },
    );
  try {
    const data = await request.formData(),
      actor = { organizationId: ctx.organization.id, userId: ctx.user.id };
    const input = {
      requestId: String(data.get("requestId")),
      revisionId: String(data.get("revisionId")),
      sourceId: String(data.get("sourceId")),
      expectedGeneration: Number(data.get("expectedGeneration")),
    };
    const result = await withPartnerDb(async (db) => {
      switch (data.get("operation")) {
        case "detail":
          return replacementDetails(db, actor, month, {
            ...input,
            preparationId: String(data.get("preparationId")),
            offset: Number(data.get("offset")),
          });
        case "confirm":
          return confirmReplacement(db, actor, month, {
            ...input,
            preparationId: String(data.get("preparationId")),
          });
        case "review":
          return prepareReplacement(db, actor, month, {
            ...input,
            candidateId: String(data.get("candidateId")),
          });
        case "retain":
          return stageReplacement(db, actor, month, input, {
            artifactId: String(data.get("artifactId")),
          });
        case "upload": {
          const file = data.get("file");
          if (!(file instanceof File) || file.size > ORIGINAL_MAX_BYTES)
            return { ok: false, error: "invalid" };
          return stageReplacement(db, actor, month, input, {
            filename: file.name,
            bytes: Buffer.from(await file.arrayBuffer()),
          });
        }
        default:
          return { ok: false, error: "invalid" };
      }
    });
    return Response.json(result, { headers });
  } catch {
    return Response.json(
      { ok: false, error: "unconfirmed" },
      { status: 503, headers },
    );
  }
}
