import { initialOpportunityWorkingState } from "./initial-working-state";
import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { parseApiIntake, type IntakeMachine } from "./api-intake";
import type { OpportunityDb } from "./queries";

export type ApiCreateResult =
  | { ok: true; submissionId: string; opportunityId: string; disposition: "created" | "recovered" }
  | { ok: false; error: "invalid" | "denied" | "conflict" | "unconfirmed" };

/** Machine create/recover has no human membership or general record-read grant. */
export async function createOrRecoverApiOpportunity({ machine, input, db = getDb() }: {
  machine: IntakeMachine; input: unknown; db?: OpportunityDb;
}): Promise<ApiCreateResult> {
  const accepted = parseApiIntake(input);
  if (!accepted) return { ok: false, error: "invalid" };
  const intake = JSON.stringify(accepted.intake), autocomplete = JSON.stringify(accepted.autocomplete);
  let insertedId: string | undefined;
  try {
    const result = await db.execute<{ id: string }>(sql`
      with caller as materialized (
        select id, organization_id, source from opportunity_intake_callers
        where id = ${machine.callerId}::uuid and clerk_organization_id = ${machine.clerkOrganizationId}
          and enabled and source = 'payline_website'
        for share
      ), target_membership as materialized (
        select membership.user_id, membership.status
        from organization_memberships membership
        join users target_user on target_user.id = membership.user_id
        join caller on caller.organization_id = membership.organization_id
        where target_user.email = ${process.env.OPPORTUNITY_INTAKE_ASSIGNEE_EMAIL?.trim().toLowerCase() || null}
          and caller.organization_id = ${process.env.OPPORTUNITY_INTAKE_ORGANIZATION_ID || null}::uuid
          and caller.id = ${process.env.OPPORTUNITY_INTAKE_CALLER_ID || null}::uuid
          and ${machine.clerkOrganizationId} = ${process.env.OPPORTUNITY_INTAKE_CLERK_ORGANIZATION_ID || null}
        for share of membership, target_user
      ), initial_responsibility as materialized (
        select case when status = 'active' then user_id else null end as user_id
        from target_membership
      )
      insert into opportunities (
        organization_id, created_by_intake_caller_id, owner_user_id, assignee_user_id,
        source, start_operation_id, intake, upstream_autocomplete, working_state, status, waiting_on
      )
      select organization_id, id,
        (select user_id from initial_responsibility), (select user_id from initial_responsibility),
        source, ${accepted.submissionId}::uuid,
        ${intake}::jsonb, ${autocomplete}::jsonb, ${JSON.stringify(initialOpportunityWorkingState(accepted.autocomplete))}::jsonb, 'new', 'payline' from caller
      on conflict (organization_id, created_by_intake_caller_id, start_operation_id) do nothing
      returning id
    `);
    insertedId = result.rows[0]?.id;
  } catch {
    // The INSERT may have committed. Only the durable receipt can resolve this.
  }
  try {
    // A new statement sees the winner after an INSERT uniqueness wait. Recheck
    // current grant under lock; ownership/archive/materialization never change
    // machine receipt identity or authorize disclosure of record contents.
    const result = await db.execute<{ id: string | null; equivalent: boolean | null }>(sql`
      with caller as materialized (
        select id, organization_id from opportunity_intake_callers
        where id = ${machine.callerId}::uuid and clerk_organization_id = ${machine.clerkOrganizationId}
          and enabled and source = 'payline_website'
        for share
      )
      select opportunity.id,
        (opportunity.intake = ${intake}::jsonb
          and opportunity.upstream_autocomplete = ${autocomplete}::jsonb) as equivalent
      from caller left join opportunities opportunity
        on opportunity.organization_id = caller.organization_id
        and opportunity.created_by_intake_caller_id = caller.id
        and opportunity.start_operation_id = ${accepted.submissionId}::uuid
    `);
    const receipt = result.rows[0];
    if (!receipt) return { ok: false, error: "denied" };
    if (receipt.id) {
      if (!receipt.equivalent) return { ok: false, error: "conflict" };
      return { ok: true, submissionId: accepted.submissionId, opportunityId: receipt.id,
        disposition: insertedId === receipt.id ? "created" : "recovered" };
    }
  } catch { /* An unavailable read never authorizes a new submission or cleanup. */ }
  return { ok: false, error: "unconfirmed" };
}
