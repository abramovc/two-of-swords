/** Actual migrations and writers on ephemeral PostgreSQL. Not shared Development,
 * independent-connection race, browser or Preview proof. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import type { OpportunityDb } from "@/modules/opportunities/queries";
import { writeOpportunityNote } from "@/modules/opportunities/notes";
import { writeApplicationNote } from "@/modules/applications/notes";
import { writeMerchantNote } from "@/modules/merchants/notes";
import { readNoteContext } from "@/modules/notes/context";
async function main() {
  assert.ok(process.env.OPPORTUNITY_QA_PGLITE_MODULE?.startsWith("/"));
  const { PGlite } = createRequire(import.meta.url)(process.env.OPPORTUNITY_QA_PGLITE_MODULE!);
  const pg = new PGlite(), dialect = new PgDialect();
  const execute = async (statement: SQL) => { const q = dialect.sqlToQuery(statement); return pg.query(q.sql, q.params); };
  const db = { execute } as OpportunityDb;
  try {
    const entries = JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8")).entries;
    for (const entry of entries) await pg.exec("BEGIN;" + readFileSync(`db/migrations/${entry.tag}.sql`, "utf8") + "COMMIT;");
    const org = randomUUID(), foreign = randomUUID(), owner = randomUUID(), recipient = randomUUID(), stranger = randomUUID(), admin = randomUUID();
    const merchant = randomUUID(), application = randomUUID(), opportunity = randomUUID();
    await pg.query("insert into organizations(id,name,slug) values($1::uuid,'893 Synthetic',$1::text),($2::uuid,'893 Foreign',$2::text)", [org, foreign]);
    for (const [id, role, tenant] of [[owner, 'standard', org], [recipient, 'standard', org], [stranger, 'standard', foreign], [admin, 'admin', org]]) {
      await pg.query("insert into users(id,email,name) values($1,$2,'Same Name')", [id, `${id}@example.test`]);
      await pg.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,$3,'active')", [tenant, id, role]);
    }
    await pg.query("insert into merchants(id,organization_id,legal_name,owner_user_id) values($1,$2,'893 Synthetic',$3)", [merchant, org, owner]);
    await pg.query("insert into applications(id,organization_id,merchant_id,created_by_user_id,owner_user_id,assignee_user_id) values($1,$2,$3,$4,$4,$5)", [application, org, merchant, owner, recipient]);
    await pg.query("insert into opportunities(id,organization_id,created_by_user_id,owner_user_id,assignee_user_id,start_operation_id) values($1,$2,$3,$3,$4,$5)", [opportunity, org, owner, recipient, randomUUID()]);
    const actor = { organizationId: org, userId: owner };
    for (const kind of ["opportunity", "application", "merchant"] as const) {
      const id = { opportunity, application, merchant }[kind], record = { kind, id };
      const writer = (input: { id: string; body: string; mentions?: { userId: string; start: number; end: number }[] }, adapter = db) => kind === "opportunity" ? writeOpportunityNote({ actor, opportunityId: id, input, db: adapter }) : kind === "application" ? writeApplicationNote({ actor, applicationId: id, input, db: adapter }) : writeMerchantNote({ actor, merchantId: id, input, db: adapter });
      const people = await readNoteContext(actor, record, db);
      assert.deepEqual(new Set(people?.people.map(p => p.id)), new Set([owner, recipient, admin]));
      assert.equal(await readNoteContext({ organizationId: foreign, userId: stranger }, record, db), null);
      const input = { id: randomUUID(), body: "@Same Name @Same Name", mentions: [{ userId: recipient, start: 0, end: 10 }, { userId: recipient, start: 11, end: 21 }] };
      // body length is 21? second token ends at 21 for two ten-character tokens.
      const saved = await writer(input); assert.equal(saved.ok, true, JSON.stringify(saved));
      assert.equal((await pg.query("select count(*)::int n from note_mention_recipients where note_id=$1", [input.id])).rows[0].n, 1);
      assert.deepEqual(await writer(input), saved);
      assert.equal((await writer({ ...input, mentions: [] })).ok, false);
      assert.equal((await writer({ ...input, mentions: input.mentions.map(m => ({ ...m, userId: admin })) })).ok, false);
      const rejected = await writer({ ...input, id: randomUUID(), mentions: input.mentions.map(m => ({ ...m, userId: stranger })) });
      assert.equal(!rejected.ok && rejected.error, "invalid");
      const lost = { ...input, id: randomUUID() }; let calls = 0;
      const lostDb = { execute: async (s: SQL) => { const result = await execute(s); if (++calls === 1) throw Error("Committed response lost"); return result; } } as OpportunityDb;
      assert.equal((await writer(lost, lostDb)).ok, true);
      const retry = { ...input, id: randomUUID() }; calls = 0;
      const failedDb = { execute: async (s: SQL) => { if (++calls === 1) { await pg.exec("BEGIN"); await execute(s); await pg.exec("ROLLBACK"); throw Error("Rolled back"); } return execute(s); } } as OpportunityDb;
      const unknown = await writer(retry, failedDb); assert.equal(!unknown.ok && unknown.error, "unconfirmed");
      assert.equal((await pg.query("select count(*)::int n from application_notes where id=$1", [retry.id])).rows[0].n, 0);
      assert.equal((await writer(retry)).ok, true);
      await pg.query("update applications set assignee_user_id=null where id=$1", [application]);
      await pg.query("update opportunities set assignee_user_id=null where id=$1", [opportunity]);
      await pg.query("update organization_memberships set status='disabled' where user_id=$1", [recipient]);
      assert.ok(!(await readNoteContext(actor, record, db))?.people.some(p => p.id === recipient));
      assert.equal(await readNoteContext({ ...actor, userId: recipient }, record, db), null);
      assert.equal((await writer({ ...input, id: randomUUID() })).ok, false);
      assert.equal((await writer(input)).ok, true, "Prior committed save reconciles after recipient revocation");
      await pg.query("update organization_memberships set status='active' where user_id=$1", [recipient]);
      await pg.query("update applications set assignee_user_id=$1 where id=$2", [recipient, application]);
      await pg.query("update opportunities set assignee_user_id=$1 where id=$2", [recipient, opportunity]);
      const legacy = await writer({ id: randomUUID(), body: "@Same Name is plain typed text" });
      assert.equal(legacy.ok, true); if (legacy.ok) assert.deepEqual(legacy.note.mentions, []);
      const ids = (await readNoteContext(actor, record, db))!.noteIds;
      assert.ok(ids.includes(input.id));
      console.log(`PASS ${kind}: actual atomic writes, one recipient, exact replay, altered payload denial, cross-tenant denial, committed response loss, rollback/retry, revoked access, legacy typed text`);
    }
    // Merchant native ownership does not confer inherited Application access.
    await pg.query("update applications set owner_user_id=$1,assignee_user_id=$1 where id=$2", [recipient, application]);
    const ownerIds = (await readNoteContext(actor, { kind: "merchant", id: merchant }, db))!.noteIds;
    const inheritedIds = (await pg.query("select id from application_notes where application_id=$1", [application])).rows.map((r: { id: string }) => r.id);
    assert.ok(inheritedIds.every((id: string) => !ownerIds.includes(id)));
    const recipientIds = (await readNoteContext({ ...actor, userId: recipient }, { kind: "merchant", id: merchant }, db))!.noteIds;
    assert.ok(inheritedIds.every((id: string) => recipientIds.includes(id)));
    await pg.query("update applications set archived_at=clock_timestamp() where id=$1", [application]);
    assert.equal(await readNoteContext({ ...actor, userId: recipient }, { kind: "merchant", id: merchant }, db), null);
    console.log("PASS inherited Application/merchant boundaries and revoked legacy grant; full migration chain applied only to ephemeral SQL");
  } finally { await pg.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
