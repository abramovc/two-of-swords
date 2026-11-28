import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fork } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { createClerkClient } from "@clerk/backend";
import { Pool } from "@neondatabase/serverless";
import { config } from "dotenv";
import { connectInviteDispatch, executeInviteUser, type InviteDependencies } from "@/lib/invite-user";
import { createInviteProvider } from "@/lib/invite-user-provider";
import { verifyFullStandardSetupIntegrationTarget } from "@/scripts/qa/full-standard-setup-integration-target";

config({ path: ".env.local", quiet: true });

function barrier() {
  let release!: () => void;
  const reached = new Promise<void>(resolve => { release = resolve; });
  return { reached, release };
}

async function bounded<T>(promise: Promise<T>, label: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out`)), 15000);
    })]);
  } finally { clearTimeout(timer); }
}

async function main() {
  assert.equal(process.env.INVITE_USER_DISPATCH_ALLOW, "1");
  assert.ok(process.env.CLERK_SECRET_KEY?.startsWith("sk_test_"));
  assert.ok(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.startsWith("pk_test_"));
  const target = await verifyFullStandardSetupIntegrationTarget({ ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1", FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL,
  });
  const pool = new Pool({ connectionString: target.databaseUrl, max: 4 });
  const clerk = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });
  const native = createInviteProvider(async () => clerk);
  // Keep the longest fixture's email local part within the provider's 64-byte limit.
  const marker = `qa-10n-676-c-${randomUUID().slice(0, 18)}`;
  const recipients: string[] = [];
  const cases: Record<string, unknown>[] = [];
  const evidence: Record<string, unknown> = { marker, target: target.target, cases };
  const fingerprint = async () => (await pool.query(`select
    (select count(*) from users) users_count,
    (select md5(string_agg(row_to_json(u)::text, ',' order by id)) from users u) users_hash,
    (select count(*) from organization_memberships) memberships_count,
    (select md5(string_agg(row_to_json(m)::text, ',' order by id)) from organization_memberships m) memberships_hash,
    (select md5(string_agg(row_to_json(o)::text, ',' order by id)) from organizations o) organizations_hash`)).rows[0];
  const baseline = await fingerprint();
  evidence.baseline = baseline;
  console.log("Verified Development target", target.target, marker);
  try {
    const org = (await pool.query("select id from organizations where slug='two-of-swords-internal'")).rows[0].id;
    const actors = [1, 2].map(n => ({ id: `${marker}-actor-${n}`, fullName: "Synthetic Dispatch Admin",
      emailAddresses: [{ emailAddress: `${marker}-actor-${n}@example.test`, verification: { status: "verified" } }] }));
    for (const actor of actors) {
      const user = (await pool.query("insert into users(email,name,clerk_user_id) values ($1,$2,$3) returning id",
        [actor.emailAddresses[0].emailAddress, actor.fullName, actor.id])).rows[0];
      await pool.query("insert into organization_memberships(user_id,organization_id,role,status) values ($1,$2,'admin','active')", [user.id, org]);
    }
    const state = async (email: string) => (await pool.query(`select u.id,u.email,u.name,u.clerk_user_id,u.updated_at::text,
      m.id membership_id,m.organization_id,m.role,m.status,m.can_reveal_sensitive_data,m.updated_at::text membership_updated
      from users u join organization_memberships m on m.user_id=u.id where u.email=$1`, [email])).rows;
    for (const loseResult of [false, true]) {
      const email = `${marker}-${loseResult ? "loss" : "race"}+clerk_test@example.com`;
      recipients.push(email);
      assert.deepEqual(await native.inspect(email), { users: [], invitations: [] });
      const user = (await pool.query("insert into users(email,name) values ($1,'Synthetic original') returning id", [email])).rows[0];
      await pool.query("insert into organization_memberships(user_id,organization_id,role,status,can_reveal_sensitive_data) values ($1,$2,'standard','invited',false)", [user.id, org]);
      const before = await state(email);
      const bothCommitted = barrier(), startLocks = barrier(), atPost = barrier(), releasePost = barrier();
      const sessions: number[] = [];
      let posts = 0;
      const dependencies: InviteDependencies = {
        database: pool, connect: () => pool.connect(),
        async connectDispatch() {
          const session = await connectInviteDispatch(target.databaseUrl);
          try {
            const actual = (await session.query(`select current_database() as "databaseName",
              current_setting('neon.project_id',true) as "projectId", current_setting('neon.branch_id',true) as "branchId"`)).rows[0];
            assert.deepEqual(actual, target.target);
            sessions.push((await session.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid);
            assert.deepEqual(await state(email), before, "Each actor reached dispatch after the exact local commit/readback.");
            if (sessions.length === 2) bothCommitted.release();
            await bounded(startLocks.reached, "start locks");
            return session;
          } catch (error) { await session.close(); throw error; }
        },
        provider: {
          inspect: address => native.inspect(address),
          async create(address) {
            posts++;
            atPost.release();
            await bounded(releasePost.reached, "native POST release");
            assert.deepEqual(await state(address), before);
            let result;
            try {
              result = await native.create(address); // The real installed SDK and Clerk boundary.
            } catch (error) {
              console.error("Native create rejected", (error as { errors?: { code?: string }[] }).errors?.map(e => e.code));
              throw error;
            }
            if (loseResult) throw new Error("Injected loss after acknowledged native creation");
            return result;
          },
        },
      };
      const operations = actors.map((actor, index) => executeInviteUser(actor,
        { name: "Must not overwrite", email: index ? `  ${email.toUpperCase()}  ` : email }, dependencies));
      let waits: Record<string, unknown>[] = [];
      try {
        await bounded(bothCommitted.reached, "both local commits");
        assert.equal(new Set(sessions).size, 2, "Independent direct backend sessions required.");
        startLocks.release();
        await bounded(atPost.reached, "first native POST seam");
        const deadline = Date.now() + 5000;
        do {
          waits = (await pool.query(`select pid,state,xact_start,pg_blocking_pids(pid) blockers
            from pg_stat_activity where pid=any($1::int[]) order by pid`, [sessions])).rows;
          if (waits.some(row => Array.isArray(row.blockers) && row.blockers.length === 1)) break;
          await delay(25);
        } while (Date.now() < deadline);
        assert.ok(waits.some(row => Array.isArray(row.blockers) && row.blockers.length === 1), "Follower must visibly wait on the dispatch lock.");
        assert.ok(waits.some(row => row.state === "idle" && row.xact_start === null), "Leader holds no DB transaction while at the native POST seam.");
        assert.equal(posts, 1, "Only the leader may reach native POST while it owns the lock.");
      } finally {
        startLocks.release(); releasePost.release();
        await Promise.allSettled(operations);
      }
      const results = await Promise.all(operations);
      assert.equal((await pool.query("select count(*)::int n from pg_locks where pid=any($1::int[]) and locktype='advisory'", [sessions])).rows[0].n, 0);
      const after = await native.inspect(email);
      cases.push({ email, loseResult, sessions, waits, posts, results, local: before,
        invitations: after.invitations.map(i => ({ id: i.id, email: i.emailAddress, status: i.status })) });
      assert.deepEqual(await state(email), before);
      assert.equal(posts, 1, "Exactly one native create invocation is required.");
      assert.deepEqual(results.map(r => r.status).sort(), loseResult ? ["invited", "invited"] : ["invited", "success"]);
      assert.equal(after.users.length, 0);
      assert.equal(after.invitations.length, 1); assert.equal(after.invitations[0].status, "pending");
      console.log("PASS native competing Admin requests", { loseResult, posts, results, pending: after.invitations.length });
    }

    // Different normalized email keys must both reach POST before either is
    // released. A global mutex would fail this barrier even if each send worked.
    const parallelEmails = [1, 2].map(n => `${marker}-parallel-${n}+clerk_test@example.com`);
    recipients.push(...parallelEmails);
    // As in the same-email races, start from eligible committed access so this
    // barrier isolates dispatch ownership from SERIALIZABLE insert conflicts.
    for (const email of parallelEmails) {
      const user = (await pool.query("insert into users(email,name) values ($1,'Synthetic original') returning id", [email])).rows[0];
      await pool.query("insert into organization_memberships(user_id,organization_id,role,status,can_reveal_sensitive_data) values ($1,$2,'standard','invited',false)", [user.id, org]);
    }
    const bothPosts = barrier(), releasePosts = barrier();
    const parallelSessions: number[] = [];
    let parallelPosts = 0;
    const parallelDependencies: InviteDependencies = {
      database: pool, connect: () => pool.connect(),
      async connectDispatch() {
        const session = await connectInviteDispatch(target.databaseUrl);
        parallelSessions.push((await session.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid);
        return session;
      },
      provider: { inspect: e => native.inspect(e), async create(email) {
        parallelPosts++;
        if (parallelPosts === 2) bothPosts.release();
        await bounded(releasePosts.reached, "different-email release");
        const local = await state(email);
        assert.equal(local.length, 1); assert.equal(local[0].role, "standard");
        assert.equal(local[0].status, "invited"); assert.equal(local[0].clerk_user_id, null);
        assert.equal(local[0].can_reveal_sensitive_data, false);
        return native.create(email);
      } },
    };
    const parallelOperations = actors.map((actor, n) => executeInviteUser(actor,
      { name: "Synthetic independent target", email: parallelEmails[n] }, parallelDependencies));
    let parallelState: Record<string, unknown>[] = [];
    try {
      await bounded(bothPosts.reached, "different-email concurrent POST seams");
      assert.equal(new Set(parallelSessions).size, 2);
      parallelState = (await pool.query(`select pid,state,xact_start,pg_blocking_pids(pid) blockers
        from pg_stat_activity where pid=any($1::int[])`, [parallelSessions])).rows;
      assert.equal(parallelState.length, 2);
      assert.ok(parallelState.every(row => row.state === "idle" && row.xact_start === null && Array.isArray(row.blockers) && row.blockers.length === 0));
    } finally { releasePosts.release(); await Promise.allSettled(parallelOperations); }
    assert.deepEqual((await Promise.all(parallelOperations)).map(r => r.status), ["success", "success"]);
    assert.equal(parallelPosts, 2);
    assert.equal((await pool.query("select count(*)::int n from pg_locks where pid=any($1::int[]) and locktype='advisory'", [parallelSessions])).rows[0].n, 0);
    for (const email of parallelEmails) {
      const snapshot = await native.inspect(email);
      assert.equal(snapshot.invitations.length, 1); assert.equal(snapshot.invitations[0].status, "pending");
    }
    cases.push({ differentEmails: parallelEmails, sessions: parallelSessions, state: parallelState, posts: parallelPosts });
    console.log("PASS different emails reach native POST independently; one pending each");

    // Kill only this test's child process after proving its actual backend owns
    // the lock. The waiter must acquire it when the disconnected session ends.
    const terminationEmail = `${marker}-termination@example.test`;
    const waiter = await connectInviteDispatch(target.databaseUrl);
    const child = fork(process.argv[1], [], { execArgv: ["--conditions=react-server", "--import", "tsx"],
      env: { ...process.env, INVITE_USER_DISPATCH_CHILD: "1", INVITE_USER_DISPATCH_LOCK_EMAIL: terminationEmail },
      stdio: ["ignore", "ignore", "inherit", "ipc"] });
    const childExit = new Promise<void>(resolve => child.once("exit", () => resolve()));
    const childPid = new Promise<number>((resolve, reject) => {
      child.once("error", reject);
      child.once("message", value => {
        const pid = (value as { pid?: number }).pid;
        if (typeof pid !== "number") reject(new Error("Missing child backend PID")); else resolve(pid);
      });
      child.once("exit", () => reject(new Error("Child exited before owning lock")));
    });
    let acquisition: Promise<unknown> | undefined;
    try {
      const ownerPid = await bounded(childPid, "child lock ownership");
      const waiterPid = (await waiter.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid;
      await waiter.query("set lock_timeout = '10s'");
      acquisition = waiter.query("select pg_advisory_lock(hashtextextended($1, 1676))", [terminationEmail]);
      const deadline = Date.now() + 5000;
      let blocked = false;
      do {
        blocked = (await pool.query("select $2::int = any(pg_blocking_pids($1)) as blocked", [waiterPid, ownerPid])).rows[0].blocked;
        if (!blocked) await delay(25);
      } while (!blocked && Date.now() < deadline);
      assert.ok(blocked);
      child.kill("SIGKILL");
      await bounded(childExit, "child termination");
      await bounded(acquisition, "lock release after process termination");
      assert.equal((await pool.query("select count(*)::int n from pg_stat_activity where pid=$1", [ownerPid])).rows[0].n, 0);
      cases.push({ processTermination: true, ownerPid, waiterPid, blockedBeforeTermination: blocked, acquiredAfterTermination: true });
      console.log("PASS owning-process SIGKILL releases session lock; waiting independent backend acquires it");
    } finally {
      child.kill("SIGKILL");
      await childExit;
      if (acquisition) await acquisition.catch(() => undefined);
      await waiter.close();
    }
  } finally {
    try {
      const history = [];
      for (const email of recipients) {
        for (const invite of (await native.inspect(email)).invitations.filter(i => i.status === "pending")) await clerk.invitations.revokeInvitation(invite.id);
        const after = await native.inspect(email);
        assert.equal(after.users.length, 0); assert.equal(after.invitations.filter(i => i.status === "pending").length, 0);
        history.push(...after.invitations.map(i => ({ id: i.id, email: i.emailAddress, status: i.status })));
      }
      evidence.revokedHistory = history;
    } finally {
      try {
        await pool.query("delete from organization_memberships where user_id in (select id from users where email like $1)", [`${marker}%`]);
        await pool.query("delete from users where email like $1", [`${marker}%`]);
        const final = await fingerprint(); evidence.final = final;
        assert.deepEqual(final, baseline, "All local full-row fingerprints must return to baseline.");
        console.log("Cleanup: local full-row hashes restored; no provider users/pending invitations; revoked history count:",
          (evidence.revokedHistory as unknown[] | undefined)?.length);
      } finally {
        await pool.end();
        if (process.env.INVITE_USER_DISPATCH_REPORT) writeFileSync(process.env.INVITE_USER_DISPATCH_REPORT, JSON.stringify(evidence, null, 2));
      }
    }
  }
}

async function holdChildSession() {
  assert.equal(process.env.INVITE_USER_DISPATCH_ALLOW, "1");
  const email = process.env.INVITE_USER_DISPATCH_LOCK_EMAIL;
  assert.ok(email?.startsWith("qa-10n-676-c-") && email.endsWith("-termination@example.test"));
  const target = await verifyFullStandardSetupIntegrationTarget({ ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1", FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL,
  });
  const session = await connectInviteDispatch(target.databaseUrl);
  await session.query("select pg_advisory_lock(hashtextextended($1, 1676))", [email]);
  process.send?.((await session.query("select pg_backend_pid() as pid")).rows[0]);
  setInterval(() => undefined, 1000); // Parent deliberately terminates only this child.
}

(process.env.INVITE_USER_DISPATCH_CHILD === "1" ? holdChildSession() : main())
  .catch(error => { console.error(error instanceof Error ? error.message : "Dispatch QA failed"); process.exitCode = 1; });
