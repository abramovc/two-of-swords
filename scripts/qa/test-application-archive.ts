import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  archiveApplicationForContext,
  SIGNED_FINALIZATION_ARCHIVE_DENIAL_MESSAGE,
  type ApplicationArchiveWriteDb,
} from "@/modules/applications/application-archive-write";

const applicationId = "00000000-0000-4000-8000-000000000101";
const organizationId = "00000000-0000-4000-8000-000000000102";
const actorUserId = "00000000-0000-4000-8000-000000000103";
const archivedAt = new Date("2026-08-26T00:00:00.000Z");

type DecisionRow = {
  id: string;
  merchantId: string | null;
  archivedAt: Date | null;
  archivedByUserId: string | null;
  updatedAt: Date;
  changed: boolean;
  acceptedCeremonyCount: number;
  finalizedAcceptedCeremonyCount: number;
};

function decisionRow(overrides: Partial<DecisionRow> = {}): DecisionRow {
  return {
    id: applicationId,
    merchantId: null,
    archivedAt,
    archivedByUserId: actorUserId,
    updatedAt: archivedAt,
    changed: true,
    acceptedCeremonyCount: 0,
    finalizedAcceptedCeremonyCount: 0,
    ...overrides,
  };
}

function scriptedDatabase(row?: DecisionRow) {
  let executeCount = 0;
  let batchCount = 0;
  const database = {
    execute: (query: unknown) => {
      executeCount += 1;
      return { query, executeCount };
    },
    batch: async (queries: unknown[]) => {
      batchCount += 1;
      assert.equal(queries.length, 2);
      return [{ rows: [] }, { rows: row ? [row] : [] }];
    },
  } as unknown as ApplicationArchiveWriteDb;

  return {
    database,
    counts: () => ({ executeCount, batchCount }),
  };
}

async function archive(row?: DecisionRow, actorIsAdmin = true) {
  const scripted = scriptedDatabase(row);
  const result = await archiveApplicationForContext(scripted.database, {
    applicationId,
    organizationId,
    actorUserId,
    actorIsAdmin,
    now: archivedAt,
  });
  return { result, counts: scripted.counts() };
}

assert.equal(
  SIGNED_FINALIZATION_ARCHIVE_DENIAL_MESSAGE,
  "This signed Application can't be archived until finalization is complete.",
);

async function main() {
  assert.deepEqual((await archive(undefined)).result, {
    ok: false,
    code: "not_found",
  });

  const unauthorized = await archive(decisionRow(), false);
  assert.deepEqual(unauthorized.result, {
    ok: false,
    code: "not_authorized",
  });
  assert.deepEqual(unauthorized.counts, { executeCount: 0, batchCount: 0 });

  const preAcceptance = await archive(decisionRow());
  assert.equal(preAcceptance.result.ok, true);
  assert.deepEqual(preAcceptance.counts, { executeCount: 2, batchCount: 1 });

  assert.deepEqual(
    (
      await archive(
        decisionRow({
          archivedAt: null,
          archivedByUserId: null,
          changed: false,
          acceptedCeremonyCount: 1,
        }),
      )
    ).result,
    { ok: false, code: "signed_finalization_incomplete" },
  );

  assert.deepEqual(
    (
      await archive(
        decisionRow({
          archivedAt: null,
          archivedByUserId: null,
          changed: false,
          acceptedCeremonyCount: 2,
          finalizedAcceptedCeremonyCount: 1,
        }),
      )
    ).result,
    { ok: false, code: "signed_finalization_incomplete" },
    "Ambiguous accepted authority must fail closed.",
  );

  const finalized = await archive(
    decisionRow({
      acceptedCeremonyCount: 1,
      finalizedAcceptedCeremonyCount: 1,
    }),
  );
  assert.equal(finalized.result.ok, true);

  const alreadyArchived = await archive(
    decisionRow({
      changed: false,
      acceptedCeremonyCount: 1,
      finalizedAcceptedCeremonyCount: 0,
    }),
  );
  assert.equal(alreadyArchived.result.ok, true);
  if (!alreadyArchived.result.ok) {
    throw new Error("Already-archived Application did not remain idempotent.");
  }
  assert.equal(alreadyArchived.result.application.changed, false);
  assert.equal(
    alreadyArchived.result.application.archivedByUserId,
    actorUserId,
  );
  assert.equal(
    alreadyArchived.result.application.archivedAt.toISOString(),
    archivedAt.toISOString(),
  );

  const writerSource = readFileSync(
    resolve(process.cwd(), "modules/applications/application-archive-write.ts"),
    "utf8",
  );
  assert.match(writerSource, /for update of application/);
  assert.match(writerSource, /database\.batch\(\[lockQuery, decisionQuery\]\)/);
  assert.match(writerSource, /getAcceptedFiservExecutionCeremoniesSql/);
  assert.match(writerSource, /getAuthoritativeFinalizedArtifactPairExistsSql/);
  assert.match(writerSource, /accepted_ceremony_count = 1/);
  assert.match(writerSource, /finalized_accepted_ceremony_count = 1/);
  assert.match(writerSource, /set archived_at = \$\{now\}/);
  assert.match(writerSource, /archived_by_user_id = \$\{actorUserId\}/);
  assert.match(writerSource, /updated_at = \$\{now\}/);
  assert.doesNotMatch(writerSource, /set status =/);

  const actionSource = readFileSync(
    resolve(process.cwd(), "modules/applications/actions.ts"),
    "utf8",
  );
  assert.match(actionSource, /archiveApplicationForContext\(db,/);
  assert.match(actionSource, /errorCode: "signed_finalization_incomplete"/);
  assert.match(actionSource, /SIGNED_FINALIZATION_ARCHIVE_DENIAL_MESSAGE/);

  console.log("Application archive writer contract checks passed.");
}

main().catch((error) => {
  console.error(
    error instanceof Error ? (error.stack ?? error.message) : error,
  );
  process.exit(1);
});
