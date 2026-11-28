import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  residualDigest,
  type ResidualMutation,
} from "@/modules/residuals/foundation";
import { emptyTerms } from "@/modules/residuals/economics-contracts";
import { readMonthResults } from "@/modules/residuals/results-queries";
import { readIntake } from "@/modules/residuals/intake-queries";
import { calculateDraft } from "@/modules/residuals/calculation-service";
import { uploadOriginal } from "@/modules/residuals/intake-storage";
import { normalizeOriginal } from "@/modules/residuals/normalization";
import { replacementCsv } from "./residual-replacement-fixture";

/** Caller verifies canonical Development and owns exact-catalog namespace/Blob cleanup. */
export async function zeroReviewFixture(
  db: Database,
  org: string,
  user: string,
) {
  const clerkUserId = String(
    (await db.query("select clerk_user_id from users where id=$1", [user]))
      .rows[0].clerk_user_id,
  );
  const actor = { organizationId: org, userId: user, clerkUserId };
  const ok = async (input: ResidualMutation) => {
    const value = await runResidualMutation(db, actor, input);
    assert.ok(value.ok, JSON.stringify(value));
    return value.value;
  };
  const merchant = randomUUID();
  await db.query(
    "insert into merchants(id,organization_id,display_name,record_origin,intake_risk_tier,status,waiting_on) values($1,$2,'987 Settled Company','minimal','low',null,null)",
    [merchant, org],
  );
  await ok({
    operation: "createMerchantAccount",
    requestId: randomUUID(),
    merchant: { id: merchant, expectedRevision: 0 },
    provider: "Authorize.Net",
    kind: "gateway",
    namespace: "gateway_id",
    identifier: "987000",
    reason: "987 synthetic company agreement",
    evidence: { source: "987 synthetic evidence" },
  });
  // Read the writer's persisted account identity, not a fixture-assumed UUID.
  const accountId = String(
    (
      await db.query(
        "select id from merchant_accounts where organization_id=$1 and merchant_id=$2",
        [org, merchant],
      )
    ).rows[0].id,
  );
  await ok({
    operation: "configureAccountTerms",
    requestId: randomUUID(),
    merchantId: merchant,
    accountId,
    kind: "company",
    payeeId: null,
    effectiveMonth: "2026-08-01",
    preserveFromMonth: null,
    terms: emptyTerms("no_residual"),
    expectedScheduleId: null,
    expectedGeneration: 0,
    expectedTimelineDigest: residualDigest([]),
    reason: "987 synthetic settled continuing company treatment",
  });
  const months = [];
  for (const month of ["2026-08-01", "2026-09-01"]) {
    const revisionId = String(
      (
        await ok({
          operation: "startIntake",
          requestId: randomUUID(),
          month,
          change: false,
        })
      ).revisionId,
    );
    const intake = async () =>
      (await readIntake(db, actor, month))!.view!.draft!;
    const sourceId = (await intake()).sources.find(
      (s) => s.mapping.catalogId === "authnet",
    )!.id;
    const uploaded = await uploadOriginal(db, actor, month, {
      requestId: randomUUID(),
      revisionId,
      expectedGeneration: (await intake()).generation,
      sourceId,
      filename: "987-company-zero.csv",
      bytes: replacementCsv(month, "987000", "0"),
    });
    assert.ok(uploaded.ok, JSON.stringify(uploaded));
    const normalized = await normalizeOriginal(db, actor, month, {
      requestId: randomUUID(),
      revisionId,
      expectedGeneration: (await intake()).generation,
      sourceId,
    });
    assert.ok(normalized.ok, JSON.stringify(normalized));
    // Synthetic fixture isolates readiness from other unused source checklist entries.
    await db.query(
      "update residual_revision_sources set disposition='excluded',reason='987 synthetic unused source' where revision_id=$1 and id<>$2",
      [revisionId, sourceId],
    );
    let r = (await readMonthResults(db, actor, month))!.draft!;
    const calc = await calculateDraft(db, actor, {
      requestId: randomUUID(),
      preparationRequestId: randomUUID(),
      revisionId,
      expectedGeneration: r.generation,
    });
    assert.ok(calc.ok, JSON.stringify(calc));
    // Reproduce an already-saved pending review created by pre-987 calculation.
    await db.query(
      "update residual_revisions set results=jsonb_set(results,'{reviewRequired}',$2::jsonb) where id=$1",
      [revisionId, JSON.stringify([merchant])],
    );
    const before = JSON.stringify(
      (
        await db.query("select * from residual_revisions where id=$1", [
          revisionId,
        ])
      ).rows,
    );
    r = (await readMonthResults(db, actor, month))!.draft!;
    assert.ok(r.current);
    assert.deepEqual(r.reviewRequired, []);
    assert.ok(r.readiness.ready, JSON.stringify(r.readiness));
    assert.equal(r.summary.knownRevenue, "0");
    assert.equal(r.summary.knownEarningsCents, "0");
    assert.equal(
      JSON.stringify(
        (
          await db.query("select * from residual_revisions where id=$1", [
            revisionId,
          ])
        ).rows,
      ),
      before,
      "Read projection leaves saved results unchanged",
    );
    const approval = await runResidualMutation(db, actor, {
      operation: "prepareApproval",
      requestId: randomUUID(),
      revisionId,
      expectedGeneration: r.generation,
      calculationRequestId: r.calculationRequestId!,
      dependencyDigest: r.dependencyDigest,
    });
    assert.ok(approval.ok, JSON.stringify(approval));
    assert.equal(
      (
        await db.query("select status from residual_revisions where id=$1", [
          revisionId,
        ])
      ).rows[0].status,
      "draft",
      "Preparation never publishes",
    );
    // A new real calculation carrying pending legacy inventory also does not block.
    const subsequent = await calculateDraft(db, actor, {
      requestId: randomUUID(),
      preparationRequestId: randomUUID(),
      revisionId,
      expectedGeneration: r.generation,
    });
    assert.ok(subsequent.ok, JSON.stringify(subsequent));
    r = (await readMonthResults(db, actor, month))!.draft!;
    assert.ok(r.readiness.ready);
    assert.deepEqual(r.reviewRequired, []);
    assert.deepEqual(
      (
        await db.query(
          "select results->'reviewRequired' reviews from residual_revisions where id=$1",
          [revisionId],
        )
      ).rows[0].reviews,
      [merchant],
      "Historical pending inventory remains available",
    );
    months.push({
      month,
      revisionId,
      current: r.current,
      reviewRequired: r.reviewRequired,
      readiness: r.readiness,
    });
  }
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from residual_mutation_receipts where organization_id=$1 and operation='reviewCalculation'",
        [org],
      )
    ).rows[0].n,
    0,
    "No fake review receipts",
  );
  return {
    merchant,
    accountId,
    months,
    checks: [
      "existing saved review projection without mutation or recalculation",
      "new calculations exclude settled company zero from readiness",
      "actual prepareApproval accepts ready draft",
      "two months reuse continuing company setup",
      "original pending history retained without fake review receipts",
      "no publication",
    ],
  };
}
