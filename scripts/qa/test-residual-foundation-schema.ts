/** the related implementation author harness. Canonical Development only; every fixture rolls back.
 * Exercises real SQL and old production writers. No provider effects or concurrency
 * claim; publication fixtures test database fences, not ceremony completeness.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type QueryResultRow } from "@neondatabase/serverless";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { config } from "dotenv";
import { runMerchantOperation } from "@/modules/merchants/operations-write";
import type { ApplicationPromotionDatabase } from "@/modules/applications/application-promotion-write";
import { createCompletedMonthEconomicSnapshot, correctCompletedMonthEconomicSnapshot, type CompletedMonthEconomicSnapshotDb } from "@/modules/economics/completed-month-economic-snapshots";
import { createUserMonthlyEarningsSnapshot, correctUserMonthlyEarningsSnapshot } from "@/modules/economics/user-monthly-earnings-snapshots";
import { merchantDisplayName } from "@/modules/merchants/identity";
import { merchantStatusLabel, merchantWaitingLabel } from "@/modules/merchants/operations";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";

config({ path: ".env.local", quiet: true });

/** Injectable for scratch-engine coherence only; canonical entrypoint is below. */
export async function runResidualSchemaFixture(client: ApplicationPromotionDatabase) {
  const org = randomUUID(), foreignOrg = randomUUID(), admin = randomUUID(), subject = randomUUID(), foreignUser = randomUUID();
  const merchant = randomUUID(), secondMerchant = randomUUID(), minimal = randomUUID(), product = randomUUID(), secondProduct = randomUUID(), account = randomUUID(), payee = randomUUID();
  const actor = { organizationId: org, userId: admin };
  const dialect = new PgDialect();
  const db = { execute: async (statement: SQL) => {
    const query = dialect.sqlToQuery(statement);
    return client.query(query.sql, query.params);
  } } as unknown as CompletedMonthEconomicSnapshotDb;
  let checks = 0;
  // Assert only the intended SQLSTATE and recover each expected error in a savepoint.
  async function denied(label: string, operation: () => Promise<unknown>, code = "23514") {
    await client.query("savepoint expected_failure");
    let failure: unknown;
    try { await operation(); } catch (error) { failure = error; }
    await client.query("rollback to savepoint expected_failure");
    await client.query("release savepoint expected_failure");
    // Drizzle wraps driver errors in a cause; direct SQL does not.
    const wrapped = failure as { code?: string; cause?: { code?: string } } | undefined;
    assert.equal(wrapped?.code ?? wrapped?.cause?.code, code, label);
    checks++;
  }
  const rejectSql = (label: string, text: string, values: unknown[], code = "23514") => denied(label, () => client.query(text, values), code);
  // The writer retains its actual SQL, locks, checks, history and error handling.
  // Its transaction boundary is nested so an outer ROLLBACK removes immutable rows.
  const writerDb: ApplicationPromotionDatabase = {
    async query<Row extends QueryResultRow>(text: string, values?: unknown[]) {
      const boundary = text.trim().toLowerCase();
      const nested = boundary === "begin" ? "savepoint merchant_operation" : boundary === "commit" ? "release savepoint merchant_operation" : boundary === "rollback" ? "rollback to savepoint merchant_operation" : text;
      return client.query<Row>(nested, values);
    },
  };
  try {
    await client.query("begin");
    await client.query("set local statement_timeout = '20s'");
    assert.equal((await client.query("select to_regclass('residual_revisions')::text name")).rows[0].name, "residual_revisions");
    await client.query("insert into organizations(id,name,slug) values($1,'937 synthetic',$1::uuid::text),($2,'937 foreign',$2::uuid::text)", [org, foreignOrg]);
    for (const id of [admin, subject, foreignUser]) await client.query("insert into users(id,email,name) values($1,$2,'937 synthetic')", [id, `937-${id}@example.test`]);
    await client.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,'admin','active'),($1,$3,'standard','active'),($4,$5,'admin','active')", [org, admin, subject, foreignOrg, foreignUser]);
    assert.equal((await client.query("select can_approve_residuals from organization_memberships where organization_id=$1 and user_id=$2", [org, admin])).rows[0].can_approve_residuals, false);
    await client.query("insert into merchants(id,organization_id,legal_name,owner_user_id) values($1,$3,'937 legacy',$4),($2,$3,'937 second',$4)", [merchant, secondMerchant, org, admin]);
    const legacyBefore = (await client.query("select legal_name,status,record_origin from merchants where id=$1", [merchant])).rows[0];
    assert.deepEqual(legacyBefore, { legal_name: "937 legacy", status: "boarding", record_origin: "legacy" });
    await rejectSql("Legacy requires legal facts", "insert into merchants(organization_id,legal_name) values($1,null)", [org]);
    await rejectSql("Minimal identity cannot be blank", "insert into merchants(organization_id,record_origin,display_name,legal_name,status) values($1,'minimal',' ',null,null)", [org]);
    await client.query("insert into merchants(id,organization_id,record_origin,display_name,legal_name,status,waiting_on,status_reason) values($1,$2,'minimal','937 intake',null,null,null,null)", [minimal, org]);
    const intake = (await client.query<{ displayName: string; legalName: null; dbaName: null; status: null; waitingOn: null }>('select display_name as "displayName", legal_name as "legalName", dba_name as "dbaName", status, waiting_on as "waitingOn" from merchants where id=$1', [minimal])).rows[0];
    assert.equal(merchantDisplayName(intake), "937 intake");
    assert.equal(intake.legalName, null);
    assert.equal(merchantStatusLabel(intake.status), "Unavailable");
    assert.equal(merchantWaitingLabel(intake.waitingOn, "minimal"), "Unavailable");
    await client.query("insert into merchant_products(id,organization_id,merchant_id,product_type) values($1,$3,$4,'payment_processing'),($2,$3,$5,'payment_processing')", [product, secondProduct, org, merchant, secondMerchant]);
    await rejectSql("Product remains unique per Merchant", "insert into merchant_products(organization_id,merchant_id,product_type) values($1,$2,'payment_processing')", [org, merchant], "23505");
    const insertAccount = "insert into merchant_accounts(id,organization_id,merchant_id,product_id,provider,kind,namespace,identifier,evidence) values($1,$2,$3,$4,'937 processor','processor','mid',$5,'{}')";
    await client.query(insertAccount, [account, org, merchant, product, "000123"]);
    await rejectSql("Account product must share Merchant", insertAccount, [randomUUID(), org, merchant, secondProduct, "001"], "23503");
    await rejectSql("Account product must share organization", insertAccount, [randomUUID(), foreignOrg, merchant, product, "002"], "23503");
    await rejectSql("Primary account identity is unique", insertAccount, [randomUUID(), org, secondMerchant, secondProduct, "000123"], "23505");
    assert.deepEqual(await runMerchantOperation(writerDb, actor, { merchantId: merchant, field: "mid", value: "000123", expectedRevision: 0 }), { ok: true, changed: true });
    const beforeFence = (await client.query("select mid,operational_revision from merchants where id=$1", [merchant])).rows[0];
    assert.deepEqual(beforeFence, { mid: "000123", operational_revision: 1 });
    await client.query("update merchants set legacy_account_id=$2,account_authority_version=1 where id=$1", [merchant, account]);
    assert.deepEqual(await runMerchantOperation(writerDb, actor, { merchantId: merchant, field: "mid", value: "999", expectedRevision: 1 }), { ok: false, error: "unconfirmed" });
    assert.deepEqual((await client.query("select mid,operational_revision from merchants where id=$1", [merchant])).rows[0], beforeFence);
    assert.equal((await client.query("select count(*)::int n from merchant_operational_history where merchant_id=$1", [merchant])).rows[0].n, 1);
    await rejectSql("Cutover cannot regress", "update merchants set account_authority_version=0 where id=$1", [merchant]);
    await denied("Account projection must change atomically", async () => {
      await client.query("update merchant_accounts set identifier='000456',version=2 where id=$1", [account]);
      await client.query("set constraints all immediate");
    });
    await client.query("update merchant_accounts set identifier='000456',version=2 where id=$1", [account]);
    await client.query("update merchants set mid='000456' where id=$1", [merchant]);
    await client.query("set constraints all immediate");
    await client.query("set constraints all deferred");

    await rejectSql("Payee user is organization scoped", "insert into earnings_payees(organization_id,kind,name,user_id,user_link_evidence) values($1,'agent','937 cross',$2,'{}')", [org, foreignUser], "23503");
    await client.query("insert into earnings_payees(id,organization_id,kind,name,user_id,user_link_evidence) values($1,$2,'agent','937 recipient',$3,'{}')", [payee, org, subject]);
    const schedule = randomUUID(), term = randomUUID();
    await client.query("insert into residual_term_schedules(id,organization_id,payee_id,component) values($1,$2,$3,'primary')", [schedule, org, payee]);
    await client.query("insert into residual_term_versions(id,organization_id,schedule_id,effective_month,generation,mode,basis,rate,actor_user_id,reason) values($1,$2,$3,'2000-01-01',1,'percent','payline_top_line',0.123456789,$4,'937 synthetic')", [term, org, schedule, admin]);
    await rejectSql("Term versions are immutable", "update residual_term_versions set rate=0.5 where id=$1", [term]);
    await rejectSql("Term generation is checked", "insert into residual_term_versions(organization_id,schedule_id,effective_month,generation,mode,basis,rate,actor_user_id,reason) values($1,$2,'2000-02-01',1,'percent','payline_top_line',0.1,$3,'937 synthetic')", [org, schedule, admin]);

    assert.deepEqual((await client.query("select residual_term_values_valid('risk_rates','payline_top_line',null,0.1,0.2,0.3,null) risk, residual_term_values_valid('fixed','business_month',null,null,null,null,25) fixed, residual_term_values_valid('follow','none',null,null,null,null,null) follow, residual_term_values_valid('no_residual','none',null,null,null,null,null) no_residual, residual_term_values_valid('fixed','payline_top_line',null,null,null,null,25) wrong_fixed, residual_term_values_valid('follow','business_month',null,null,null,null,null) wrong_follow")).rows[0], { risk: true, fixed: true, follow: true, no_residual: true, wrong_fixed: false, wrong_follow: false }, "Every mode has its explicit economic basis");
    const newTermSql = "insert into residual_term_versions(id,organization_id,schedule_id,effective_month,generation,mode,basis,rate,actor_user_id,reason,replaces_term_version_id) values($1,$2,$3,$4,$5,'percent',$6,0.2,$7,'937 replacement',$8)";
    await rejectSql("Percent basis is explicit Two of Swords top-line", newTermSql, [randomUUID(),org,schedule,"2000-02-01",2,"business_month",admin,null]);
    await rejectSql("Same boundary replacement requires its current predecessor", newTermSql, [randomUUID(),org,schedule,"2000-01-01",2,"payline_top_line",admin,null]);
    await rejectSql("An earlier effective date is not this boundary predecessor", newTermSql, [randomUUID(),org,schedule,"2000-02-01",2,"payline_top_line",admin,term]);
    await client.query(newTermSql, [randomUUID(),org,schedule,"2000-12-01",2,"payline_top_line",admin,null]);
    const replacement = randomUUID();
    await client.query(newTermSql, [replacement,org,schedule,"2000-01-01",3,"payline_top_line",admin,term]);
    await rejectSql("A replaced predecessor cannot branch", newTermSql, [randomUUID(),org,schedule,"2000-01-01",4,"payline_top_line",admin,term]);
    assert.equal((await client.query("select count(*)::int n from residual_term_versions where schedule_id=$1 and effective_month='2000-12-01'", [schedule])).rows[0].n, 1);

    const companyFacts = { completedMonth: "2000-01-01", monthlyRecurringRevenueCents: BigInt(12345), midCount: 3, grossProcessingVolumeCents: null, sourceKind: "manual_operator" };
    const personalFacts = { completedMonth: "2000-01-01", totalEarningsCents: BigInt(4321), midCount: 2 };
    assert.deepEqual(await createCompletedMonthEconomicSnapshot(db, { actor, facts: companyFacts }), { ok: true, outcome: "created", revision: 1 });
    assert.deepEqual(await createUserMonthlyEarningsSnapshot(db, { actor, subjectUserId: subject, facts: personalFacts }), { ok: true, outcome: "created", revision: 1 });
    assert.deepEqual(await correctCompletedMonthEconomicSnapshot(db, { actor, facts: { ...companyFacts, midCount: 4 }, expectedRevision: 1 }), { ok: true, outcome: "corrected", revision: 2 });
    assert.deepEqual(await correctUserMonthlyEarningsSnapshot(db, { actor, subjectUserId: subject, facts: { ...personalFacts, midCount: 3 }, expectedRevision: 1 }), { ok: true, outcome: "corrected", revision: 2 });
    const snapshotsBefore = (await client.query("select row_to_json(c) company, row_to_json(p) personal from completed_month_economic_snapshots c join user_monthly_earnings_snapshots p on p.organization_id=c.organization_id and p.completed_month=c.completed_month where c.organization_id=$1", [org])).rows;

    const definition = randomUUID();
    await client.query("insert into residual_report_definitions(id,organization_id,provider,report_scope,version,role,format,mapping) values($1,$2,'937 provider','937 scope',1,'revenue','csv','{}')", [definition, org]);
    let priorSource: string | null = null;
    // Two publications: one freezes exact prior snapshots, one fences absence.
    for (const month of ["2000-01-01", "2000-02-01"]) {
      const monthId = randomUUID(), revision = randomUUID(), artifact = randomUUID();
      await client.query("insert into residual_months(id,organization_id,reporting_month) values($1,$2,$3)", [monthId, org, month]);
      await rejectSql("Month is first-of-month", "insert into residual_months(organization_id,reporting_month) values($1,'2001-01-02')", [org]);
      await rejectSql("Revision month is tenant scoped", "insert into residual_revisions(organization_id,month_id,revision) values($1,$2,1)", [foreignOrg, monthId], "23503");
      await client.query("insert into residual_revisions(id,organization_id,month_id,revision) values($1,$2,$3,1)", [revision, org, monthId]);
      await rejectSql("Only one open draft", "insert into residual_revisions(organization_id,month_id,revision) values($1,$2,2)", [org, monthId], "23505");
      const source = randomUUID();
      await client.query("insert into residual_revision_sources(id,organization_id,revision_id,definition_id,report_scope,disposition,reason) values($1,$2,$3,$4,'937 scope','excluded','937 synthetic exclusion')", [source, org, revision, definition]);
      const contributionSql = "insert into residual_contributions(organization_id,revision_id,source_id,coordinate,adapter_version,raw_identifiers,raw_amount,amount) values($1,$2,$3,'row 1','937-v1','{}',$4::text,$4::text::numeric)";
      await client.query(contributionSql, [org, revision, source, "-0.000000000123456789"]);
      assert.equal((await client.query("select amount::text amount from residual_contributions where revision_id=$1", [revision])).rows[0].amount, "-0.000000000123456789");
      await rejectSql("Nonfinite contribution forbidden", contributionSql.replace("'row 1'", "'row 2'"), [org, revision, source, "Infinity"]);
      if (priorSource) await rejectSql("Source must belong to the same revision", contributionSql.replace("'row 1'", "'foreign row'"), [org, revision, priorSource, "1"], "23503");
      priorSource = source;
      await rejectSql("Negative half ties round away from zero", "insert into residual_recipient_results(organization_id,revision_id,payee_id,precise_amount,rounded_cents,availability,detail) values($1,$2,$3,-1.005,-100,'known','{}')", [org, revision, payee]);
      await client.query("insert into residual_recipient_results(organization_id,revision_id,payee_id,precise_amount,rounded_cents,availability,detail) values($1,$2,$3,-1.005,-101,'known','{}')", [org, revision, payee]);
      await rejectSql("Nonfinite result forbidden", "update residual_recipient_results set precise_amount='NaN' where revision_id=$1", [revision]);
      const companies = (await client.query("select id,revision from completed_month_economic_snapshots where organization_id=$1 and completed_month=$2", [org, month])).rows;
      const personals = (await client.query("select id,revision from user_monthly_earnings_snapshots where organization_id=$1 and user_id=$2 and completed_month=$3", [org, subject, month])).rows;
      await client.query("insert into residual_history_supersessions(organization_id,revision_id,month_id,company_snapshot_id,snapshot_revision) values($1,$2,$3,$4,$5)", [org, revision, monthId, companies[0]?.id ?? null, companies[0]?.revision ?? null]);
      await client.query("insert into residual_history_supersessions(organization_id,revision_id,month_id,user_id,user_snapshot_id,snapshot_revision) values($1,$2,$3,$4,$5,$6)", [org, revision, monthId, subject, personals[0]?.id ?? null, personals[0]?.revision ?? null]);
      await denied("Unapproved supersession cannot commit", () => client.query("set constraints all immediate"));
      const generation = (await client.query("select generation from residual_revisions where id=$1", [revision])).rows[0].generation;
      const artifactRequestId = randomUUID(), prefix = `residuals/${org}/${artifactRequestId}/`;
      const file = (name: string) => ({ storageKey: `${prefix}${name}.csv`, checksum: "b".repeat(64), sizeBytes: "1" });
      await client.query("insert into residual_artifacts(id,organization_id,month_id,revision_id,kind,input_generation,actor_user_id,request_id,status,storage_key,checksum,filename,mime_type,size_bytes,manifest,committed_at) values($1,$2,$3,$4,'package',$10,$5,$6,'committed',$7,$8,'937.zip','application/zip',1,$9,now())", [artifact, org, monthId, revision, admin, artifactRequestId, `${prefix}package.zip`, "a".repeat(64), JSON.stringify({ inputDigest: "c".repeat(64), supersededUserIds: [subject], supersessions: { reportingMonth: month, company: { snapshotId: companies[0]?.id ?? null, snapshotRevision: companies[0]?.revision ?? null }, users: [{ userId: subject, snapshotId: personals[0]?.id ?? null, snapshotRevision: personals[0]?.revision ?? null }] }, summary: file("summary"), accountRevenue: file("accountRevenue"), recipientEarnings: file("recipientEarnings"), unresolvedExcluded: file("unresolvedExcluded") }), generation]);
      const approve = () => client.query("update residual_revisions set status='approved',calculated_generation=generation,calculation_version='937-test',results=jsonb_build_object('foundationDependencies',residual_dependency_snapshot(organization_id,id)),package_artifact_id=$2,approved_by_user_id=$3,approved_at=now() where id=$1", [revision, artifact, admin]);
      if (month === "2000-01-01") {
        await denied("Default false capability blocks approval", approve, "42501");
        await client.query("update organization_memberships set can_approve_residuals=true where organization_id=$1 and user_id=$2", [org, admin]);
      }
      await denied("Package must freeze exact legacy snapshot references", async () => {
        const badArtifact = randomUUID(), badRequest = randomUUID(), badPrefix = `residuals/${org}/${badRequest}/`;
        const badFile = (name: string) => ({ storageKey: `${badPrefix}${name}.csv`, checksum: "b".repeat(64), sizeBytes: "1" });
        const manifest = { inputDigest: "c".repeat(64), supersededUserIds: [subject], supersessions: { reportingMonth: month, company: { snapshotId: randomUUID(), snapshotRevision: 99 }, users: [{ userId: subject, snapshotId: personals[0]?.id ?? null, snapshotRevision: personals[0]?.revision ?? null }] }, summary: badFile("summary"), accountRevenue: badFile("accountRevenue"), recipientEarnings: badFile("recipientEarnings"), unresolvedExcluded: badFile("unresolvedExcluded") };
        await client.query("insert into residual_artifacts(id,organization_id,month_id,revision_id,kind,input_generation,actor_user_id,request_id,status,storage_key,checksum,filename,mime_type,size_bytes,manifest,committed_at) values($1,$2,$3,$4,'package',$10,$5,$6,'committed',$7,$8,'937.zip','application/zip',1,$9,now())", [badArtifact,org,monthId,revision,admin,badRequest,`${badPrefix}package.zip`,"a".repeat(64),JSON.stringify(manifest),generation]);
        await client.query("update residual_revisions set status='approved',calculated_generation=generation,calculation_version='937-test',results=jsonb_build_object('foundationDependencies',residual_dependency_snapshot(organization_id,id)),package_artifact_id=$2,approved_by_user_id=$3,approved_at=now() where id=$1", [revision,badArtifact,admin]);
        await client.query("update residual_months set published_revision_id=$2 where id=$1", [monthId,revision]);
        await client.query("set constraints all immediate");
      });
      await approve();
      await client.query("update residual_months set published_revision_id=$2 where id=$1", [monthId, revision]);
      await client.query("set constraints all immediate");
      await client.query("set constraints all deferred");
      await rejectSql("Corrected draft must name the current approved parent", "insert into residual_revisions(organization_id,month_id,revision) values($1,$2,2)", [org,monthId]);
      const child = randomUUID();
      await client.query("insert into residual_revisions(id,organization_id,month_id,revision,parent_approved_revision_id) values($1,$2,$3,2,$4)", [child,org,monthId,revision]);
      await rejectSql("Draft parent is immutable", "update residual_revisions set parent_approved_revision_id=null where id=$1", [child]);
      await rejectSql("Approved revision is immutable", "update residual_revisions set results='{}' where id=$1", [revision]);
      await rejectSql("Committed artifact is immutable", "update residual_artifacts set filename='changed' where id=$1", [artifact]);
      await denied("Old company create fenced including absent baseline", () => createCompletedMonthEconomicSnapshot(db, { actor, facts: { ...companyFacts, completedMonth: month } }));
      await denied("Old personal create fenced including absent baseline", () => createUserMonthlyEarningsSnapshot(db, { actor, subjectUserId: subject, facts: { ...personalFacts, completedMonth: month } }));
      if (month === "2000-01-01") {
        await denied("Old company correction fenced", () => correctCompletedMonthEconomicSnapshot(db, { actor, facts: companyFacts, expectedRevision: 2 }));
        await denied("Old personal correction fenced", () => correctUserMonthlyEarningsSnapshot(db, { actor, subjectUserId: subject, facts: personalFacts, expectedRevision: 2 }));
      }
      // A different user's historical mixed total is not superseded by company publication.
      assert.deepEqual(await createUserMonthlyEarningsSnapshot(db, { actor, subjectUserId: admin, facts: { ...personalFacts, completedMonth: month } }), { ok: true, outcome: "created", revision: 1 });
    }
    assert.deepEqual((await client.query("select row_to_json(c) company, row_to_json(p) personal from completed_month_economic_snapshots c join user_monthly_earnings_snapshots p on p.organization_id=c.organization_id and p.completed_month=c.completed_month where c.organization_id=$1 and p.user_id=$2", [org, subject])).rows, snapshotsBefore, "Existing manual amounts, MID counts and versions remain byte-for-byte unchanged");
    await client.query("set constraints all immediate");
    console.log(`PASS ${checks} direct constraint/fence rejections; actual legacy Merchant/manual writers and retained prior snapshots; synthetic transaction only.`);
  } finally {
    await client.query("rollback");
    const residue = (await client.query("select (select count(*) from organizations where id=any($1::uuid[])) + (select count(*) from users where id=any($2::uuid[])) as n", [[org, foreignOrg], [admin, subject, foreignUser]])).rows[0];
    assert.equal(residue.n, "0", "Outer rollback removed all synthetic parents and children");
    console.log("PASS rollback and zero scoped fixture residue.");
  }
}
async function main() {
  const verified = await verifyFullStandardSetupIntegrationTarget();
  const pool = new Pool({ connectionString: verified.databaseUrl, max: 1 });
  const client = await pool.connect();
  try {
    const target = (await client.query("select current_setting('neon.branch_id',true) branch,current_setting('neon.project_id',true) project,current_database() name")).rows[0];
    assert.deepEqual(target, { branch: verified.target.branchId, project: verified.target.projectId, name: verified.target.databaseName });
    await runResidualSchemaFixture(client);
  } finally { client.release(); await pool.end(); }
}
// Importing the fixture body never selects a target or performs database I/O.
if (/test-residual-foundation-schema\.[cm]?[jt]s$/.test(process.argv[1] ?? "")) {
  main().catch(error => { console.error(error instanceof assert.AssertionError ? error.message : "Residual foundation harness failed; no credentials or SQL parameters logged."); process.exitCode = 1; });
}
