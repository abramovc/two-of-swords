import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  type ResidualActor,
  type ResidualMutation,
} from "@/modules/residuals/foundation";
import { readMonthResults } from "@/modules/residuals/results-queries";
import { calculateDraft } from "@/modules/residuals/calculation-service";
import {
  approveResidual,
  approvedDownload,
} from "@/modules/residuals/approval-storage";
import { buildResidualPackage } from "@/modules/residuals/draft-package";
import type { ResidualResult } from "@/modules/residuals/results-contracts";
import { replacementFixture } from "./residual-replacement-fixture";

export const optionalApprovalCommand = (r: ResidualResult) => ({
  requestId: randomUUID(),
  revisionId: r.revisionId,
  expectedGeneration: r.generation,
  calculationRequestId: r.calculationRequestId!,
  dependencyDigest: r.dependencyDigest,
});

/** Caller verifies nonproduction target, owns an empty synthetic organization and
 * private prefix, and removes both. No real identity or capability is assigned. */
export async function optionalInputsFixture(
  db: Database,
  actor: ResidualActor,
) {
  const ok = async (input: ResidualMutation) => {
    const result = await runResidualMutation(db, actor, input);
    assert.ok(result.ok, JSON.stringify(result));
    return result.value;
  };
  const priorMonth = new Date();
  priorMonth.setUTCDate(1);
  priorMonth.setUTCMonth(priorMonth.getUTCMonth() - 1);
  const prior = await ok({
    operation: "startIntake",
    requestId: randomUUID(),
    month: priorMonth.toISOString().slice(0, 10),
    change: false,
  });
  for (const role of ["reference", "comparison"] as const) {
    const generation = (
      await db.query<{ generation: number }>(
        "select generation from residual_revisions where id=$1",
        [prior.revisionId],
      )
    ).rows[0].generation;
    await ok({
      operation: "addIntakeScope",
      requestId: randomUUID(),
      revisionId: String(prior.revisionId),
      expectedGeneration: generation,
      catalogId: "optional-945",
      provider: `Optional ${role}`,
      reportScope: `Inherited optional ${role}`,
      role,
      format: "csv",
    });
  }
  const f = await replacementFixture(
    db,
    actor.organizationId,
    actor.userId,
    true,
  );
  const read = async () => {
    const r = (await readMonthResults(db, actor, f.month))?.draft;
    assert.ok(r);
    return r;
  };
  const recalculate = async () => {
    const r = await read();
    const saved = await calculateDraft(db, actor, {
      requestId: randomUUID(),
      preparationRequestId: randomUUID(),
      revisionId: r.revisionId,
      expectedGeneration: r.generation,
    });
    assert.ok(saved.ok, JSON.stringify(saved));
    return read();
  };
  let r = await recalculate();
  const optional = r.sources.filter((s) => s.role !== "revenue");
  assert.equal(optional.length, 2);
  for (const s of optional) {
    assert.equal(s.disposition, "awaiting");
    assert.equal(s.artifactId, null);
    assert.equal(s.reason, null);
  }
  assert.equal(
    (
      await db.query(
        `select count(*)::int n from residual_revision_sources a join residual_revision_sources b on a.definition_id=b.definition_id where a.revision_id=$1 and b.revision_id=$2 and a.id=any($3::uuid[])`,
        [r.revisionId, prior.revisionId, optional.map((s) => s.id)],
      )
    ).rows[0].n,
    2,
    "Definitions genuinely inherited from the prior month",
  );
  const requiredMissing = r.sources.filter(
    (s) => s.role === "revenue" && s.disposition === "awaiting",
  );
  assert.ok(requiredMissing.length);
  assert.equal(r.current, true);
  assert.equal(r.readiness.ready, false);
  assert.ok(
    r.readiness.blockers.some((x) => x.includes("expected revenue input")),
  );
  const denied = await approveResidual(db, actor, optionalApprovalCommand(r));
  assert.ok(!denied.ok && denied.error === "conflict", JSON.stringify(denied));
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from residual_artifacts where organization_id=$1 and kind='package'",
        [actor.organizationId],
      )
    ).rows[0].n,
    0,
    "Required missing revenue rejects before package work",
  );
  for (const s of requiredMissing) {
    r = await read();
    await ok({
      operation: "setSourceDisposition",
      requestId: randomUUID(),
      revisionId: r.revisionId,
      expectedGeneration: r.generation,
      sourceId: s.id,
      excluded: true,
      reason: "No revenue from this provider in the synthetic QA month",
    });
  }
  r = await recalculate();
  assert.equal(r.summary.issues.length, 0);
  assert.equal(r.summary.unknownRevenueCount, 0);
  assert.equal(r.current, true);
  assert.equal(
    r.readiness.ready,
    true,
    "Missing optional inherited inputs must not block approval",
  );
  const summary = new TextDecoder().decode(
    buildResidualPackage(r).files.find((x) => x.role === "summary")!.bytes,
  );
  for (const role of ["reference", "comparison"])
    assert.ok(
      summary.includes(
        `[${role}] awaiting; original=unavailable; sha256=unavailable`,
      ),
    );
  return {
    ...f,
    optionalIds: optional.map((s) => s.id),
    read,
    recalculate,
    review: r,
    requiredMissing: requiredMissing.length,
  };
}

export async function verifyOptionalInputApproval(
  db: Database,
  actor: ResidualActor,
  f: Awaited<ReturnType<typeof optionalInputsFixture>>,
  command = optionalApprovalCommand(f.review),
) {
  const approved = await approveResidual(db, actor, command);
  assert.ok(approved.ok, JSON.stringify(approved));
  const frozen = (await readMonthResults(db, actor, f.month))!.published!;
  assert.equal(frozen.revisionId, f.review.revisionId);
  const bytes = await approvedDownload(db, actor, frozen.revisionId);
  assert.equal(bytes.status, 200);
  const firstZip = new Uint8Array(await bytes.arrayBuffer());
  const started = await runResidualMutation(db, actor, {
    operation: "startIntake",
    requestId: randomUUID(),
    month: f.month,
    change: true,
  });
  assert.ok(started.ok, JSON.stringify(started));
  const next = await f.recalculate();
  assert.equal(next.revision, 2);
  assert.equal(next.readiness.ready, true);
  for (const s of next.sources.filter((s) => s.role !== "revenue")) {
    assert.equal(s.disposition, "awaiting");
    assert.equal(s.reason, null);
    assert.equal(s.artifactId, null);
  }
  assert.equal(
    (
      await db.query(
        `select count(*)::int n from residual_mutation_receipts where organization_id=$1 and operation='setSourceDisposition' and input->>'sourceId'=any($2::text[])`,
        [
          actor.organizationId,
          [
            ...f.optionalIds,
            ...next.sources
              .filter((s) => s.role !== "revenue")
              .map((s) => s.id),
          ],
        ],
      )
    ).rows[0].n,
    0,
    "Optional absence never creates an exclusion receipt",
  );
  const second = await approveResidual(
    db,
    actor,
    optionalApprovalCommand(next),
  );
  assert.ok(second.ok, JSON.stringify(second));
  const after = (await readMonthResults(db, actor, f.month))!.published!;
  assert.equal(after.revision, 2);
  assert.deepEqual(
    new Uint8Array(
      await (
        await approvedDownload(db, actor, frozen.revisionId)
      ).arrayBuffer(),
    ),
    firstZip,
  );
  return {
    firstRevision: frozen.revisionId,
    secondRevision: after.revisionId,
    optionalSources: after.sources.filter((s) => s.role !== "revenue"),
    checks: [
      "Inherited optional Awaiting definitions permit current calculation and actual approval",
      "Required missing revenue rejects direct approval before package writes",
      "No optional exclusions or synthetic disposition receipts",
      "Explicit correction draft inherits optional Awaiting and approves",
      "Package retains unavailable original/checksum; prior approved ZIP unchanged",
    ],
    result: "PASS",
  };
}
