import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { isOpportunityUuid } from "./intake";
import { type OpportunityActor, type OpportunityDb } from "./queries";
import { parseOperationalRequest, STATUS_VALUE, WAITING_VALUE, type OperationalRequest, type OperationalResult } from "./operations";

/** A single guarded statement, ordered with 763 via the same Opportunity row lock.
 * Only operational columns are updated. No intake, working revision or history write.
 * The caller's revision is never refreshed automatically to retry a stale intent.
 */
export async function writeOpportunityOperation({ actor, opportunityId, input, db = getDb() }: {
  actor: OpportunityActor; opportunityId: string; input: unknown; db?: OpportunityDb;
}): Promise<OperationalResult> {
  let request: OperationalRequest;
  try { request = parseOperationalRequest(input); } catch {
    return { ok: false, error: "invalid", message: "Choose a supported change and an explicit reason when closing." };
  }
  if (!isOpportunityUuid(opportunityId)) return { ok: false, error: "invalid", message: "This Opportunity is unavailable." };
  const { change } = request;
  const assignment = change.kind === "owner" || change.kind === "assignee";
  const target = assignment ? change.userId : null;
  const adminOnly = assignment || change.kind === "archive";
  const lifecycle = change.kind === "status"
    ? sql`opportunity.status in ('new', 'researching', 'follow_up', 'closed')`
    : change.kind === "waiting" ? sql`opportunity.status in ('new', 'researching', 'follow_up')` : sql`true`;
  const values = change.kind === "status"
    ? sql`status = ${STATUS_VALUE[change.status]}, closure_reason = ${change.reason ?? null}, waiting_on = case when ${change.status} = 'Closed' then 'none' else opportunity.waiting_on end`
    : change.kind === "waiting" ? sql`waiting_on = ${WAITING_VALUE[change.waiting]}`
    : change.kind === "owner" ? sql`owner_user_id = ${change.userId}::uuid`
    : change.kind === "assignee" ? sql`assignee_user_id = ${change.userId}::uuid`
    : sql`archived_at = clock_timestamp()`;
  const distinct = change.kind === "status"
    ? sql`(opportunity.status is distinct from ${STATUS_VALUE[change.status]} or opportunity.closure_reason is distinct from ${change.reason ?? null})`
    : change.kind === "waiting" ? sql`opportunity.waiting_on is distinct from ${WAITING_VALUE[change.waiting]}`
    : change.kind === "owner" ? sql`opportunity.owner_user_id is distinct from ${change.userId}::uuid`
    : change.kind === "assignee" ? sql`opportunity.assignee_user_id is distinct from ${change.userId}::uuid`
    : sql`opportunity.archived_at is null`;
  try {
    const { rows } = await db.execute<{ eligible: boolean; changed: boolean }>(sql`
      with actor_membership as materialized (
        select membership.role from organization_memberships membership
        where membership.organization_id = ${actor.organizationId}
          and membership.user_id = ${actor.userId} and membership.status = 'active'
        for share
      ), target_membership as materialized (
        select user_id from organization_memberships
        where organization_id = ${actor.organizationId} and user_id = ${target}::uuid and status = 'active'
        for share
      ), eligible as materialized (
        select opportunity.id from opportunities opportunity
        cross join actor_membership membership
        where opportunity.id = ${opportunityId}::uuid and opportunity.organization_id = ${actor.organizationId}
          and (membership.role = 'admin' or (${!adminOnly}
            and (opportunity.owner_user_id = ${actor.userId} or opportunity.assignee_user_id = ${actor.userId})))
          and (${target === null} or exists(select 1 from target_membership))
          and ${lifecycle} and opportunity.operational_revision = ${request.expectedRevision}
        for update of opportunity
      ), changed as (
        update opportunities opportunity set ${values},
          operational_revision = opportunity.operational_revision + 1,
          updated_at = greatest(opportunity.updated_at, clock_timestamp())
        from eligible where opportunity.id = eligible.id and ${distinct}
        returning opportunity.id
      )
      select exists(select 1 from eligible) as eligible, exists(select 1 from changed) as changed
    `);
    if (rows[0]?.eligible) return { ok: true, changed: rows[0].changed };
    return { ok: false, error: "conflict_or_denied", message: "This Opportunity changed or your access changed. Reload the queue before trying again." };
  } catch {
    // A lost response may have committed. Reload authority; do not replay against
    // a fresh revision or claim that nothing changed. No extra receipt subsystem.
    return { ok: false, error: "unconfirmed", message: "Couldn’t confirm the change. Reload the queue to check its current state." };
  }
}
