import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  type ResidualMutation,
} from "@/modules/residuals/foundation";
import { uploadOriginal } from "@/modules/residuals/intake-storage";
import { normalizeOriginal } from "@/modules/residuals/normalization";
import { readIntake } from "@/modules/residuals/intake-queries";
import { readCalculationInputs } from "@/modules/residuals/economics-queries";
import { calculateResiduals } from "@/modules/residuals/calculator";
import { emptyTerms } from "@/modules/residuals/economics-contracts";

// All identifiers, rows and economics below are invented. Caller must verify
// canonical Development, isolate the fixture, and inventory/clean its Blob prefix.
export async function normalizationFixture(
  db: Database,
  org: string,
  admin: string,
) {
  const actor = { organizationId: org, userId: admin },
    month = new Date().toISOString().slice(0, 7) + "-01";
  const ok = async (i: ResidualMutation) => {
    const r = await runResidualMutation(db, actor, i);
    assert.ok(r.ok, `${i.operation}: ${JSON.stringify(r)}`);
    return r.value;
  };
  const header =
    "Payment Gateway ID,Reference ID,Setup Fee,Gateway Fee,CC Transaction Fee,eCheck Fees,FDS Fee,ARB Fee,AU Fee,Other Fee,Residual Adjustments,Collection Attempts,Collection Returns/Subsidized Fees,Residual Amount,Collection Month,Collection Year";
  const collection = new Date(`${month}T00:00:00Z`);
  collection.setUTCMonth(collection.getUTCMonth() - 1);
  const csv = (id: string, amount: string) =>
    Buffer.from(
      header +
        "\r\n" +
        [
          id,
          "",
          ...Array(11).fill("0"),
          amount,
          String(collection.getUTCMonth() + 1),
          String(collection.getUTCFullYear()),
        ].join(",") +
        "\r\n",
    );
  const merchant = randomUUID();
  await db.query(
    `insert into merchants(id,organization_id,display_name,record_origin,status,waiting_on) values($1,$2,'953 synthetic Merchant','minimal',null,null)`,
    [merchant, org],
  );
  await ok({
    operation: "createMerchantAccount",
    requestId: randomUUID(),
    merchant: { id: merchant, expectedRevision: 0 },
    provider: "Authorize.Net",
    kind: "gateway",
    namespace: "gateway_id",
    identifier: "000953",
    reason: "Synthetic QA",
    evidence: { source: "Synthetic QA" },
  });
  const payee = String(
    (
      await ok({
        operation: "createPartner",
        requestId: randomUUID(),
        kind: "agent",
        name: "953 Synthetic Agent",
        email: "agent953@example.test",
        phone: "5550100953",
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
      mode: "percent",
      basis: "payline_top_line",
      rate: "0.5",
    },
    reason: "Synthetic explicit terms",
  });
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
  const target = async (sourceId: string) => ({
    revisionId,
    sourceId,
    expectedGeneration: (await view()).generation,
  });
  const firstSource = (await view()).sources.find(
    (s) => s.mapping.catalogId === "authnet",
  )!.id;
  const attach = async (sourceId: string, bytes: Buffer) => {
    const uploaded = await uploadOriginal(db, actor, month, {
      ...(await target(sourceId)),
      requestId: randomUUID(),
      filename: "953-synthetic.csv",
      bytes,
    });
    assert.ok(uploaded.ok, JSON.stringify(uploaded));
    return { ...(await target(sourceId)), requestId: randomUUID() };
  };
  const initial = await attach(
    firstSource,
    csv("000953", "-10.1234567890123456789"),
  );
  const normalized = await normalizeOriginal(db, actor, month, initial);
  assert.ok(
    normalized.ok && normalized.value.calculated,
    JSON.stringify(normalized),
  );
  assert.equal(normalized.value.contributionCount, 1);
  assert.deepEqual(
    await normalizeOriginal(db, actor, month, initial),
    normalized,
    "Exact retry replays immutable normalization/calculation receipts",
  );
  const before = (
    await db.query(
      `select id,source_id,amount::text,raw_amount,raw_identifiers from residual_contributions where revision_id=$1 order by id`,
      [revisionId],
    )
  ).rows;
  assert.equal(before.length, 1);
  assert.equal(before[0].amount, "-10.1234567890123456789");
  assert.equal(before[0].raw_identifiers.identifiers[0].value, "000953");
  const add = async (scope: string) => {
    await ok({
      operation: "addIntakeScope",
      ...(await target(firstSource)),
      requestId: randomUUID(),
      catalogId: "authnet",
      provider: "Authorize.Net",
      reportScope: scope,
      role: "revenue",
      format: "csv",
    });
    return (await view()).sources.find((s) => s.reportScope === scope)!.id;
  };
  const overlap = await add("Different label is not distinct coverage");
  const blocked = await normalizeOriginal(
    db,
    actor,
    month,
    await attach(overlap, csv("000953", "90")),
  );
  assert.ok(blocked.ok && blocked.value.calculated, JSON.stringify(blocked));
  assert.equal(blocked.value.disposition, "attention");
  assert.equal(blocked.value.contributionCount, 0);
  assert.deepEqual(
    (
      await db.query(
        `select id,source_id,amount::text,raw_amount,raw_identifiers from residual_contributions where revision_id=$1 order by id`,
        [revisionId],
      )
    ).rows,
    before,
    "Existing selected contributions remain byte-for-byte unchanged",
  );
  const inputs = await readCalculationInputs(db, org, revisionId, month);
  const calculated = calculateResiduals(inputs);
  assert.equal(calculated.summary.knownRevenue, "-10.1234567890123456789");
  assert.equal(calculated.summary.earningsCents, "-506");
  const stored = (
    await db.query(
      `select results,calculated_generation=generation as current from residual_revisions where id=$1`,
      [revisionId],
    )
  ).rows[0];
  assert.equal(stored.current, true);
  assert.equal(stored.results.knownRevenue, calculated.summary.knownRevenue);
  // Exclusion/restore cannot activate the blocked upload's money.
  for (const excluded of [true, false])
    await ok({
      operation: "setSourceDisposition",
      ...(await target(overlap)),
      requestId: randomUUID(),
      excluded,
      reason: excluded ? "Synthetic exclusion" : "",
    });
  assert.equal(
    calculateResiduals(await readCalculationInputs(db, org, revisionId, month))
      .summary.knownRevenue,
    calculated.summary.knownRevenue,
  );
  const distinct = await add("Distinct gateway");
  const second = await normalizeOriginal(
    db,
    actor,
    month,
    await attach(distinct, csv("000954", "1")),
  );
  assert.ok(second.ok && second.value.calculated, JSON.stringify(second));
  assert.equal(second.value.contributionCount, 1);
  assert.equal(second.value.unmatched, 1);
  const bad = await add("Unsupported changed shape");
  const rejected = await normalizeOriginal(
    db,
    actor,
    month,
    await attach(bad, Buffer.from("MID,Amount\n001,999\n")),
  );
  assert.ok(rejected.ok);
  assert.equal(rejected.value.disposition, "attention");
  assert.equal(rejected.value.contributionCount, 0);
  const priorCalculation = calculateResiduals(
    await readCalculationInputs(db, org, revisionId, month),
  );
  for (const [label, sourceMonth, sourceYear, expectedReason] of [
    [
      "Malformed source period",
      "99",
      "not-a-year",
      "Invalid or missing source period",
    ],
    [
      "Unexpected source period",
      String(Number(month.slice(5, 7))),
      month.slice(0, 4),
      "Unexpected source period",
    ],
  ]) {
    const source = await add(label);
    const bytes = Buffer.from(
      header +
        "\r\n" +
        [
          "00999",
          "",
          ...Array(11).fill("0"),
          "777",
          sourceMonth,
          sourceYear,
        ].join(",") +
        "\r\n",
    );
    const checked = await normalizeOriginal(
      db,
      actor,
      month,
      await attach(source, bytes),
    );
    assert.ok(checked.ok && checked.value.calculated);
    assert.equal(checked.value.disposition, "attention");
    assert.equal(checked.value.contributionCount, 0);
    assert.ok(String(checked.value.reason).includes(expectedReason));
    const inputs = await readCalculationInputs(db, org, revisionId, month);
    assert.equal(
      calculateResiduals(inputs).summary.knownRevenue,
      priorCalculation.summary.knownRevenue,
    );
  }
  assert.equal(
    (
      await db.query(
        `select count(*)::int n from residual_contributions where revision_id=$1`,
        [revisionId],
      )
    ).rows[0].n,
    2,
  );
  return {
    revisionId,
    month,
    firstSource,
    overlap,
    checks: [
      "Actual private upload/read → adapter → guarded writer → 940 preparation/calculator/persistence",
      "Exact signed decimal, leading-zero account and earnings rounding",
      "Immutable retry receipts; overlap has zero rows, prior lines unchanged through calculator and exclusion/restore",
      "Distinct gateway contributes once with explicit unresolved match; changed headers contribute nothing",
      "Malformed and unexpected periods remain attention with zero rows and unchanged actual calculated revenue; prior-month collections remain supported",
    ],
  };
}
