import { readOpportunityActivity } from "./activity-read";
import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  getOpportunityForActor,
  opportunityVisibility,
  type OpportunityActor,
  type OpportunityDb,
} from "./queries";
import { readBusinessEnrichment } from "./enrichment";
import { parseOpportunityIntake } from "./intake";
import { checkOpportunityApplication } from "./materialization";
import { readOpportunityNotes } from "./notes";
import {
  opportunityFieldsEditable,
  parseOpportunityWorkingState,
} from "./working-state";
import { operationalCapabilities } from "./operations";
import { readReportedEvidence } from "./reported-evidence-read";
import { reportedEvidence } from "./reported-evidence";
import type { OpportunityWorkspaceData } from "./workspace-view";

/** Passive, authorized detail read. Never execute/check/recover producer work. */
export async function readOpportunityWorkspace(
  actor: OpportunityActor,
  id: string,
  db: OpportunityDb = getDb(),
): Promise<OpportunityWorkspaceData | null> {
  const before = await getOpportunityForActor(actor, id, db);
  if (!before) return null;
  const { rows } = await db.execute<{
    owner: string;
    assignee: string;
    updatedAt: string;
    settledAt: string | null;
    closureReason: string | null;
    role: "admin" | "standard";
    executionId: string | null;
    startedAt: string | null;
    businessId: string | null;
  }>(sql`select coalesce(owner.name, owner.email, 'Unassigned') as owner,
    coalesce(assignee.name, assignee.email, 'Unassigned') as assignee,
    opportunity.updated_at::text as "updatedAt", opportunity.research_settled_at::text as "settledAt",
    opportunity.closure_reason as "closureReason", membership.role,
    execution.id as "executionId", execution.started_at::text as "startedAt", execution.business_id as "businessId"
    from opportunities opportunity
    join organization_memberships membership on membership.organization_id = opportunity.organization_id
      and membership.user_id = ${actor.userId} and membership.status = 'active'
    left join users owner on owner.id = opportunity.owner_user_id
    left join users assignee on assignee.id = opportunity.assignee_user_id
    left join opportunity_business_enrichments execution on execution.opportunity_id = opportunity.id and execution.organization_id = opportunity.organization_id
    where opportunity.id = ${id}::uuid and ${opportunityVisibility(actor)}`);
  const meta = rows[0];
  if (!meta) return null;
  const enrichment = await readBusinessEnrichment(actor, id, db);
  const reported = await readReportedEvidence(actor, id, db).catch(() => reportedEvidence(null, "unavailable"));
  if (!reported) return null;
  const [notes, activity] = await Promise.all([
    readOpportunityNotes(actor, id, db),
    readOpportunityActivity(actor, { opportunityId: id }, db),
  ]);
  const people =
    meta.role === "admin"
      ? (
          await db.execute<{ id: string; name: string }>(sql`
    select member.id, coalesce(member.name, member.email) as name from organization_memberships membership
    join users member on member.id = membership.user_id
    where membership.organization_id = ${actor.organizationId} and membership.status = 'active'
    and exists(select 1 from organization_memberships actor where actor.organization_id = ${actor.organizationId}
      and actor.user_id = ${actor.userId} and actor.status = 'active' and actor.role = 'admin')
    order by coalesce(member.name, member.email), member.id`)
        ).rows
      : [];
  const record = await getOpportunityForActor(actor, id, db);
  if (
    !record ||
    record.workingRevision !== before.workingRevision ||
    record.operationalRevision !== before.operationalRevision ||
    record.linkedApplicationId !== before.linkedApplicationId ||
    JSON.stringify(record.research) !== JSON.stringify(before.research)
  )
    return null;
  const intake = parseOpportunityIntake(record.intake);
  if (!intake) throw new Error("Invalid Opportunity intake");
  const linked = record.linkedApplicationId
    ? await checkOpportunityApplication(actor, id, db)
    : null;
  if (linked && linked.kind !== "linked")
    throw new Error("Opportunity Application link unavailable");
  return {
    id,
    context: {
      intake,
      source: record.source,
      creatorName: record.creatorName,
      creatorEmail: record.creatorEmail,
      research: record.research,
    },
    state: parseOpportunityWorkingState(record.workingState),
    revision: record.workingRevision,
    research: record.research,
    enrichment,
    reported,
    application: linked?.kind === "linked" ? linked.application : null,
    editable:
      opportunityFieldsEditable(record.status) && !record.linkedApplicationId,
    status: record.status,
    closureReason: meta.closureReason,
    operationalRevision: record.operationalRevision,
    owner: meta.owner,
    assignee: meta.assignee,
    assigneeId: record.assigneeUserId,
    people,
    capabilities: operationalCapabilities(meta.role, actor.userId, record),
    createdAt: record.createdAt,
    updatedAt: meta.updatedAt,
    settledAt: meta.settledAt,
    execution: meta.executionId
      ? { startedAt: meta.startedAt, businessId: meta.businessId }
      : null,
    notes,
    activity,
  };
}
