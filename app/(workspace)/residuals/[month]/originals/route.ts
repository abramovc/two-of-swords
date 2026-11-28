import { normalizeOriginal } from "@/modules/residuals/normalization";
import { originalPhase } from "@/modules/residuals/intake-storage";
import { getCurrentAppContext } from "@/lib/app-context";
import { withPartnerDb } from "@/modules/partners/database";
import {
  validMonth,
  ORIGINAL_MAX_BYTES,
} from "@/modules/residuals/intake-contracts";
import {
  readOriginal,
  uploadOriginal,
  resendOriginal,
  finalizeOriginal,
  cleanupOriginal,
} from "@/modules/residuals/intake-storage";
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
    const result = await withPartnerDb(async (db) => {
      if (data.get("operation") === "normalize")
        return normalizeOriginal(db, actor, month, {
          requestId: String(data.get("requestId")),
          revisionId: String(data.get("revisionId")),
          sourceId: String(data.get("sourceId")),
          expectedGeneration: Number(data.get("expectedGeneration")),
        });
      const saveOriginal = async () => {
        const artifactId = String(data.get("artifactId"));
        if (data.get("operation") === "cleanup")
          return cleanupOriginal(db, actor, month, artifactId);
        if (data.get("operation") === "resume") {
          const row = await readOriginal(db, actor, artifactId, month);
          if (!row) return { ok: false, error: "denied" };
          return finalizeOriginal(db, actor, month, artifactId, {
            revisionId: row.manifest.revisionId,
            sourceId: row.manifest.sourceId,
            expectedGeneration: Number(data.get("expectedGeneration")),
          });
        }
        const file = data.get("file");
        if (!(file instanceof File) || file.size > ORIGINAL_MAX_BYTES)
          return { ok: false, error: "invalid" };
        if (data.get("operation") === "resend") {
          return resendOriginal(
            db,
            actor,
            month,
            artifactId,
            Number(data.get("expectedGeneration")),
            Buffer.from(await file.arrayBuffer()),
          );
        }
        // Route month must own the requested revision before preparing any artifact.
        if (
          !(
            await db.query(
              `select 1 from residual_revisions r join residual_months m on m.id=r.month_id where r.id::text=$1 and r.organization_id=$2 and m.reporting_month=$3`,
              [String(data.get("revisionId")), actor.organizationId, month],
            )
          ).rows.length
        )
          return { ok: false, error: "denied" };
        return uploadOriginal(db, actor, month, {
          requestId: String(data.get("requestId")),
          revisionId: String(data.get("revisionId")),
          sourceId: String(data.get("sourceId")),
          expectedGeneration: Number(data.get("expectedGeneration")),
          filename: file.name,
          bytes: Buffer.from(await file.arrayBuffer()),
        });
      };
      const saved = await saveOriginal();
      if (
        !saved.ok ||
        !("value" in saved) ||
        !saved.value ||
        !("generation" in saved.value) ||
        !("artifactId" in saved.value)
      )
        return saved;
      const original = await readOriginal(
        db,
        actor,
        String(saved.value.artifactId),
        month,
      );
      if (!original) return { ok: false, error: "unconfirmed" };
      const selected = (
        await db.query<{ selected: boolean }>(
          `select selected from residual_revision_sources where id=$1 and revision_id=$2`,
          [original.manifest.sourceId, original.manifest.revisionId],
        )
      ).rows[0]?.selected;
      if (!selected)
        return {
          ok: true,
          value: { ...saved.value, replacementCandidate: true },
        };
      return normalizeOriginal(db, actor, month, {
        requestId: originalPhase(
          original.id,
          `normalize:${saved.value.generation}`,
        ),
        revisionId: original.manifest.revisionId,
        sourceId: original.manifest.sourceId,
        expectedGeneration: Number(saved.value.generation),
      });
    });
    return Response.json(result, { headers });
  } catch {
    return Response.json(
      { ok: false, error: "unconfirmed" },
      { status: 503, headers },
    );
  }
}
