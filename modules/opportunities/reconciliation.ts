import { acquisitionResumeSql, acquisitionWorkSql } from "./middesk-acquisition-progress";
import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { pendingNotification, providerCheckDue } from "./provider-notifications";
import { processOpportunityNotifications } from "./notification-worker";
import { activationSql, productionActivationEnabled, opportunityMiddeskTarget } from "./activation";
import { checkBusinessEnrichment } from "./enrichment";
import { enrichmentConfigured } from "./enrichment-provider";
import { isOpportunityUuid } from "./intake";
import { publishAvailableOpportunityValues } from "./working-publication";
import type { OpportunityDb } from "./queries";
import { reconcilableOpportunities, type OpportunityProducerAuthority } from "./producer-authority";

type Candidate = { id: string; opportunityId: string; authority: OpportunityProducerAuthority; pending?: boolean };

/** Bounded Business retrieval plus independent stored-evidence publication.
 * No provider creation, automatic POST retry, or navigation-driven recovery. */
export async function reconcileOpportunityProviders({ opportunityId, db = getDb(), request = fetch }: {
  opportunityId?: string; db?: OpportunityDb; request?: typeof fetch;
} = {}) {
  if (!productionActivationEnabled("reconciliation")) throw new Error("Opportunity reconciliation is not activated in Production.");
  if (opportunityId !== undefined && !isOpportunityUuid(opportunityId)) throw new Error("Invalid Opportunity scope.");
  const target = opportunityMiddeskTarget();
  const eligible = reconcilableOpportunities(opportunityId);
  const permitted = activationSql("enrichment", sql`eligible.organization_id`, sql`eligible.id`, true);
  const enrichment = enrichmentConfigured() ? await db.execute<Candidate>(sql`with ${eligible}
    select execution.id, eligible.id as "opportunityId", eligible.authority, (${pendingNotification}) as pending
    from opportunity_business_enrichments execution join eligible on eligible.id = execution.opportunity_id
    where execution.started_at is not null and execution.business_id is not null
      and ((execution.published_at is null and execution.outcome in ('pending','uncertain'))
        or (execution.outcome <> 'failed' and exists (select 1 from opportunity_middesk_acquisitions a where a.id = execution.id and a.status <> 'complete'))
        or ${pendingNotification})
      and (not exists (select 1 from opportunity_middesk_acquisitions legacy where legacy.id = execution.id and not ${acquisitionResumeSql(sql`legacy`, sql`eligible`)}))
      and (execution.published_at is null or not exists (select 1 from opportunity_middesk_acquisitions paused where paused.id = execution.id
        and paused.status <> 'complete' and not ${acquisitionWorkSql(sql`paused`)}))
      and ${providerCheckDue} and ${permitted} and execution.account = ${target.account} and execution.environment = ${target.environment}
    order by execution.next_check_at nulls first, execution.id limit 2`) : { rows: [] };
  await Promise.allSettled(enrichment.rows.map(({ id, pending, ...input }) => pending
    ? processOpportunityNotifications({ target: { capability: "enrichment", id, opportunityId: input.opportunityId }, db, request })
    : checkBusinessEnrichment({ ...input, reconcileExecutionId: id, db, request })));
  // This selector does not require provider credentials, an incomplete acquisition,
  // or an unhandled webhook. A completed acquisition can have unfinished publication.
  const publication = await db.execute<Candidate>(sql`with ${eligible}
    select execution.id, eligible.id as "opportunityId", eligible.authority
    from opportunity_business_enrichments execution join eligible on eligible.id = execution.opportunity_id
    where eligible.research_settled_at is null and ${permitted}
      and execution.account = ${target.account} and execution.environment = ${target.environment}
      and (execution.outcome = 'failed' or (execution.published_at is not null and execution.outcome in ('completed','partial','no_result')))
    order by execution.updated_at, execution.id limit 2`);
  await Promise.allSettled(publication.rows.map(({ opportunityId: id, authority }) =>
    publishAvailableOpportunityValues({ authority, opportunityId: id, reconciliation: true, db })));
  return { selected: { enrichment: enrichment.rows.length, publication: publication.rows.length } };
}
