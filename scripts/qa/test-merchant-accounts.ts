/** Actual 938 persistence paths, synthetic canonical Development, outer rollback.
 * Independent commit/race/browser proof is B-owned; no migration execution. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { Pool, type QueryResultRow } from "@neondatabase/serverless";
import type { ApplicationPromotionDatabase } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  reconcileResidualMutation,
} from "@/modules/residuals/foundation";
import { runMerchantOperation } from "@/modules/merchants/operations-write";
import {
  validAccountMutation,
  type AccountMutation,
} from "@/modules/merchants/accounts";
config({ path: ".env.local", quiet: true });

export async function runMerchantAccountsFixture(
  client: ApplicationPromotionDatabase,
) {
  const org = randomUUID(),
    user = randomUUID(),
    owner = randomUUID(),
    outsider = randomUUID(),
    foreign = randomUUID();
  const actor = { organizationId: org, userId: user };
  let opened = false;
  const db: ApplicationPromotionDatabase = {
    async query<Row extends QueryResultRow>(sql: string, values?: unknown[]) {
      if (sql === "begin") {
        opened = true;
        return client.query<Row>("savepoint account_operation");
      }
      if (sql === "commit") {
        await client.query("set constraints all immediate");
        await client.query("set constraints all deferred");
        opened = false;
        return client.query<Row>("release savepoint account_operation");
      }
      if (sql === "rollback") {
        if (!opened) return { rows: [] as Row[], rowCount: 0 };
        await client.query("rollback to savepoint account_operation");
        opened = false;
        return client.query<Row>("release savepoint account_operation");
      }
      return client.query<Row>(sql, values);
    },
  };
  const success = async (input: AccountMutation) => {
    assert.ok(validAccountMutation(input));
    const result = await runResidualMutation(db, actor, input);
    assert.ok(result.ok, JSON.stringify(result));
    return result.value;
  };
  const create: AccountMutation = {
    operation: "createMerchantAccount",
    requestId: randomUUID(),
    merchant: { displayName: "938 synthetic Merchant", tier: null },
    provider: "938 Provider",
    kind: "processor",
    namespace: "mid",
    identifier: "000038",
    evidence: { source: "938 synthetic source" },
    reason: "Explicit account evidence",
  };
  await client.query("begin");
  try {
    await client.query("set local lock_timeout='4s'");
    await client.query("set local statement_timeout='25s'");
    await client.query(
      "insert into organizations(id,name,slug) values($1,'938 fixture',$1::uuid::text),($2,'938 foreign',$2::uuid::text)",
      [org, foreign],
    );
    for (const id of [user, owner, outsider])
      await client.query(
        "insert into users(id,name,email) values($1,'938 synthetic',$2)",
        [id, `938-${id}@example.test`],
      );
    await client.query(
      "insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,'admin','active'),($1,$3,'standard','active'),($1,$4,'standard','active')",
      [org, user, owner, outsider],
    );
    assert.equal(validAccountMutation({ ...create, identifier: " " }), false);
    const made = await success(create);
    const merchant = String(made.merchantId);
    const account = String((made.after as Record<string, unknown>).id);
    assert.deepEqual(await success(create), made);
    assert.deepEqual(
      await reconcileResidualMutation(db, actor, create.requestId),
      { ok: true, value: made },
    );
    assert.deepEqual(
      (
        await client.query(
          "select legal_name,status,waiting_on,owner_user_id,intake_risk_tier from merchants where id=$1",
          [merchant],
        )
      ).rows[0],
      {
        legal_name: null,
        status: null,
        waiting_on: null,
        owner_user_id: null,
        intake_risk_tier: null,
      },
    );
    assert.equal(
      (
        await client.query(
          "select count(*)::int n from applications where merchant_id=$1",
          [merchant],
        )
      ).rows[0].n,
      0,
    );
    assert.equal(
      (
        await client.query(
          "select count(*)::int n from payment_processing_economics_profiles where organization_id=$1",
          [org],
        )
      ).rows[0].n,
      0,
    );
    const counts = (
      await client.query(
        "select (select count(*) from merchants where organization_id=$1)::int merchants,(select count(*) from merchant_products where organization_id=$1)::int products",
        [org],
      )
    ).rows;
    assert.deepEqual(
      await runResidualMutation(db, actor, {
        ...create,
        requestId: randomUUID(),
      }),
      { ok: false, error: "conflict" },
    );
    assert.deepEqual(
      (
        await client.query(
          "select (select count(*) from merchants where organization_id=$1)::int merchants,(select count(*) from merchant_products where organization_id=$1)::int products",
          [org],
        )
      ).rows,
      counts,
      "Collision rolls back new Merchant and product",
    );
    const gateway = await success({
      ...create,
      requestId: randomUUID(),
      merchant: { id: merchant, expectedRevision: 1 },
      kind: "gateway",
      namespace: "gateway_id",
      identifier: " A-0038 ",
    });
    assert.equal(
      (gateway.after as Record<string, unknown>).identifier,
      " A-0038 ",
      "Exact identifier retained",
    );
    assert.equal(
      (
        await client.query(
          "select count(*)::int n from merchant_products where merchant_id=$1",
          [merchant],
        )
      ).rows[0].n,
      1,
    );
    await success({
      operation: "linkLegacyAccount",
      requestId: randomUUID(),
      merchantId: merchant,
      accountId: account,
      expectedRevision: 2,
      expectedVersion: 1,
      evidence: { source: "Verified link" },
      reason: "Explicit projection",
    });
    await client.query("update merchants set owner_user_id=$2 where id=$1", [
      merchant,
      owner,
    ]);
    const mid = {
      merchantId: merchant,
      field: "mid" as const,
      value: "000039",
      expectedRevision: 3,
    };
    assert.deepEqual(
      await runMerchantOperation(
        db,
        { organizationId: org, userId: owner },
        mid,
      ),
      { ok: false, error: "conflict" },
      "Old client rejected after cutover",
    );
    const currentMid = {
      ...mid,
      requestId: randomUUID(),
      accountId: account,
      expectedAccountVersion: 1,
    };
    assert.deepEqual(
      await runMerchantOperation(
        db,
        { organizationId: org, userId: outsider },
        currentMid,
      ),
      { ok: false, error: "denied" },
    );
    assert.deepEqual(
      await runMerchantOperation(
        db,
        { organizationId: org, userId: owner },
        currentMid,
      ),
      { ok: true, changed: true },
    );
    assert.deepEqual(
      await runMerchantOperation(
        db,
        { organizationId: org, userId: owner },
        currentMid,
      ),
      { ok: true, changed: true },
    );
    assert.deepEqual(
      (
        await client.query(
          "select identifier,version from merchant_accounts where id=$1",
          [account],
        )
      ).rows[0],
      { identifier: "000039", version: 2 },
    );
    assert.equal(
      (
        await client.query(
          "select count(*)::int n from merchant_operational_history where merchant_id=$1 and next_value='000039'",
          [merchant],
        )
      ).rows[0].n,
      1,
    );
    assert.deepEqual(
      await runResidualMutation(
        db,
        { organizationId: foreign, userId: user },
        { ...create, requestId: randomUUID() },
      ),
      { ok: false, error: "denied" },
    );
    assert.deepEqual(
      await runResidualMutation(
        db,
        { organizationId: org, userId: owner },
        { ...create, requestId: randomUUID() },
      ),
      { ok: false, error: "denied" },
    );
    const second = await success({
      ...create,
      requestId: randomUUID(),
      merchant: { displayName: "938 corrected business", tier: "high" },
      identifier: "000040",
    });
    const secondId = String(second.merchantId),
      product = String((second.after as Record<string, unknown>).product_id);
    const collisionMid = {
      ...currentMid,
      requestId: randomUUID(),
      expectedRevision: 4,
      expectedAccountVersion: 2,
      value: "000040",
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      assert.deepEqual(await runMerchantOperation(db, actor, collisionMid), {
        ok: false, error: "conflict",
      }, "A definitive identity collision is editable, not an ambiguous save");
    }
    assert.equal((await client.query(
      "select count(*)::int n from residual_mutation_receipts where request_id=$1",
      [collisionMid.requestId],
    )).rows[0].n, 0);
    const payee = randomUUID(),
      schedule = randomUUID();
    await client.query(
      "insert into earnings_payees(id,organization_id,kind,name) values($1,$2,'agent','938 synthetic')",
      [payee, org],
    );
    await client.query(
      "insert into residual_term_schedules(id,organization_id,payee_id,merchant_id,account_id,component) values($1,$2,$3,$4,$5,'primary')",
      [schedule, org, payee, merchant, account],
    );
    await client.query(
      "insert into residual_term_versions(organization_id,schedule_id,effective_month,generation,mode,basis,rate,actor_user_id,reason) values($1,$2,'2000-01-01',1,'percent','payline_top_line',0.5,$3,'938 synthetic')",
      [org, schedule, user],
    );
    const history = (
      await client.query(
        "select * from residual_term_versions where schedule_id=$1",
        [schedule],
      )
    ).rows;
    await success({
      operation: "correctAccount",
      requestId: randomUUID(),
      accountId: account,
      expectedVersion: 2,
      merchantId: secondId,
      productId: product,
      provider: "938 Provider",
      kind: "processor",
      namespace: "mid",
      identifier: "000039",
      reason: "Correct mistaken association",
      evidence: { source: "938 evidence" },
    });
    assert.equal(
      (
        await client.query(
          "select merchant_id from residual_term_schedules where id=$1",
          [schedule],
        )
      ).rows[0].merchant_id,
      merchant,
    );
    assert.deepEqual(
      (
        await client.query(
          "select * from residual_term_versions where schedule_id=$1",
          [schedule],
        )
      ).rows,
      history,
    );
    assert.deepEqual(
      (
        await client.query(
          "select mid,legacy_account_id from merchants where id=$1",
          [merchant],
        )
      ).rows[0],
      { mid: null, legacy_account_id: null },
    );
    const reference = await success({
      operation: "setAccountReference",
      requestId: randomUUID(),
      accountId: account,
      referenceId: null,
      expectedVersion: 0,
      namespace: "external_ref:938",
      identifier: " 038-A ",
      reason: "Evidence",
      evidence: { source: "Raw source" },
    });
    assert.equal(
      (reference.after as Record<string, unknown>).identifier,
      " 038-A ",
    );
    // An unlinked legacy destination must not keep its independent MID writer.
    const legacyTarget = randomUUID();
    await client.query(
      "insert into merchants(id,organization_id,legal_name,mid) values($1,$2,'938 legacy destination','4444')",
      [legacyTarget, org],
    );
    const parentsBefore = (await client.query(
      "select id,mid,legacy_account_id,account_authority_version,operational_revision from merchants where id=any($1::uuid[]) order by id",
      [[merchant, legacyTarget]],
    )).rows;
    const moveGateway: AccountMutation = {
      operation: "correctAccount", requestId: randomUUID(),
      accountId: String((gateway.after as Record<string, unknown>).id),
      expectedVersion: 1, merchantId: legacyTarget, productId: null,
      provider: "938 Provider", kind: "gateway", namespace: "gateway_id",
      identifier: " A-0038 ", reason: "Correct unlinked parent", evidence: { source: "938 evidence" },
    };
    const moved = await success(moveGateway);
    assert.deepEqual(moved.projectionsBefore, parentsBefore);
    assert.deepEqual(moved.projectionsAfter, parentsBefore.map((parent) => ({
      ...parent,
      account_authority_version: Number(parent.account_authority_version) + 1,
      operational_revision: Number(parent.operational_revision) + 1,
    })));
    assert.equal((await client.query("select count(*)::int n from merchant_products where merchant_id=$1", [legacyTarget])).rows[0].n, 1);
    assert.deepEqual(await runMerchantOperation(db, actor, {
      merchantId: legacyTarget, field: "mid", value: "7777", expectedRevision: 1,
    }), { ok: false, error: "conflict" });
    const sourceBefore = parentsBefore.find((parent) => parent.id === merchant)!;
    assert.deepEqual(await runMerchantOperation(db, actor, {
      merchantId: merchant, field: "status", value: "live", expectedRevision: Number(sourceBefore.operational_revision),
    }), { ok: false, error: "conflict" });
    const sameParent = await success({ ...moveGateway, requestId: randomUUID(), expectedVersion: 2 });
    assert.equal((sameParent.projectionsAfter as Record<string, unknown>[]).length, 1);
    assert.equal((sameParent.projectionsAfter as Record<string, unknown>[])[0].account_authority_version, 2);
    assert.equal((sameParent.projectionsAfter as Record<string, unknown>[])[0].operational_revision, 2);
    const opRevision=Number((await client.query("select operational_revision from merchants where id=$1",[secondId])).rows[0].operational_revision);
    assert.deepEqual(await runMerchantOperation(db,actor,{merchantId:secondId,field:"waitingOn",value:"payline",expectedRevision:opRevision}),{ok:false,error:"invalid"},"Unknown lifecycle cannot acquire a fabricated waiting state");
    assert.ok((await runMerchantOperation(db,actor,{merchantId:secondId,field:"status",value:"live",expectedRevision:opRevision})).ok);
    assert.deepEqual(await runMerchantOperation(db,actor,{merchantId:secondId,field:"waitingOn",value:null,expectedRevision:opRevision+1}),{ok:true,changed:true},"Explicit Complete differs from unknown, evidenced in existing history");
    assert.equal((await client.query("select count(*)::int n from merchant_operational_history where merchant_id=$1 and field='waitingOn' and next_value is null",[secondId])).rows[0].n,1);
    console.log(
      "PASS 938 actual create/link/correct/MID writers, exact IDs, rollback collisions, request replay, isolation and historical terms",
    );
  } finally {
    await client.query("rollback");
  }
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
      await runMerchantAccountsFixture(db);
      assert.equal(
        (
          await db.query(
            "select count(*)::int n from organizations where name in ('938 fixture','938 foreign')",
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
if (process.argv[1]?.endsWith("test-merchant-accounts.ts"))
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
