import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { Pool } from "@neondatabase/serverless";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { writeMerchantNote, readMerchantNotes } from "@/modules/merchants/notes";
import { writeApplicationNote } from "@/modules/applications/notes";
import { getMerchantDetailForAppContext } from "@/modules/merchants/queries";
import type { OpportunityDb } from "@/modules/opportunities/queries";
import type { AppContext } from "@/lib/visibility";

config({ path: ".env.local", quiet: true });
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const dialect = new PgDialect();
const org = randomUUID(), otherOrg = randomUUID(), merchant = randomUUID(), otherMerchant = randomUUID(), application = randomUUID();
const people = Object.fromEntries(["admin", "owner", "assignee", "legacy", "outsider", "disabled", "cross"].map(key => [key, randomUUID()]));
const actor = (person = "owner", organizationId = org) => ({ organizationId, userId: people[person] });
const context = (person: string, organizationId = org) => ({
  user: { id: people[person], email: "synthetic@example.test", name: "857 QA" },
  organization: { id: organizationId, name: "857 QA" },
  membership: { id: randomUUID(), role: person === "admin" || person === "cross" ? "admin" : "standard", status: "active", canRevealSensitiveData: false },
}) as AppContext;
const input = (body = "857 synthetic note") => ({ id: randomUUID(), body });
const write = (person: string, request = input(), id = merchant, organizationId = org, db?: OpportunityDb) => writeMerchantNote({ actor: actor(person, organizationId), merchantId: id, input: request, db });

async function main() {
  const client = await pool.connect();
  let fixtureCreated = false;
  const query = async (sql: SQL) => { const q = dialect.sqlToQuery(sql); return client.query(q.sql, q.params); };
  const adapter = { execute: query } as unknown as OpportunityDb;
  try {
    const identity = (await client.query("select current_database() database,current_setting('neon.project_id',true) project,current_setting('neon.branch_id',true) branch")).rows[0];
    assert.deepEqual(identity, { database: "neondb", project: process.env.QA_NEON_PROJECT_ID, branch: process.env.QA_NEON_BRANCH_ID });
    const before = (await client.query("select count(*)::int count from application_notes")).rows[0].count;
    await client.query("insert into organizations(id,name,slug) values($1,'857 Synthetic',$2),($3,'857 Other',$4)", [org, `857-${org}`, otherOrg, `857-${otherOrg}`]);
    fixtureCreated = true;
    for (const [name, id] of Object.entries(people)) {
      await client.query("insert into users(id,email,name) values($1,$2,$3)", [id, `857-${id}@example.test`, `857 ${name}`]);
      await client.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,$3,$4)", [name === "cross" ? otherOrg : org, id, ["admin", "cross"].includes(name) ? "admin" : "standard", name === "disabled" ? "disabled" : "active"]);
    }
    await client.query("insert into merchants(id,organization_id,legal_name,owner_user_id,assignee_user_id) values($1,$2,$3,$4,$5),($6,$2,$7,$4,$5)", [merchant, org, `857 Merchant ${merchant}`, people.owner, people.assignee, otherMerchant, `857 Other ${otherMerchant}`]);
    await client.query("insert into applications(id,organization_id,merchant_id,created_by_user_id,owner_user_id,assignee_user_id) values($1,$2,$3,$4,$4,$4)", [application, org, merchant, people.legacy]);
    const inherited = input("857 inherited Application note");
    assert.equal((await writeApplicationNote({ actor: actor("legacy"), applicationId: application, input: inherited })).ok, true);
    const inheritedBefore = (await client.query("select * from application_notes where id=$1", [inherited.id])).rows;
    const opsBefore = (await client.query("select operational_revision,status,waiting_on,mid from merchants where id=$1", [merchant])).rows;
    for (const person of ["admin", "owner", "assignee"]) assert.equal((await write(person)).ok, true, person);
    for (const person of ["legacy", "outsider", "disabled", "cross"]) assert.equal((await write(person)).ok, false, person);
    assert.equal((await write("cross", input(), merchant, otherOrg)).ok, false);
    assert.equal((await readMerchantNotes(actor("legacy"), merchant)).length, 3, "Existing Merchant read access is preserved");
    for (const person of ["outsider", "disabled", "cross"]) assert.deepEqual(await readMerchantNotes(actor(person), merchant), []);
    const ownerView = await getMerchantDetailForAppContext({ merchantId: merchant, appContext: context("owner") });
    assert.ok(ownerView); assert.equal(ownerView.notes.length, 3); assert.equal(ownerView.applications.length, 0);
    const legacyView = await getMerchantDetailForAppContext({ merchantId: merchant, appContext: context("legacy") });
    assert.equal(legacyView?.notes.length, 4); assert.equal(legacyView?.notes.find(n => n.id === inherited.id)?.applicationId, application);
    const request = input("857 durable retry");
    const saved = await write("owner", request); assert.equal(saved.ok, true);
    const afterSave = (await client.query("select updated_at from merchants where id=$1", [merchant])).rows;
    assert.deepEqual(await write("owner", request), saved);
    assert.deepEqual((await client.query("select updated_at from merchants where id=$1", [merchant])).rows, afterSave);
    for (const [person, req, record] of [["owner", { ...request, body: "different" }, merchant], ["assignee", request, merchant], ["owner", request, otherMerchant]] as const) assert.equal((await write(person, req, record)).ok, false);
    const lost = input("857 committed response loss"); let calls = 0;
    const lostResponse = { execute: async (q: SQL) => { const result = await query(q); if (++calls === 1) throw new Error("Synthetic lost acknowledgement"); return result; } } as unknown as OpportunityDb;
    assert.equal((await write("owner", lost, merchant, org, lostResponse)).ok, true);
    assert.equal((await client.query("select count(*)::int n from application_notes where id=$1", [lost.id])).rows[0].n, 1);
    const precommit = input("857 precommit failure"); calls = 0;
    const failedWrite = { execute: async (q: SQL) => {
      if (++calls === 1) { await client.query("begin"); await query(q); await client.query("rollback"); throw new Error("Synthetic rollback"); }
      return query(q);
    } } as unknown as OpportunityDb;
    const uncertain = await write("owner", precommit, merchant, org, failedWrite);
    assert.equal(!uncertain.ok && uncertain.error, "unconfirmed");
    assert.equal((await client.query("select count(*)::int n from application_notes where id=$1", [precommit.id])).rows[0].n, 0);
    assert.equal((await write("owner", precommit, merchant, org, adapter)).ok, true);
    assert.equal((await write("owner", input(" "))).ok, false);
    assert.equal((await write("owner", input("x".repeat(2001)))).ok, false);
    assert.deepEqual((await client.query("select * from application_notes where id=$1", [inherited.id])).rows, inheritedBefore);
    assert.deepEqual((await client.query("select operational_revision,status,waiting_on,mid from merchants where id=$1", [merchant])).rows, opsBefore);
    assert.equal((await client.query("select count(*)::int n from merchant_operational_history where merchant_id=$1", [merchant])).rows[0].n, 0);
    await client.query("update merchants set status='closed',status_reason='Other' where id=$1", [merchant]);
    assert.equal((await write("assignee")).ok, true, "Terminal lifecycle retains Notes access");
    const nativeBefore = await readMerchantNotes(actor(), merchant);
    await client.query("delete from applications where id=$1", [application]);
    assert.deepEqual(await readMerchantNotes(actor(), merchant), nativeBefore, "Native Notes survive linked Application deletion");
    assert.deepEqual(await readMerchantNotes(actor("legacy"), merchant), [], "Lost inherited access is rechecked");
    for (const statement of [
      "insert into application_notes(organization_id,merchant_id,body) values($1,$2,'bad tenant')",
      "insert into application_notes(organization_id,merchant_id,opportunity_id,body) values($1,$2,$3,'multiple owners')",
      "insert into application_notes(organization_id,body) values($1,'no owner')",
    ]) {
      await client.query("begin");
      await assert.rejects(client.query(statement, statement.includes('$3') ? [org, merchant, randomUUID()] : statement.includes('$2') ? [otherOrg, merchant] : [org]));
      await client.query("rollback");
    }
    console.log("PASS Merchant actual writer/read model: authorization, inheritance, UUID replay/conflicts, lost-response reconciliation, rollback/retry, unchanged history/operations, durable independent ownership, source constraints.");
    await client.query("delete from application_notes where organization_id=any($1::uuid[])", [[org, otherOrg]]);
    await client.query("delete from organizations where id=any($1::uuid[])", [[org, otherOrg]]);
    await client.query("delete from users where id=any($1::uuid[])", [Object.values(people)]);
    fixtureCreated = false;
    assert.equal((await client.query("select count(*)::int count from application_notes")).rows[0].count, before);
    assert.equal((await client.query("select count(*)::int n from organizations where id=any($1::uuid[])", [[org, otherOrg]])).rows[0].n, 0);
    console.log("PASS scoped synthetic cleanup; Notes count returned to baseline");
  } finally {
    // Only the exact synthetic run IDs, after verified Development identity.
    // Also recover residue if an assertion interrupts the test mid-transaction.
    if (fixtureCreated) {
      await client.query("rollback");
      await client.query("delete from application_notes where organization_id=any($1::uuid[])", [[org, otherOrg]]);
      await client.query("delete from organizations where id=any($1::uuid[])", [[org, otherOrg]]);
      await client.query("delete from users where id=any($1::uuid[])", [Object.values(people)]);
    }
    client.release(); await pool.end();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
