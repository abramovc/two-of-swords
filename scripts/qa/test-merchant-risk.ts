/** 962 scoped Reason exception using actual writers; synthetic Development, outer rollback.
 * Does not claim committed-response-loss or browser proof. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { Pool, type QueryResultRow } from "@neondatabase/serverless";
import type { ApplicationPromotionDatabase } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  reconcileResidualMutation,
} from "@/modules/residuals/foundation";
import {
  validAccountMutation,
  type AccountMutation,
} from "@/modules/merchants/accounts";
config({ path: ".env.local", quiet: true });

export async function runMerchantRiskFixture(client: ApplicationPromotionDatabase) {
  const org = randomUUID(), user = randomUUID(), merchant = randomUUID(), neighbor = randomUUID();
  const actor = { organizationId: org, userId: user };
  let opened = false;
  const db: ApplicationPromotionDatabase = {
    async query<Row extends QueryResultRow>(sql: string, values?: unknown[]) {
      if (sql === "begin") { opened = true; return client.query<Row>("savepoint risk_operation"); }
      if (sql === "commit") {
        await client.query("set constraints all immediate");
        await client.query("set constraints all deferred");
        opened = false;
        return client.query<Row>("release savepoint risk_operation");
      }
      if (sql === "rollback") {
        if (!opened) return { rows: [] as Row[], rowCount: 0 };
        await client.query("rollback to savepoint risk_operation"); opened = false;
        return client.query<Row>("release savepoint risk_operation");
      }
      return client.query<Row>(sql, values);
    },
  };
  const run = (input: AccountMutation) => runResidualMutation(db, actor, input);
  const success = async (input: AccountMutation) => {
    assert.ok(validAccountMutation(input));
    const result = await run(input); assert.ok(result.ok, JSON.stringify(result)); return result.value;
  };
  const state = async () => ({
    merchants: (await client.query("select id,intake_risk_tier,operational_revision from merchants where organization_id=$1 order by id", [org])).rows,
    receipts: (await client.query("select request_id,input,result from residual_mutation_receipts where organization_id=$1 order by request_id", [org])).rows,
  });
  try {
    await client.query("begin");
    await client.query("set local statement_timeout='20s'");
    await client.query("insert into organizations(id,name,slug) values($1,'962 risk fixture',$1::uuid::text)", [org]);
    await client.query("insert into users(id,name,email) values($1,'962 synthetic',$2)", [user, `962-${user}@example.test`]);
    await client.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,'admin','active')", [org,user]);
    await client.query("insert into merchants(id,organization_id,legal_name) values($1,$3,'962 risk'),($2,$3,'962 neighbor')", [merchant,neighbor,org]);
    const before = await state();
    const old: AccountMutation = { operation: "setIntakeRisk", requestId: randomUUID(), merchantId: merchant, expectedRevision: 0, tier: "low", reason: "Explicit older request" };
    const oldResult = await success(old);
    const set: AccountMutation = { operation: "setIntakeRisk", requestId: randomUUID(), merchantId: merchant, expectedRevision: 1, tier: "high" };
    const setResult = await success(set);
    const persisted = await state();
    assert.deepEqual(persisted.merchants.find(m => m.id === neighbor), before.merchants.find(m => m.id === neighbor));
    const receipt = persisted.receipts.find(r => r.request_id === set.requestId)!;
    assert.deepEqual(receipt.input, set);
    assert.equal(Object.hasOwn(receipt.input, "reason"), false, "No invented audit reason");
    assert.equal((setResult.before as Record<string,unknown>).intake_risk_tier, "low");
    assert.equal((setResult.after as Record<string,unknown>).intake_risk_tier, "high");
    assert.deepEqual(await success(old), oldResult, "Older reason-bearing replay retains exact input and result");
    assert.deepEqual(await success(set), setResult);
    assert.deepEqual(await reconcileResidualMutation(db, actor, old.requestId, old), {ok:true,value:oldResult});
    assert.deepEqual(await run({...old, reason:"Different reason"}), {ok:false,error:"conflict"});
    assert.deepEqual(await run({...old, reason:undefined}), {ok:false,error:"conflict"});
    assert.deepEqual(await run({...set, requestId:randomUUID(), expectedRevision:0}), {ok:false,error:"conflict"});
    assert.deepEqual(await state(), persisted, "Replay/conflict cannot change state or duplicate receipts");
    const clear = {...set, requestId:randomUUID(), expectedRevision:2, tier:null};
    await success(clear);
    assert.deepEqual((await state()).merchants.find(m=>m.id===merchant), {id:merchant,intake_risk_tier:null,operational_revision:3});
    for (const reason of ["", "   "]) {
      const legacy: AccountMutation = {operation:"clearLegacyMid",requestId:randomUUID(),merchantId:merchant,expectedRevision:3,reason};
      assert.equal(validAccountMutation(legacy),false);
      assert.deepEqual(await run(legacy),{ok:false,error:"invalid"});
      const create: AccountMutation = {operation:"createMerchantAccount",requestId:randomUUID(),merchant:{id:merchant,expectedRevision:3},provider:"962",kind:"processor",namespace:"mid",identifier:"000962",reason,evidence:{source:"synthetic"}};
      assert.equal(validAccountMutation(create),false);
      assert.deepEqual(await run(create),{ok:false,error:"invalid"});
    }
    const validCreate: AccountMutation = {operation:"createMerchantAccount",requestId:randomUUID(),merchant:{id:merchant,expectedRevision:3},provider:"962",kind:"processor",namespace:"mid",identifier:"000962",reason:"Actual fixture account",evidence:{source:"synthetic"}};
    const account = (await success(validCreate)).after as Record<string,unknown>;
    const invalids: AccountMutation[] = [
      {operation:"correctAccount",requestId:randomUUID(),accountId:String(account.id),expectedVersion:1,merchantId:merchant,productId:String(account.product_id),provider:"962",kind:"processor",namespace:"mid",identifier:"000963",reason:"",evidence:{source:"synthetic"}},
      {operation:"setAccountReference",requestId:randomUUID(),accountId:String(account.id),referenceId:null,expectedVersion:0,namespace:"ref",identifier:"x",reason:"",evidence:{source:"synthetic"}},
      {operation:"linkLegacyAccount",requestId:randomUUID(),accountId:String(account.id),expectedVersion:1,merchantId:merchant,expectedRevision:4,reason:"",evidence:{source:"synthetic"}},
    ];
    const beforeRejected = await state();
    for (const input of invalids) { assert.equal(validAccountMutation(input),false); assert.deepEqual(await run(input),{ok:false,error:"invalid"}); }
    assert.deepEqual(await state(), beforeRejected);
    for (const bad of [{tier:"unknown"},{expectedRevision:-1},{reason:123}]) {
      const input = {...set, ...bad} as AccountMutation;
      assert.equal(validAccountMutation(input),false); assert.deepEqual(await run(input),{ok:false,error:"invalid"});
    }
    console.log("PASS 962 actual reasonless set/clear, exact old/new request replay, before/after receipts, stale rejection and preserved other reason requirements");
  } finally { await client.query("rollback"); }
}
async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  pool.on("error", () => undefined);
  try {
    const db = await pool.connect();
    try {
      assert.deepEqual(
        (
          await db.query(
            "select current_database() name,current_setting('neon.project_id',true) project,current_setting('neon.branch_id',true) branch",
          )
        ).rows[0],
        {
          name: "neondb",
          project: process.env.QA_NEON_PROJECT_ID,
          branch: process.env.QA_NEON_BRANCH_ID,
        },
      );
      await runMerchantRiskFixture(db);
      assert.equal(
        (
          await db.query(
            "select count(*)::int n from organizations where name='962 risk fixture'",
          )
        ).rows[0].n,
        0,
      );
    } finally {
      db.release();
    }
  } finally {
    await pool.end();
  }
}
if (process.argv[1]?.endsWith("test-merchant-risk.ts"))
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
