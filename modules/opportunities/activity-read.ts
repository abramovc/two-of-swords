import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { opportunityVisibility, type OpportunityActor, type OpportunityDb } from "./queries";
import { projectOpportunityActivity, type OpportunityActivityReceipt } from "./activity";

/** Passive projection over existing receipts. No active/archive filter on the
 * Opportunity: materialization and archive must not erase authorized history.
 * The linked creation receipt is also Opportunity-owned history. Only its
 * immutable occurrence/actor are projected here; Application content and its
 * destination require Application access. Global Application creation remains
 * owned by its existing source reader.
 */
export async function readOpportunityActivity(
  actor: OpportunityActor,
  { opportunityId, limit = 501 }: { opportunityId?: string; limit?: number } = {},
  db: OpportunityDb = getDb(),
) {
  const { rows } = await db.execute<OpportunityActivityReceipt>(sql`
    with visible as (
      select opportunity.id, opportunity.organization_id, opportunity.created_at,
        opportunity.created_by_user_id, opportunity.source, opportunity.research_settled_at,
        opportunity.linked_application_id,
        coalesce(nullif(btrim(opportunity.working_state->'fields'->'business_legal_name'->'current'->>'value'), ''),
          nullif(btrim(opportunity.intake->>'business_legal_name'), ''), 'Opportunity') as label
      from opportunities opportunity
      where ${opportunityVisibility(actor)}
        ${opportunityId ? sql`and opportunity.id = ${opportunityId}::uuid` : sql``}
    ), occurrences as (
      select 'opportunity_created'::text as kind, o.id as source_id, o.id as opportunity_id,
        o.label, o.created_at as occurred_at, o.created_by_user_id as actor_id,
        o.source, null::text as outcome, false as application_accessible
      from visible o
      union all
      select 'opportunity_enrichment_settled', be.id, o.id, o.label,
        o.research_settled_at, null::uuid, o.source, be.outcome, false
      from visible o join opportunity_business_enrichments be
        on be.opportunity_id = o.id and be.organization_id = o.organization_id
      where o.research_settled_at is not null
        and (be.outcome = 'failed' or (be.published_at is not null and be.outcome in ('completed', 'partial', 'no_result')))
      ${!opportunityId ? sql`
      union all
      select 'note_added', note.id, o.id, o.label, note.created_at,
        note.created_by_user_id, o.source, null::text, false
      from visible o join application_notes note
        on note.opportunity_id = o.id and note.organization_id = o.organization_id
      ` : sql``}
      ${opportunityId ? sql`
      union all
      select 'application_created', application.id, o.id, o.label, application.created_at,
        application.created_by_user_id, o.source, null::text,
        exists (select 1 from organization_memberships membership
        where membership.organization_id = application.organization_id
          and membership.user_id = ${actor.userId} and membership.status = 'active'
          and (membership.role = 'admin' or (application.archived_at is null
            and (application.owner_user_id = ${actor.userId} or application.assignee_user_id = ${actor.userId}))))
      from visible o join applications application
        on application.id = o.linked_application_id and application.organization_id = o.organization_id
      ` : sql``}
    )
    select event.kind as "sourceType", event.source_id as "sourceId", event.opportunity_id as "opportunityId",
      event.label as "recordLabel", event.occurred_at::text as "occurredAt",
      event.actor_id as "actorUserId", author.name as "actorName",
      event.source as "intakeSource", event.outcome, event.application_accessible as "applicationAccessible"
    from occurrences event left join users author on author.id = event.actor_id
    order by event.occurred_at desc, event.kind, event.source_id
    ${opportunityId ? sql`` : sql`limit ${limit}`}
  `);
  return rows.map(projectOpportunityActivity);
}
