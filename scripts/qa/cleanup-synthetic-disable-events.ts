import { getFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
import assert from "node:assert/strict";
import { Pool } from "@neondatabase/serverless";

/** 0081 records disabled synthetic memberships too. Cleanup is confined to the
 * two retained suites' exact run + user manifest; never a runtime/admin utility.
 * The exclusive lock keeps other writers out while the append-only trigger is
 * temporarily disabled, and its original enabled state is restored in the SAME
 * transaction. No trigger/schema change is committed. */
export async function cleanupSyntheticDisableEvents(input: {
  databaseUrl: string;
  kind: "invite" | "website-intake";
  run: string;
  userIds: string[];
}) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  assert.notEqual(process.env.VERCEL_ENV, "production");
  assert.ok(uuid.test(input.run));
  assert.ok(["invite", "website-intake"].includes(input.kind));
  assert.ok(input.userIds.length <= 100 && input.userIds.every(id => uuid.test(id)));
  if (!input.userIds.length) return 0;
  const expected = getFullStandardSetupIntegrationTarget({ ...process.env, FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: input.databaseUrl }).target;
  const ids = [...new Set(input.userIds)];
  const pool = new Pool({ connectionString: input.databaseUrl, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("set local lock_timeout = '3s'");
    await client.query("set local statement_timeout = '10s'");
    const identity = (await client.query(`select current_database() as database,
      current_setting('neon.project_id',true) as project, current_setting('neon.branch_id',true) as branch`)).rows[0];
    assert.deepEqual(identity, { database: expected.databaseName, project: expected.projectId, branch: expected.branchId });
    const users = (await client.query("select id,email,name from public.users where id=any($1::uuid[]) for update", [ids])).rows;
    assert.equal(users.length, ids.length);
    assert.ok(users.every(user => input.kind === "invite"
      ? user.email.startsWith(`qa-10n-676-${input.run}-`) && user.email.endsWith("@example.test")
      : user.name === `QA 896 ${input.run}`), "Every supplied user must belong to the exact synthetic run");
    await client.query("lock table public.partner_personal_grant_events in access exclusive mode");
    const events = (await client.query("select action,actor_user_id from public.partner_personal_grant_events where user_id=any($1::uuid[])", [ids])).rows;
    assert.ok(events.every(event => event.action === "account_disabled" && event.actor_user_id === null));
    const unrelated = async () => (await client.query(`select count(*)::int as count,
      md5(coalesce(string_agg(to_jsonb(e)::text,',' order by id),'')) as hash
      from public.partner_personal_grant_events e where not (user_id=any($1::uuid[]))`, [ids])).rows;
    const before = await unrelated();
    const guard = async () => (await client.query(`select tgenabled from pg_trigger where
      tgrelid='public.partner_personal_grant_events'::regclass and tgname='partner_personal_event_guard' and not tgisinternal`)).rows;
    assert.deepEqual(await guard(), [{ tgenabled: "O" }]);
    if (events.length) {
      await client.query("alter table public.partner_personal_grant_events disable trigger partner_personal_event_guard");
      const removed = await client.query("delete from public.partner_personal_grant_events where user_id=any($1::uuid[]) and action='account_disabled' and actor_user_id is null", [ids]);
      assert.equal(removed.rowCount, events.length);
      await client.query("alter table public.partner_personal_grant_events enable trigger partner_personal_event_guard");
    }
    assert.deepEqual(await guard(), [{ tgenabled: "O" }]);
    assert.deepEqual(await unrelated(), before);
    assert.equal((await client.query("select count(*)::int as count from public.partner_personal_grant_events where user_id=any($1::uuid[])", [ids])).rows[0].count, 0);
    await client.query("commit");
    return events.length;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}
