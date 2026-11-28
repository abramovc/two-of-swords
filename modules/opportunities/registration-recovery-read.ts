import "server-only";
import { sql } from "drizzle-orm";
import { isOpportunityUuid } from "./intake";
import { opportunityVisibility, type OpportunityActor, type OpportunityDb } from "./queries";

/** Metadata only. A separate immutable response read is fenced by this exact
 * receipt before/after projection. No provider calls or mutable publication. */
export async function readRegistrationRecovery(actor: OpportunityActor, id: string, executionId: string, db: OpportunityDb) {
  const { rows } = await db.execute<{ progress: unknown; publishedAt: string }>(sql`
    select acquisition.progress->'connections'->'registrations' as progress,
      execution.published_at::text as "publishedAt"
    from opportunities opportunity
    join opportunity_business_enrichments execution on execution.opportunity_id = opportunity.id
      and execution.organization_id = opportunity.organization_id
    join opportunity_middesk_acquisitions acquisition on acquisition.id = execution.id
      and acquisition.enrichment_id = execution.id and acquisition.opportunity_id = opportunity.id
      and acquisition.organization_id = opportunity.organization_id and acquisition.account = execution.account
      and acquisition.environment = execution.environment and acquisition.business_id = execution.business_id
      and acquisition.order_id = execution.order_id
    where opportunity.id = ${id}::uuid and ${opportunityVisibility(actor)}
      and execution.id = ${executionId}::uuid and execution.published_at is not null
      and execution.evidence->'canonical'->>'status' = 'partial'
      and opportunity.research_settled_at is not null
      and opportunity.linked_application_id is null and opportunity.archived_at is null
      and (acquisition.query_version = 2 or acquisition.progress->>'recoveryQueryVersion' = '2')`);
  const row = rows[0];
  const progress = row?.progress as { responseIds?: unknown; complete?: unknown; after?: unknown } | undefined;
  if (!progress || !Array.isArray(progress.responseIds) || progress.responseIds.length > 2000 ||
    !progress.responseIds.every(isOpportunityUuid) || new Set(progress.responseIds).size !== progress.responseIds.length ||
    typeof progress.complete !== "boolean" || !(progress.after === null || typeof progress.after === "string")) return null;
  return { responseIds: progress.responseIds as string[], complete: progress.complete, after: progress.after,
    publishedAt: row.publishedAt };
}
