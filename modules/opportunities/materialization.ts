import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { writeFullStandardOpportunityFoundation, fullStandardInitialDraft, type FullStandardDraftWriteDb } from "@/modules/applications/full-standard-draft-write";
import { getFullStandardDraftDefaultPricing } from "@/modules/applications/full-standard-draft-pilot";
import { CURRENT_FULL_STANDARD_CONTRACT } from "@/modules/applications/current-full-standard-contract";
import { getFriendlyApplicationReference } from "@/modules/applications/application-reference";
import { formatApplicationStatus } from "@/modules/applications/status";
import { getOpportunityForActor, opportunityVisibility, type OpportunityActor, type OpportunityDb } from "./queries";
import { projectOpportunityApplication } from "./application-projection";
import { isOpportunityUuid } from "./intake";
import type { MaterializationResult } from "./materialization-result";

/** Reconciliation never creates. Lock the same row to wait for a submitted
 * materialization, then read a fresh snapshot. Absence is not a rollback claim;
 * even a delayed request must still pass the unique link guard when it arrives.
 */
export async function checkOpportunityApplication(actor: OpportunityActor, opportunityId: string, db: OpportunityDb = getDb()): Promise<MaterializationResult> {
  if (!isOpportunityUuid(opportunityId)) return { kind: "denied" };
  try {
    const locked = await db.execute<{ id: string }>(sql`
      select opportunity.id from opportunities opportunity
      where opportunity.id = ${opportunityId}::uuid and ${opportunityVisibility(actor)}
      for update of opportunity
    `);
    if (!locked.rows[0]) return { kind: "denied" };
    const { rows } = await db.execute<{ linkedId: string | null; id: string | null; externalReference: string | null; status: string | null }>(sql`
      select opportunity.linked_application_id as "linkedId", application.id,
        application.external_reference as "externalReference", application.status
      from opportunities opportunity
      left join applications application on application.id = opportunity.linked_application_id
        and application.organization_id = opportunity.organization_id
        and exists (select 1 from organization_memberships membership
          where membership.organization_id = application.organization_id
            and membership.user_id = ${actor.userId} and membership.status = 'active'
            and (membership.role = 'admin' or (application.archived_at is null
              and (application.owner_user_id = ${actor.userId} or application.assignee_user_id = ${actor.userId}))))
      where opportunity.id = ${opportunityId}::uuid and ${opportunityVisibility(actor)}
    `);
    const row = rows[0];
    if (!row) return { kind: "denied" };
    if (!row.linkedId) return { kind: "absent" };
    return { kind: "linked", application: {
      id: row.linkedId,
      reference: getFriendlyApplicationReference({ id: row.linkedId, externalReference: row.externalReference }),
      status: row.status ? formatApplicationStatus(row.status) : null,
      accessible: !!row.id,
    } };
  } catch { return { kind: "indeterminate" }; }
}

export async function materializeOpportunity({ actor, opportunityId, expectedWorkingRevision, db = getDb() }: {
  actor: OpportunityActor; opportunityId: string; expectedWorkingRevision: number; db?: FullStandardDraftWriteDb;
}): Promise<MaterializationResult> {
  if (!isOpportunityUuid(opportunityId)) return { kind: "denied" };
  let record, draftData, pricing;
  try {
    record = await getOpportunityForActor(actor, opportunityId, db);
    if (!record) return { kind: "denied" };
    if (record.linkedApplicationId) return checkOpportunityApplication(actor, opportunityId, db);
    if (!Number.isSafeInteger(expectedWorkingRevision) || expectedWorkingRevision < 0 || record.workingRevision !== expectedWorkingRevision) return { kind: "changed" };
    draftData = fullStandardInitialDraft(projectOpportunityApplication(record, record.workingState));
    pricing = getFullStandardDraftDefaultPricing(CURRENT_FULL_STANDARD_CONTRACT.pricingContract, CURRENT_FULL_STANDARD_CONTRACT.pricingRevision);
  } catch {
    // No write was attempted. Still reconcile: another actor may have created it.
    const check = await checkOpportunityApplication(actor, opportunityId, db);
    return check.kind === "absent" ? { kind: "failed" } : check;
  }
  try {
    await writeFullStandardOpportunityFoundation({ db, actor, opportunity: record, draftData, pricing });
  } catch {
    const check = await checkOpportunityApplication(actor, opportunityId, db);
    return check.kind === "absent" ? { kind: "indeterminate" } : check;
  }
  const check = await checkOpportunityApplication(actor, opportunityId, db);
  return check.kind === "absent" ? { kind: "changed" } : check;
}
