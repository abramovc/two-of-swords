import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { getAcceptedFiservExecutionExistsSql } from "@/modules/applications/fiserv-accepted-execution-authority";
import { signingWriteAuthoritySql } from "@/modules/applications/signing-write-authority";
import {
  getFullStandardPublicApplicationEligibilityCtes as getEligibilityCtes,
  type FullStandardPublicApplicationWriteDb,
  type FullStandardPublicApplicationEligibilityTarget,
} from "./full-standard-public-application-eligibility";

export function getFullStandardPublicApplicationEligibilityCtes(
  target: FullStandardPublicApplicationEligibilityTarget,
) {
  return getEligibilityCtes(
    target,
    target.expectedApplicationDraftData
      ? sql`not ${getAcceptedFiservExecutionExistsSql(target)}`
      : sql`true`,
  );
}

/** Fresh post-lock snapshot: an accepted signing or another editor may win while waiting. */
export async function executeFullStandardAnswerWrite<
  Row extends Record<string, unknown>,
>(
  database: FullStandardPublicApplicationWriteDb,
  target: FullStandardPublicApplicationEligibilityTarget,
  statement: SQL,
  returnSigningAuthority = false,
): Promise<Awaited<ReturnType<typeof database.execute<Row>>> & { signingWriteAuthority?: string }> {
  const lock =
    database.execute(sql`select id from applications where id = ${target.applicationId}
    and organization_id = ${target.organizationId} for update`);
  const write = database.execute<Row>(statement);
  // A separate statement sees AFTER-trigger effects. Keep it in this same batch:
  // the Application lock must not be released before capturing the save receipt.
  const receipt = returnSigningAuthority && target.expectedApplicationDraftData !== undefined
    ? database.execute<{ signingWriteAuthority: string }>(sql`
        select ${signingWriteAuthoritySql(target.applicationId)} as "signingWriteAuthority"
      `)
    : null;
  const [, result, authority] = await database.batch(receipt ? [lock, write, receipt] : [lock, write]);
  const written = result as Awaited<ReturnType<typeof database.execute<Row>>>;
  if (!receipt || written.rows.length === 0) return written;
  const [{ signingWriteAuthority }] = (authority as {
    rows: { signingWriteAuthority: string }[];
  }).rows;
  return { ...written, signingWriteAuthority };
}
