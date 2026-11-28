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
import { readNotifications, readUnreadNotification, archiveNotifications, openNotification } from "@/modules/notifications/queries";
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
    const viewer = { organizationId: org, userId: recipient };
    const ids: string[] = [];
    for (const kind of ["opportunity", "application", "merchant"] as const) {
      const input = { id: randomUUID(), body: "@Same Name please review", mentions: [{ userId: recipient, start: 0, end: 10 }] };
      const save = () => kind === 'opportunity' ? writeOpportunityNote({ actor, opportunityId: opportunity, input, db }) : kind === 'application' ? writeApplicationNote({ actor, applicationId: application, input, db }) : writeMerchantNote({ actor, merchantId: merchant, input, db });
      assert.equal((await save()).ok,true); ids.push(input.id);
      let list = await readNotifications(viewer,db); const item = list.find(n=>n.noteId===input.id)!;
      assert.ok(item.available && !item.read && !item.archived && item.excerpt===input.body);
      assert.equal(await readUnreadNotification(viewer,db),true);
      assert.deepEqual(await readNotifications(actor,db),[]);
      assert.deepEqual(await readNotifications({...viewer,organizationId:foreign},db),[]);
      assert.equal(await openNotification({...viewer,userId:admin},input.id,db),null);
      assert.equal(await archiveNotifications({...viewer,userId:admin},input.id,true,db),false);
      assert.equal(await archiveNotifications(viewer,input.id,true,db),true);
      assert.ok((await readNotifications(viewer,db)).find(n=>n.noteId===input.id)!.archived);
      const href=await openNotification(viewer,input.id,db);
      assert.equal(href,`/${kind==='opportunity'?'opportunities':kind==='application'?'applications':'merchants'}/${{opportunity,application,merchant}[kind]}?note=${input.id}`);
      await archiveNotifications(viewer,input.id,false,db);
      assert.equal((await save()).ok,true);
      list=await readNotifications(viewer,db);
      assert.ok(list.find(n=>n.noteId===input.id)!.read && !list.find(n=>n.noteId===input.id)!.archived);
      assert.equal((await pg.query('select count(*)::int n from note_mention_recipients where note_id=$1',[input.id])).rows[0].n,1);
    }
    const self={id:randomUUID(),body:'@Same Name self',mentions:[{userId:owner,start:0,end:10}]};
    assert.equal((await writeMerchantNote({actor,merchantId:merchant,input:self,db})).ok,true);
    assert.deepEqual(await readNotifications(actor,db),[]);
    assert.equal(await openNotification(actor,self.id,db),null);
    assert.equal(await readUnreadNotification(viewer,db),false);
    await archiveNotifications(viewer,null,true,db);
    assert.ok((await readNotifications(viewer,db)).every(n=>n.archived&&n.read));
    const before=await pg.query('select * from note_mention_recipients order by note_id,user_id');
    await pg.query('update applications set assignee_user_id=null where id=$1',[application]);
    await pg.query('update opportunities set assignee_user_id=null where id=$1',[opportunity]);
    await pg.query("update organization_memberships set status='disabled' where user_id=$1",[recipient]);
    assert.deepEqual(await readNotifications(viewer,db),[]);
    assert.equal(await readUnreadNotification(viewer,db),false);
    assert.equal(await archiveNotifications(viewer,null,true,db),false);
    assert.equal(await openNotification(viewer,ids[0],db),null);
    assert.deepEqual((await pg.query('select * from note_mention_recipients order by note_id,user_id')).rows,before.rows);
    await pg.query("update organization_memberships set status='active' where user_id=$1",[recipient]);
    await pg.query('update applications set assignee_user_id=$1 where id=$2',[recipient,application]);
    await pg.query('update applications set archived_at=clock_timestamp() where id=$1',[application]);
    await pg.query('update opportunities set assignee_user_id=null where id=$1',[opportunity]);
    const unavailable=await readNotifications(viewer,db);
    assert.equal(unavailable.length,3);
    for(const n of unavailable) { assert.equal(n.available,false); assert.equal(n.excerpt,null); assert.equal(n.author,null); assert.equal(n.recordName,null); assert.equal(n.at,null); assert.deepEqual(n.mentions,[]); assert.equal(await openNotification(viewer,n.noteId,db),null); }
    assert.equal(await readUnreadNotification(viewer,db),false);
    // Personal archive restoration never grants source access or resets read.
    assert.equal(await archiveNotifications(viewer,ids[0],false,db),true);
    assert.ok((await readNotifications(viewer,db)).find(n=>n.noteId===ids[0])!.read);
    console.log('PASS three actual Note writers, one notification per recipient, self exclusion, unauthorized user/org isolation, independent durable read/archive, exact targets, retry identity, membership and native-source revocation, safe unavailable state');
  } finally { await pg.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
