import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  residualDigest,
  type ResidualMutation,
} from "@/modules/residuals/foundation";
import { emptyTerms } from "@/modules/residuals/economics-contracts";
import { readAccountTermTimeline } from "@/modules/residuals/account-setup-write";
import { readIntake } from "@/modules/residuals/intake-queries";
import { readMonthResults } from "@/modules/residuals/results-queries";
import { uploadOriginal } from "@/modules/residuals/intake-storage";
import { normalizeOriginal } from "@/modules/residuals/normalization";
import { establishedSetupFixture } from "./residual-established-setup-fixture";
import { replacementCsv } from "./residual-replacement-fixture";

/** Reuse the exact-catalog Development harness; caller owns cleanup. */
export async function companyInitializationFixture(
  db: Database,
  org: string,
  user: string,
  setupOnly = false,
) {
  const f = await establishedSetupFixture(db, org, user, true);
  const actor = { organizationId: org, userId: user };
  const run = (i: ResidualMutation) => runResidualMutation(db, actor, i);
  const revision = (
    await db.query(
      "select account_authority_version from merchants where id=$1",
      [f.companyMerchant],
    )
  ).rows[0].account_authority_version;
  const identifier = "00986INITIAL";
  const created = await run({
    operation: "createMerchantAccount",
    requestId: randomUUID(),
    merchant: { id: f.companyMerchant, expectedRevision: revision },
    provider: "Authorize.Net",
    kind: "gateway",
    namespace: "gateway_id",
    identifier,
    evidence: { source: "986 synthetic initial company agreement" },
    reason: "986 synthetic initial company agreement",
  });
  assert.ok(created.ok, JSON.stringify(created));
  const initialAccount = String((created.value.after as { id: string }).id);
  const ids = { ...f, initialAccount, identifier };
  if (setupOnly) return { ...ids, checks: [] as string[] };
  const before = (
    await db.query(
      "select * from residual_term_versions where organization_id=$1 order by id",
      [org],
    )
  ).rows;
  const command: ResidualMutation = {
    operation: "configureAccountTerms",
    requestId: randomUUID(),
    merchantId: f.companyMerchant,
    accountId: initialAccount,
    kind: "company",
    payeeId: null,
    effectiveMonth: f.earlier,
    preserveFromMonth: null,
    terms: emptyTerms("no_residual"),
    expectedScheduleId: null,
    expectedGeneration: 0,
    expectedTimelineDigest: residualDigest([]),
    reason: "986 synthetic initial company agreement",
  };
  // An existing additional or primary recipient is not replaced, including siblings
  // on the same Merchant which must remain eligible independently.
  for (const [merchantId, accountId] of [
    [f.merchant, f.processor],
    [f.companyMerchant, f.sibling],
  ]) {
    assert.deepEqual(
      await run({ ...command, requestId: randomUUID(), merchantId, accountId }),
      { ok: false, error: "invalid" },
    );
  }
  const saved = await run(command);
  assert.ok(saved.ok, JSON.stringify(saved));
  assert.deepEqual(await run(command), saved);
  assert.deepEqual(await run({ ...command, requestId: randomUUID() }), {
    ok: false,
    error: "conflict",
  });
  assert.deepEqual(await run({ ...command, reason: "different retry" }), {
    ok: false,
    error: "conflict",
  });
  const timeline = await readAccountTermTimeline(
    db,
    org,
    String(saved.value.scheduleId),
  );
  assert.equal(timeline.length, 1);
  assert.equal(timeline[0].effective_month, f.earlier);
  assert.equal(timeline[0].mode, "no_residual");
  assert.deepEqual(
    (
      await db.query(
        "select * from residual_term_versions where id=any($1::uuid[]) order by id",
        [before.map((t) => t.id)],
      )
    ).rows,
    before,
  );
  // Merchant-wide rights also protect an account with no account-specific scope.
  const defaultSaved = await run({
    operation: "initializeMerchantTerms",
    requestId: randomUUID(),
    merchantId: f.merchant,
    accountId: null,
    payeeId: f.agent,
    expectedGeneration: 0,
    entries: [{ effectiveMonth: f.earlier, terms: emptyTerms("follow") }],
    reason: "986 synthetic Merchant arrangement",
  });
  assert.ok(defaultSaved.ok);
  assert.deepEqual(
    await run({
      ...command,
      requestId: randomUUID(),
      merchantId: f.merchant,
      accountId: f.gateway,
    }),
    { ok: false, error: "invalid" },
  );
  assert.deepEqual(
    await runResidualMutation(
      db,
      { organizationId: org, userId: randomUUID() },
      command,
    ),
    { ok: false, error: "denied" },
  );
  assert.deepEqual(
    await runResidualMutation(
      db,
      { organizationId: randomUUID(), userId: user },
      command,
    ),
    { ok: false, error: "denied" },
  );
  await proveCompanyNextMonth(db, org, user, ids);
  return {
    ...ids,
    checks: [
      "initial company scope persists one continuing boundary",
      "exact replay and stale/changed retry guards",
      "original terms and sibling rights unchanged",
      "primary, additional and Merchant defaults protected",
      "real later-month normalization/calculation reuses company setup",
      "organization and actor denial",
    ],
  };
}

/** May also run after the actual browser initialization; never inserts treatment. */
export async function proveCompanyNextMonth(
  db: Database,
  org: string,
  user: string,
  f: {
    later: string;
    companyMerchant: string;
    initialAccount: string;
    identifier: string;
  },
) {
  const actor = { organizationId: org, userId: user };
  const started = await runResidualMutation(db, actor, {
    operation: "startIntake",
    requestId: randomUUID(),
    month: f.later,
    change: false,
  });
  assert.ok(started.ok, JSON.stringify(started));
  const revisionId = String(started.value.revisionId);
  const view = async () => (await readIntake(db, actor, f.later))!.view!.draft!;
  const sourceId = (await view()).sources.find(
    (s) => s.mapping.catalogId === "authnet",
  )!.id;
  const uploaded = await uploadOriginal(db, actor, f.later, {
    requestId: randomUUID(),
    revisionId,
    expectedGeneration: (await view()).generation,
    sourceId,
    filename: "986-subsequent-month.csv",
    bytes: replacementCsv(f.later, f.identifier, "100.25"),
  });
  assert.ok(uploaded.ok, JSON.stringify(uploaded));
  const normalized = await normalizeOriginal(db, actor, f.later, {
    requestId: randomUUID(),
    revisionId,
    expectedGeneration: (await view()).generation,
    sourceId,
  });
  assert.ok(
    normalized.ok && normalized.value.calculated,
    JSON.stringify(normalized),
  );
  const result = (await readMonthResults(db, actor, f.later))!.draft!;
  assert.equal(result.current, true);
  assert.equal(result.summary.knownRevenue, "100.25");
  assert.equal(result.summary.knownEarningsCents, "0");
  assert.equal(result.summary.issues.length, 0);
  assert.equal(result.evidence.length, 1);
  assert.equal(result.evidence[0].accountId, f.initialAccount);
  assert.equal(result.evidence[0].merchantId, f.companyMerchant);
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from residual_decisions where revision_id=$1",
        [revisionId],
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from residual_allocation_changes where revision_id=$1",
        [revisionId],
      )
    ).rows[0].n,
    0,
  );
  const stored = (
    await db.query(
      "select generation,calculated_generation,results from residual_revisions where id=$1",
      [revisionId],
    )
  ).rows[0];
  assert.equal(stored.generation, stored.calculated_generation);
  assert.equal(stored.results.knownRevenue, "100.25");
  return {
    revisionId,
    revenue: result.summary.knownRevenue,
    earningsCents: result.summary.knownEarningsCents,
    issues: result.summary.issues.length,
    accountId: result.evidence[0].accountId,
  };
}
