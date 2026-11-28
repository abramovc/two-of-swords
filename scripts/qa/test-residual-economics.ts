import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type QueryResultRow } from "@neondatabase/serverless";
import { config } from "dotenv";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  type ResidualMutation,
} from "@/modules/residuals/foundation";
import {
  readMerchantEconomics,
  readDraftEconomics,
  readCalculationInputs,
} from "@/modules/residuals/economics-queries";
import { readPartner } from "@/modules/partners/queries";
import {
  calculateResiduals,
  type CalculationInput,
} from "@/modules/residuals/calculator";
import { emptyTerms } from "@/modules/residuals/economics-contracts";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
config({ path: ".env.local", quiet: true });
export async function runEconomicsFixture(c: Database) {
  const org = randomUUID(),
    admin = randomUUID(),
    merchant = randomUUID();
  let open = false;
  const db: Database = {
    async query<R extends QueryResultRow>(sql: string, values?: unknown[]) {
      if (sql === "begin") {
        assert.equal(open, false);
        open = true;
        return c.query<R>("savepoint economics_operation");
      }
      if (sql === "commit") {
        await c.query("set constraints all immediate");
        await c.query("set constraints all deferred");
        open = false;
        return c.query<R>("release savepoint economics_operation");
      }
      if (sql === "rollback") {
        if (!open) return { rows: [] as R[], rowCount: 0 };
        await c.query("rollback to savepoint economics_operation");
        open = false;
        return c.query<R>("release savepoint economics_operation");
      }
      return c.query<R>(sql, values);
    },
  };
  const actor = { organizationId: org, userId: admin };
  const run = (i: ResidualMutation) => runResidualMutation(db, actor, i);
  const ok = async (i: ResidualMutation) => {
    const r = await run(i);
    assert.ok(r.ok, `${i.operation}: ${JSON.stringify(r)}`);
    return r.value;
  };
  const generation = async (id: string) =>
    Number(
      (
        await c.query("select generation from residual_revisions where id=$1", [
          id,
        ])
      ).rows[0].generation,
    );
  await c.query("begin");
  try {
    await c.query(
      `insert into organizations(id,name,slug) values($1,'940 synthetic',$1::uuid::text)`,
      [org],
    );
    await c.query(
      `insert into users(id,name,email) values($1,'940 fixture',$2)`,
      [admin, `${admin}@example.test`],
    );
    await c.query(
      `insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,'admin','active')`,
      [org, admin],
    );
    await c.query(
      `insert into merchants(id,organization_id,display_name,record_origin,status,waiting_on) values($1,$2,'940 synthetic Merchant','minimal',null,null)`,
      [merchant, org],
    );
    const month = (
      await c.query<{ month: string }>(
        `select date_trunc('month',current_date)::date::text as month`,
      )
    ).rows[0].month;
    const payee = String(
      (
        await ok({
          operation: "createPartner",
          requestId: randomUUID(),
          kind: "agent",
          name: "940 Agent",
          email: "agent940@example.test",
          phone: "5550100940",
          businessName: null,
          rates: { low: "80", moderate: "50", high: "50" },
          referralRate: null,
        })
      ).payeeId,
    );
    const additional = String(
      (
        await ok({
          operation: "createPartner",
          requestId: randomUUID(),
          kind: "referral",
          name: "940 Referral",
          email: "ref940@example.test",
          phone: "5550100941",
          businessName: null,
          rates: null,
          referralRate: null,
        })
      ).payeeId,
    );
    const account = String(
      (
        await ok({
          operation: "createMerchantAccount",
          requestId: randomUUID(),
          merchant: { id: merchant, expectedRevision: 0 },
          provider: "940",
          kind: "processor",
          namespace: "mid",
          identifier: "00940",
          reason: "Synthetic fixture",
          evidence: { source: "Synthetic 940 fixture" },
        })
      ).after &&
        (
          await c.query<{ id: string }>(
            "select id from merchant_accounts where merchant_id=$1",
            [merchant],
          )
        ).rows[0].id,
    );
    const direct: ResidualMutation = {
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
      reason: "Explicit fixed percentage",
    };
    const saved = await ok(direct);
    assert.deepEqual(await ok(direct), saved);
    let view = (await readMerchantEconomics(db, actor, merchant))!;
    assert.equal(view.scopes.length, 1);
    assert.ok(view.scopes[0].agreement_schedule_id);
    await ok({
      ...direct,
      requestId: randomUUID(),
      expectedGeneration: 1,
      replacesTermVersionId: String((saved.after as { id: string }).id),
      terms: emptyTerms("follow"),
    });
    view = (await readMerchantEconomics(db, actor, merchant))!;
    assert.equal(view.scopes[0].generation, 2);
    const standard = randomUUID();
    await c.query(
      `insert into users(id,name,email,clerk_user_id) values($1,'940 own recipient',$2,$3)`,
      [standard, `${standard}@example.test`, `user_940_${standard}`],
    );
    await c.query(
      `insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,'standard','active')`,
      [org, standard],
    );
    await c.query(
      `update earnings_payees set user_id=$2,user_link_evidence='{"source":"Synthetic verified identity fixture"}'::jsonb where id=$1`,
      [payee, standard],
    );
    const ownActor = { organizationId: org, userId: standard };
    assert.equal(
      await readMerchantEconomics(db, ownActor, merchant),
      null,
      "Earnings never grants Merchant workspace access",
    );
    await c.query(`update merchants set owner_user_id=$2 where id=$1`, [
      merchant,
      standard,
    ]);
    const own = (await readMerchantEconomics(db, ownActor, merchant))!;
    assert.equal(own.admin, false);
    assert.equal(own.ownPayeeId, payee);
    assert.deepEqual(
      own.partners.map((p) => p.id),
      [payee],
    );
    assert.ok(own.scopes.every((s) => s.payee_id === payee));
    assert.deepEqual(
      await runResidualMutation(db, ownActor, {
        ...direct,
        requestId: randomUUID(),
      }),
      { ok: false, error: "denied" },
    );
    await c.query(
      `update organization_memberships set status='disabled' where organization_id=$1 and user_id=$2`,
      [org, standard],
    );
    assert.equal(
      await readMerchantEconomics(db, ownActor, merchant),
      null,
      "Revoked membership cannot read own terms",
    );
    const rev = String(
      (await ok({ operation: "startDraft", requestId: randomUUID(), month }))
        .revisionId,
    );
    const definition = randomUUID(),
      source = randomUUID();
    await c.query(
      `insert into residual_report_definitions(id,organization_id,provider,report_scope,role,version,mapping,format) values($1,$2,'940','synthetic','revenue',1,'{}','csv')`,
      [definition, org],
    );
    await c.query(
      `insert into residual_revision_sources(id,organization_id,revision_id,definition_id,report_scope,disposition) values($1,$2,$3,$4,'synthetic','attention')`,
      [source, org, rev, definition],
    );
    await c.query(
      `insert into residual_contributions(organization_id,revision_id,source_id,coordinate,adapter_version,account_id,merchant_id,raw_identifiers,amount) values($1,$2,$3,'1','940',$4,$5,'{}',0.008),($1,$2,$3,'2','940',$4,$5,'{}',0.008)`,
      [org, rev, source, account, merchant],
    );
    const dependencyDigest = async () => (await readDraftEconomics(db,actor,month,merchant))!.dependencyDigest;
    const staged: ResidualMutation = {
      operation: "saveDraftAllocation",
      expectedDependencyDigest: await dependencyDigest(),
      requestId: randomUUID(),
      revisionId: rev,
      expectedGeneration: await generation(rev),
      merchantId: merchant,
      intent: "recurring",
      rows: [
        { payeeId: payee, rate: "0.5" },
        { payeeId: additional, rate: "0.8" },
      ],
      reason: "Independent top-line recipients",
      action: "replace",
    };
    const stage = await ok(staged);
    assert.deepEqual(await ok(staged), stage);
    const referral = await readPartner(db, actor, additional);
    assert.equal(referral!.partner.merchantCount, 0);
    assert.equal(
      referral!.merchants.length,
      0,
      "Draft-only parent never discloses relationship",
    );
    assert.equal(
      (
        await c.query(
          "select count(*)::int n from residual_term_versions where source_revision_id=$1",
          [rev],
        )
      ).rows[0].n,
      0,
    );
    const prepId = randomUUID();
    const prep = await ok({
      operation: "prepareCalculation",
      requestId: prepId,
      revisionId: rev,
      expectedGeneration: await generation(rev),
    });
    const calculation = calculateResiduals(
      prep.calculationInputs as unknown as CalculationInput,
    );
    assert.equal(calculation.summary.earningsCents, "2");
    assert.equal(calculation.summary.knownRevenue, "0.016");
    await ok({
      operation: "persistCalculation",
      requestId: randomUUID(),
      preparationId: prepId,
      revisionId: rev,
      expectedGeneration: await generation(rev),
      calculationVersion: "940-test",
      ...calculation,
    });
    const frozen = JSON.stringify(
      (
        await c.query(
          "select * from residual_term_versions where organization_id=$1 order by id",
          [org],
        )
      ).rows,
    );
    await ok({
      ...staged,
      expectedDependencyDigest: await dependencyDigest(),
      requestId: randomUUID(),
      expectedGeneration: await generation(rev),
      rows: [],
      action: "remove",
    });
    assert.equal(
      (
        await c.query(
          "select count(*)::int n from residual_allocation_changes where revision_id=$1",
          [rev],
        )
      ).rows[0].n,
      0,
    );
    assert.equal(
      JSON.stringify(
        (
          await c.query(
            "select * from residual_term_versions where organization_id=$1 order by id",
            [org],
          )
        ).rows,
      ),
      frozen,
    );
    const stalePrep = randomUUID(),
      g = await generation(rev);
    await ok({
      operation: "prepareCalculation",
      requestId: stalePrep,
      revisionId: rev,
      expectedGeneration: g,
    });
    await ok({
      ...direct,
      requestId: randomUUID(),
      expectedGeneration: 2,
      replacesTermVersionId: view.terms.find(
        (t) => t.schedule_id === view.scopes[0].id && t.generation === 2,
      )!.id,
    });
    assert.deepEqual(
      await run({
        operation: "persistCalculation",
        requestId: randomUUID(),
        preparationId: stalePrep,
        revisionId: rev,
        expectedGeneration: g,
        calculationVersion: "940-test",
        ...calculation,
      }),
      { ok: false, error: "conflict" },
    );
    // Successful calculation evidence survives a later preparation and changing terms.
    const reviewed = (await readDraftEconomics(db, actor, month, merchant))!;
    assert.deepEqual(reviewed.reviewedInputs, prep.calculationInputs);
    await ok({
      ...direct,
      requestId: randomUUID(),
      accountId: account,
      expectedGeneration: 0,
      replacesTermVersionId: null,
      terms: { ...direct.terms, rate: "0.6" },
    });
    const allView = (await readMerchantEconomics(db, actor, merchant))!;
    const business = allView.scopes.find(
      (s) => s.payee_id === payee && s.account_id === null,
    )!;
    const boundary = (id: string) =>
      allView.terms
        .filter((t) => t.schedule_id === id && t.effective_month === month)
        .sort((a, b) => b.generation - a.generation)[0]?.id ?? null;
    const allCommand: ResidualMutation = {
      ...direct,
      requestId: randomUUID(),
      expectedGeneration: business.generation,
      replacesTermVersionId: boundary(business.id),
      terms: { ...direct.terms, rate: "0.7" },
      allAccounts: {
        ids: allView.accounts.map((a) => a.id),
        scopes: allView.scopes
          .filter((s) => s.payee_id === payee && s.account_id)
          .map((s) => ({
            id: s.id,
            generation: s.generation,
            predecessor: boundary(s.id),
          })),
      },
    };
    const allSaved = await ok(allCommand);
    assert.equal((allSaved.accountChanges as unknown[]).length, 1);
    assert.equal(
      calculateResiduals(
        await readCalculationInputs(c, org, rev, month),
      ).recipients.find((r) => r.payeeId === payee)!.preciseAmount,
      "0.0112",
    );
    assert.deepEqual(await run({ ...allCommand, requestId: randomUUID() }), {
      ok: false,
      error: "conflict",
    });
    const fixedView = (await readMerchantEconomics(db, actor, merchant))!;
    const fixedScopes = fixedView.scopes.filter((s) => s.payee_id === payee);
    const prev = (id: string) =>
      fixedView.terms
        .filter((t) => t.schedule_id === id && t.effective_month === month)
        .sort((a, b) => b.generation - a.generation)[0]!.id;
    await ok({
      ...allCommand,
      requestId: randomUUID(),
      expectedGeneration: business.generation + 1,
      replacesTermVersionId: prev(business.id),
      allAccounts: {
        ids: fixedView.accounts.map((a) => a.id),
        scopes: fixedScopes
          .filter((s) => s.account_id)
          .map((s) => ({
            id: s.id,
            generation: s.generation,
            predecessor: prev(s.id),
          })),
      },
      terms: {
        ...emptyTerms("no_residual"),
        mode: "fixed",
        basis: "business_month",
        monthly_cents: "25000",
      },
    });
    assert.equal(
      calculateResiduals(
        await readCalculationInputs(c, org, rev, month),
      ).recipients.find((r) => r.payeeId === payee)!.preciseAmount,
      "250",
    );
    const immutableBefore = JSON.stringify(
      (
        await c.query(
          "select * from residual_term_versions where organization_id=$1 order by id",
          [org],
        )
      ).rows,
    );
    await ok({
      ...staged,
      expectedDependencyDigest: await dependencyDigest(),
      requestId: randomUUID(),
      expectedGeneration: await generation(rev),
      intent: "month_only",
      rows: [{ payeeId: payee, rate: "0.45" }],
    });
    assert.ok(
      (
        await c.query(
          "select replaces_term_version_id from residual_allocation_changes where revision_id=$1",
          [rev],
        )
      ).rows.every((r) => r.replaces_term_version_id === null),
    );
    await ok({
      ...staged,
      expectedDependencyDigest: await dependencyDigest(),
      requestId: randomUUID(),
      expectedGeneration: await generation(rev),
      intent: "month_only",
      rows: [],
      action: "reconfirm",
    });
    assert.ok(
      (
        await c.query(
          "select replaces_term_version_id from residual_allocation_changes where revision_id=$1",
          [rev],
        )
      ).rows.every((r) => r.replaces_term_version_id === null),
    );
    assert.equal(
      JSON.stringify(
        (
          await c.query(
            "select * from residual_term_versions where organization_id=$1 order by id",
            [org],
          )
        ).rows,
      ),
      immutableBefore,
    );
    await ok({
      ...staged,
      expectedDependencyDigest: await dependencyDigest(),
      requestId: randomUUID(),
      expectedGeneration: await generation(rev),
      rows: [],
      action: "remove",
    });
    const fixedRecipient = await ok({
      ...direct,
      requestId: randomUUID(),
      payeeId: additional,
      expectedGeneration: 0,
      replacesTermVersionId: null,
      terms: {
        ...emptyTerms("no_residual"),
        mode: "fixed",
        basis: "business_month",
        monthly_cents: "25000",
      },
    });
    const retainedInputs = await readCalculationInputs(c, org, rev, month);
    const ownScopes = retainedInputs.scopes.filter(
      (s) => s.merchant_id === merchant && s.payee_id === additional,
    );
    const retainedIds = new Set(
      ownScopes.flatMap((s) => [
        s.id,
        ...(s.agreement_schedule_id ? [s.agreement_schedule_id] : []),
      ]),
    );
    const retain = retainedInputs.scopes
      .filter((s) => retainedIds.has(s.id))
      .map((s) => ({ id: s.id, generation: s.generation }));
    const mixed: ResidualMutation = {
      ...staged,
      expectedDependencyDigest: await dependencyDigest(),
      requestId: randomUUID(),
      expectedGeneration: await generation(rev),
      intent: "month_only",
      rows: [
        { payeeId: payee, rate: "0.5" },
        { payeeId: additional, retain },
      ],
    };
    await ok(mixed);
    assert.equal(
      calculateResiduals(
        await readCalculationInputs(c, org, rev, month),
      ).recipients.find((r) => r.payeeId === additional)!.preciseAmount,
      "250",
    );
    assert.equal(
      (
        await c.query(
          "select count(*)::int n from residual_allocation_changes c join residual_term_schedules s on s.id=c.schedule_id where c.revision_id=$1 and s.payee_id=$2",
          [rev, additional],
        )
      ).rows[0].n,
      0,
    );
    await ok({
      ...direct,
      requestId: randomUUID(),
      payeeId: additional,
      expectedGeneration: 1,
      replacesTermVersionId: (fixedRecipient.after as { id: string }).id,
      terms: {
        ...emptyTerms("no_residual"),
        mode: "fixed",
        basis: "business_month",
        monthly_cents: "30000",
      },
    });
    const beforeStale = await generation(rev);
    assert.deepEqual(
      await run({
        ...mixed,
        expectedDependencyDigest: await dependencyDigest(),
        requestId: randomUUID(),
        expectedGeneration: beforeStale,
      }),
      { ok: false, error: "conflict" },
    );
    assert.equal(await generation(rev), beforeStale);
    console.log(
      "PASS actual 940 create/switch/receipt, atomic recurring staging/removal, draft-only Partner isolation, exact calculation persistence and changed-agreement save rejection.",
    );
  } finally {
    await c.query("rollback");
    assert.equal(
      (
        await c.query("select count(*)::int n from organizations where id=$1", [
          org,
        ])
      ).rows[0].n,
      0,
    );
  }
}
async function main() {
  const t = await verifyFullStandardSetupIntegrationTarget();
  const pool = new Pool({ connectionString: t.databaseUrl, max: 1 });
  const c = await pool.connect();
  try {
    assert.equal(
      (await c.query("select current_setting('neon.branch_id',true) branch"))
        .rows[0].branch,
      t.target.branchId,
    );
    await runEconomicsFixture(c);
  } finally {
    c.release();
    await pool.end();
  }
}
if (/test-residual-economics\.[cm]?[jt]s$/.test(process.argv[1] ?? ""))
  main().catch((e) => {
    console.error({ message: e.message, code: e.code, where: e.where });
    process.exitCode = 1;
  });
