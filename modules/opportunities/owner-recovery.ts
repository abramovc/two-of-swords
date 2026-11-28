import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { isOpportunityUuid } from "./intake";
import { opportunityMiddeskTarget, isOpportunityProduction, activationSql } from "./activation";
import { eligibleOpportunityProducer } from "./producer-authority";
import { canonicalResponseColumns, parseCanonicalPin, projectCanonicalEnrichment, type CanonicalResponse, type CanonicalPin } from "./middesk-evidence";
import { publishProviderValues } from "./machine-working-state";
import { currentWorkingField, parseOpportunityWorkingState, type WorkingContext } from "./working-state";
import type { OpportunityActor, OpportunityDb } from "./queries";

const fields = ["owner_first_name", "owner_last_name", "owner_title"] as const;
type RecordState = WorkingContext & {
  workingState: unknown; revision: number; settled: string; evidence: unknown;
  businessId: string;
};
export type OwnerRecoveryInput = {
  actor: OpportunityActor; opportunityId: string; executionId: string;
  mode?: "preview" | "apply"; expectedPreview?: string; db?: OpportunityDb;
};

/** Named-record operation only. Never invoked by navigation, creation, cron or
 * webhook. Preview performs no provider calls or data writes. Apply re-evaluates
 * the exact preview and CAS under native grant/parent locks. Original evidence
 * and settlement remain immutable; only eligible missing Owner fields can change.
 */
export async function recoverOpportunityOwner({ actor, opportunityId, executionId, mode = "preview", expectedPreview, db = getDb() }: OwnerRecoveryInput) {
  const unresolved = (reason: string) => ({ status: "unresolved" as const, reason });
  if (!isOpportunityUuid(opportunityId) || !isOpportunityUuid(executionId)) return unresolved("Invalid named record");
  if (mode !== "preview" && mode !== "apply") return unresolved("Unsupported recovery mode");
  const target = opportunityMiddeskTarget();
  const eligible = () => eligibleOpportunityProducer({ actor }, opportunityId, true);
  const applyAllowed = !isOpportunityProduction() || (process.env.OPPORTUNITY_PRODUCTION_OWNER_RECOVERY_ENABLED === "1" && process.env.OPPORTUNITY_PRODUCTION_SCOPE !== undefined);
  if (mode === "apply" && (!applyAllowed || !expectedPreview)) return unresolved("Explicit scoped recovery authorization and preview required");
  const { rows } = await db.execute<RecordState>(sql`with ${eligible()}
    select eligible.intake, eligible.source, creator.name as "creatorName", creator.email as "creatorEmail",
      eligible.working_state as "workingState", eligible.working_revision as revision,
      eligible.research_settled_at::text as settled, be.evidence,
      be.input->>'address' as "selectedBusinessAddress", a.business_id as "businessId"
    from eligible join opportunity_business_enrichments be on be.opportunity_id = eligible.id and be.organization_id = eligible.organization_id
    join opportunity_middesk_acquisitions a on a.id = be.id and a.enrichment_id = be.id and a.organization_id = eligible.organization_id
    left join users creator on creator.id = eligible.created_by_user_id
    where be.id = ${executionId}::uuid and be.account = ${target.account} and be.environment = ${target.environment}
      and a.account = be.account and a.environment = be.environment and a.query_version = 2
      and a.rest_complete and a.business_id = be.business_id and a.order_id = be.order_id
      and be.published_at is not null and eligible.research_settled_at is not null
      and eligible.working_state->>'ownerDefaultsVersion' = '2'
      and eligible.linked_application_id is null and eligible.archived_at is null`);
  const record = rows[0];
  if (!record) return unresolved("Not an eligible settled 10N-966 record, or access/freeze denied");
  let original: CanonicalPin;
  try { original = parseCanonicalPin((record.evidence as { canonical?: unknown })?.canonical); }
  catch { return unresolved("Original evidence pin unavailable"); }
  if (original.acquisitionId !== executionId || original.queryVersion !== 2 || original.responseIds.length > 2000)
    return unresolved("Not an eligible bounded original publication");
  const retained = await db.execute<CanonicalResponse>(sql`with ${eligible()}
    select ${canonicalResponseColumns} from eligible
    join opportunity_middesk_acquisitions a on a.opportunity_id = eligible.id and a.organization_id = eligible.organization_id
    join opportunity_middesk_responses response on response.acquisition_id = a.id
    where a.id = ${executionId}::uuid and a.account = ${target.account} and a.environment = ${target.environment}
      and eligible.linked_application_id is null and eligible.archived_at is null
      and response.id in (${sql.join(original.responseIds.map(id => sql`${id}::uuid`), sql`, `)})
    order by response.received_at, response.id limit 2001`);
  if (retained.rows.length > 2000 || original.responseIds.some(id => !retained.rows.some(r => r.id === id)))
    return unresolved("Retained evidence unavailable or exceeds bounded recovery");
  const evidence = projectCanonicalEnrichment({ pin: original, responses: retained.rows }, record.businessId, true, false, true);
  const before = parseOpportunityWorkingState(record.workingState), after = structuredClone(before);
  const proposed = publishProviderValues(record, structuredClone(before), evidence, randomUUID);
  const selected = publishProviderValues(record, { fields: {}, ownerDefaultsVersion: 2 }, evidence, randomUUID);
  // A previously supplied identity cannot be joined to another provider Person.
  if (fields.slice(0, 2).some(id => {
    const current = currentWorkingField(record, before, id).current.value;
    const candidate = selected.fields[id]?.current.value;
    return current != null && (candidate == null || String(current).toLowerCase() !== String(candidate).toLowerCase());
  })) return unresolved("Existing Owner identity cannot be coherently completed");
  for (const id of fields) {
    const current = currentWorkingField(record, before, id);
    if (current.current.value != null || current.decision || ["internal", "merchant", "intake"].includes(current.current.origin.class)) continue;
    if (proposed.fields[id]?.current.value != null) after.fields[id] = proposed.fields[id];
  }
  const changes = fields.filter(id => JSON.stringify(before.fields[id]) !== JSON.stringify(after.fields[id])).map(id => ({
    field: id, before: currentWorkingField(record, before, id).current.value, after: after.fields[id]!.current.value,
    provenance: after.fields[id]!.current.businessSupport,
  }));
  if (!changes.length) return unresolved("No supported missing defaults; already repaired, human-protected, or ambiguous");
  // Fingerprint the exact input, not generated alternative IDs. Preview/apply can
  // recompute independently and a stale/lost-response retry cannot overwrite work.
  const preview = createHash("sha256").update(JSON.stringify({ opportunityId, executionId, target,
    revision: record.revision, settled: record.settled, original, before })).digest("hex");
  if (mode === "preview") return { status: "preview" as const, preview, changes };
  if (preview !== expectedPreview) return unresolved("Preview is stale; read the new before/after state");
  const updated = await db.execute(sql`with ${eligible()}
    update opportunities o set working_state = ${JSON.stringify(after)}::jsonb,
      working_revision = o.working_revision + 1, updated_at = greatest(o.updated_at, clock_timestamp())
    from eligible join opportunity_business_enrichments be on be.opportunity_id = eligible.id and be.organization_id = eligible.organization_id
    join opportunity_middesk_acquisitions a on a.id = be.id
    where o.id = eligible.id and eligible.working_revision = ${record.revision}
      and eligible.working_state = ${JSON.stringify(record.workingState)}::jsonb
      and eligible.research_settled_at = ${record.settled}::timestamptz
      and eligible.linked_application_id is null and eligible.archived_at is null
      and be.id = ${executionId}::uuid and be.account = ${target.account} and be.environment = ${target.environment}
      and be.evidence = ${JSON.stringify(record.evidence)}::jsonb
      and ${activationSql("enrichment", sql`eligible.organization_id`, sql`eligible.id`, true)}
    returning o.id`);
  return updated.rows.length ? { status: "applied" as const, preview, changes } : unresolved("Authority, revision, evidence or freeze changed; preview again");
}
