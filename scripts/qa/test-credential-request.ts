import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
import assert from "node:assert/strict";
import { config } from "dotenv";
import { Pool, type PoolClient } from "@neondatabase/serverless";
import { partnerTransaction, withPartnerRequest } from "@/modules/partner-access/authority";
import { withCredentialTiming, recordCredentialPhase, collectCredentialPhases } from "@/modules/partner-access/credential-timing";

async function timingProof() {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const first = withCredentialTiming(async () => {
    recordCredentialPhase("overview_provider", 12);
    await gate;
    collectCredentialPhases('overview_sql;dur=7, secret;dur=99, db_connect;dur=Infinity, total;dur=9');
    return new Response("{}");
  });
  const second = await withCredentialTiming(async () => {
    recordCredentialPhase("overview_provider", 29);
    release();
    return new Response("{}");
  });
  const header = (await first).headers.get("server-timing")!;
  assert.match(header, /overview_provider;dur=12\.00/);
  assert.match(header, /overview_sql;dur=7\.00/);
  assert.doesNotMatch(header, /secret|Infinity|29\.00/);
  assert.match(second.headers.get("server-timing")!, /overview_provider;dur=29\.00/);
  assert.doesNotMatch(second.headers.get("server-timing")!, /overview_sql/);
}

async function databaseProof() {
  config({path: ".env.local", quiet: true});
  const connectionString = process.env.DATABASE_URL!;
  await verifyFullStandardSetupIntegrationTarget({ ...process.env, FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: connectionString });
  const verifier = new Pool({connectionString, max: 1});
  const client = await verifier.connect();
  try {
    const identity = (await client.query("select current_database() as database, current_setting('neon.project_id',true) as project, current_setting('neon.branch_id',true) as branch")).rows[0];
    assert.deepEqual(identity, {database:process.env.QA_DATABASE_NAME,project:process.env.QA_NEON_PROJECT_ID,branch:process.env.QA_NEON_BRANCH_ID});
    const pid = (db: {query: (sql: string) => Promise<{rows: {pid: number}[]}>}) => db.query("select pg_backend_pid() as pid").then(r => r.rows[0].pid);
    let firstClient: PoolClient | undefined;
    await withPartnerRequest(async () => {
      await partnerTransaction(async db => { firstClient = db; }, {lockTimeoutMs: 1234, statementTimeoutMs: 15000});
      await partnerTransaction(async outer => {
        // Neon transaction pooling may assign another backend PID after COMMIT.
        assert.equal(outer, firstClient, "reuse the driver client only after previous commit/release");
        const outerPid = await pid(outer);
        assert.notEqual((await outer.query("show lock_timeout")).rows[0].lock_timeout, "1234ms", "SET LOCAL does not leak");
        await outer.query("select pg_advisory_xact_lock(964, 1)");
        await partnerTransaction(async inner => {
          assert.notEqual(await pid(inner), outerPid, "nested eligibility cannot share the manager's active transaction");
          assert.equal((await inner.query("select pg_try_advisory_xact_lock(964, 1) as acquired")).rows[0].acquired, false);
        });
        await withPartnerRequest(() => partnerTransaction(async independent => {
          assert.notEqual(await pid(independent), outerPid, "independent request has its own pinned session");
          assert.equal((await independent.query("select pg_try_advisory_xact_lock(964, 1) as acquired")).rows[0].acquired, false);
        }));
      });
      let failedClient: PoolClient | undefined;
      await assert.rejects(() => partnerTransaction(async db => {
        failedClient = db;
        await db.query("select pg_advisory_xact_lock(964, 1)");
        throw new Error("controlled failure");
      }), /controlled failure/);
      await partnerTransaction(async db => {
        assert.notEqual(db, failedClient, "failed client is discarded");
        assert.equal((await db.query("select pg_try_advisory_xact_lock(964, 1) as acquired")).rows[0].acquired, true, "rollback released lock");
      });
    });
    assert.equal((await client.query("select pg_try_advisory_xact_lock(964, 1) as acquired")).rows[0].acquired, true);
    console.log("964 actual Development transaction proof: sequential reuse, separate nested/independent sessions, local-setting reset, failure discard and lock release. SELECT/advisory locks only; no fixture rows or provider operations.");
  } finally { client.release(); await verifier.end(); }
}

async function main() {
  await timingProof();
  if (process.argv.includes("--database")) await databaseProof();
  console.log("964 numeric timing isolation and allowlist proof passed.");
}
main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message : "964 request proof failed (details withheld)");
  process.exitCode = 1;
});
