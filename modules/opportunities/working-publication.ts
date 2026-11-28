import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { activationSql, opportunityMiddeskTarget } from "./activation";
import { eligibleOpportunityProducer as eligible, type OpportunityProducerAuthority } from "./producer-authority";
import type { OpportunityDb } from "./queries";
import { isOpportunityUuid } from "./intake";
import { parseOpportunityWorkingState, type WorkingContext } from "./working-state";
import { canonicalResponseColumns, parseCanonicalPin, projectCanonicalEnrichment, type CanonicalResponse } from "./middesk-evidence";
import { publishProviderValues } from "./machine-working-state";

type Snapshot = WorkingContext & {
  workingState: unknown; workingRevision: number; settled: boolean;
  executionId: string; evidence: unknown; publishedAt: string | null; outcome: string;
};
type PublicationInput = { authority: OpportunityProducerAuthority; opportunityId: string; reconciliation?: boolean; db?: OpportunityDb };

/** Evaluate immutable Business evidence and atomically commit Working Values and
 * settlement. No provider calls. true includes a successful no-change evaluation
 * or an already committed receipt; false never claims that evaluation completed. */
export async function publishAvailableOpportunityValues(input: PublicationInput): Promise<boolean> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await publishAttempt(input);
    if (result !== null) return result;
  }
  return false;
}
async function publishAttempt({ authority, opportunityId, reconciliation = false, db = getDb() }: PublicationInput): Promise<boolean | null> {
  if (!isOpportunityUuid(opportunityId)) return false;
  const target = opportunityMiddeskTarget();
  const permitted = activationSql("enrichment", sql`eligible.organization_id`, sql`eligible.id`, reconciliation);
  const { rows } = await db.execute<Snapshot>(sql`with ${eligible(authority, opportunityId)}
    select eligible.intake, eligible.source, creator.name as "creatorName", creator.email as "creatorEmail",
      eligible.working_state as "workingState", eligible.working_revision as "workingRevision",
      eligible.research_settled_at is not null as settled,
      be.id as "executionId", be.evidence, be.published_at::text as "publishedAt", be.outcome,
      be.input->>'address' as "selectedBusinessAddress"
    from eligible left join users creator on creator.id = eligible.created_by_user_id
    join opportunity_business_enrichments be on be.opportunity_id = eligible.id and be.organization_id = eligible.organization_id
    where eligible.linked_application_id is null and eligible.archived_at is null and ${permitted}
      and be.account = ${target.account} and be.environment = ${target.environment}
      and (be.outcome = 'failed' or (be.published_at is not null and be.outcome in ('completed','partial','no_result')))`);
  const record = rows[0];
  if (!record) return false;
  if (record.settled) return true;
  // Resolve the exact immutable acquisition pinned by the publication, never its
  // capped browser projection. Recheck scope/authority before reading raw rows.
  const before = parseOpportunityWorkingState(record.workingState);
  let evidence: unknown = null;
  if (record.evidence != null) {
    const pin = parseCanonicalPin((record.evidence as { canonical?: unknown }).canonical);
    if (pin.acquisitionId !== record.executionId || pin.responseIds.length > 2000) return false;
    const responses = await db.execute<CanonicalResponse & { businessId: string }>(sql`with ${eligible(authority, opportunityId)}
      select ${canonicalResponseColumns}, acquisition.business_id as "businessId"
      from eligible
      join opportunity_middesk_acquisitions acquisition on acquisition.opportunity_id = eligible.id
        and acquisition.organization_id = eligible.organization_id
      join opportunity_middesk_responses response on response.acquisition_id = acquisition.id
      where acquisition.id = ${pin.acquisitionId}::uuid and acquisition.enrichment_id = ${record.executionId}::uuid
        and acquisition.account = ${target.account} and acquisition.environment = ${target.environment}
        and acquisition.rest_complete and acquisition.business_id is not null
        and eligible.linked_application_id is null and eligible.archived_at is null and ${permitted}
        and response.id in (${sql.join(pin.responseIds.map(id => sql`${id}::uuid`), sql`, `)})
      order by response.received_at, response.id`);
    if (responses.rows.length !== pin.responseIds.length || pin.responseIds.some(id => !responses.rows.some(r => r.id === id))) return false;
    evidence = projectCanonicalEnrichment({ pin, responses: responses.rows }, responses.rows[0].businessId, true, false, before.ownerDefaultsVersion === 2);
  }
  const state = publishProviderValues(record, structuredClone(before), evidence, randomUUID);
  const changed = JSON.stringify(before) !== JSON.stringify(state);
  const result = await db.execute<{ id: string }>(sql`with ${eligible(authority, opportunityId)}
    update opportunities o set working_state = ${JSON.stringify(state)}::jsonb,
      working_revision = o.working_revision + ${changed ? 1 : 0},
      research_settled_at = clock_timestamp(), updated_at = greatest(o.updated_at, clock_timestamp())
    from eligible join opportunity_business_enrichments be on be.opportunity_id = eligible.id and be.organization_id = eligible.organization_id
    where o.id = eligible.id and eligible.working_revision = ${record.workingRevision}
      and eligible.research_settled_at is null and eligible.linked_application_id is null and eligible.archived_at is null
      and be.id = ${record.executionId}::uuid and be.account = ${target.account} and be.environment = ${target.environment}
      and be.outcome = ${record.outcome} and be.published_at is not distinct from ${record.publishedAt}::timestamptz
      and be.evidence is not distinct from ${record.evidence == null ? null : JSON.stringify(record.evidence)}::jsonb
      and ${permitted}
    returning o.id`);
  return result.rows.length ? true : null;
}
