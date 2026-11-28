import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  residualDigest,
  type ResidualMutation,
} from "@/modules/residuals/foundation";
import { readAccountTermTimeline } from "@/modules/residuals/account-setup-write";
import {
  readEconomicsCatalog,
  readCalculationInputs,
  readMerchantEconomics,
} from "@/modules/residuals/economics-queries";
import { readMonthResults } from "@/modules/residuals/results-queries";
import { readPartner } from "@/modules/partners/queries";
import { emptyTerms } from "@/modules/residuals/economics-contracts";
import { calculateResiduals } from "@/modules/residuals/calculator";
import { resolutionFixture } from "./residual-resolution-fixture";

/** Caller verifies canonical Development, isolates schema, and cleans owned Blob prefix. */
export async function establishedSetupFixture(
  db: Database,
  org: string,
  user: string,
  setupOnly = false,
) {
  const actor = { organizationId: org, userId: user };
  const run = (i: ResidualMutation) => runResidualMutation(db, actor, i);
  const ok = async (i: ResidualMutation) => {
    const r = await run(i);
    assert.ok(r.ok, JSON.stringify(r));
    return r.value;
  };
  const reason = "986 synthetic agreement evidence";
  const f = await resolutionFixture(db, org, user, true);
  const month = f.month;
  const date = new Date(`${month}T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - 1);
  const earlier = date.toISOString().slice(0, 10);
  date.setUTCMonth(date.getUTCMonth() + 2);
  const later = date.toISOString().slice(0, 10);
  const merchant = randomUUID(),
    companyMerchant = randomUUID();
  for (const [id, name] of [
    [merchant, "986 Synthetic Market"],
    [companyMerchant, "986 Synthetic Company"],
  ])
    await db.query(
      "insert into merchants(id,organization_id,display_name,record_origin,intake_risk_tier,status,waiting_on) values($1,$2,$3,'minimal','low',null,null)",
      [id, org, name],
    );
  const agent = String(
    (
      await ok({
        operation: "createPartner",
        requestId: randomUUID(),
        kind: "agent",
        name: "986 Synthetic Partner",
        businessName: null,
        email: `${randomUUID()}@example.test`,
        phone: null,
        rates: { low: "90", moderate: "50", high: "50" },
        initialEffectiveMonth: month,
      })
    ).payeeId,
  );
  const additional = String(
    (
      await ok({
        operation: "createPartner",
        requestId: randomUUID(),
        kind: "referral",
        name: "986 Additional Recipient",
        businessName: null,
        email: `${randomUUID()}@example.test`,
        phone: null,
        rates: null,
        referralRate: "5",
        initialEffectiveMonth: earlier,
      })
    ).payeeId,
  );
  const account = async (
    merchantId: string,
    provider: string,
    kind: "processor" | "gateway",
    namespace: string,
    identifier: string,
  ) => {
    const revision = (
      await db.query(
        "select account_authority_version from merchants where id=$1",
        [merchantId],
      )
    ).rows[0].account_authority_version;
    const r = await ok({
      operation: "createMerchantAccount",
      requestId: randomUUID(),
      merchant: { id: merchantId, expectedRevision: revision },
      provider,
      kind,
      namespace,
      identifier,
      reason,
      evidence: { source: reason },
    });
    return String((r.after as Record<string, unknown>).id);
  };
  const processor = await account(
    merchant,
    "Nexio",
    "processor",
    "Hubspot",
    "009860001",
  );
  const gateway = await account(
    merchant,
    "Authorize.Net",
    "gateway",
    "Hubspot",
    "000955LINK",
  );
  const retained = await account(
    companyMerchant,
    "NMI",
    "gateway",
    "gateway_id",
    "009860002",
  );
  const sibling = await account(
    companyMerchant,
    "Nexio",
    "processor",
    "mid",
    "009860003",
  );
  const percent = (rate: string) => ({
    ...emptyTerms("follow"),
    mode: "percent" as const,
    basis: "payline_top_line" as const,
    rate,
  });
  const initialize = (
    merchantId: string,
    accountId: string | null,
    payeeId: string,
    rate: string,
  ) =>
    ok({
      operation: "initializeMerchantTerms",
      requestId: randomUUID(),
      merchantId,
      accountId,
      payeeId,
      expectedGeneration: 0,
      entries: [{ effectiveMonth: earlier, terms: percent(rate) }],
      reason,
    });
  await initialize(merchant, processor, agent, "0.3");
  await initialize(merchant, processor, additional, "0.05");
  await initialize(companyMerchant, sibling, agent, "0.2");
  await ok({
    operation: "configureAccountTerms",
    requestId: randomUUID(),
    merchantId: companyMerchant,
    accountId: retained,
    kind: "company",
    payeeId: null,
    effectiveMonth: earlier,
    preserveFromMonth: month,
    terms: emptyTerms("no_residual"),
    expectedScheduleId: null,
    expectedGeneration: 0,
    expectedTimelineDigest: residualDigest([]),
    reason,
  });
  let detail = (await readPartner(db, actor, agent))!;
  await ok({
    operation: "savePartnerTerms",
    requestId: randomUUID(),
    payeeId: agent,
    expectedGeneration: detail.generation,
    effectiveMonth: later,
    replacesTermVersionId: null,
    rates: { low: "80", moderate: "50", high: "50" },
    rate: null,
    reason,
  });
  const ids = {
    ...f,
    merchant,
    companyMerchant,
    processor,
    gateway,
    retained,
    sibling,
    agent,
    additional,
    earlier,
    later,
  };
  if (setupOnly) return { ...ids, checks: [] as string[] };

  const original = (
    await db.query(
      "select * from residual_contributions where revision_id=$1 order by id",
      [f.revisionId],
    )
  ).rows;
  const rights = (
    await db.query(
      "select * from residual_term_versions where schedule_id in (select id from residual_term_schedules where account_id=any($1::uuid[])) order by id",
      [[processor, sibling]],
    )
  ).rows;
  const defaultCommand: ResidualMutation = {
    operation: "initializeMerchantTerms",
    requestId: randomUUID(),
    merchantId: merchant,
    accountId: null,
    payeeId: agent,
    expectedGeneration: 0,
    entries: [{ effectiveMonth: earlier, terms: emptyTerms("follow") }],
    reason,
  };
  const made = await ok(defaultCommand);
  assert.deepEqual(await ok(defaultCommand), made);
  assert.deepEqual(await run({ ...defaultCommand, requestId: randomUUID() }), {
    ok: false,
    error: "conflict",
  });
  assert.deepEqual(
    (
      await db.query(
        "select * from residual_term_versions where schedule_id in (select id from residual_term_schedules where account_id=any($1::uuid[])) order by id",
        [[processor, sibling]],
      )
    ).rows,
    rights,
  );
  detail = (await readPartner(db, actor, agent))!;
  const first = detail.terms.find((t) => t.month === month)!;
  const beforeRoot = (
    await db.query(
      "select * from residual_term_versions where schedule_id=$1 order by id",
      [detail.scheduleId],
    )
  ).rows;
  const extend: ResidualMutation = {
    operation: "extendPartnerAgreement",
    requestId: randomUUID(),
    payeeId: agent,
    expectedGeneration: detail.generation,
    firstTermVersionId: first.id,
    effectiveMonth: earlier,
    reason,
  };
  const extended = await ok(extend);
  assert.deepEqual(await ok(extend), extended);
  assert.deepEqual(await run({ ...extend, requestId: randomUUID() }), {
    ok: false,
    error: "conflict",
  });
  assert.deepEqual(
    (
      await db.query(
        "select * from residual_term_versions where id=any($1::uuid[]) order by id",
        [beforeRoot.map((t) => t.id)],
      )
    ).rows,
    beforeRoot,
  );
  assert.deepEqual(
    await run({
      operation: "savePartnerTerms",
      requestId: randomUUID(),
      payeeId: agent,
      expectedGeneration: detail.generation + 1,
      effectiveMonth: earlier,
      replacesTermVersionId: null,
      rates: { low: "1", moderate: "1", high: "1" },
      rate: null,
      reason,
    }),
    { ok: false, error: "invalid" },
  );
  const catalog = await readEconomicsCatalog(db, org);
  const economics = (m: string) =>
    calculateResiduals({
      month: m,
      ...catalog,
      merchantIds: [merchant],
      accounts: [
        { id: processor, merchant_id: merchant, identifier: "009860001" },
        { id: gateway, merchant_id: merchant, identifier: "000955LINK" },
      ],
      risk: [
        {
          merchant_id: merchant,
          risk_tier: "low",
          source_kind: "intake",
          source_id: merchant,
          source_version: null,
        },
      ],
      changes: [],
      adjustments: [],
      decisions: [],
      lines: [processor, gateway].map((id, index) => ({
        id: randomUUID(),
        source_id: randomUUID(),
        coordinate: `Synthetic!${index}`,
        adapter_version: "synthetic",
        merchant_id: merchant,
        account_id: id,
        amount: "100",
        disposition: "included",
      })),
    });
  assert.equal(economics(earlier).summary.knownRevenue, "200");
  const totals = economics(earlier).summary;
  assert.equal(totals.unroundedKnownEarnings, "125");
  assert.equal(economics(later).summary.unroundedKnownEarnings, "115");
  const view = (await readMerchantEconomics(db, actor, companyMerchant))!;
  const treatment = view.treatments!.find((t) => t.account_id === retained)!;
  const beforeCompany = await readAccountTermTimeline(db, org, treatment.id);
  const continuation: ResidualMutation = {
    operation: "configureAccountTerms",
    requestId: randomUUID(),
    merchantId: companyMerchant,
    accountId: retained,
    kind: "company",
    payeeId: null,
    effectiveMonth: month,
    preserveFromMonth: null,
    terms: emptyTerms("no_residual"),
    expectedScheduleId: treatment.id,
    expectedGeneration: treatment.generation,
    expectedTimelineDigest: treatment.timelineDigest!,
    continueExisting: true,
    reason,
  };
  assert.equal(treatment.timelineDigest, residualDigest(beforeCompany));
  const continued = await ok(continuation);
  assert.deepEqual(await ok(continuation), continued);
  assert.deepEqual(await run({ ...continuation, requestId: randomUUID() }), {
    ok: false,
    error: "conflict",
  });
  assert.equal(
    (await readAccountTermTimeline(db, org, treatment.id)).length,
    beforeCompany.length + 1,
  );
  assert.deepEqual(
    (
      await db.query(
        "select * from residual_term_versions where schedule_id in (select id from residual_term_schedules where account_id=any($1::uuid[])) order by id",
        [[processor, sibling]],
      )
    ).rows,
    rights,
  );
  assert.deepEqual(
    await runResidualMutation(
      db,
      { organizationId: org, userId: randomUUID() },
      extend,
    ),
    { ok: false, error: "denied" },
  );
  assert.deepEqual(
    await runResidualMutation(
      db,
      { organizationId: randomUUID(), userId: user },
      defaultCommand,
    ),
    { ok: false, error: "denied" },
  );

  const result = async () => {
    const r = (await readMonthResults(db, actor, month))?.draft;
    assert.ok(r);
    return r;
  };
  let r = await result();
  const line = r.evidence.find((l) => l.identifier === "000955LINK")!;
  assert.equal(
    line.accountId,
    null,
    "Account setup alone never silently rebinds uploaded rows",
  );
  const base = {
    operation: "resolveResidual" as const,
    requestId: randomUUID(),
    revisionId: r.revisionId,
    expectedGeneration: r.generation,
    dependencyDigest: r.dependencyDigest,
    contributionIds: [line.id],
    reason,
    action: "link" as const,
    earnings: "merchant-terms" as const,
  };
  const revision = (
    await db.query(
      "select account_authority_version from merchants where id=$1",
      [merchant],
    )
  ).rows[0].account_authority_version;
  assert.deepEqual(
    await run({
      ...base,
      account: { merchant: { id: merchant, expectedRevision: revision } },
    }),
    { ok: false, error: "conflict" },
    "Do not duplicate an exact existing CRM-namespaced account",
  );
  const link = { ...base, requestId: randomUUID(), account: { id: gateway } };
  const linked = await ok(link);
  assert.deepEqual(await ok(link), linked);
  const inputs = await readCalculationInputs(db, org, f.revisionId, month);
  assert.equal(inputs.lines.find((l) => l.id === line.id)!.account_id, gateway);
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from account_crosswalks where account_id=$1 and identifier='000955LINK'",
        [gateway],
      )
    ).rows[0].n,
    1,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from merchant_accounts where merchant_id=$1",
        [merchant],
      )
    ).rows[0].n,
    2,
  );
  assert.deepEqual(
    (
      await db.query(
        "select * from residual_contributions where revision_id=$1 order by id",
        [f.revisionId],
      )
    ).rows,
    original,
  );
  r = await result();
  assert.equal(r.evidence.find((l) => l.id === line.id)!.accountId, gateway);
  return {
    ...ids,
    checks: [
      "dated Merchant default preserves account exception and additional recipient",
      "gateway inherits agreement; later root boundary honored",
      "earlier agreement copy preserves every old version; old schedule guard intact",
      "company continuation uses actual timeline digest and preserves sibling rights",
      "retry/stale/role/organization guards",
      "account correction versus current uploaded-row association remains explicit",
      "Resolve persists source reference and current identity exactly once; original rows/revenue untouched",
    ],
  };
}
