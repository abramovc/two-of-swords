import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";
import { runApplicationPromotionTransaction, type ApplicationPromotionDatabase, type ApplicationPromotionWriteInput } from "@/modules/applications/application-promotion-write";
import { runMerchantOperation } from "@/modules/merchants/operations-write";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";

config({ path: ".env.local", quiet: true });
const marker = `965-${randomUUID()}`;
const org = randomUUID(), otherOrg = randomUUID();
const admin = randomUUID(), owner = randomUUID(), secondAdmin = randomUUID(), preferred = randomUUID();
const orgs = [org, otherOrg], people = [admin, owner, secondAdmin, preferred];
const email = `preferred-${marker}@example.test`;
const economics = { processor: "fiserv", riskType: "low", approvedMonthlyProcessingVolumeCents: "1000000", basisPoints: "50" } as const;

async function main() {
  const target = await verifyFullStandardSetupIntegrationTarget({ ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL });
  const pool = new Pool({ connectionString: target.databaseUrl, max: 5 });
  const setup = await pool.connect();
  // Use a run-scoped synthetic process-local selector, without a Clerk identity
  // or invitation. Never modify a pre-existing identity.
  if ((await setup.query("select id from users where email=$1", [email])).rowCount !== 0) {
    setup.release(); await pool.end();
    throw new Error("Preferred identity already exists; do not overwrite it for QA");
  }
  const scopedCounts = async () => (await setup.query(`select
    (select count(*)::int from organizations where id=any($1::uuid[])) organizations,
    (select count(*)::int from users where id=any($2::uuid[])) users,
    (select count(*)::int from organization_memberships where organization_id=any($1::uuid[])) memberships,
    (select count(*)::int from applications where organization_id=any($1::uuid[])) applications,
    (select count(*)::int from merchants where organization_id=any($1::uuid[])) merchants,
    (select count(*)::int from merchant_products where organization_id=any($1::uuid[])) products,
    (select count(*)::int from payment_processing_economics_profiles where organization_id=any($1::uuid[])) profiles,
    (select count(*)::int from merchant_operational_history where organization_id=any($1::uuid[])) history`, [orgs, people])).rows[0];
  const baseline = await scopedCounts();
  const input = (applicationId: string, actorUserId = admin): ApplicationPromotionWriteInput =>
    ({ ...economics, applicationId, organizationId: org, actorUserId, actorIsAdmin: true });
  const application = async (label: string) => {
    const id = randomUUID();
    await setup.query(`insert into applications(id,organization_id,created_by_user_id,owner_user_id,assignee_user_id,status,draft_data)
      values($1,$2,$3,$4,$3,'approved',$5::jsonb)`,
    [id,org,admin,owner,JSON.stringify({business:{legalName:`${marker}-${label}`}})]);
    return id;
  };
  const state = async (id: string) => (await setup.query(`select row_to_json(a) application,
    row_to_json(m) merchant, row_to_json(p) product, row_to_json(e) economics
    from applications a left join merchants m on m.id=a.merchant_id
    left join merchant_products p on p.merchant_id=m.id
    left join payment_processing_economics_profiles e on e.merchant_product_id=p.id where a.id=$1`,[id])).rows[0];
  const promote = async (id: string) => {
    const client = await pool.connect();
    try { return await runApplicationPromotionTransaction({database:client,input:input(id)}); }
    finally { client.release(); }
  };
  const verifyCreated = async (id: string, assignee: string) => {
    const before = await state(id);
    const result = await promote(id);
    assert.ok(result.ok && result.status === "created");
    const after = await state(id);
    assert.equal(after.merchant.assignee_user_id,assignee);
    assert.equal(after.merchant.owner_user_id,owner);
    assert.equal(after.merchant.waiting_on,"merchant");
    assert.equal(after.merchant.status,"boarding");
    assert.equal(after.merchant.primary_partner_id,null);
    assert.equal(after.merchant.operational_revision,0);
    const beforeApp = { ...before.application }, afterApp = { ...after.application };
    for (const record of [beforeApp, afterApp]) { delete record.merchant_id; delete record.updated_at; }
    assert.deepEqual(afterApp,beforeApp);
    assert.equal(after.economics.rules_version,"payment_processing_economics_v1");
    assert.equal(after.economics.basis_points,50);
    return after;
  };
  const originalPreferredEmail = process.env.DEFAULT_MERCHANT_ASSIGNEE_EMAIL;
  try {
    delete process.env.DEFAULT_MERCHANT_ASSIGNEE_EMAIL;
    for (const id of orgs) await setup.query("insert into organizations(id,name,slug) values($1,$2,$3)",[id,marker,`${marker}-${id}`]);
    for (const id of people) await setup.query("insert into users(id,email,name) values($1,$2,$3)",[id,id===preferred?email:`${marker}-${id}@example.test`,id===preferred?"Synthetic Preferred Assignee":"Synthetic Promotion User"]);
    for (const id of [admin,owner,secondAdmin]) await setup.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,$3,'active')",[org,id,id===owner?"standard":"admin"]);
    // Unavailable, cross-organization only, invited and disabled all use the
    // unchanged trigger fallback, independent of the Application Assignee.
    const absent = await application("absent");
    const untouched = await verifyCreated(absent,owner);
    process.env.DEFAULT_MERCHANT_ASSIGNEE_EMAIL = email;
    await setup.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,'standard','active')",[otherOrg,preferred]);
    await verifyCreated(await application("cross-org"),owner);
    await setup.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,'standard','invited')",[org,preferred]);
    await verifyCreated(await application("invited"),owner);
    await setup.query("update organization_memberships set status='disabled' where organization_id=$1 and user_id=$2",[org,preferred]);
    await verifyCreated(await application("disabled"),owner);
    await setup.query("update organization_memberships set status='active' where organization_id=$1 and user_id=$2",[org,preferred]);
    delete process.env.DEFAULT_MERCHANT_ASSIGNEE_EMAIL;
    await verifyCreated(await application("unconfigured-eligible"),owner);
    process.env.DEFAULT_MERCHANT_ASSIGNEE_EMAIL = email;
    const selected = await application("eligible");
    await verifyCreated(selected,preferred);
    assert.deepEqual(await state(absent),untouched,"New promotions leave existing Merchants and economics untouched");
    console.log("PASS configured eligible, unconfigured fallback, absent, cross-org, invited, disabled; Boarding/Owner/Application/economics preserved");

    const denied = await application("denied");
    const deniedBefore = await state(denied);
    assert.deepEqual(await runApplicationPromotionTransaction({database:setup,input:input(denied,owner)}),{ok:false,code:"not_authorized"});
    assert.deepEqual(await runApplicationPromotionTransaction({database:setup,input:{...input(denied),organizationId:otherOrg}}),{ok:false,code:"not_authorized"});
    assert.deepEqual(await state(denied),deniedBefore);
    const failed = await application("rollback");
    const failedBefore = await scopedCounts();
    const failureDb: ApplicationPromotionDatabase = {query: async (text, values) => {
      if (/insert into payment_processing_economics_profiles/.test(text)) throw new Error("965 synthetic pre-commit failure");
      return setup.query(text,values);
    }};
    assert.deepEqual(await runApplicationPromotionTransaction({database:failureDb,input:input(failed)}),{ok:false,code:"write_failed"});
    assert.deepEqual(await scopedCounts(),failedBefore);
    assert.equal((await state(failed)).application.merchant_id,null);
    console.log("PASS denied actors/organization and complete rollback after Merchant/product inserts");

    // Separate pinned sessions and a controlled barrier after the winner locks
    // the Application; pg_blocking_pids proves the loser actually waits.
    const concurrent = await application("concurrent");
    const winner = await pool.connect(), loser = await pool.connect();
    let releaseWinner!: () => void, reached!: () => void;
    const barrier = new Promise<void>(resolve => {releaseWinner=resolve;});
    const locked = new Promise<void>(resolve => {reached=resolve;});
    const wrap: ApplicationPromotionDatabase = {query: async (text,values) => {
      const result = await winner.query(text,values);
      if (/for update of application/.test(text)) {reached();await barrier;}
      return result;
    }};
    let first: ReturnType<typeof runApplicationPromotionTransaction> | undefined;
    let second: ReturnType<typeof runApplicationPromotionTransaction> | undefined;
    try {
      // Pin pooled connections before obtaining PIDs.
      await winner.query("begin"); await loser.query("begin");
      const winnerPid=(await winner.query("select pg_backend_pid() pid")).rows[0].pid;
      const loserPid=(await loser.query("select pg_backend_pid() pid")).rows[0].pid;
      assert.notEqual(winnerPid,loserPid);
      first=runApplicationPromotionTransaction({database:wrap,input:input(concurrent)});
      await Promise.race([locked, first.then(() => { throw new Error("Winner exited before the barrier"); })]);
      second=runApplicationPromotionTransaction({database:loser,input:input(concurrent,secondAdmin)});
      const deadline=Date.now()+10000;
      let blocking=false;
      while(Date.now()<deadline) {
        blocking=(await setup.query("select $1::int=any(pg_blocking_pids($2)) blocked",[winnerPid,loserPid])).rows[0].blocked;
        if(blocking) break;
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      assert.ok(blocking,"Loser must demonstrably block on winner");
      releaseWinner();
      const results=await Promise.all([first,second]);
      assert.ok(results[0].ok && results[0].status==="created");
      assert.ok(results[1].ok && results[1].status==="already_linked");
      if(results[0].ok && results[1].ok) assert.equal(results[0].merchantId,results[1].merchantId);
      assert.equal((await setup.query("select count(*)::int count from merchants where legal_name=$1",[`${marker}-concurrent`])).rows[0].count,1);
    } finally { releaseWinner(); await Promise.allSettled([first,second].filter(Boolean)); winner.release();loser.release(); }
    console.log("PASS controlled independent-session promotion race: one Merchant, same linked result");

    const lost = await application("response-loss");
    const lostDb: ApplicationPromotionDatabase = {query:async(text,values)=>{
      const result=await setup.query(text,values);
      if(text==="commit") throw new Error("965 synthetic lost COMMIT acknowledgment");
      return result;
    }};
    assert.deepEqual(await runApplicationPromotionTransaction({database:lostDb,input:input(lost)}),{ok:false,code:"write_failed"});
    const committed=await state(lost);
    assert.ok(committed.merchant.id);
    for (const [field,value] of [["assigneeUserId",owner],["assigneeUserId",null],["waitingOn","payline"]] as const) {
      const before=await state(lost);
      assert.deepEqual(await runMerchantOperation(setup,{organizationId:org,userId:admin},{merchantId:before.merchant.id,field,value,expectedRevision:before.merchant.operational_revision}),{ok:true,changed:true});
      const manual=await state(lost);
      assert.deepEqual(await promote(lost),{ok:true,status:"already_linked",merchantId:committed.merchant.id});
      assert.deepEqual(await state(lost),manual);
    }
    await setup.query("update organization_memberships set status='disabled' where organization_id=$1 and user_id=$2",[org,preferred]);
    const manual=await state(lost);
    assert.ok((await promote(lost)).ok);
    assert.deepEqual(await state(lost),manual);
    console.log("PASS committed-response-loss recovery preserves manual reassignment, clearing, Waiting On and economics");
  } finally {
    if (originalPreferredEmail === undefined) delete process.env.DEFAULT_MERCHANT_ASSIGNEE_EMAIL;
    else process.env.DEFAULT_MERCHANT_ASSIGNEE_EMAIL = originalPreferredEmail;
    await setup.query("rollback");
    await setup.query("delete from payment_processing_economics_profiles where organization_id=any($1::uuid[])",[orgs]);
    await setup.query("delete from merchant_products where organization_id=any($1::uuid[])",[orgs]);
    await setup.query("delete from applications where organization_id=any($1::uuid[])",[orgs]);
    await setup.query("delete from organizations where id=any($1::uuid[])",[orgs]);
    await setup.query("delete from users where id=any($1::uuid[])",[people]);
    assert.deepEqual(await scopedCounts(),baseline);
    assert.equal((await setup.query("select id from users where email=$1",[email])).rowCount,0);
    setup.release(); await pool.end();
    console.log("PASS cleanup: all 8 scoped table counts returned to zero baseline; preferred identity removed");
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
