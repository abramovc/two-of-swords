import "server-only";

import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { isOpportunityUuid, type OpportunityIntake } from "./intake";
import { opportunityCorrelation, type BusinessCorrelation, type CorrelationMatch } from "./correlation";
import { readWithOpportunityResearch } from "./research-read";

export type OpportunityActor = { organizationId: string; userId: string };
export type OpportunityDb = Pick<ReturnType<typeof getDb>, "execute">;
export type Opportunity = {
  id: string;
  workingState: unknown;
  workingRevision: number;
  research?: import("./research").ResearchState;
  operationalRevision: number;
  linkedApplicationId: string | null;
  intake: OpportunityIntake;
  createdAt: string;
  creatorName: string | null;
  creatorEmail: string | null;
  source: string;
  ownerUserId: string | null;
  assigneeUserId: string | null;
  status: string;
  waitingOn: string;
  correlation?: BusinessCorrelation | null;
};

// Authority is read in the same statement as the record, including on recovery.
// Creator and receipt possession are never visibility grants.
export function opportunityVisibility(actor: OpportunityActor) {
  return sql`opportunity.organization_id = ${actor.organizationId}
    and exists (
      select 1 from organization_memberships membership
      where membership.organization_id = opportunity.organization_id
        and membership.user_id = ${actor.userId}
        and membership.status = 'active'
        and (membership.role = 'admin'
          or opportunity.owner_user_id = membership.user_id
          or opportunity.assignee_user_id = membership.user_id)
    )`;
}

export async function getOpportunityForActor(
  actor: OpportunityActor,
  id: string,
  db: OpportunityDb = getDb()
): Promise<Opportunity | null> {
  if (!isOpportunityUuid(id)) return null;
  const { rows } = await readWithOpportunityResearch(sql`opportunity`, research => db.execute<Opportunity & { upstream: unknown; internal: unknown }>(sql`
    select opportunity.id, opportunity.intake, opportunity.source,
      ${research} as research,
      opportunity.upstream_autocomplete as upstream, opportunity.internal_autocomplete as internal,
      opportunity.working_state as "workingState", opportunity.working_revision as "workingRevision",
      opportunity.operational_revision as "operationalRevision", opportunity.linked_application_id as "linkedApplicationId",
      opportunity.created_at::text as "createdAt",
      creator.name as "creatorName", creator.email as "creatorEmail",
      opportunity.owner_user_id as "ownerUserId",
      opportunity.assignee_user_id as "assigneeUserId",
      opportunity.status, opportunity.waiting_on as "waitingOn"
    from opportunities opportunity
    left join users creator on creator.id = opportunity.created_by_user_id
    where opportunity.id = ${id} and ${opportunityVisibility(actor)}
  `));
  if (!rows[0]) return null;
  const { upstream, internal, ...record } = rows[0];
  return { ...record,
    correlation: opportunityCorrelation(upstream, internal) };
}

/** The existing annotation is a current authorization-filtered identity match.
 * Similar names and multiple local records never authorize an automatic choice.
 */
export async function annotateCorrelations(actor: OpportunityActor, candidates: BusinessCorrelation[], db: OpportunityDb = getDb()): Promise<CorrelationMatch[]> {
  if (!candidates.length) return [];
  const ids = JSON.stringify(candidates.map((c) => c.candidateReference));
  const { rows } = await db.execute<{ id: string; upstream: unknown; internal: unknown; owner: string; opened: string }>(sql`
    select opportunity.id, opportunity.upstream_autocomplete as upstream,
      opportunity.internal_autocomplete as internal,
      coalesce(owner.name, owner.email, 'Unassigned') as owner,
      to_char(opportunity.created_at at time zone 'America/Phoenix', 'Mon DD, YYYY') as opened
    from opportunities opportunity left join users owner on owner.id = opportunity.owner_user_id
    where ${opportunityVisibility(actor)}
      and opportunity.archived_at is null
      and (opportunity.upstream_autocomplete->>'candidateReference' in (select jsonb_array_elements_text(${ids}::jsonb))
        or opportunity.internal_autocomplete->>'candidateReference' in (select jsonb_array_elements_text(${ids}::jsonb)))
  `);
  return candidates.flatMap((selection): CorrelationMatch[] => {
    const matches = rows.filter((r) => opportunityCorrelation(r.upstream, r.internal)?.candidateReference === selection.candidateReference);
    return matches.length ? matches.map((match) => ({ selection, existing: { id: match.id, owner: match.owner, opened: match.opened } })) : [{ selection }];
  });
}
