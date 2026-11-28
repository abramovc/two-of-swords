import { initialOpportunityWorkingState } from "./initial-working-state";
import "server-only";

import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { isOpportunityUuid, parseOpportunityIntake } from "./intake";
import { opportunityVisibility, type OpportunityActor, type OpportunityDb } from "./queries";
import { readBusinessCorrelation } from "./correlation";

export type OpportunityStartResult =
  | { opportunityId: string; error: null }
  | { opportunityId: null; error: "invalid" | "unconfirmed" };

export async function createOrRecoverOpportunity({
  actor, operationId, intake: input, correlation: correlationInput, db = getDb()
}: {
  actor: OpportunityActor;
  operationId: unknown;
  intake: unknown;
  correlation?: unknown;
  db?: OpportunityDb;
}): Promise<OpportunityStartResult> {
  const intake = parseOpportunityIntake(input);
  const correlation = correlationInput == null ? null : readBusinessCorrelation(correlationInput);
  if (!intake || !isOpportunityUuid(operationId) || (correlationInput != null && !correlation)) {
    return { opportunityId: null, error: "invalid" };
  }
  const payload = JSON.stringify(intake);
  const selection = correlation ? JSON.stringify(correlation) : null;
  try {
    // One guarded insert; uniqueness serializes competing requests. The shared
    // membership lock keeps creation ordered against concurrent deactivation.
    await db.execute(sql`
      with actor_membership as materialized (
        select user_id, organization_id from organization_memberships
        where organization_id = ${actor.organizationId} and user_id = ${actor.userId}
          and status = 'active'
        for share
      )
      insert into opportunities (
        id, organization_id, created_by_user_id, owner_user_id, assignee_user_id,
        source, start_operation_id, intake, internal_autocomplete, working_state, status, waiting_on
      )
      select gen_random_uuid(), organization_id, user_id, user_id, user_id,
        'internal_manual', ${operationId}::uuid, ${payload}::jsonb, ${selection}::jsonb, ${JSON.stringify(initialOpportunityWorkingState(correlation))}::jsonb, 'new', 'payline'
      from actor_membership
      on conflict (organization_id, created_by_user_id, start_operation_id) do nothing
    `);
  } catch {
    // An exception does not prove rollback. Reconcile the durable receipt below.
  }
  try {
    // Separate statement: a losing INSERT must read a fresh committed snapshot.
    const { rows } = await db.execute<{ id: string }>(sql`
      select opportunity.id from opportunities opportunity
      where opportunity.created_by_user_id = ${actor.userId}
        and opportunity.start_operation_id = ${operationId}::uuid
        and opportunity.intake = ${payload}::jsonb
        and opportunity.internal_autocomplete is not distinct from ${selection}::jsonb
        and ${opportunityVisibility(actor)}
    `);
    if (rows[0]) return { opportunityId: rows[0].id, error: null };
  } catch {
    // Retain the same operation and input; never turn an unavailable read into
    // permission to create a new intent or claim that nothing was committed.
  }
  return { opportunityId: null, error: "unconfirmed" };
}
