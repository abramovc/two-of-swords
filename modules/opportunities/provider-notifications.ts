import "server-only";
import { after } from "next/server";
import { sql } from "drizzle-orm";
import { activationSql, opportunityMiddeskTarget } from "./activation";
import { eligibleOpportunityProducer, type OpportunityProducerAuthority } from "./producer-authority";
import type { OpportunityDb } from "./queries";

export type NotificationTarget = { capability: "enrichment"; id: string; opportunityId: string };
export const notificationTable = () => sql`opportunity_business_enrichments`;
export const pendingNotification = sql`execution.webhook_generation > execution.webhook_handled_generation`;
export const idleProviderCheck = sql`(execution.check_id is null or execution.next_check_at <= clock_timestamp())`;
export const providerCheckDue = sql`(execution.next_check_at is null or execution.next_check_at <= clock_timestamp()
  or (execution.check_id is null and ${pendingNotification}))`;

/** Apply to both advisory selection and locked writes. The receiver never grants
 * broader permissions than scheduled reconciliation. */
export function notificationEligibility(capability: NotificationTarget["capability"]) {
  const target = opportunityMiddeskTarget();
  return sql`execution.organization_id = eligible.organization_id and execution.opportunity_id = eligible.id
    and execution.account = ${target.account} and execution.environment = ${target.environment}
    and execution.started_at is not null and execution.business_id is not null
    and eligible.linked_application_id is null and eligible.archived_at is null
    and ${activationSql(capability, sql`eligible.organization_id`, sql`eligible.id`, true)}`;
}

/** Finished work releases only its own fencing token, preserving the cron due
 * time. Crashes/unknown claim acknowledgements retain the full 120-second lease.
 * Acceptance and release serialize on the parent: either the receiver observes
 * idle work, or this finishing worker observes the pending notification. */
export async function releaseProviderCheck(target: NotificationTarget, authority: OpportunityProducerAuthority,
  checkId: string, db: OpportunityDb, request: typeof fetch, notificationWorker: boolean) {
  const { rows } = await db.execute<{ pending: boolean }>(sql`with ${eligibleOpportunityProducer(authority, target.opportunityId)}
    update ${notificationTable()} execution set check_id = null
    from eligible where execution.opportunity_id = eligible.id and execution.organization_id = eligible.organization_id
      and execution.id = ${target.id}::uuid and execution.check_id = ${checkId}::uuid
    returning (${pendingNotification}) as pending`);
  if (rows[0]?.pending && !notificationWorker) {
    try {
      after(async () => {
        const { processOpportunityNotifications } = await import("./notification-worker");
        await processOpportunityNotifications({ target, db, request });
      });
    } catch { /* Durable generation remains available to cron. */ }
  }
}
