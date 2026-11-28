import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  type ResidualMutation,
} from "@/modules/residuals/foundation";
import { uploadOriginal } from "@/modules/residuals/intake-storage";
import { normalizeOriginal } from "@/modules/residuals/normalization";
import {
  stageReplacement,
  confirmReplacement,
} from "@/modules/residuals/replacement";
import { readIntake } from "@/modules/residuals/intake-queries";
import { readCalculationInputs } from "@/modules/residuals/economics-queries";
import { calculateResiduals } from "@/modules/residuals/calculator";
import { emptyTerms } from "@/modules/residuals/economics-contracts";
import type { ReplacementSummary } from "@/modules/residuals/replacement-contracts";
import { standardCsv, standardRows } from "./residual-standard-fixture-data";
const header =
  "Payment Gateway ID,Reference ID,Setup Fee,Gateway Fee,CC Transaction Fee,eCheck Fees,FDS Fee,ARB Fee,AU Fee,Other Fee,Residual Adjustments,Collection Attempts,Collection Returns/Subsidized Fees,Residual Amount,Collection Month,Collection Year";
export function replacementCsv(month: string, id: string, amount: string) {
  const d = new Date(`${month}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return Buffer.from(
    header +
      "\r\n" +
      [
        id,
        "",
        ...Array(11).fill("0"),
        amount,
        String(d.getUTCMonth() + 1),
        String(d.getUTCFullYear()),
      ].join(",") +
      "\r\n",
  );
}
// Caller verifies canonical Development/private storage and owns namespace/prefix cleanup.
export async function replacementFixture(
  db: Database,
  org: string,
  admin: string,
  setupOnly = false,
  preparedUploads = false,
) {
  const actor = { organizationId: org, userId: admin },
    month = new Date().toISOString().slice(0, 7) + "-01";
  const ok = async (input: ResidualMutation) => {
    const r = await runResidualMutation(db, actor, input);
    assert.ok(r.ok, JSON.stringify(r));
    return r.value;
  };
  const merchant = randomUUID();
  await db.query(
    `insert into merchants(id,organization_id,display_name,record_origin,status,waiting_on) values($1,$2,'954 Synthetic business','minimal',null,null)`,
    [merchant, org],
  );
  for (const [i, identifier] of ["000954A", "000954B"].entries())
    await ok({
      operation: "createMerchantAccount",
      requestId: randomUUID(),
      merchant: { id: merchant, expectedRevision: i },
      provider: "Authorize.Net",
      kind: "gateway",
      namespace: "gateway_id",
      identifier,
      reason: "Synthetic QA",
      evidence: { source: "Synthetic QA" },
    });
  for (const fixed of [false, true]) {
    const payee = String(
      (
        await ok({
          operation: "createPartner",
          requestId: randomUUID(),
          kind: "agent",
          name: fixed ? "954 Fixed" : "954 Percent",
          email: fixed ? "fixed954@example.test" : "percent954@example.test",
          phone: "5550100954",
          businessName: null,
          rates: { low: "80", moderate: "50", high: "50" },
          referralRate: null,
        })
      ).payeeId,
    );
    await ok({
      operation: "saveMerchantTerms",
      requestId: randomUUID(),
      merchantId: merchant,
      accountId: null,
      payeeId: payee,
      expectedGeneration: 0,
      effectiveMonth: month,
      replacesTermVersionId: null,
      terms: {
        ...emptyTerms("no_residual"),
        ...(fixed
          ? {
              mode: "fixed" as const,
              basis: "business_month" as const,
              monthly_cents: "1000",
            }
          : {
              mode: "percent" as const,
              basis: "payline_top_line" as const,
              rate: "0.5",
            }),
      },
      reason: "Synthetic explicit terms",
    });
  }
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
  const view = async () => (await readIntake(db, actor, month))!.view!.draft!;
  const firstSource = (await view()).sources.find(
    (s) => s.mapping.catalogId === "authnet",
  )!.id;
  const target = async (sourceId = firstSource) => ({
    revisionId,
    sourceId,
    expectedGeneration: (await view()).generation,
    requestId: randomUUID(),
  });
  const initial = await uploadOriginal(db, actor, month, {
    ...(await target()),
    filename: "954-initial.csv",
    bytes: replacementCsv(month, "000954A", "0.002"),
  });
  assert.ok(initial.ok);
  const normalized = await normalizeOriginal(db, actor, month, await target());
  assert.ok(normalized.ok && normalized.value.calculated);
  await ok({
    operation: "addIntakeScope",
    ...(await target()),
    catalogId: "authnet",
    provider: "Authorize.Net",
    reportScope: "954 Distinct gateway",
    role: "revenue",
    format: "csv",
  });
  const other = (await view()).sources.find(
    (s) => s.reportScope === "954 Distinct gateway",
  )!.id;
  assert.ok(
    (
      await uploadOriginal(db, actor, month, {
        ...(await target(other)),
        filename: "954-other.csv",
        bytes: replacementCsv(month, "000954B", "0.006"),
      })
    ).ok,
  );
  assert.ok(
    (await normalizeOriginal(db, actor, month, await target(other))).ok,
  );
  if (setupOnly) return { month, revisionId, firstSource, merchant };
  const oldRows = (
    await db.query(
      `select * from residual_contributions where source_id=$1 order by id`,
      [firstSource],
    )
  ).rows;
  const standardized = standardRows("authnet",month,["0.004"]);
  standardized[1][standardized[0].indexOf("Account ID")]="000954A";
  const prepared = await stageReplacement(db, actor, month, await target(), {
    filename: "954-replacement.csv",
    bytes: preparedUploads ? standardCsv(standardized) : replacementCsv(month, "000954A", "0.004"),
  });
  assert.ok(prepared.ok, JSON.stringify(prepared));
  const comparison = prepared.value.comparison as unknown as ReplacementSummary;
  assert.ok(comparison, JSON.stringify(prepared));
  assert.equal(comparison.beforeEarningsCents, "1000");
  assert.equal(comparison.afterEarningsCents, "1001");
  assert.equal(comparison.earningsDeltaCents, "1");
  assert.equal(comparison.revenueDelta, "0.002");
  assert.equal(comparison.changed, 1);
  assert.equal(
    (
      await db.query(
        `select count(*)::int n from residual_contributions where source_id=$1`,
        [comparison.candidateId],
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    calculateResiduals(await readCalculationInputs(db, org, revisionId, month))
      .summary.knownRevenue,
    "0.008",
  );
  const confirm = {
    revisionId,
    sourceId: firstSource,
    expectedGeneration: comparison.generation,
    requestId: randomUUID(),
    preparationId: comparison.preparationId,
  };
  const saved = await confirmReplacement(db, actor, month, confirm);
  assert.ok(saved.ok && saved.value.calculated, JSON.stringify(saved));
  assert.deepEqual(await confirmReplacement(db, actor, month, confirm), saved);
  const actual = calculateResiduals(
    await readCalculationInputs(db, org, revisionId, month),
  );
  assert.equal(actual.summary.knownRevenue, "0.01");
  assert.equal(actual.summary.earningsCents, "1001");
  assert.equal(actual.summary.contributions.length, 2);
  assert.deepEqual(
    (
      await db.query(
        `select * from residual_contributions where source_id=$1 order by id`,
        [firstSource],
      )
    ).rows,
    oldRows,
  );
  let current = (await view()).sources.find(
    (s) => s.id === comparison.candidateId,
  )!;
  assert.equal(current.previous.length, 1);
  assert.equal(current.previous[0].filename, "954-initial.csv");
  if (preparedUploads) {
    assert.equal(current.mapping.field,"Payline Residuals");
    const version=(await db.query(`select d.version,c.adapter_version from residual_revision_sources s join residual_report_definitions d on d.id=s.definition_id join residual_contributions c on c.source_id=s.id where s.id=$1`,[current.id])).rows[0];
    assert.equal(version.version,3);
    assert.equal(version.adapter_version,"residual-standard-v1");
  }
  const second = await stageReplacement(
    db,
    actor,
    month,
    await target(current.id),
    {
      filename: "954-recovery.csv",
      bytes: replacementCsv(month, "000954A", "0.006"),
    },
  );
  assert.ok(second.ok);
  const c2 = second.value.comparison as unknown as ReplacementSummary;
  assert.ok(c2);
  const confirm2 = {
    revisionId,
    sourceId: current.id,
    expectedGeneration: c2.generation,
    requestId: randomUUID(),
    preparationId: c2.preparationId,
  };
  let fail = true;
  const fault: Database = {
    query: async (text, params) => {
      if (
        fail &&
        String(text).includes("insert into residual_recipient_results")
      ) {
        fail = false;
        throw Error("Synthetic calculation persistence failure");
      }
      return db.query(text, params);
    },
  };
  const interrupted = await confirmReplacement(fault, actor, month, confirm2);
  assert.ok(
    interrupted.ok && !interrupted.value.calculated,
    JSON.stringify(interrupted),
  );
  assert.equal((await view()).calculated, false);
  assert.equal(
    (await view()).sources.some((s) => s.id === c2.candidateId),
    true,
  );
  const recovered = await confirmReplacement(db, actor, month, confirm2);
  assert.ok(
    recovered.ok && recovered.value.calculated,
    JSON.stringify(recovered),
  );
  assert.equal((await view()).calculated, true);
  current = (await view()).sources.find((s) => s.id === c2.candidateId)!;
  assert.equal(current.mapping.field,"Residual Amount","Legacy replacement still uses legacy field after a standard upload");
  assert.equal(current.previous.length, 2);
  const bad = await stageReplacement(
    db,
    actor,
    month,
    await target(current.id),
    {
      filename: "954-malformed.csv",
      bytes: Buffer.from("MID,Amount\n123,999\n"),
    },
  );
  assert.ok(bad.ok && !bad.value.comparison);
  const same = await stageReplacement(
    db,
    actor,
    month,
    await target(current.id),
    {
      filename: "954-identical.csv",
      bytes: replacementCsv(month, "000954A", "0.006"),
    },
  );
  assert.ok(same.ok && same.value.duplicate);
  const final = calculateResiduals(
    await readCalculationInputs(db, org, revisionId, month),
  );
  assert.equal(final.summary.knownRevenue, "0.012");
  assert.equal(final.summary.contributions.length, 2);
  return {
    month,
    revisionId,
    firstSource,
    currentSource: current.id,
    checks: [
      "Real private originals and reused normalization/matching",
      "Whole-month fixed1000 cents once and percent rounding1000→1001, exact revenue delta0.002",
      "Unselected candidate zero rows; atomic selection retains predecessor rows and original",
      "Same confirmation receipt retry no duplicate; actual calculator includes only replacement plus distinct source",
      "Calculation persistence failure leaves selected replacement visibly stale; same receipt recovery succeeds without reselection",
      "Two retained history predecessors; malformed and identical uploads add no income",
    ],
  };
}
