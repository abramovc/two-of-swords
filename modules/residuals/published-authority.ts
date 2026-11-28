import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { ResidualResult } from "./results-contracts";

/** Internal only. The caller owns authentication and a coherent transaction.
 * This is945's immutable preparation receipt selected through the committed
 * package; never reconstruct an approval using current accounts or terms. */
export async function readFrozenPublishedRevision(
  db: Database,
  organizationId: string,
  revisionId: string,
): Promise<ResidualResult | null> {
  const row = (
    await db.query<{ review: ResidualResult }>(
      `
    select p.result->'review' as review from residual_revisions r
    join residual_artifacts a on a.id=r.package_artifact_id and a.organization_id=r.organization_id and a.status='committed'
    join residual_mutation_receipts p on p.organization_id=a.organization_id and p.actor_user_id=a.actor_user_id
      and p.request_id::text=a.manifest->'approval'->>'requestId' and p.operation='prepareApproval'
    where r.organization_id=$1 and r.id=$2 and r.status='approved'`,
      [organizationId, revisionId],
    )
  ).rows[0];
  const review = row?.review;
  return review?.revisionId === revisionId && review.status === "approved"
    ? review
    : null;
}
