/** Development-only real-writer regression. Independent pinned sessions and observed
 * PostgreSQL blocking prove ordering; cleanup is scoped to this run. Requires
 * NOTE_NOTIFICATIONS_INTEGRATION_ALLOW=1 and canonical SQL identity on every client. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { config } from 'dotenv';
import { Pool, type PoolClient } from '@neondatabase/serverless';
import type { SQL } from 'drizzle-orm';
import type { OpportunityDb } from '@/modules/opportunities/queries';
import type { OpportunityNoteRequest, OpportunityNoteResult } from '@/modules/opportunities/note-view';
import { PgDialect } from 'drizzle-orm/pg-core';
import { writeOpportunityNote } from '@/modules/opportunities/notes';
import { writeApplicationNote } from '@/modules/applications/notes';
import { writeMerchantNote } from '@/modules/merchants/notes';
import { readNotifications, readUnreadNotification, archiveNotifications, openNotification } from '@/modules/notifications/queries';
config({ path: '.env.local', quiet: true });
assert.equal(process.env.NOTE_NOTIFICATIONS_INTEGRATION_ALLOW, '1', 'Explicit Development notification QA opt-in required');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
const dialect = new PgDialect();
const ids = Object.fromEntries(['org', 'foreign', 'owner', 'recipient', 'other', 'cross', 'merchant', 'application', 'opportunity'].map(k => [k, randomUUID()]));
const actor = { organizationId: ids.org, userId: ids.owner }, viewer = { organizationId: ids.org, userId: ids.recipient };
const notes: Record<string, OpportunityNoteRequest> = {};
function adapter(c: PoolClient) { return { execute: async (s: SQL) => { const q = dialect.sqlToQuery(s); return c.query(q.sql, q.params); } } as unknown as OpportunityDb; }
const writers: Record<string, (input: OpportunityNoteRequest, db?: OpportunityDb) => Promise<OpportunityNoteResult>> = { opportunity: (i: OpportunityNoteRequest, db?: OpportunityDb) => writeOpportunityNote({ actor, opportunityId: ids.opportunity, input: i, db }), application: (i: OpportunityNoteRequest, db?: OpportunityDb) => writeApplicationNote({ actor, applicationId: ids.application, input: i, db }), merchant: (i: OpportunityNoteRequest, db?: OpportunityDb) => writeMerchantNote({ actor, merchantId: ids.merchant, input: i, db }) };
async function main() {
    const c = await pool.connect(), a = await pool.connect(), b = await pool.connect();
    let created = false;
    let baseline: number | undefined;
    try {
        for (const x of [c, a, b])
            assert.deepEqual((await x.query("select current_database() database,current_setting('neon.project_id',true) project,current_setting('neon.branch_id',true) branch")).rows[0], { database: 'neondb', project: process.env.QA_NEON_PROJECT_ID, branch: process.env.QA_NEON_BRANCH_ID });
        baseline = (await c.query('select count(*)::int n from note_mention_recipients')).rows[0].n;
        await c.query("insert into organizations(id,name,slug) values($1::uuid,'895 B QA',$1::text),($2::uuid,'895 B Foreign',$2::text)", [ids.org, ids.foreign]);
        created = true;
        for (const p of ['owner', 'recipient', 'other', 'cross']) {
            await c.query("insert into users(id,name,email) values($1,'895 Synthetic',$2)", [ids[p], `895-b-${ids[p]}@example.test`]);
            await c.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,'standard','active')", [p === 'cross' ? ids.foreign : ids.org, ids[p]]);
        }
        await c.query("insert into merchants(id,organization_id,legal_name,owner_user_id) values($1,$2,'895 B Merchant',$3)", [ids.merchant, ids.org, ids.owner]);
        await c.query('insert into applications(id,organization_id,merchant_id,created_by_user_id,owner_user_id,assignee_user_id) values($1,$2,$3,$4,$4,$5)', [ids.application, ids.org, ids.merchant, ids.owner, ids.recipient]);
        await c.query('insert into opportunities(id,organization_id,created_by_user_id,owner_user_id,assignee_user_id,start_operation_id) values($1,$2,$3,$3,$4,$5)', [ids.opportunity, ids.org, ids.owner, ids.recipient, randomUUID()]);
        const state = async (id: string) => (await c.query('select read_at,archived_at from note_mention_recipients where note_id=$1 and user_id=$2', [id, ids.recipient])).rows[0];
        let bpid = 0;
        const beginB = async () => { await b.query('begin'); bpid = (await b.query('select pg_backend_pid() pid')).rows[0].pid; };
        const blocked = async () => { for (let n = 0; n < 100; n++) {
            const r = await c.query('select pg_blocking_pids($1) ids', [bpid]);
            if (r.rows[0].ids.length)
                return;
        } throw Error('Expected independent-session barrier absent'); };
        for (const kind of ['opportunity', 'application', 'merchant']) {
            const i = { id: randomUUID(), body: '@895 Synthetic please review', mentions: [{ userId: ids.recipient, start: 0, end: 14 }] };
            notes[kind] = i;
            assert.equal((await writers[kind](i, undefined)).ok, true);
            assert.deepEqual(await state(i.id), { read_at: null, archived_at: null });
            assert.equal((await readNotifications(viewer)).find(n => n.noteId === i.id)?.available, true);
            assert.equal(await readUnreadNotification(viewer), true);
            assert.deepEqual(await readNotifications(actor), []);
            assert.deepEqual(await readNotifications({ ...viewer, organizationId: ids.foreign }), []);
            assert.equal(await openNotification({ ...viewer, userId: ids.other }, i.id), null);
            assert.equal(await archiveNotifications({ ...viewer, userId: ids.other }, i.id, true), false);
            // Concurrent read/archive: A wins row lock, B blocks, both persist independent columns.
            await a.query('begin');
            assert.equal(await archiveNotifications(viewer, i.id, true, adapter(a)), true);
            await beginB();
            const opening = openNotification(viewer, i.id, adapter(b));
            await blocked();
            await a.query('commit');
            assert.equal(await opening, `/${kind === 'opportunity' ? 'opportunities' : kind === 'application' ? 'applications' : 'merchants'}/${ids[kind]}?note=${i.id}`);
            await b.query('commit');
            assert.ok((await state(i.id)).read_at);
            assert.ok((await state(i.id)).archived_at);
            const saved = await state(i.id);
            await archiveNotifications(viewer, i.id, false);
            assert.deepEqual(await state(i.id), { ...saved, archived_at: null });
            await openNotification(viewer, i.id);
            assert.deepEqual(await state(i.id), { ...saved, archived_at: null });
            assert.equal((await writers[kind](i, undefined)).ok, true);
            assert.equal((await c.query('select count(*)::int n from note_mention_recipients where note_id=$1', [i.id])).rows[0].n, 1);
            // Real mutation commits; wrapper loses acknowledgement. Reconcile and replay.
            const lose = { execute: async (s: SQL) => { await adapter(a).execute(s); throw Error('Committed response intentionally lost'); } } as unknown as OpportunityDb;
            await assert.rejects(() => archiveNotifications(viewer, i.id, true, lose));
            assert.ok((await state(i.id)).archived_at);
            const lost = await state(i.id);
            assert.equal(await archiveNotifications(viewer, i.id, true), true);
            assert.deepEqual(await state(i.id), lost);
            await archiveNotifications(viewer, i.id, false);
            // Rollback before acknowledgement: original state preserved and retry succeeds.
            const prior = await state(i.id);
            const rollback = { execute: async (s: SQL) => { await a.query('begin'); await adapter(a).execute(s); await a.query('rollback'); throw Error('Rolled back'); } } as unknown as OpportunityDb;
            await assert.rejects(() => archiveNotifications(viewer, i.id, true, rollback));
            assert.deepEqual(await state(i.id), prior);
            assert.equal(await archiveNotifications(viewer, i.id, true), true);
            console.log('PASS', kind, 'actual writer/query paths, independent row-lock read/archive commute, restore/read/replay, committed-lost-response reconciliation, rollback/retry, user/org isolation');
        }
        // A transaction takes a recipient lock and revokes membership; B sees old access then waits.
        const id = notes.opportunity.id;
        await c.query('update applications set assignee_user_id=$1 where id=$2', [ids.other, ids.application]);
        await a.query('begin');
        await a.query('select 1 from note_mention_recipients where note_id=$1 for update', [id]);
        await a.query("update organization_memberships set status='disabled' where organization_id=$1 and user_id=$2", [ids.org, ids.recipient]);
        await beginB();
        const staleOpen = openNotification(viewer, id, adapter(b));
        await blocked();
        await a.query('commit');
        const staleHref = await staleOpen;
        await b.query('commit');
        assert.equal(staleHref, null, 'A winning membership revocation must deny the waiting open');
        assert.equal(await openNotification(viewer, id), null);
        assert.deepEqual(await readNotifications(viewer), []);
        assert.equal(await readUnreadNotification(viewer), false);
        await c.query("update organization_memberships set status='active' where organization_id=$1 and user_id=$2", [ids.org, ids.recipient]);
        await c.query('update applications set assignee_user_id=$1 where id=$2', [ids.recipient, ids.application]);
        await c.query('update applications set assignee_user_id=$1 where id=$2', [ids.other, ids.application]);
        await a.query('begin');
        await a.query('select 1 from note_mention_recipients where note_id=$1 for update', [id]);
        await a.query("update organization_memberships set status='disabled' where organization_id=$1 and user_id=$2", [ids.org, ids.recipient]);
        await beginB();
        const staleArchive = archiveNotifications(viewer, id, false, adapter(b));
        await blocked();
        await a.query('commit');
        const archiveResult = await staleArchive;
        await b.query('commit');
        assert.equal(archiveResult, false, 'A winning membership revocation must deny the waiting restore');
        assert.ok((await state(id)).archived_at, 'Denied restore must preserve archived state');
        assert.equal(await archiveNotifications(viewer, id, true), false);
        await c.query("update organization_memberships set status='active' where organization_id=$1 and user_id=$2", [ids.org, ids.recipient]);
        await c.query('update applications set assignee_user_id=$1 where id=$2', [ids.recipient, ids.application]);
        for (const kind of ['opportunity', 'application', 'merchant']) {
            const id = notes[kind].id;
            const table = kind === 'opportunity' ? 'opportunities' : 'applications';
            const sourceId = kind === 'opportunity' ? ids.opportunity : ids.application;
            await a.query('begin');
            await a.query('select 1 from note_mention_recipients where note_id=$1 for update', [id]);
            await a.query(`update ${table} set assignee_user_id=$1 where id=$2`, [ids.other, sourceId]);
            await beginB();
            const opening = openNotification(viewer, id, adapter(b));
            await blocked();
            await a.query('commit');
            const href = await opening;
            await b.query('commit');
            assert.equal(href, null, kind + ' winning source revocation must deny waiting open');
            assert.equal(await openNotification(viewer, id), null);
            const row = (await readNotifications(viewer)).find(n => n.noteId === id)!;
            assert.equal(row.available, false);
            for (const key of ['author', 'excerpt', 'recordName', 'at'] as const)
                assert.equal(row[key], null);
            assert.deepEqual(row.mentions, []);
            await c.query(`update ${table} set assignee_user_id=$1 where id=$2`, [ids.recipient, sourceId]);
        }
        // Archive-all and restore obey explicit assignments; archived unread stays unread.
        const unread = { id: randomUUID(), body: '@895 Synthetic unread', mentions: [{ userId: ids.recipient, start: 0, end: 14 }] };
        assert.equal((await writers.merchant(unread, undefined)).ok, true);
        assert.equal(await archiveNotifications(viewer, null, true), true);
        assert.deepEqual(await state(unread.id), { read_at: null, archived_at: (await state(unread.id)).archived_at });
        assert.equal(await readUnreadNotification(viewer), false);
        await archiveNotifications(viewer, unread.id, false);
        assert.equal(await readUnreadNotification(viewer), true);
        assert.equal((await state(unread.id)).read_at, null);
        assert.equal((await c.query('select count(*)::int n from merchant_operational_history where merchant_id=$1', [ids.merchant])).rows[0].n, 0);
        console.log('PASS actual Archive-all, unread restore, no unrelated Merchant operational history');
        console.log('PASS membership/source revocation wins before waiting mutation, no stale destination or unauthorized personal-state write');
    }
    finally {
        await a.query('rollback');
        await b.query('rollback');
        if (created) {
            await c.query('delete from application_notes where organization_id=$1', [ids.org]);
            await c.query('delete from opportunities where organization_id=$1', [ids.org]);
            await c.query('delete from organizations where id=any($1::uuid[])', [[ids.org, ids.foreign]]);
            await c.query('delete from users where id=any($1::uuid[])', [['owner', 'recipient', 'other', 'cross'].map(k => ids[k])]);
            assert.equal((await c.query('select count(*)::int n from note_mention_recipients')).rows[0].n, baseline);
            assert.equal((await c.query('select count(*)::int n from users where id=any($1::uuid[])', [['owner', 'recipient', 'other', 'cross'].map(k => ids[k])])).rows[0].n, 0);
            console.log('PASS scoped cleanup; baseline restored; zero synthetic-user residue');
        }
        c.release();
        a.release();
        b.release();
        await pool.end();
    }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
