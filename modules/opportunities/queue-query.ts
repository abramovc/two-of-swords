import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { operationalDayKey } from "@/lib/datetime";
import { opportunityVisibility, type OpportunityActor, type OpportunityDb } from "./queries";
import { projectQueueRow, queuePerson, type QueueRecord, type QueueData } from "./queue-view";
import { opportunityCorrelation } from "./correlation";

export async function readOpportunityQueue(actor: OpportunityActor, db: OpportunityDb = getDb()): Promise<QueueData> {
  // One tenant-scoped read includes archived rows so the existing progressive
  // filters can operate without shipping field history or a second queue.
  const { rows } = await db.execute<QueueRecord & { role: "admin" | "standard"; upstream: unknown; internal: unknown }>(sql`
    select opportunity.id, opportunity.intake, opportunity.source, opportunity.working_state as "workingState",
      opportunity.upstream_autocomplete as upstream, opportunity.internal_autocomplete as internal,
      opportunity.working_revision as "workingRevision", opportunity.created_at::text as "createdAt",
      creator.name as "creatorName", creator.email as "creatorEmail",
      opportunity.owner_user_id as "ownerUserId", owner.name as "ownerName", owner.email as "ownerEmail",
      opportunity.assignee_user_id as "assigneeUserId", assignee.name as "assigneeName", assignee.email as "assigneeEmail",
      opportunity.status, opportunity.waiting_on as "waitingOn", opportunity.closure_reason as "closureReason",
      opportunity.updated_at::text as "updatedAt", opportunity.archived_at::text as "archivedAt",
      opportunity.operational_revision as "operationalRevision", membership.role
    from opportunities opportunity
    left join users creator on creator.id = opportunity.created_by_user_id
    left join users owner on owner.id = opportunity.owner_user_id
    left join users assignee on assignee.id = opportunity.assignee_user_id
    join organization_memberships membership on membership.organization_id = opportunity.organization_id
      and membership.user_id = ${actor.userId} and membership.status = 'active'
    where ${opportunityVisibility(actor)}
    order by opportunity.archived_at, opportunity.updated_at desc, opportunity.id
  `);
  // Like the existing Application directory: only an active Admin can obtain
  // assignment candidates. The writer independently locks/validates the target.
  const people = await db.execute<{ id: string; name: string | null; email: string }>(sql`
    select member.id, member.name, member.email
    from organization_memberships target join users member on member.id = target.user_id
    where target.organization_id = ${actor.organizationId} and target.status = 'active'
      and exists(select 1 from organization_memberships actor
        where actor.organization_id = ${actor.organizationId} and actor.user_id = ${actor.userId}
          and actor.status = 'active' and actor.role = 'admin')
    order by coalesce(member.name, member.email), member.id
  `);
  return { rows: rows.map(({ upstream, internal, ...row }) => projectQueueRow({ ...row, correlation: opportunityCorrelation(upstream, internal) }, { userId: actor.userId, role: row.role })),
    people: people.rows.map((person) => queuePerson(person.id, person.name, person.email)!),
    currentUserId: actor.userId, today: operationalDayKey(new Date()) };
}
