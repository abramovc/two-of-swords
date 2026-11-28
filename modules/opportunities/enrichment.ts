import { acquisitionResumeSql, acquisitionWorkSql } from "./middesk-acquisition-progress";
import { providerCheckDue, releaseProviderCheck } from "./provider-notifications";
import { initializeMiddeskAcquisition, openMiddeskSnapshot } from "./middesk-snapshot";
import { classifyCanonicalEnrichment, projectCanonicalEnrichment } from "./middesk-evidence";
import { publishAvailableOpportunityValues } from "./working-publication";
import { activationSql, executionAllowed, productionActivationEnabled, opportunityMiddeskTarget, type MiddeskAccess } from "./activation";
import { eligibleOpportunityProducer as eligible } from "./producer-authority";
import "server-only";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { isOpportunityUuid } from "./intake";
import { opportunityCorrelation } from "./correlation";
import type { IntakeMachine } from "./api-intake";
import type { OpportunityActor, OpportunityDb } from "./queries";
import { createEnrichment, retrieveEnrichment, enrichmentConfigured, type EnrichmentInput, type EnrichmentProviderResult } from "./enrichment-provider";
import { readEnrichmentEvidence, enrichmentMessages, type EnrichmentEvidence, type EnrichmentOutcome, type EnrichmentView } from "./enrichment-view";

type Authority = { actor: OpportunityActor } | { machine: IntakeMachine };
type Execution = {
  id: string; organizationId: string; account: string; environment: string; input: EnrichmentInput;
  startedAt: string | null; businessId: string | null; orderId: string | null;
  outcome: EnrichmentOutcome; evidence: EnrichmentEvidence | null; checkedAt: string | null;
};
const unavailable = (): EnrichmentView => ({ outcome: "unavailable", message: enrichmentMessages.unavailable, evidence: null });
const projection = sql`execution.id, execution.organization_id as "organizationId", execution.account, execution.environment, execution.input,
  execution.started_at::text as "startedAt", execution.business_id as "businessId", execution.order_id as "orderId",
  execution.outcome, execution.evidence, execution.checked_at::text as "checkedAt"`;

function view(row: Execution): EnrichmentView {
  return { outcome: row.outcome, message: enrichmentMessages[row.outcome], evidence: readEnrichmentEvidence(row.evidence),
    ...(row.checkedAt ? { checkedAt: row.checkedAt } : {}) };
}
export async function readBusinessEnrichment(actor: OpportunityActor, opportunityId: string, db: OpportunityDb = getDb()): Promise<EnrichmentView> {
  if (!isOpportunityUuid(opportunityId)) return unavailable();
  try {
    const { rows } = await db.execute<Execution>(sql`with ${eligible({ actor }, opportunityId)}
      select ${projection} from opportunity_business_enrichments execution join eligible on eligible.id = execution.opportunity_id`);
    return rows[0] ? view(rows[0]) : unavailable();
  } catch { return unavailable(); }
}

/** A single bounded native operation. Never throws provider/database details to
 * callers. Called by intentional starts, bounded reconciliation, or explicit recovery.
 */
export async function checkBusinessEnrichment({ authority, opportunityId, recoveryBusinessId, reconcileExecutionId, db = getDb(), request = fetch, notificationWorker = false }: {
  authority: Authority; opportunityId: string; recoveryBusinessId?: string; reconcileExecutionId?: string; db?: OpportunityDb; request?: typeof fetch; notificationWorker?: boolean;
}): Promise<boolean> {
  if (!isOpportunityUuid(opportunityId) || !enrichmentConfigured() || (recoveryBusinessId && !isOpportunityUuid(recoveryBusinessId))) return false;
  if (reconcileExecutionId && (!isOpportunityUuid(reconcileExecutionId) || recoveryBusinessId)) return false;
  const target = opportunityMiddeskTarget();
  if (reconcileExecutionId && !productionActivationEnabled("reconciliation")) return false;
  let claimed: { id: string; checkId: string } | undefined;
  try {
    if (!reconcileExecutionId) {
      const { rows: contexts } = await db.execute<{ upstream: unknown; internal: unknown }>(sql`
        with ${eligible(authority, opportunityId, !!recoveryBusinessId)}
        select upstream_autocomplete as upstream, internal_autocomplete as internal from eligible
        where linked_application_id is null and archived_at is null
          and ${activationSql("enrichment", sql`organization_id`, sql`id`)}
      `);
      const correlation = contexts[0] && opportunityCorrelation(contexts[0].upstream, contexts[0].internal);
      // A city/state alone is not a usable address; never manufacture missing input.
      const address = correlation?.selectedCandidate.address?.trim();
      if (!recoveryBusinessId && correlation && address && address.length <= 2000) {
        const input: EnrichmentInput = { candidateReference: correlation.candidateReference, name: correlation.selectedCandidate.name, address };
        await db.execute(sql`with ${eligible(authority, opportunityId, !!recoveryBusinessId)}
          insert into opportunity_business_enrichments (organization_id, opportunity_id, account, environment, input)
          select organization_id, id, ${target.account}, ${target.environment}, ${JSON.stringify(input)}::jsonb from eligible
          where linked_application_id is null and archived_at is null
          and ${activationSql("enrichment", sql`organization_id`, sql`id`)}
          on conflict (opportunity_id) do nothing`);
      }
      await db.execute(sql`with ${eligible(authority, opportunityId, !!recoveryBusinessId)}
        update opportunity_business_enrichments execution set outcome = 'suppressed', updated_at = clock_timestamp()
        from eligible where execution.opportunity_id = eligible.id and (eligible.linked_application_id is not null or eligible.archived_at is not null)
          and execution.started_at is null and execution.outcome <> 'suppressed'`);
    }
    const { rows } = await db.execute<Execution & { send: boolean; checkId: string }>(sql`
      with ${eligible(authority, opportunityId, !!recoveryBusinessId)}, claim as materialized (
        select execution.id, execution.started_at is null as send from opportunity_business_enrichments execution
        join eligible on eligible.id = execution.opportunity_id
        where execution.account = ${target.account} and execution.environment = ${target.environment}
          and ${activationSql("enrichment", sql`eligible.organization_id`, sql`eligible.id`, !!reconcileExecutionId)}
          and (${!recoveryBusinessId} or execution.started_at is not null)
          and (${!reconcileExecutionId} or (execution.id = ${reconcileExecutionId ?? null}::uuid
            and execution.started_at is not null and execution.business_id is not null
            and (execution.outcome in ('pending', 'uncertain') or exists (select 1 from opportunity_middesk_acquisitions a where a.id = execution.id and a.status <> 'complete'))
            and eligible.linked_application_id is null and eligible.archived_at is null))
          and (eligible.research_settled_at is null or execution.published_at is not null)
          and (execution.published_at is null or (${!!reconcileExecutionId} and exists (select 1 from opportunity_middesk_acquisitions a where a.id = execution.id and a.status <> 'complete'))) and (execution.outcome <> 'failed' or ${!!recoveryBusinessId})
          and (not exists (select 1 from opportunity_middesk_acquisitions legacy where legacy.id = execution.id and not ${acquisitionResumeSql(sql`legacy`, sql`eligible`)}))
          and (execution.published_at is null or not exists (select 1 from opportunity_middesk_acquisitions paused where paused.id = execution.id
            and paused.status <> 'complete' and not ${acquisitionWorkSql(sql`paused`)}))
          and ${providerCheckDue}
          and (execution.started_at is not null or (eligible.linked_application_id is null and eligible.archived_at is null))
        for update of execution
      ), claimed as (
      update opportunity_business_enrichments execution set
        started_at = coalesce(execution.started_at, clock_timestamp()), check_id = ${randomUUID()}::uuid,
        next_check_at = clock_timestamp() + interval '120 seconds', outcome = case when execution.published_at is null then 'uncertain' else execution.outcome end, updated_at = clock_timestamp()
      from claim where execution.id = claim.id
      returning ${projection}, execution.organization_id, execution.opportunity_id, claim.send, execution.check_id as "checkId"
      ), acquisition as (${initializeMiddeskAcquisition()})
      select claimed.* from claimed left join acquisition on acquisition.id = claimed.id
    `);
    const run = rows[0];
    // A committed-but-response-lost claim never creates again. Recovery only reads existing resources.
    if (!run) return false;
    claimed = run;
    const access: MiddeskAccess = { target: { account: run.account, environment: run.environment }, executionId: run.id,
      organizationId: run.organizationId, opportunityId, reconciliation: !!reconcileExecutionId };
    const snapshot = await openMiddeskSnapshot({ authority, access, capability: "enrichment", checkId: run.checkId, db, request });
    const providerRequest = snapshot.request;
    let result: EnrichmentProviderResult;
    if (run.send) {
      result = await createEnrichment(run.id, run.input, providerRequest, access);
      // Persist partial identity before further network calls. An ambiguous DB
      // result exits; no compensating delete or repeated POST is permitted.
      const saved = await persist(run, result, authority, opportunityId, db, access);
      if (!saved || !result.businessId) { await snapshot.outcome(result.diagnostic); return false; }
      run.businessId = result.businessId; run.orderId = result.orderId ?? null;
    }
    result = await retrieveEnrichment({ id: run.id, businessId: run.businessId, orderId: run.orderId, recoveryBusinessId }, providerRequest, access, snapshot.proven);
    // Retain verified recovery identities before the longer acquisition pass.
    // This never publishes evidence or resubmits a provider creation.
    if (result.evidence) await persist(run, { ...result, evidence: undefined }, authority, opportunityId, db, access);
    await snapshot.outcome(result.diagnostic);
    // Canonical acquisition is bounded. A partial GraphQL pass may publish its
    // supported result once; later canonical recovery does not republish it.
    await snapshot.finish();
    let canonicalOutcome: "completed" | "partial" | "no_result" | undefined;
    if (result.evidence && result.businessId) {
      const publication = await snapshot.publication();
      canonicalOutcome = classifyCanonicalEnrichment(publication, result.businessId);
      result.evidence = projectCanonicalEnrichment(publication, result.businessId);
    }
    const saved = await persist(run, result, authority, opportunityId, db, access, canonicalOutcome);
    // A sealed prior publication may finish storage-only acquisition without
    // changing its immutable evidence. Notification handoff handles that case.
    return saved && ["retrieved", "pending", "rejected", "request_rejected"].includes(result.diagnostic);
  } catch { return false; /* Durable IDs/evidence remain recoverable. No raw errors. */ }
  finally {
    if (claimed) try {
      await releaseProviderCheck({ capability: "enrichment", id: claimed.id, opportunityId }, authority, claimed.checkId, db, request, notificationWorker);
    } catch { /* Unknown release keeps the existing crash lease and notification. */ }
  }
}

async function persist(run: Execution & { checkId: string }, result: EnrichmentProviderResult, authority: Authority, opportunityId: string, db: OpportunityDb, access: MiddeskAccess, canonicalOutcome?: "completed" | "partial" | "no_result") {
  // A successful, previously authorized claim is the capability to retain only
  // provider identity for this immutable execution. Reassignment/revocation or
  // a newer GET check cannot erase the acknowledgement of an external write.
  // This query cannot publish evidence or change lifecycle/claim ownership.
  if (result.businessId || result.orderId) await db.execute(sql`
    with parent as materialized (
      select id from opportunities where id = ${opportunityId}::uuid
        and organization_id = ${run.organizationId}::uuid for update
    )
    update opportunity_business_enrichments execution set
      business_id = coalesce(execution.business_id, ${result.businessId ?? null}::uuid),
      order_id = coalesce(execution.order_id, ${result.orderId ?? null}::uuid), updated_at = clock_timestamp()
    from parent where execution.opportunity_id = parent.id and execution.id = ${run.id}::uuid
      and execution.organization_id = ${run.organizationId}::uuid
      and execution.account = ${run.account} and execution.environment = ${run.environment}
      and execution.started_at = ${run.startedAt}::timestamptz and execution.published_at is null
      and (execution.business_id is null or ${result.businessId ?? null}::uuid is null or execution.business_id = ${result.businessId ?? null}::uuid)
      and (execution.order_id is null or ${result.orderId ?? null}::uuid is null or execution.order_id = ${result.orderId ?? null}::uuid)
      and ((execution.business_id is null and ${result.businessId ?? null}::uuid is not null)
        or (execution.order_id is null and ${result.orderId ?? null}::uuid is not null))
  `);
  if (!executionAllowed("enrichment", access)) return false;
  // Never publish evidence using a classification inferred from its finite view.
  if (result.evidence && !canonicalOutcome) return false;
  const outcome: EnrichmentOutcome = result.evidence
    ? canonicalOutcome!
    : result.diagnostic === "pending" ? "pending" : ["rejected", "request_rejected"].includes(result.diagnostic) ? "failed" : "uncertain";
  const { rows } = await db.execute<{ id: string }>(sql`
    with ${eligible(authority, opportunityId)}, locked as materialized (
      select execution.id, (eligible.linked_application_id is null and eligible.archived_at is null) as publishable
      from opportunity_business_enrichments execution join eligible on eligible.id = execution.opportunity_id
      where execution.id = ${run.id}::uuid and execution.check_id = ${run.checkId}::uuid
        and execution.next_check_at > clock_timestamp()
        and execution.published_at is null
        and (execution.business_id is null or ${result.businessId ?? null}::uuid is null or execution.business_id = ${result.businessId ?? null}::uuid)
        and (execution.order_id is null or ${result.orderId ?? null}::uuid is null or execution.order_id = ${result.orderId ?? null}::uuid)
      for update of execution
    )
    update opportunity_business_enrichments execution set
      business_id = coalesce(execution.business_id, ${result.businessId ?? null}::uuid),
      order_id = coalesce(execution.order_id, ${result.orderId ?? null}::uuid),
      provider_status = coalesce(${result.status ?? null}, execution.provider_status),
      diagnostic = ${result.diagnostic}, outcome = case when locked.publishable then ${outcome} else 'suppressed' end,
      evidence = case when locked.publishable then ${result.evidence ? JSON.stringify(result.evidence) : null}::jsonb else null end,
      published_at = case when locked.publishable and ${!!result.evidence} then clock_timestamp() else null end,
      checked_at = clock_timestamp(), updated_at = clock_timestamp()
    from locked where execution.id = locked.id
      and ${activationSql("enrichment", sql`execution.organization_id`, sql`execution.opportunity_id`, !!access.reconciliation)}
    returning execution.id
  `);
  if (rows[0] && (result.evidence || outcome === "failed")) {
    await publishAvailableOpportunityValues({ authority, opportunityId, reconciliation: !!access.reconciliation, db });
  }
  return !!rows[0];
}
