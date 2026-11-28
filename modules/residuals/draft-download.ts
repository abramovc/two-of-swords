import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { ResidualActor } from "./foundation";
import { readMonthResults } from "./results-queries";
import { buildDraftPackage } from "./draft-package";
import { validMonth } from "./intake-contracts";
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
/** The URL carries only an optimistic workspace fence, never trusted result data.
 * All financial fields come from one authorized955 transaction. */
export async function draftDownload(
  db: Database,
  actor: ResidualActor,
  month: string,
  expected: URLSearchParams,
) {
  if (!validMonth(month)) return new Response(null, { status: 404, headers });
  const result = await readMonthResults(db, actor, month);
  if (!result?.draft) return new Response(null, { status: 404, headers });
  const r = result.draft;
  if (
    !r.package ||
    !r.current ||
    expected.get("revision") !== r.revisionId ||
    expected.get("generation") !== String(r.generation) ||
    expected.get("dependencies") !== r.dependencyDigest ||
    expected.get("calculation") !== r.calculationRequestId
  )
    return new Response(
      "The draft changed or needs calculation. Refresh, recalculate if needed, then download again.",
      { status: 409, headers },
    );
  const pack = buildDraftPackage(r);
  // Recheck authority immediately before disclosure, including revocation while
  // reading/serializing; this does not requery or mix the financial snapshot.
  if (
    !(
      await db.query(
        "select 1 from organization_memberships where organization_id=$1 and user_id=$2 and status='active' and role='admin'",
        [actor.organizationId, actor.userId],
      )
    ).rows.length
  )
    return new Response(null, { status: 404, headers });
  return new Response(new Uint8Array(pack.bytes), {
    headers: {
      ...headers,
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${pack.filename}"`,
      "Content-Length": pack.sizeBytes,
      "X-Package-SHA256": pack.checksum,
      "X-Residual-Revision": r.revisionId,
      "X-Residual-Generation": String(r.generation),
      "X-Residual-As-Of": r.asOf,
    },
  });
}
