import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "@neondatabase/serverless";
import { config } from "dotenv";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
import { getPartnerRuntime } from "@/modules/partner-access/runtime";
import { hasProductionApproval, withPartnerCallerCapability } from "@/modules/partner-access/authority";
import { permitsInternalIdentity } from "@/modules/partner-access/internal-boundary";

config({ path: ".env.local", quiet: true });
async function main() {
  assert.equal(process.env.PARTNER_ACCESS_QA_ALLOW, "1");
  const target = await verifyFullStandardSetupIntegrationTarget({ ...process.env, FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1",
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL });
  console.log("Verified Development target", target.target);
  process.env.PARTNER_ACCESS_ENVIRONMENT = "sandbox";
  const runtime = getPartnerRuntime(); assert.ok(runtime);
  const url = new URL(target.databaseUrl); url.hostname = url.hostname.replace("-pooler", "");
  const pool = new Pool({ connectionString: url.toString(), max: 3 });
  const db = await pool.connect(), competitor = await pool.connect();
  const ids = { tenant: randomUUID(), user: randomUUID(), binding: randomUUID(), caller: randomUUID(),
    prod: randomUUID(), prodCaller: randomUUID(), admission: randomUUID() };
  const marker = `qa-10n-903-${randomUUID()}`;
  const org = `org_${randomUUID().replaceAll("-", "")}`;
  const clerkUser = `user_${randomUUID().replaceAll("-", "")}`;
  const machine = { tokenType: "api_key" as const, issuer: runtime.issuer, subject: org, callerId: ids.caller };
  let stage = "fixtures";
  try {
    await db.query("begin");
    await db.query("insert into organizations(id,name,slug) values($1,$2,$2)", [ids.tenant, marker]);
    await db.query("insert into users(id,email,clerk_user_id) values($1,$2,$3)", [ids.user, `${marker}@example.test`, clerkUser]);
    await db.query(`insert into partner_bindings(id,organization_id,environment,clerk_issuer,clerk_organization_id,enabled)
      values($1,$3,'sandbox',$4,$5,true),($2,$3,'production',$4,$5,true)`, [ids.binding, ids.prod, ids.tenant, runtime.issuer, org]);
    await db.query(`insert into partner_callers(id,binding_id,enabled,capabilities)
      values($1,$2,true,'{applications:read}'),($3,$4,true,'{applications:read}')`, [ids.caller, ids.binding, ids.prodCaller, ids.prod]);
    await db.query("insert into partner_engineer_admissions(id,binding_id,user_id,enabled) values($1,$2,$3,true)", [ids.admission, ids.binding, ids.user]);
    await db.query("commit");
    stage = "live DB authority";
    const read = () => withPartnerCallerCapability(machine, "applications:read", async (_db, scope) => scope);
    assert.equal((await read()).organizationId, ids.tenant);
    await assert.rejects(withPartnerCallerCapability({ ...machine, subject: "org_foreign" }, "applications:read", async () => 1));
    await assert.rejects(withPartnerCallerCapability({ ...machine, issuer: "https://foreign.example" }, "applications:read", async () => 1));
    await assert.rejects(withPartnerCallerCapability(machine, "applications:create", async () => 1));
    await assert.rejects(withPartnerCallerCapability({ ...machine, callerId: ids.prodCaller }, "applications:read", async () => 1));
    assert.equal(await permitsInternalIdentity(clerkUser), false);
    await db.query("update partner_engineer_admissions set enabled=false where id=$1", [ids.admission]);
    assert.equal(await permitsInternalIdentity(clerkUser), false, "Disabled partner cannot fall back internally");
    assert.equal(await permitsInternalIdentity("user_unknown", org), false);
    await assert.rejects(db.query("update partner_bindings set clerk_organization_id='org_rebound' where id=$1", [ids.binding]));
    await assert.rejects(db.query("update partner_callers set binding_id=$1 where id=$2", [ids.prod, ids.caller]));
    process.env.PARTNER_ACCESS_ENVIRONMENT = "production"; // Logical fixtures on verified Development only.
    const prodRead = () => withPartnerCallerCapability({ ...machine, callerId: ids.prodCaller }, "applications:read", async (_db, scope) => scope);
    await assert.rejects(prodRead());
    assert.equal(hasProductionApproval({ environment: "production", productionApprovedAt: null }), false);
    await db.query("update partner_bindings set production_approved_at=now(),production_approved_by_user_id=$2 where id=$1", [ids.prod, ids.user]);
    assert.equal((await prodRead()).organizationId, ids.tenant);
    await db.query("update partner_bindings set production_approved_at=null,production_approved_by_user_id=null where id=$1", [ids.prod]);
    await assert.rejects(prodRead());
    process.env.PARTNER_ACCESS_ENVIRONMENT = "sandbox";
    stage = "ordered disablement";
    let entered!: () => void, release!: () => void;
    const reached = new Promise<void>((r) => { entered = r; });
    const hold = new Promise<void>((r) => { release = r; });
    const active = withPartnerCallerCapability(machine, "applications:read", async () => { entered(); await hold; return true; });
    await reached;
    const pid = (await competitor.query("select pg_backend_pid() as pid")).rows[0].pid;
    const disabling = competitor.query("update partner_callers set enabled=false where id=$1", [ids.caller]);
    let blocked = false;
    try {
      for (let i = 0; i < 100; i++) {
        blocked = (await db.query("select cardinality(pg_blocking_pids($1)) > 0 as blocked", [pid])).rows[0].blocked;
        if (blocked) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.equal(blocked, true, "Disablement waits on real authority row locks");
    } finally { release(); }
    assert.equal(await active, true); await disabling;
    await assert.rejects(read());
    console.log("Live Development authority, immutable scope, approval and ordered disablement passed.");
  } finally {
    await db.query("rollback");
    await db.query("delete from partner_engineer_admissions where id=$1", [ids.admission]);
    await db.query("delete from partner_callers where id=any($1::uuid[])", [[ids.caller, ids.prodCaller]]);
    await db.query("delete from partner_bindings where id=any($1::uuid[])", [[ids.binding, ids.prod]]);
    await db.query("delete from users where id=$1 and email=$2", [ids.user, `${marker}@example.test`]);
    await db.query("delete from organizations where id=$1 and slug=$2", [ids.tenant, marker]);
    assert.equal((await db.query("select id from organizations where id=$1 union all select id from users where id=$2", [ids.tenant, ids.user])).rowCount, 0);
    console.log("Exact-ID DB fixture cleanup passed after", stage);
    db.release(); competitor.release(); await pool.end();
  }
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; });
