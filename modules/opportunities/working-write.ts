import { immutableOpportunityField } from "./research";
import { preserveLegalIdentityState } from "./identity-write";
import "server-only";

import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { getOpportunityForActor, type OpportunityActor, type OpportunityDb } from "./queries";
import { isOpportunityUuid } from "./intake";
import { changeOpportunityField, findWorkingOperation, isRecoveredWorkingOperation, opportunityFieldsEditable, parseFieldRequest, parseOpportunityWorkingState, type FieldRequest } from "./working-state";
import type { OpportunityMutationResult } from "./working-view";

/** One statement atomically commits authority, history, revision and last activity.
 * Membership/record locks order writes against revocation and future materialization.
 * No Application rows, immutable intake, or operational ownership are written.
 */
export async function writeOpportunityField({ actor, opportunityId, input, db = getDb() }: {
  actor: OpportunityActor & { name: string }; opportunityId: string; input: unknown; db?: OpportunityDb;
}): Promise<OpportunityMutationResult> {
  let request: FieldRequest;
  try { request = parseFieldRequest(input); } catch {
    return { ok: false, error: "invalid", message: "Choose a supported field and valid value." };
  }
  if (!isOpportunityUuid(opportunityId)) return { ok: false, error: "denied", message: "This Opportunity is unavailable." };
  try {
    const record = await getOpportunityForActor(actor, opportunityId, db);
    if (!record) return { ok: false, error: "denied", message: "This Opportunity is unavailable." };
    const state = parseOpportunityWorkingState(record.workingState);
    if (isRecoveredWorkingOperation(state, request, actor.userId)) return { ok: true, state, revision: record.workingRevision, editable: opportunityFieldsEditable(record.status), changed: true };
    if (immutableOpportunityField(request.fieldId)) return { ok: false, error: "denied", message: "Legal Business Name is fixed when the Opportunity is created." };
    if (!opportunityFieldsEditable(record.status)) return { ok: false, error: "denied", message: "Opportunity values are now read-only." };
    if (findWorkingOperation(state, request) || record.workingRevision !== request.expectedRevision) return { ok: false, error: "conflict", message: "This Opportunity changed. Reload before saving." };
    let next: ReturnType<typeof changeOpportunityField>;
    try {
      next = changeOpportunityField({ context: record, state, request, actor: { id: actor.userId, name: actor.name }, now: new Date().toISOString(), currentRevision: record.workingRevision });
    } catch (error) {
      return { ok: false, error: "invalid", message: error instanceof Error ? error.message : "Check this value." };
    }
    const result = await db.execute<{ eligible: boolean }>(sql`
      with actor_membership as materialized (
        select membership.role from organization_memberships membership
        where membership.organization_id = ${actor.organizationId}
          and membership.user_id = ${actor.userId} and membership.status = 'active'
        for share
      ), eligible as materialized (
        select opportunity.id from opportunities opportunity
        cross join actor_membership membership
        where opportunity.id = ${opportunityId}::uuid
          and opportunity.organization_id = ${actor.organizationId}
          and (membership.role = 'admin' or opportunity.owner_user_id = ${actor.userId} or opportunity.assignee_user_id = ${actor.userId})
          and opportunity.status in ('new', 'researching', 'follow_up', 'closed')
          and opportunity.working_revision = ${request.expectedRevision}
        for update of opportunity
      ), changed as (
        update opportunities opportunity
        set working_state = ${preserveLegalIdentityState(sql`${JSON.stringify(next.state)}::jsonb`, sql`opportunity.working_state`)},
            working_revision = opportunity.working_revision + 1,
            updated_at = greatest(opportunity.updated_at, clock_timestamp())
        from eligible where opportunity.id = eligible.id and ${next.changed}
        returning opportunity.id
      )
      select exists(select 1 from eligible) as eligible
    `);
    if (result.rows[0]?.eligible) return { ok: true, state: next.state, revision: record.workingRevision + (next.changed ? 1 : 0), editable: true, changed: next.changed };
  } catch {
    // A missing response is not proof of rollback. Reconcile the exact operation.
  }
  try {
    const current = await getOpportunityForActor(actor, opportunityId, db);
    if (!current) return { ok: false, error: "denied", message: "This Opportunity is unavailable." };
    const state = parseOpportunityWorkingState(current.workingState);
    if (isRecoveredWorkingOperation(state, request, actor.userId)) return { ok: true, state, revision: current.workingRevision, editable: opportunityFieldsEditable(current.status), changed: true };
    if (immutableOpportunityField(request.fieldId)) return { ok: false, error: "denied", message: "Legal Business Name is fixed when the Opportunity is created." };
    if (!opportunityFieldsEditable(current.status)) return { ok: false, error: "denied", message: "Opportunity values are now read-only." };
    if (current.workingRevision !== request.expectedRevision) return { ok: false, error: "conflict", message: "This Opportunity changed. Reload before saving." };
  } catch { /* Preserve operation/input while outcome cannot be established. */ }
  return { ok: false, error: "unconfirmed", message: "Couldn’t confirm this change. Try again to check the same save." };
}
