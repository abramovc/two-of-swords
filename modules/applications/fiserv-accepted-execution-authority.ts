import "server-only";

import { sql, type SQLWrapper } from "drizzle-orm";

import { getDb } from "@/db/client";
import { FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION } from "@/modules/online-forms/fiserv-signed-execution-contract";

type AcceptedFiservExecutionScope = {
  applicationId: string | SQLWrapper;
  organizationId: string | SQLWrapper;
};

type AcceptedFiservExecutionReadDb = Pick<
  ReturnType<typeof getDb>,
  "execute"
>;

/**
 * Durable production acceptance authority for material-write guards.
 *
 * Synthetic ceremony rows are intentionally excluded. Development QA must use
 * synthetic business data through the real accepted-execution path, which
 * persists the same non-synthetic production authority row used at runtime.
 */
export function getAcceptedFiservExecutionExistsSql({
  applicationId,
  organizationId,
}: AcceptedFiservExecutionScope) {
  return sql<boolean>`exists (${getAcceptedFiservExecutionCeremoniesSql({
    applicationId,
    organizationId,
  })})`;
}

export function getAcceptedFiservExecutionCeremoniesSql({
  applicationId,
  organizationId,
}: AcceptedFiservExecutionScope) {
  return sql`
    select accepted_ceremony.id
    from application_signing_ceremonies as accepted_ceremony
    where accepted_ceremony.application_id = ${applicationId}
      and accepted_ceremony.organization_id = ${organizationId}
      and accepted_ceremony.is_synthetic_fixture is false
      and accepted_ceremony.status in (
        'signed_pending_finalization',
        'finalization_failed',
        'finalized'
      )
      and accepted_ceremony.signing_input_snapshot_id is not null
      and accepted_ceremony.signing_input_snapshot_revision is not null
      and accepted_ceremony.evidence_snapshot ->> 'source' = 'production'
      and accepted_ceremony.evidence_snapshot -> 'fullStandard' ->> 'contractVersion' =
          ${FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION}
  `;
}

export async function hasAcceptedFiservExecution({
  applicationId,
  organizationId,
  database = getDb(),
}: AcceptedFiservExecutionScope & {
  database?: AcceptedFiservExecutionReadDb;
}) {
  const result = await database.execute<{ accepted: boolean }>(sql`
    select ${getAcceptedFiservExecutionExistsSql({
      applicationId,
      organizationId,
    })} as accepted
  `);

  return result.rows[0]?.accepted === true;
}
