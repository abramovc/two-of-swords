import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  type ResidualMutation,
} from "@/modules/residuals/foundation";
import { emptyTerms } from "@/modules/residuals/economics-contracts";
import {
  readDraftEconomics,
  readMerchantEconomics,
} from "@/modules/residuals/economics-queries";
import { readMonthResults } from "@/modules/residuals/results-queries";
import { calculateDraft } from "@/modules/residuals/calculation-service";
import { establishedSetupFixture } from "./residual-established-setup-fixture";
import { uploadOriginal } from "@/modules/residuals/intake-storage";
import { normalizeOriginal } from "@/modules/residuals/normalization";
import { readIntake } from "@/modules/residuals/intake-queries";
import { replacementCsv } from "./residual-replacement-fixture";

/** Actual product writers, caller-owned isolated Development schema and cleanup. */
export async function emptyDefaultFixture(
  db: Database,
  org: string,
  user: string,
  setupOnly = false,
) {
  const f = await establishedSetupFixture(db, org, user, true);
  const actor = { organizationId: org, userId: user };
  const run = (i: ResidualMutation) => runResidualMutation(db, actor, i);
  const ok = async (i: ResidualMutation) => {
    const result = await run(i);
    assert.ok(result.ok, JSON.stringify(result));
    return result.value;
  };
  let result = (await readMonthResults(db, actor, f.month))!.draft!;
  const line = result.evidence.find((l) => l.identifier === "000955LINK")!;
  await ok({
    operation: "resolveResidual",
    requestId: randomUUID(),
    revisionId: f.revisionId,
    expectedGeneration: result.generation,
    dependencyDigest: result.dependencyDigest,
    contributionIds: [line.id],
    reason: "986 synthetic confirmed identity",
    action: "link",
    earnings: "change",
    account: { id: f.gateway },
  });
  const draft = (await readDraftEconomics(db, actor, f.month, f.merchant))!;
  const recipientScopes = draft.inputs.scopes.filter(
    (s) => s.merchant_id === f.merchant && s.payee_id === f.additional,
  );
  const retainIds = new Set(
    recipientScopes.flatMap((s) => [s.id, s.agreement_schedule_id]),
  );
  await ok({
    operation: "saveDraftAllocation",
    requestId: randomUUID(),
    revisionId: f.revisionId,
    expectedGeneration: draft.generation,
    expectedDependencyDigest: draft.dependencyDigest,
    merchantId: f.merchant,
    intent: "month_only",
    action: "replace",
    rows: [
      { payeeId: f.agent, rate: "0.5" },
      {
        payeeId: f.additional,
        retain: draft.inputs.scopes
          .filter((s) => retainIds.has(s.id))
          .map((s) => ({ id: s.id, generation: s.generation })),
      },
    ],
    reason: "986 synthetic historical monthly allocation",
  });
  result = (await readMonthResults(db, actor, f.month))!.draft!;
  assert.ok(
    (
      await calculateDraft(db, actor, {
        requestId: randomUUID(),
        preparationRequestId: randomUUID(),
        revisionId: f.revisionId,
        expectedGeneration: result.generation,
      })
    ).ok,
  );
  const view = (await readMerchantEconomics(db, actor, f.merchant))!;
  const scope = view.scopes.find(
    (s) => s.payee_id === f.agent && s.account_id === null,
  )!;
  assert.equal(scope.generation, 0);
  assert.ok(view.initializableScopeIds!.includes(scope.id));
  const command: ResidualMutation = {
    operation: "initializeMerchantTerms",
    requestId: randomUUID(),
    merchantId: f.merchant,
    accountId: null,
    payeeId: f.agent,
    expectedGeneration: 0,
    entries: [{ effectiveMonth: f.earlier, terms: emptyTerms("follow") }],
    reason: "986 synthetic continuing Merchant default, preserve exceptions",
  };
  const state = async () => ({
    terms: (
      await db.query(
        "select * from residual_term_versions where organization_id=$1 order by id",
        [org],
      )
    ).rows,
    proposals: (
      await db.query(
        "select * from residual_allocation_changes where organization_id=$1 order by id",
        [org],
      )
    ).rows,
    saved: (
      await db.query(
        "select id,results,calculated_generation from residual_revisions where organization_id=$1 order by id",
        [org],
      )
    ).rows,
  });
  const before = await state();
  const fixture = { ...f, org, user, scopeId: scope.id, command, before };
  if (setupOnly) return fixture;
  const saved = await ok(command);
  assert.deepEqual(await ok(command), saved);
  assert.deepEqual(await run({ ...command, requestId: randomUUID() }), {
    ok: false,
    error: "conflict",
  });
  const after = await state();
  assert.deepEqual(after.proposals, before.proposals);
  assert.deepEqual(after.saved, before.saved);
  assert.deepEqual(
    after.terms.filter((t) => before.terms.some((b) => b.id === t.id)),
    before.terms,
  );
  assert.equal(after.terms.length, before.terms.length + 1);
  assert.ok(
    !(await readMerchantEconomics(
      db,
      actor,
      f.merchant,
    ))!.initializableScopeIds!.includes(scope.id),
  );
  assert.equal(
    (await readDraftEconomics(db, actor, f.month, f.merchant))!.changed,
    true,
  );
  assert.deepEqual(
    await runResidualMutation(
      db,
      { organizationId: randomUUID(), userId: user },
      command,
    ),
    { ok: false, error: "denied" },
  );
  assert.deepEqual(
    await runResidualMutation(
      db,
      { organizationId: org, userId: randomUUID() },
      command,
    ),
    { ok: false, error: "denied" },
  );
  await proveEmptyDefaultNextMonth(db, actor, f);
  const other = (await readDraftEconomics(
    db,
    actor,
    f.month,
    f.companyMerchant,
  ))!;
  await ok({
    operation: "saveDraftAllocation",
    requestId: randomUUID(),
    revisionId: f.revisionId,
    expectedGeneration: other.generation,
    expectedDependencyDigest: other.dependencyDigest,
    merchantId: f.companyMerchant,
    intent: "recurring",
    action: "replace",
    rows: [{ payeeId: f.agent, rate: "0.2" }],
    reason: "986 synthetic pending recurring agreement",
  });
  const recurring = (await readMerchantEconomics(
    db,
    actor,
    f.companyMerchant,
  ))!;
  const otherScope = recurring.scopes.find(
    (s) => s.payee_id === f.agent && s.account_id === null,
  )!;
  assert.ok(!recurring.initializableScopeIds!.includes(otherScope.id));
  const recurringBefore = await state();
  assert.deepEqual(
    await run({
      ...command,
      requestId: randomUUID(),
      merchantId: f.companyMerchant,
    }),
    { ok: false, error: "conflict" },
  );
  assert.deepEqual(await state(), recurringBefore);
  return fixture;
}

/** Called after writer or actual Admin UI initialization. Uses real subsequent intake/calculation. */
export async function proveEmptyDefaultNextMonth(
  db: Database,
  actor: { organizationId: string; userId: string },
  f: { later: string; gateway: string; merchant: string; agent: string },
) {
  const started = await runResidualMutation(db, actor, {
    operation: "startIntake",
    requestId: randomUUID(),
    month: f.later,
    change: false,
  });
  assert.ok(started.ok);
  const revisionId = String(started.value.revisionId);
  const view = async () => (await readIntake(db, actor, f.later))!.view!.draft!;
  const initial = await view();
  const source = initial.sources.find(
    (s) => s.mapping.catalogId === "authnet",
  )!;
  assert.ok(
    (
      await uploadOriginal(db, actor, f.later, {
        requestId: randomUUID(),
        revisionId,
        expectedGeneration: initial.generation,
        sourceId: source.id,
        filename: "986-continuing-gateway.csv",
        bytes: replacementCsv(f.later, "000955LINK", "100.25"),
      })
    ).ok,
  );
  const uploaded = await view();
  const normalized = await normalizeOriginal(db, actor, f.later, {
    requestId: randomUUID(),
    revisionId,
    expectedGeneration: uploaded.generation,
    sourceId: source.id,
  });
  assert.ok(
    normalized.ok && normalized.value.calculated,
    JSON.stringify(normalized),
  );
  const result = (await readMonthResults(db, actor, f.later))!.draft!;
  assert.equal(result.current, true);
  assert.equal(result.summary.knownRevenue, "100.25");
  assert.equal(result.summary.knownEarningsCents, "8020");
  assert.equal(result.summary.issues.length, 0);
  assert.equal(result.evidence[0].accountId, f.gateway);
  assert.equal(result.evidence[0].merchantId, f.merchant);
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from residual_allocation_changes where revision_id=$1",
        [result.revisionId],
      )
    ).rows[0].n,
    0,
  );
  return {
    revisionId: result.revisionId,
    current: result.current,
    revenue: result.summary.knownRevenue,
    earnings: result.summary.knownEarningsCents,
  };
}
