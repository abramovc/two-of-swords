/** Author coherence against real schema/functions with outer rollback. Independent
 * committed/concurrent Blob/browser proof is required separately. No migrations. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type QueryResultRow } from "@neondatabase/serverless";
import { config } from "dotenv";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  runResidualMutation,
  type ResidualMutation,
} from "@/modules/residuals/foundation";
import { readPartner, readPartners } from "@/modules/partners/queries";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
config({ path: ".env.local", quiet: true });
export async function runPartnerFixture(client: Database) {
  let opened = false;
  const db: Database = {
    async query<Row extends QueryResultRow>(sql: string, values?: unknown[]) {
      if (sql === "begin") {
        opened = true;
        return client.query<Row>("savepoint partner_operation");
      }
      if (sql === "commit") {
        await client.query("set constraints all immediate");
        await client.query("set constraints all deferred");
        opened = false;
        return client.query<Row>("release savepoint partner_operation");
      }
      if (sql === "rollback") {
        if (!opened) return { rows: [] as Row[], rowCount: 0 };
        await client.query("rollback to savepoint partner_operation");
        opened = false;
        return client.query<Row>("release savepoint partner_operation");
      }
      return client.query<Row>(sql, values);
    },
  };
  const org = randomUUID(),
    admin = randomUUID(),
    self = randomUUID(),
    other = randomUUID(),
    foreign = randomUUID();
  const actor = { organizationId: org, userId: admin };
  const run = (input: ResidualMutation) =>
    runResidualMutation(db, actor, input);
  const success = async (input: ResidualMutation) => {
    const r = await run(input);
    assert.ok(r.ok, JSON.stringify(r));
    return r.value;
  };
  try {
    await client.query("begin");
    await client.query("set local statement_timeout='20s'");
    await client.query(
      "insert into organizations(id,name,slug) values($1,'939 fixture',$1::uuid::text),($2,'939 foreign',$2::uuid::text)",
      [org, foreign],
    );
    for (const id of [admin, self, other]) {
      await client.query(
        "insert into users(id,name,email,clerk_user_id) values($1,'939 synthetic',$2,$3)",
        [id, `${id}@example.test`, `939_${id}`],
      );
      await client.query(
        "insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,$3,'active')",
        [org, id, id === admin ? "admin" : "standard"],
      );
    }
    const create = {
      operation: "createPartner" as const,
      requestId: randomUUID(),
      name: "Synthetic Agent",
      email: `${randomUUID()}@example.test`,
      phone: "5550100939",
      businessName: null,
      kind: "agent" as const,
      rates: { low: "80", moderate: "50", high: "0" },
    };
    const made = await success(create),
      id = String(made.payeeId);
    assert.deepEqual(await success(create), made);
    assert.deepEqual(await run({ ...create, requestId: randomUUID() }), {
      ok: false,
      error: "conflict",
    });
    let detail = await readPartner(client, actor, id);
    assert.ok(detail);
    assert.equal(detail.terms.length, 1);
    assert.equal(detail.terms[0].status, "Current");
    assert.equal(Number(detail.terms[0].low), 80);
    assert.equal(detail.generation, 1);
    const merchant = randomUUID();
    await client.query("insert into merchants(id,organization_id,display_name,owner_user_id,record_origin,status,waiting_on) values($1,$2,'939 business scope',$3,'minimal',null,null)", [merchant, org, admin]);
    const account = await success({
      operation: "createMerchantAccount", requestId: randomUUID(),
      merchant: { id: merchant, expectedRevision: 0 }, provider: "Synthetic Gateway", kind: "gateway",
      namespace: "gateway account", identifier: "  GW  00939  ", reason: "Business-level account disclosure fixture", evidence: { source: "939 synthetic regression" },
    });
    const businessSchedule = (await client.query("insert into residual_term_schedules(organization_id,payee_id,merchant_id,component,agreement_schedule_id) values($1,$2,$3,'primary',$4) returning id", [org, id, merchant, detail.scheduleId])).rows[0].id;
    await client.query("insert into residual_term_versions(organization_id,schedule_id,effective_month,generation,mode,basis,actor_user_id,reason) values($1,$2,date_trunc('month',current_date)::date,1,'follow','none',$3,'Synthetic business scope')", [org, businessSchedule, admin]);
    const businessDetail = (await readPartner(client, actor, id))!;
    assert.equal(businessDetail.merchants.length, 1);
    assert.equal(businessDetail.merchants[0].accounts.length, 1, "Business scope includes its current Merchant accounts");
    assert.equal(businessDetail.merchants[0].accounts[0].id, (account.after as Record<string, unknown>).id);
    assert.equal(businessDetail.merchants[0].accounts[0].identifier, "  GW  00939  ");
    assert.equal(
      await readPartner(client, { organizationId: org, userId: self }, id),
      null,
    );
    await success({
      operation: "linkPartnerUser",
      requestId: randomUUID(),
      payeeId: id,
      expectedStamp: detail.partner.stamp,
      userId: self,
      reason: "Verified fixture",
    });
    assert.ok(
      await readPartner(client, { organizationId: org, userId: self }, id),
    );
    assert.equal(
      await readPartner(client, { organizationId: org, userId: other }, id),
      null,
    );
    detail = (await readPartner(client, actor, id))!;
    const edited = await success({
      operation: "editPartner",
      requestId: randomUUID(),
      payeeId: id,
      expectedStamp: detail.partner.stamp,
      name: "Corrected contact",
      email: `${randomUUID()}@example.test`,
      phone: null,
      businessName: null,
    });
    assert.equal(
      (edited.after as Record<string, unknown>).user_id,
      self,
      "Contact change cannot relink identity",
    );
    const referral = String(
      (
        await success({
          ...create,
          requestId: randomUUID(),
          email: `${randomUUID()}@example.test`,
          kind: "referral",
          rates: null,
        })
      ).payeeId,
    );
    const explicitReferral = String(
      (
        await success({
          ...create,
          requestId: randomUUID(),
          email: `${randomUUID()}@example.test`,
          kind: "referral",
          rates: null,
          referralRate: "0",
        })
      ).payeeId,
    );
    const explicitDetail = (await readPartner(
      client,
      actor,
      explicitReferral,
    ))!;
    assert.equal(explicitDetail.terms[0].status, "Current");
    assert.equal(
      Number(explicitDetail.terms[0].rate),
      0,
      "Explicit zero is a recorded rate, distinct from blank Not set",
    );
    const rd = (await readPartner(client, actor, referral))!;
    assert.equal(rd.terms.length, 0);
    assert.equal(rd.generation, 0);
    const future = String(
      (
        await client.query(
          "select (date_trunc('month',current_date)+interval '1 month')::date::text as month",
        )
      ).rows[0].month,
    );
    const term = await success({
      operation: "savePartnerTerms",
      requestId: randomUUID(),
      payeeId: referral,
      expectedGeneration: 0,
      effectiveMonth: future,
      replacesTermVersionId: null,
      rates: null,
      rate: "7.123456789",
      reason: "Explicit referral agreement",
    });
    const r2 = (await readPartner(client, actor, referral))!;
    assert.equal(r2.terms[0].status, "Scheduled");
    await success({
      operation: "cancelTerm",
      requestId: randomUUID(),
      scheduleId: r2.scheduleId!,
      termVersionId: r2.terms[0].id,
      expectedGeneration: r2.generation,
      reason: "Future cancellation",
    });
    const r3 = (await readPartner(client, actor, referral))!;
    assert.equal(r3.terms[0].status, "Cancelled");
    assert.equal(
      r3.terms.find((t) => t.status === "Current"),
      undefined,
    );
    assert.deepEqual(
      await run({
        operation: "prepareAgreement",
        requestId: randomUUID(),
        payeeId: id,
        evidence: {
          type: "Agreement",
          signedOn: "2026-11-10",
          termIds: [String((term.after as Record<string, unknown>).id)],
        },
        checksum: "a".repeat(64),
        sizeBytes: "50",
        filename: "synthetic.pdf",
      }),
      { ok: false, error: "invalid" },
      "Every covered term must belong to selected payee",
    );
    const pending = await success({
      operation: "prepareAgreement", requestId: randomUUID(), payeeId: id,
      evidence: { type: "Agreement", signedOn: "2026-11-10", termIds: [detail.terms[0].id] },
      checksum: "b".repeat(64), sizeBytes: "50", filename: "recovery.pdf",
    });
    await client.query("update organization_memberships set role='admin' where organization_id=$1 and user_id=$2", [org, other]);
    const recoveryActor = { organizationId: org, userId: other };
    assert.deepEqual(await runResidualMutation(db, recoveryActor, {
      operation: "commitAgreement", requestId: randomUUID(), artifactId: String(pending.artifactId),
    }), { ok: false, error: "denied" }, "Another Admin cannot commit the uploader's attempt");
    assert.ok((await runResidualMutation(db, recoveryActor, {
      operation: "abandonAgreement", requestId: randomUUID(), artifactId: String(pending.artifactId),
    })).ok, "An active Admin can recover an orphaned pending attempt");
    assert.equal((await client.query("select status from residual_artifacts where id=$1", [pending.artifactId])).rows[0].status, "abandoned");
    assert.equal(
      (await readPartners(client, { organizationId: foreign, userId: admin }))
        .length,
      0,
    );
    assert.deepEqual(
      await runResidualMutation(
        db,
        { organizationId: org, userId: self },
        {
          ...create,
          requestId: randomUUID(),
          email: `${randomUUID()}@example.test`,
        },
      ),
      { ok: false, error: "denied" },
    );
    console.log(
      "PASS Partner create/replay, default/Not-set rates, verified-self, contact identity preservation, cancellation, covered-term ownership and org isolation.",
    );
  } finally {
    await client.query("rollback");
    assert.equal(
      (
        await client.query(
          "select count(*)::int n from organizations where id=any($1::uuid[])",
          [[org, foreign]],
        )
      ).rows[0].n,
      0,
    );
  }
}
async function main() {
  const target = await verifyFullStandardSetupIntegrationTarget();
  const pool = new Pool({ connectionString: target.databaseUrl, max: 1 });
  const c = await pool.connect();
  try {
    assert.equal(
      (await c.query("select current_setting('neon.branch_id',true) branch"))
        .rows[0].branch,
      target.target.branchId,
    );
    await runPartnerFixture(c);
  } finally {
    c.release();
    await pool.end();
  }
}
if (/test-partner-agreements\.[cm]?[jt]s$/.test(process.argv[1] ?? ""))
  main().catch((error) => {
    console.error({
      message: error.message,
      code: error.code,
      where: error.where,
    });
    process.exitCode = 1;
  });
