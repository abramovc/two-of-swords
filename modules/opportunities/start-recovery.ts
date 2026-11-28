import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { isOpportunityUuid, parseOpportunityIntake } from "./intake";
import { readBusinessCorrelation } from "./correlation";
import { opportunityVisibility, type OpportunityActor, type OpportunityDb } from "./queries";

export type OpportunityStartRecovery =
  | { kind: "found"; opportunityId: string }
  | { kind: "absent" | "unconfirmed" | "invalid" };

/** Passive lookup of the original start, never a create or enrichment retry.
 * Absence permits only replay of that SAME intent: a delayed request may commit.
 */
export async function checkOpportunityStart({ actor, operationId, intake: input, correlation: correlationInput, db = getDb() }: {
  actor: OpportunityActor; operationId: unknown; intake: unknown; correlation?: unknown; db?: OpportunityDb;
}): Promise<OpportunityStartRecovery> {
  const intake = parseOpportunityIntake(input);
  const correlation = correlationInput == null ? null : readBusinessCorrelation(correlationInput);
  if (!intake || !isOpportunityUuid(operationId) || (correlationInput != null && !correlation)) return { kind: "invalid" };
  try {
    const { rows } = await db.execute<{ id: string }>(sql`
      select opportunity.id from opportunities opportunity
      where opportunity.created_by_user_id = ${actor.userId}
        and opportunity.start_operation_id = ${operationId}::uuid
        and opportunity.intake = ${JSON.stringify(intake)}::jsonb
        and opportunity.internal_autocomplete is not distinct from ${correlation ? JSON.stringify(correlation) : null}::jsonb
        and ${opportunityVisibility(actor)}
    `);
    return rows[0] ? { kind: "found", opportunityId: rows[0].id } : { kind: "absent" };
  } catch { return { kind: "unconfirmed" }; }
}
