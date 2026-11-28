import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { checkBusinessEnrichment } from "./enrichment";
import { publishAvailableOpportunityValues } from "./working-publication";
import { productionActivationEnabled } from "./activation";
import { eligibleOpportunityProducer, reconcilableOpportunities, type OpportunityProducerAuthority } from "./producer-authority";
import { idleProviderCheck, notificationEligibility, notificationTable, pendingNotification, type NotificationTarget } from "./provider-notifications";
import type { OpportunityDb } from "./queries";

/** One notification and at most one overlapping notification per invocation.
 * No provider creation, new provider work. */
export async function processOpportunityNotifications({ target, db = getDb(), request = fetch }: {
  target: NotificationTarget; db?: OpportunityDb; request?: typeof fetch;
}) {
  if (!productionActivationEnabled("reconciliation")) return;
  try {
    for (let pass = 0; pass < 2; pass++) {
      const { rows } = await db.execute<{ generation: string; authority: OpportunityProducerAuthority; terminal: boolean }>(sql`
        with ${reconcilableOpportunities(target.opportunityId)}
        select execution.webhook_generation::text as generation, eligible.authority,
          (execution.published_at is not null or execution.outcome = 'failed') as terminal
        from ${notificationTable()} execution join eligible on eligible.id = execution.opportunity_id
        where execution.id = ${target.id}::uuid and ${notificationEligibility(target.capability)}
          and ${pendingNotification} and ${idleProviderCheck}`);
      const pending = rows[0]; if (!pending) return;
      const { authority, generation } = pending;
      // Capture generation BEFORE native retrieval; never consume a signal that
      // arrived after those reads. The native claim revalidates all authority.
      const checked = await checkBusinessEnrichment({
        authority, opportunityId: target.opportunityId, reconcileExecutionId: target.id, notificationWorker: true, db, request,
      });
      if (!checked && !pending.terminal) return;
      // Finish stored Business publication before acknowledging a terminal signal.
      const settled = await db.execute(sql`with ${eligibleOpportunityProducer(authority, target.opportunityId)}
        select execution.id from ${notificationTable()} execution join eligible on eligible.id = execution.opportunity_id
        where execution.id = ${target.id}::uuid and ${notificationEligibility(target.capability)}
          and (execution.published_at is not null or execution.outcome = 'failed')`);
      if (settled.rows.length) {
        if (!await publishAvailableOpportunityValues({ authority, opportunityId: target.opportunityId, reconciliation: true, db })) return;
      }
      const handled = await db.execute(sql`with ${eligibleOpportunityProducer(authority, target.opportunityId)}
        update ${notificationTable()} execution
          set webhook_handled_generation = greatest(execution.webhook_handled_generation, ${generation}::bigint)
        from eligible where execution.id = ${target.id}::uuid and ${notificationEligibility(target.capability)}
          and ${idleProviderCheck}
        returning execution.id`);
      if (!handled.rows.length) return;
    }
  } catch { /* Durable generations/claims survive interruption; cron recovers. */ }
}
