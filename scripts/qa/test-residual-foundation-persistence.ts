/** the related implementation internal persistence proof on verified canonical Development.
 * No Blob operations. Packages below are metadata-only synthetic fixtures.
 * Every operation runs real SQL inside a savepoint and flushes deferred checks;
 * the entire test rolls back. After-release response loss is NOT real-commit proof.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type QueryResultRow } from "@neondatabase/serverless";
import { config } from "dotenv";
import type { ApplicationPromotionDatabase } from "@/modules/applications/application-promotion-write";
import { runResidualMutation, readResidualPreparation, reconcileResidualMutation, type ResidualMutation, type PackageManifest } from "@/modules/residuals/foundation";
import { calculateDraft } from "@/modules/residuals/calculation-service";
import { readMonthResults } from "@/modules/residuals/results-queries";
import { buildResidualPackage, packageFileProofs } from "@/modules/residuals/draft-package";
import type { ApprovalPreparation } from "@/modules/residuals/approval-contracts";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";

config({ path: ".env.local", quiet: true });

/** Injectable for scratch-engine coherence only; canonical entrypoint is below. */
export async function runResidualPersistenceFixture(client: ApplicationPromotionDatabase) {
  const org = randomUUID(), admin = randomUUID(), subject = randomUUID(), payee = randomUUID(), otherPayee = randomUUID(), unknownPayee = randomUUID(), schedule = randomUUID(), merchant = randomUUID();
  const actor = { organizationId: org, userId: admin, clerkUserId: `user_937_${admin}` };
  let open = false;
  let loseCommit: "before_release" | "after_release" | null = null;
  const db: ApplicationPromotionDatabase = {
    async query<Row extends QueryResultRow>(text: string, values?: unknown[]) {
      switch (text.trim().toLowerCase()) {
        case "begin": {
          assert.equal(open, false, "No overlapping operation transactions");
          const result = await client.query<Row>("savepoint residual_operation"); open = true; return result;
        }
        case "commit": {
          if (loseCommit === "before_release") { loseCommit = null; throw new Error("Synthetic failure before savepoint release"); }
          await client.query("set constraints all immediate");
          await client.query("set constraints all deferred");
          const result = await client.query<Row>("release savepoint residual_operation"); open = false;
          if (loseCommit === "after_release") { loseCommit = null; throw new Error("Synthetic response loss after savepoint release"); }
          return result;
        }
        case "rollback": {
          // A lost reply after release must never roll back the outer fixture.
          if (!open) return { rows: [] as Row[], rowCount: 0 };
          await client.query("rollback to savepoint residual_operation");
          const result = await client.query<Row>("release savepoint residual_operation"); open = false; return result;
        }
        default: return client.query<Row>(text, values);
      }
    },
  };
  const run = (input: ResidualMutation) => runResidualMutation(db, actor, input);
  async function succeed(input: ResidualMutation) {
    const result = await run(input);
    assert.ok(result.ok, `${input.operation} expected success: ${JSON.stringify(result)}`);
    return result.value;
  }
  async function current(revisionId: string) {
    const row = (await client.query("select generation,month_id from residual_revisions where id=$1", [revisionId])).rows[0];
    return { revisionId, expectedGeneration: row.generation as number, monthId: row.month_id as string };
  }
  async function calculateAndPackage(revisionId: string, tamperSupersessions = false) {
    const preparedCalculation = await succeed({ operation: "prepareCalculation", requestId: randomUUID(), ...await current(revisionId) });
    const calculation = await succeed({ operation: "persistCalculation", preparationId: String(preparedCalculation.preparationId), requestId: randomUUID(), ...await current(revisionId), calculationVersion: "937-fixture-v1", summary: { topLine: "0.00300000000000000001", primaryBusinessCount: "0", coverage: "synthetic metadata only" }, recipients: [
      { payeeId: payee, preciseAmount: "-1.005", availability: "known", detail: { raw: "-1.005" } },
      { payeeId: otherPayee, preciseAmount: "1.00800000000000000001", availability: "partial", detail: { raw: "1.00800000000000000001" } },
      { payeeId: unknownPayee, preciseAmount: null, availability: "unavailable", detail: { missing: true } },
    ] });
    let state = await current(revisionId);
    const preparation = await readResidualPreparation(db, actor, { ...state, supersededUserIds: [subject] });
    assert.equal(preparation.inputDigest, calculation.inputDigest, "Preparation and calculation resolve identical persisted inputs/results");
    const amounts = (await client.query("select payee_id,precise_amount::text precise,rounded_cents::text cents from residual_recipient_results where revision_id=$1 order by payee_id", [revisionId])).rows;
    assert.deepEqual(amounts.find(row => row.payee_id === payee), { payee_id: payee, precise: "-1.005", cents: "-101" });
    assert.deepEqual(amounts.find(row => row.payee_id === otherPayee), { payee_id: otherPayee, precise: "1.00800000000000000001", cents: "101" });
    assert.deepEqual(amounts.find(row => row.payee_id === unknownPayee), { payee_id: unknownPayee, precise: null, cents: null });
    // Preserve the primitive signed/null precision assertions above. 945 no longer
    // accepts that hand-authored calculation as approval evidence: calculate an
    // explicit reasoned-exclusion fixture through the real current calculator.
    const month=(await client.query("select m.reporting_month::text as month from residual_months m join residual_revisions r on r.month_id=m.id where r.id=$1",[revisionId])).rows[0].month as string;
    if (!(await client.query("select 1 from residual_revision_sources where revision_id=$1",[revisionId])).rows.length) {
      const definition=(await client.query("select id from residual_report_definitions where organization_id=$1 and provider='Fixture' and report_scope='937 excluded input'",[org])).rows[0]?.id ?? (await client.query("insert into residual_report_definitions(organization_id,provider,report_scope,version,role,format,mapping) values($1,'Fixture','937 excluded input',1,'revenue','csv','{}') returning id",[org])).rows[0].id;
      await client.query("insert into residual_revision_sources(organization_id,revision_id,definition_id,report_scope,disposition,reason) values($1,$2,$3,'937 excluded input','excluded','Synthetic month: no source expected')",[org,revisionId,definition]);
      await client.query("insert into residual_adjustments(organization_id,revision_id,payee_id,merchant_id,cents,reason,actor_user_id) values($1,$2,$3,$4,100,'Synthetic known monthly adjustment',$5)",[org,revisionId,payee,merchant,admin]);
    }
    const calculated=await calculateDraft(db,actor,{...await current(revisionId),requestId:randomUUID(),preparationRequestId:randomUUID()});
    assert.ok(calculated.ok,JSON.stringify(calculated));
    const review=(await readMonthResults(db,actor,month,true))!.draft!;
    assert.ok(review.readiness.ready,JSON.stringify(review.readiness));
    const approvalRequestId=randomUUID();
    const approval=await succeed({operation:'prepareApproval',requestId:approvalRequestId,revisionId,expectedGeneration:review.generation,calculationRequestId:review.calculationRequestId!,dependencyDigest:review.dependencyDigest}) as unknown as ApprovalPreparation;
    const pack=buildResidualPackage(approval.review);
    state=await current(revisionId);
    const priorPointer = (await client.query("select published_revision_id from residual_months where id=$1", [state.monthId])).rows[0].published_revision_id;
    const requestId = randomUUID(), prefix = `residuals/${org}/${requestId}/`;
    const prepared = await succeed({ operation: "prepareArtifact", requestId, kind: "package", monthId: state.monthId, revisionId, inputGeneration: state.expectedGeneration, storageKey: `${prefix}package.zip`, checksum: pack.checksum, filename: pack.filename, mimeType: "application/zip", sizeBytes: pack.sizeBytes });
    assert.equal((await client.query("select published_revision_id from residual_months where id=$1", [state.monthId])).rows[0].published_revision_id, priorPointer, "Artifact preparation never publishes");
    const keys={summary:prefix+'summary',accountRevenue:prefix+'accountRevenue',recipientEarnings:prefix+'recipientEarnings',unresolvedExcluded:prefix+'unresolvedExcluded'};
    const manifest: PackageManifest = { ...packageFileProofs(pack.files,keys), supersessions: tamperSupersessions ? { ...approval.supersessions, company: { snapshotId: randomUUID(), snapshotRevision: 99 } } : approval.supersessions, inputDigest: approval.inputDigest, supersededUserIds: [subject], approval:approval.review.approval };
    await succeed({ operation: "finishArtifact", requestId: randomUUID(), artifactId: String(prepared.artifactId), outcome: "committed", manifest });
    return { ...state, approvalRequestId, packageArtifactId: String(prepared.artifactId), supersededUserIds: [subject] };
  }
  try {
    await client.query("begin");
    await client.query("set local statement_timeout='20s'");
    await client.query("insert into organizations(id,name,slug) values($1,'937 primitive fixture',$1::uuid::text)", [org]);
    for (const id of [admin, subject]) await client.query("insert into users(id,name,email,clerk_user_id) values($1,'937 primitive fixture',$2,$3)", [id, `937-${id}@example.test`, `user_937_${id}`]);
    await client.query("insert into organization_memberships(organization_id,user_id,role,status,can_approve_residuals) values($1,$2,'admin','active',true),($1,$3,'standard','active',false)", [org, admin, subject]);
    await client.query("insert into merchants(id,organization_id,display_name,record_origin,status,waiting_on) values($1,$2,'937 synthetic Merchant','minimal',null,null)",[merchant,org]);
    for (const id of [payee, otherPayee, unknownPayee]) await client.query("insert into earnings_payees(id,organization_id,kind,name,user_id,user_link_evidence) values($1,$2,'agent','937 recipient',$3,$4::jsonb)", [id, org, id === payee ? subject : null, id === payee ? "{}" : null]);
    await client.query("insert into residual_term_schedules(id,organization_id,payee_id,component) values($1,$2,$3,'primary')", [schedule, org, payee]);
    for (const [effectiveMonth, generation, rate] of [["1999-01-01", 1, "0.1"], ["2000-12-01", 2, "0.3"]]) await client.query("insert into residual_term_versions(organization_id,schedule_id,effective_month,generation,mode,basis,rate,actor_user_id,reason) values($1,$2,$3,$4,'percent','payline_top_line',$5,$6,'937 fixture')", [org, schedule, effectiveMonth, generation, rate, admin]);
    const companySnapshot = randomUUID(), personalSnapshot = randomUUID();
    await client.query("insert into completed_month_economic_snapshots(id,organization_id,completed_month,monthly_recurring_revenue_cents,mid_count,source_kind) values($1,$2,'2000-01-01',12345,3,'manual_operator')", [companySnapshot,org]);
    await client.query("insert into user_monthly_earnings_snapshots(id,organization_id,user_id,completed_month,total_earnings_cents,mid_count,source_kind) values($1,$2,$3,'2000-01-01',4321,2,'manual_operator')", [personalSnapshot,org,subject]);
    const start: ResidualMutation = { operation: "startDraft", requestId: randomUUID(), month: "2000-01-01" };
    const started = await succeed(start), revisionId = String(started.revisionId);
    assert.deepEqual(await succeed(start), started, "Idempotent same request returns the original draft receipt");
    assert.equal((await succeed({ ...start, requestId: randomUUID() })).revisionId, revisionId, "A second request resumes the one shared draft");
    assert.deepEqual(await run({ ...start, month: "2000-02-01" }), { ok: false, error: "conflict" });
    await succeed({ operation: "captureTerms", requestId: randomUUID(), ...await current(revisionId), scheduleIds: [schedule] });
    await succeed({ operation: "stageAllocation", requestId: randomUUID(), ...await current(revisionId), scheduleId: schedule, intent: "recurring", effectiveMonth: "2000-01-01", replacesTermVersionId: null, terms: { mode: "percent", basis: "payline_top_line", rate: "0.2" }, reason: "937 staged recurring proposal" });
    assert.equal((await client.query("select count(*)::int n from residual_term_versions where source_revision_id=$1", [revisionId])).rows[0].n, 0, "Staging does not commit recurring terms");
    const tampered = await calculateAndPackage(revisionId, true);
    assert.deepEqual(await run({ operation: "publish", requestId: randomUUID(), ...tampered }), { ok: false, error: "conflict" }, "Frozen snapshot IDs/versions must match their actual authority");
    const publication = await calculateAndPackage(revisionId);
    const publish: ResidualMutation = { operation: "publish", requestId: randomUUID(), ...publication };
    const frozen = (await client.query("select generation from residual_term_schedules where id=$1", [schedule])).rows[0];
    loseCommit = "before_release";
    assert.deepEqual(await run(publish), { ok: false, error: "unconfirmed" });
    assert.deepEqual((await client.query("select generation from residual_term_schedules where id=$1", [schedule])).rows[0], frozen, "Failure before release rolls back staged terms");
    assert.equal((await client.query("select status from residual_revisions where id=$1", [revisionId])).rows[0].status, "draft");
    assert.equal((await client.query("select count(*)::int n from residual_history_supersessions where revision_id=$1", [revisionId])).rows[0].n, 0);
    assert.deepEqual(await reconcileResidualMutation(db, actor, publish.requestId), { ok: false, error: "unconfirmed" });
    loseCommit = "after_release";
    assert.deepEqual(await run(publish), { ok: false, error: "unconfirmed" });
    const reconciled = await reconcileResidualMutation(db, actor, publish.requestId);
    assert.ok(reconciled.ok, "Receipt survives synthetic response loss after savepoint release");
    assert.deepEqual(await run(publish), reconciled, "Retry reconciles without duplicating terms or supersession");
    assert.equal((await client.query("select published_revision_id from residual_months where id=$1", [publication.monthId])).rows[0].published_revision_id, revisionId);
    assert.equal((await client.query("select count(*)::int n from residual_history_supersessions where revision_id=$1", [revisionId])).rows[0].n, 2);
    const versions = (await client.query("select effective_month::text as month,rate::text rate from residual_term_versions where schedule_id=$1 order by effective_month", [schedule])).rows;
    assert.deepEqual(versions, [{ month: "1999-01-01", rate: "0.1" }, { month: "2000-01-01", rate: "0.2" }, { month: "2000-12-01", rate: "0.3" }], "Approval retains the future December boundary");

    const corrected = await succeed({ operation: "startDraft", requestId: randomUUID(), month: "2000-01-01" });
    const correctedId = String(corrected.revisionId);
    assert.equal((await client.query("select parent_approved_revision_id from residual_revisions where id=$1", [correctedId])).rows[0].parent_approved_revision_id, revisionId);
    await succeed({ operation: "captureTerms", requestId: randomUUID(), ...await current(correctedId), scheduleIds: [schedule] });
    const predecessor = (await client.query("select id from residual_term_versions where source_revision_id=$1", [revisionId])).rows[0].id as string;
    const replacementInput: ResidualMutation = { operation: "stageAllocation", requestId: randomUUID(), ...await current(correctedId), scheduleId: schedule, intent: "recurring", effectiveMonth: "2000-01-01", replacesTermVersionId: predecessor, terms: { mode: "percent", basis: "payline_top_line", rate: "0.21" }, reason: "937 explicit same-boundary correction" };
    assert.deepEqual(await run({ ...replacementInput, replacesTermVersionId: null }), { ok: false, error: "unconfirmed" }, "Missing predecessor cannot silently replace a same-month term");
    assert.deepEqual(await run({ ...replacementInput, requestId: randomUUID(), intent: "month_only" }), { ok: false, error: "unconfirmed" }, "A month-only override cannot replace a recurring boundary");
    await succeed(replacementInput);
    const correctedPublication = await calculateAndPackage(correctedId);
    const correctedPreparation = await readResidualPreparation(db, actor, { ...await current(correctedId), supersededUserIds: [subject] });
    assert.deepEqual(correctedPreparation.supersessions, { reportingMonth: "2000-01-01", company: { snapshotId: companySnapshot, snapshotRevision: 1 }, users: [{ userId: subject, snapshotId: personalSnapshot, snapshotRevision: 1 }] }, "Corrected publication preserves the original frozen historical authority");
    await succeed({ operation: "publish", requestId: randomUUID(), ...correctedPublication });
    assert.equal((await client.query("select replaces_term_version_id from residual_term_versions where source_revision_id=$1", [correctedId])).rows[0].replaces_term_version_id, predecessor);
    assert.equal((await client.query("select rate::text rate from residual_term_versions where schedule_id=$1 and effective_month='2000-12-01'", [schedule])).rows[0].rate, "0.3", "Replacing January preserves December");
    assert.equal((await client.query("select count(*)::int n from residual_history_supersessions where month_id=$1", [publication.monthId])).rows[0].n, 2, "Correction retains existing fences without duplicates");

    const second = await succeed({ operation: "startDraft", requestId: randomUUID(), month: "2000-02-01" });
    const secondId = String(second.revisionId);
    await succeed({ operation: "captureTerms", requestId: randomUUID(), ...await current(secondId), scheduleIds: [schedule] });
    await succeed({ operation: "stageAllocation", requestId: randomUUID(), ...await current(secondId), scheduleId: schedule, intent: "recurring", effectiveMonth: "2000-02-01", replacesTermVersionId: null, terms: { mode: "percent", basis: "payline_top_line", rate: "0.25" }, reason: "937 competing proposal" });
    const secondPublication = await calculateAndPackage(secondId);
    await client.query("insert into residual_term_versions(organization_id,schedule_id,effective_month,generation,mode,basis,rate,actor_user_id,reason) values($1,$2,'2000-06-01',(select generation+1 from residual_term_schedules where id=$2),'percent','payline_top_line',0.22,$3,'937 changed after package')", [org, schedule, admin]);
    const conflictRequest = randomUUID();
    assert.deepEqual(await run({ operation: "publish", requestId: conflictRequest, ...secondPublication }), { ok: false, error: "conflict" });
    assert.equal((await client.query("select count(*)::int n from residual_term_versions where source_revision_id=$1", [secondId])).rows[0].n, 0);
    assert.equal((await client.query("select published_revision_id from residual_months where id=$1", [secondPublication.monthId])).rows[0].published_revision_id, null);
    assert.deepEqual(await reconcileResidualMutation(db, actor, conflictRequest), { ok: false, error: "unconfirmed" });

    assert.ok((await runResidualMutation(db, actor, { operation: "setBonusEligibility", requestId: randomUUID(), userId: subject, expectedClerkUserId: `user_937_${subject}`, expectedEligible: false, eligible: true, reason: "963 foundation synthetic fixture" })).ok);
    const bonus: ResidualMutation = { operation: "saveBonus", requestId: randomUUID(), userId: subject, month: "2001-03-01", expectedRevision: 0, cents: "12345" };
    const savedBonus = await succeed(bonus);
    assert.deepEqual(await succeed(bonus), savedBonus);
    assert.deepEqual(await run({ ...bonus, cents: "12346" }), { ok: false, error: "conflict" });
    assert.deepEqual(await run({ ...bonus, requestId: randomUUID() }), { ok: false, error: "conflict" });
    await succeed({ ...bonus, requestId: randomUUID(), expectedRevision: 1, cents: "-25" });
    await succeed({ ...bonus, requestId: randomUUID(), month: "2000-01-01", cents: "10" });
    assert.deepEqual((await client.query("select bonus_month::text as month,cents::text cents,revision from user_bonus_revisions where organization_id=$1 and user_id=$2 order by bonus_month desc,revision desc limit 1", [org, subject])).rows[0], { month: "2001-03-01", cents: "-25", revision: 2 });
    assert.equal((await client.query("select published_revision_id from residual_months where id=$1", [publication.monthId])).rows[0].published_revision_id, correctedId, "Bonus saves never alter residual publication");
    assert.deepEqual(await run({ ...bonus, requestId: randomUUID(), userId: randomUUID() }), { ok: false, error: "denied" });
    assert.deepEqual(await run({ ...bonus, requestId: randomUUID(), cents: "1.01" }), { ok: false, error: "invalid" });

    const originalRequest = randomUUID();
    const original = await succeed({ operation: "prepareArtifact", requestId: originalRequest, kind: "original", monthId: secondPublication.monthId, storageKey: `residuals/${org}/${originalRequest}/original.csv`, checksum: "c".repeat(64), filename: "937.csv", mimeType: "text/csv", sizeBytes: "1" });
    await succeed({ operation: "finishArtifact", requestId: randomUUID(), artifactId: String(original.artifactId), outcome: "abandoned" });
    assert.deepEqual(await run({ operation: "finishArtifact", requestId: randomUUID(), artifactId: String(original.artifactId), outcome: "committed" }), { ok: false, error: "conflict" });
    await succeed({ operation: "confirmArtifactCleanup", requestId: randomUUID(), artifactId: String(original.artifactId) });
    await client.query("update organization_memberships set status='disabled' where organization_id=$1 and user_id=$2", [org, admin]);
    assert.deepEqual(await reconcileResidualMutation(db, actor, publish.requestId), { ok: false, error: "denied" }, "Reconciliation rechecks current membership");
    await client.query("set constraints all immediate");
    console.log("PASS internal persistence SQL: atomic terms/publication/receipt, term conflict rollback, exact signed results, independent bonuses and artifact outcomes. Response-loss case uses savepoint release, NOT a real COMMIT.");
  } finally {
    await client.query("rollback");
    const residue = (await client.query("select (select count(*) from organizations where id=$1) + (select count(*) from users where id=any($2::uuid[])) as n", [org, [admin, subject]])).rows[0];
    assert.equal(residue.n, "0");
    console.log("PASS outer rollback and zero scoped fixture residue; no Blob writes.");
  }
}
async function main() {
  const verified = await verifyFullStandardSetupIntegrationTarget();
  const pool = new Pool({ connectionString: verified.databaseUrl, max: 1 });
  const client = await pool.connect();
  try {
    const target = (await client.query("select current_setting('neon.branch_id',true) branch,current_setting('neon.project_id',true) project,current_database() name")).rows[0];
    assert.deepEqual(target, { branch: verified.target.branchId, project: verified.target.projectId, name: verified.target.databaseName });
    await runResidualPersistenceFixture(client);
  } finally { client.release(); await pool.end(); }
}
// Importing the fixture body never selects a target or performs database I/O.
if (/test-residual-foundation-persistence\.[cm]?[jt]s$/.test(process.argv[1] ?? "")) {
  main().catch(error => { console.error(error instanceof assert.AssertionError ? error.message : "Residual persistence harness failed; no credentials or SQL parameters logged."); process.exitCode = 1; });
}
