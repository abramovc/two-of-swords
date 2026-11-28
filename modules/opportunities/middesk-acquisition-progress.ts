import "server-only";
import { createHash } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { legacyMiddeskRecoverySql } from "./activation";
import { businessConnections, MIDDESK_SELECTION_REVISION, snapshotQuery, type BusinessConnection } from "./middesk-snapshot-query";

export type SnapshotStage = BusinessConnection | "businessCore";
export type SnapshotProgress = {
  restResponses?: Record<string, string>; business?: boolean; businessCore?: boolean; recoveryQueryVersion?: number;
  selectionRevision?: string;
  connections?: Partial<Record<BusinessConnection, { after: string | null; complete: boolean; responseIds?: string[] }>>;
  invalidQueries?: Partial<Record<SnapshotStage, { hash: string; responseId: string; code: "invalid_query" }>>;
};
export const snapshotStages: SnapshotStage[] = ["registrations", "peopleCore", "businessCore", ...businessConnections.filter(c => c !== "registrations" && c !== "peopleCore")];
export const stageHash = (stage: SnapshotStage) => createHash("sha256").update(snapshotQuery(stage === "businessCore" ? undefined : stage)).digest("hex");
export function stageComplete(progress: SnapshotProgress, stage: SnapshotStage): boolean {
  // Old successful aggregate reads remain valid; never reinterpret/reset their cursors.
  if (stage === "businessCore") return progress.business === true || progress.businessCore === true;
  if (stage === "policyResults" && progress.business === true) return true;
  if (stage === "peopleCore" && progress.connections?.people?.complete === true) return true;
  return progress.connections?.[stage]?.complete === true;
}
export const stageBlocked = (progress: SnapshotProgress, stage: SnapshotStage) => progress.invalidQueries?.[stage]?.hash === stageHash(stage);

/** Same completion predicates as the request loop, also used by the locked claim. */
export function acquisitionWorkSql(alias: SQL) {
  const completeStages: SQL[] = [];
  const fetchableStages = snapshotStages.map(stage => {
    const complete = stage === "businessCore"
      ? sql`(${alias}.progress->>'business' = 'true' or ${alias}.progress->>'businessCore' = 'true')`
      : stage === "policyResults"
        ? sql`(${alias}.progress->>'business' = 'true' or ${alias}.progress->'connections'->'policyResults'->>'complete' = 'true')`
        : stage === "peopleCore"
          ? sql`(${alias}.progress->'connections'->'people'->>'complete' = 'true' or ${alias}.progress->'connections'->'peopleCore'->>'complete' = 'true')`
          : sql`(${alias}.progress->'connections'->${stage}->>'complete' = 'true')`;
    completeStages.push(sql`coalesce(${complete}, false)`);
    return sql`(not coalesce(${complete}, false) and coalesce(${alias}.progress->'invalidQueries'->${stage}->>'hash', '') <> ${stageHash(stage)})`;
  });
  // A crash after the last page can leave only the final completion write.
  return sql`(${alias}.status <> 'complete' and ((${sql.join(fetchableStages, sql` or `)}) or (${sql.join(completeStages, sql` and `)})))`;
}

/** New/current work may finish storage after settlement. Installing this patch
 * does not enroll previously settled acquisitions in historical recovery. */
export function acquisitionResumeSql(acquisition: SQL, opportunity: SQL) {
  return sql`(${acquisition}.status = 'complete' or (${acquisition}.query_version in (1, 2) and
    (${acquisition}.query_version <> 1 or ${legacyMiddeskRecoverySql(sql`${opportunity}.organization_id`, sql`${opportunity}.id`)}) and
    (${opportunity}.research_settled_at is null or coalesce(${acquisition}.progress->>'selectionRevision', '') = ${MIDDESK_SELECTION_REVISION}
      or ${legacyMiddeskRecoverySql(sql`${opportunity}.organization_id`, sql`${opportunity}.id`)})))`;
}

export function invalidQueryErrors(errors: unknown): boolean {
  if (!Array.isArray(errors) || !errors.length) return false;
  return errors.every(error => error && typeof error === "object" && (
    ["undefinedField", "GRAPHQL_VALIDATION_FAILED", "argumentNotAccepted", "missingRequiredArguments", "selectionMismatch"].includes(error.extensions?.code) ||
    typeof error.message === "string" && /(?:Cannot query field|Field .+doesn't exist on type|Unknown argument|must have a selection of subfields)/.test(error.message)
  ));
}
