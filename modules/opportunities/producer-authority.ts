import "server-only";
import { sql } from "drizzle-orm";
import type { IntakeMachine } from "./api-intake";
import type { OpportunityActor } from "./queries";
export type OpportunityProducerAuthority = { actor: OpportunityActor } | { machine: IntakeMachine };

/** Membership/grant lock precedes the Opportunity lock, matching native writers.
 * Machine authority is only over its own creation receipt, never human evidence.
 */
export function eligibleOpportunityProducer(authority: OpportunityProducerAuthority, opportunityId: string, recovery = false) {
  const grant = "actor" in authority ? sql`
    select organization_id, user_id, role from organization_memberships
    where organization_id = ${authority.actor.organizationId}::uuid and user_id = ${authority.actor.userId}::uuid
      and status = 'active' for share
  ` : sql`
    select id, organization_id from opportunity_intake_callers where id = ${authority.machine.callerId}::uuid
      and clerk_organization_id = ${authority.machine.clerkOrganizationId} and enabled and source = 'payline_website' for share
  `;
  const access = "actor" in authority
    ? sql`(gr.role = 'admin' or opportunity.owner_user_id = gr.user_id or opportunity.assignee_user_id = gr.user_id)
        and (${!recovery} or gr.role = 'admin')`
    : sql`opportunity.created_by_intake_caller_id = gr.id and ${!recovery}`;
  return sql`grant_row as materialized (${grant}), eligible as materialized (
    select opportunity.* from opportunities opportunity cross join grant_row gr
    where opportunity.id = ${opportunityId}::uuid and opportunity.organization_id = gr.organization_id and ${access}
    for update of opportunity
  )`;
}

/** Advisory selection only; native writers lock and revalidate this grant. */
export function reconcilableOpportunities(opportunityId?: string) {
  return sql`eligible as materialized (
    select opportunity.*, grant_row.authority from opportunities opportunity
    cross join lateral (
      select jsonb_build_object('machine', jsonb_build_object('callerId', caller.id,
        'clerkOrganizationId', caller.clerk_organization_id)) as authority
      from opportunity_intake_callers caller
      where caller.id = opportunity.created_by_intake_caller_id and caller.organization_id = opportunity.organization_id
        and caller.enabled and caller.source = 'payline_website'
      union all
      (select jsonb_build_object('actor', jsonb_build_object('organizationId', member.organization_id, 'userId', member.user_id))
      from organization_memberships member where member.organization_id = opportunity.organization_id and member.status = 'active'
        and (member.user_id in (opportunity.owner_user_id, opportunity.assignee_user_id) or member.role = 'admin')
      order by (member.user_id = opportunity.owner_user_id) desc, (member.user_id = opportunity.assignee_user_id) desc, member.user_id limit 1)
      limit 1
    ) grant_row
    where opportunity.linked_application_id is null and opportunity.archived_at is null
      and (${opportunityId ?? null}::uuid is null or opportunity.id = ${opportunityId ?? null}::uuid)
  )`;
}
