import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { Pool } from "@neondatabase/serverless";
import { config } from "dotenv";
import { connectInviteDispatch, executeInviteUser, InviteAuthorizationError, type InviteDatabase, type InviteDependencies } from "@/lib/invite-user";
import { collectInvitePages, type InviteProvider, type InviteProviderSnapshot } from "@/lib/invite-user-provider";
import { parseInviteUserInput } from "@/lib/invite-user-contract";
import { activateAppContextForClerkUser } from "@/lib/first-login";
import { listUserMilestoneActivity } from "@/modules/activity/read-model";
import type { AppContext } from "@/lib/visibility";
import type { ClerkUserIdentity } from "@/lib/read-only-app-context";
import { verifyFullStandardSetupIntegrationTarget } from "@/scripts/qa/full-standard-setup-integration-target";
import { cleanupSyntheticDisableEvents } from "./cleanup-synthetic-disable-events";

config({ path: ".env.local", quiet: true });

async function main() {
  assert.equal(process.env.INVITE_USER_INTEGRATION_ALLOW, "1");
  const target = await verifyFullStandardSetupIntegrationTarget({ ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1", FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL,
  });
  console.log("Verified Development target", target.target);
  const pool = new Pool({ connectionString: target.databaseUrl, max: 4 });
  const marker = `qa-10n-676-${randomUUID()}`;
  console.log("Synthetic fixture marker", marker);
  const scope = `${marker}%`;
  const org = (await pool.query("select id from organizations where slug = 'two-of-swords-internal'")).rows[0];
  let number = 0;
  const email = () => `${marker}-${++number}@example.test`;
  const identity = (address: string): ClerkUserIdentity => ({
    id: `${marker}-clerk-${++number}`, fullName: "Synthetic Invite QA",
    emailAddresses: [{ emailAddress: address, verification: { status: "verified" } }],
  });
  async function fixture(role = "standard", status = "invited", binding: string | null = null, address = email()) {
    const user = (await pool.query("insert into users (email, name, clerk_user_id) values ($1, 'Synthetic original', $2) returning id", [address, binding])).rows[0];
    const membership = (await pool.query(
      "insert into organization_memberships (organization_id,user_id,role,status) values ($1,$2,$3,$4) returning id", [org.id,user.id,role,status],
    )).rows[0];
    return { email: address, userId: user.id, membershipId: membership.id };
  }
  async function state(address: string) {
    return (await pool.query(`select u.id, u.email, u.name, u.clerk_user_id, u.updated_at::text,
      m.id as membership_id, m.organization_id, m.role, m.status, m.can_reveal_sensitive_data, m.updated_at::text as membership_updated,
      m.invitation_confirmed_at::text, m.invitation_confirmed_by_user_id, m.invitation_provider_id, m.first_joined_at::text
      from users u left join organization_memberships m on m.user_id = u.id where lower(btrim(u.email)) = $1`, [address])).rows;
  }
  let snapshot: InviteProviderSnapshot = { users: [], invitations: [] };
  let creates = 0, reads = 0;
  let onInspect: (() => Promise<void>) | undefined;
  let onCreate: ((address: string) => Promise<{ id: string; emailAddress: string; status: string }>) | undefined;
  const provider: InviteProvider = {
    async inspect() { reads++; await onInspect?.(); return snapshot; },
    async create(address) {
      creates++;
      if (onCreate) return onCreate(address);
      const invitation = { id: `${marker}-invitation-${randomUUID()}`, emailAddress: address, status: "pending" };
      snapshot = { users: [], invitations: [invitation] };
      return invitation;
    },
  };
  const dependencies: InviteDependencies = { database: pool, connect: () => pool.connect(),
    connectDispatch: () => connectInviteDispatch(target.databaseUrl), provider };
  function reset() { snapshot = { users: [], invitations: [] }; creates = 0; reads = 0; onCreate = undefined; onInspect = undefined; }
  const actor = identity(email());
  let stage = "fixture setup";
  try {
    assert.equal((await pool.query("select count(*)::int n from users where email like $1", [scope])).rows[0].n, 0);
    const actorRow = await fixture("admin", "active", actor.id, actor.emailAddresses[0].emailAddress);
    const context: AppContext = { user: { id: actorRow.userId, email: actorRow.email, name: "Synthetic original" },
      organization: { id: org.id, name: "QA" }, membership: { id: actorRow.membershipId, role: "admin", status: "active" } };
    const untouched = await fixture();
    const baseline = await state(untouched.email);
    const run = (address: string, deps = dependencies, user: ClerkUserIdentity | null = actor, name = "Synthetic New Name") =>
      executeInviteUser(user, { email: address, name }, deps);
    for (const [role, status, bound] of [["standard","active",true],["admin","invited",true],["admin","disabled",true],["admin","active",false]] as const) {
      stage = `denied ${role}/${status}/${bound}`;
      const denied = identity(email());
      const fixtureRow = await fixture(role, status, bound ? denied.id : null, denied.emailAddresses[0].emailAddress);
      const before = await state(fixtureRow.email);
      const address = email();
      await assert.rejects(() => run(address, dependencies, denied), InviteAuthorizationError);
      assert.deepEqual(await state(address), []);
      assert.deepEqual(await state(fixtureRow.email), before);
      assert.equal(reads, 0); assert.equal(creates, 0);
    }
    await assert.rejects(() => run(email(), dependencies, null), InviteAuthorizationError);
    assert.equal(parseInviteUserInput({ name: "A", email: "a@b.com", role: "admin" }), null);
    assert.equal(parseInviteUserInput({ name: "A", email: "a@b.com", canRevealSensitiveData: true }), null);
    stage = "new success and duplicate";
    reset();
    const first = email();
    assert.equal((await run(`  ${first.toUpperCase()}  `)).status, "success");
    const [created] = await state(first);
    assert.equal(created.name, "Synthetic New Name"); assert.equal(created.clerk_user_id, null);
    assert.equal(created.role, "standard"); assert.equal(created.status, "invited"); assert.equal(created.can_reveal_sensitive_data, false);
    assert.ok(created.invitation_confirmed_at);
    assert.equal(created.invitation_confirmed_by_user_id, actorRow.userId);
    assert.equal(created.invitation_provider_id, snapshot.invitations[0].id);
    assert.equal(created.first_joined_at, null);
    const inviteRows = await listUserMilestoneActivity(context, "user_invited");
    const inviteRow = inviteRows.find(row => row.id === `user_invited:${created.membership_id}`);
    assert.ok(inviteRow);
    assert.equal(inviteRow.actorDisplay, "Synthetic original");
    assert.equal(inviteRow.activityLabel, "User invited · Synthetic New Name");
    assert.equal(inviteRow.recordKey, null); assert.equal(inviteRow.recordLabel, ""); assert.equal(inviteRow.destination, null);
    assert.ok(!JSON.stringify(inviteRows).includes(created.invitation_provider_id));
    assert.deepEqual(await listUserMilestoneActivity({ ...context, membership: { ...context.membership, role: "standard" } }, "user_invited"), []);
    assert.deepEqual(await listUserMilestoneActivity({ ...context, organization: { ...context.organization, id: randomUUID() } }, "user_invited"), []);
    assert.equal((await run(first, dependencies, actor, "Must not overwrite")).status, "invited");
    assert.equal(creates, 1); assert.deepEqual(await state(first), [created]);
    stage = "healthy member and first-login compatibility";
    const accepted = identity(first);
    const activated = await activateAppContextForClerkUser(accepted);
    assert.equal(activated?.membershipRole, "standard"); assert.equal(activated?.membershipStatus, "active");
    assert.equal(activated?.membershipCanRevealSensitiveData, false);
    const joined = (await listUserMilestoneActivity(context, "user_joined")).find(row => row.id === `user_joined:${created.membership_id}`);
    assert.equal(joined?.actorDisplay, accepted.fullName);
    assert.equal(joined?.activityLabel, `User joined Two of Swords · ${accepted.fullName}`);
    snapshot = { users: [accepted], invitations: [] };
    const activeBefore = await state(first);
    assert.equal((await run(first)).status, "member"); assert.equal(creates, 1);
    assert.deepEqual(await state(first), activeBefore);
    stage = "existing Clerk identity without local access";
    reset();
    const clerkOnly = email(); snapshot.users = [identity(clerkOnly)];
    assert.equal((await run(clerkOnly)).status, "review"); assert.deepEqual(await state(clerkOnly), []); assert.equal(creates, 0);
    stage = "protected states and terminal history";
    for (const [role,status,binding] of [["admin","invited",null],["standard","disabled",null],["standard","active",null],["standard","invited","conflicting"]] as const) {
      reset(); const row = await fixture(role,status,binding); const before = await state(row.email);
      assert.equal((await run(row.email)).status,"review"); assert.deepEqual(await state(row.email),before); assert.equal(reads,0); assert.equal(creates,0);
    }
    reset(); const terminal = await fixture(); snapshot.invitations = [{id:"terminal",emailAddress:terminal.email,status:"revoked"}];
    assert.equal((await run(terminal.email)).status,"review"); assert.equal(creates,0);
    stage = "local success and definite Clerk failure, explicit retry";
    reset(); const retry = email();
    onCreate = async () => { throw { status: 429, retryAfter: 2 }; };
    assert.deepEqual(await run(retry),{status:"error",retryAfterSeconds:2});
    assert.equal((await state(retry))[0].status,"invited"); assert.equal(creates,1);
    assert.equal((await state(retry))[0].invitation_confirmed_at, null);
    onCreate = undefined; assert.equal((await run(retry)).status,"success"); assert.equal(creates,2);
    stage = "Clerk success with response loss";
    reset(); const lost = email();
    onCreate = async (address) => { snapshot.invitations = [{id:"lost",emailAddress:address,status:"pending"}]; throw new Error("response lost"); };
    assert.equal((await run(lost)).status,"invited"); assert.equal(creates,1);
    assert.equal((await run(lost)).status,"invited"); assert.equal(creates,1);
    assert.equal((await state(lost))[0].invitation_confirmed_at, null, "Pending reconciliation cannot prove who sent it.");
    stage = "secondary receipt failure preserves acknowledged create";
    for (const commitReceipt of [false, true]) {
      reset(); const address = email();
      const receiptLoss: InviteDependencies = { ...dependencies, async connectDispatch() {
        const session = await connectInviteDispatch(target.databaseUrl);
        return { close: () => session.close(), query: async (text, values) => {
          if (text.includes("set invitation_confirmed_at")) {
            if (commitReceipt) await session.query(text, values);
            throw new Error("Synthetic receipt failure or result loss");
          }
          return session.query(text, values);
        } };
      } };
      assert.equal((await run(address, receiptLoss)).status, "success");
      assert.equal(creates, 1);
      assert.equal(Boolean((await state(address))[0].invitation_confirmed_at), commitReceipt);
      assert.equal((await run(address)).status, "invited"); assert.equal(creates, 1);
      assert.equal(Boolean((await state(address))[0].invitation_confirmed_at), commitReceipt);
    }
    stage = "unresolved send, no automatic resend";
    reset(); const unresolved = email();
    onCreate = async () => { onInspect = async () => { throw new Error("lookup unavailable"); }; throw new Error("send unknown"); };
    assert.equal((await run(unresolved)).status,"review"); assert.equal(creates,1);
    assert.equal((await run(unresolved)).status,"review"); assert.equal(creates,1);
    stage = "ambiguous send with complete clean reconciliation";
    reset(); onCreate = async () => { throw new Error("transport failed"); };
    assert.equal((await run(email())).status,"error"); assert.equal(creates,1);
    stage = "ambiguous local commit reconciles committed identities";
    reset(); let independentReadAfterCommit = false; let commitLost = false;
    const committedDeps: InviteDependencies = {
      ...dependencies,
      database: { query: async (text, values) => { if (commitLost) independentReadAfterCommit = true; return pool.query(text, values); } },
      async connect() {
        const client = await pool.connect();
        return { release: () => client.release(), query: async (text,values) => {
          const result = await client.query(text,values);
          if (text === "commit") { commitLost = true; throw new Error("commit result lost"); }
          return result;
        } };
      },
      provider: { ...provider, create: async (address) => { assert.ok(independentReadAfterCommit); return provider.create(address); } },
    };
    assert.equal((await run(email(),committedDeps)).status,"success"); assert.equal(creates,1);
    stage = "ambiguous local commit with unavailable readback blocks Clerk";
    reset(); commitLost = false;
    const unavailable = { ...committedDeps, database: { query: async (text:string,values?:unknown[]) => {
      if (commitLost) throw new Error("read unavailable"); return pool.query(text,values);
    } } as InviteDatabase };
    assert.equal((await run(email(),unavailable)).status,"review"); assert.equal(creates,0);
    stage = "definite local failure before commit rolls back both rows";
    reset(); const failed = email();
    const preCommit = { ...dependencies, connect: async () => {
      const client = await pool.connect();
      return { release: () => client.release(), query: async (text:string,values?:unknown[]) => {
        if (text.startsWith("insert into organization_memberships")) throw new Error("injected write failure");
        return client.query(text,values);
      } } as Awaited<ReturnType<InviteDependencies["connect"]>>;
    } };
    assert.equal((await run(failed,preCommit)).status,"error"); assert.deepEqual(await state(failed),[]); assert.equal(creates,0);
    stage = "target disable between provider preflight and dispatch";
    reset(); const disabled = await fixture();
    onInspect = async () => { if (reads === 2) await pool.query("update organization_memberships set status='disabled' where id=$1",[disabled.membershipId]); };
    assert.equal((await run(disabled.email)).status,"review"); assert.equal(creates,0);
    stage = "dispatch acquisition result loss releases the real session lock";
    reset(); const acquireLost = email();
    const acquisitionLoss: InviteDependencies = { ...dependencies, async connectDispatch() {
      const session = await connectInviteDispatch(target.databaseUrl);
      return { close: () => session.close(), query: async <Row extends Record<string, unknown>>(text: string, values?: unknown[]) => {
        const result = await session.query<Row>(text, values);
        if (text.startsWith("select pg_advisory_lock")) throw new Error("lock result lost");
        return result;
      } };
    } };
    assert.equal((await run(acquireLost, acquisitionLoss)).status, "review"); assert.equal(creates, 0);
    assert.equal((await run(acquireLost)).status, "success"); assert.equal(creates, 1);
    stage = "lost dispatch session before POST fails closed";
    reset(); const sessionLost = email();
    const lostSession: InviteDependencies = { ...dependencies, async connectDispatch() {
      const session = await connectInviteDispatch(target.databaseUrl);
      return { close: () => session.close(), query: async (text, values) => {
        if (text === "select 1") await session.close();
        return session.query(text, values);
      } };
    } };
    assert.equal((await run(sessionLost, lostSession)).status, "review"); assert.equal(creates, 0);
    assert.equal((await run(sessionLost)).status, "success"); assert.equal(creates, 1);
    stage = "terminated backend before POST fails closed and releases ownership";
    reset(); const disconnected = email();
    const terminatedSession: InviteDependencies = { ...dependencies, async connectDispatch() {
      const session = await connectInviteDispatch(target.databaseUrl);
      const pid = (await session.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid;
      return { close: () => session.close(), query: async (text, values) => {
        if (text === "select 1") await pool.query("select pg_terminate_backend($1)", [pid]);
        return session.query(text, values);
      } };
    } };
    assert.equal((await run(disconnected, terminatedSession)).status, "review"); assert.equal(creates, 0);
    assert.equal((await run(disconnected)).status, "success"); assert.equal(creates, 1);
    stage = "dispatch contention times out without POST or automatic retry";
    reset(); const busy = email(); const holder = await connectInviteDispatch(target.databaseUrl);
    try {
      await holder.query("select pg_advisory_lock(hashtextextended($1, 1676))", [busy]);
      assert.equal((await run(busy)).status, "review"); assert.equal(creates, 0);
    } finally { await holder.close(); }
    assert.equal((await run(busy)).status, "success"); assert.equal(creates, 1);
    stage = "waiting Admin is reauthorized after acquiring dispatch ownership";
    reset(); const waitingActor = identity(email());
    const waitingActorRow = await fixture("admin", "active", waitingActor.id, waitingActor.emailAddresses[0].emailAddress);
    const waitingTarget = await fixture();
    const beforeWaiting = await state(waitingTarget.email);
    const owner = await connectInviteDispatch(target.databaseUrl);
    let waitingPid = 0;
    const waitingDependencies: InviteDependencies = { ...dependencies, async connectDispatch() {
      const session = await connectInviteDispatch(target.databaseUrl);
      waitingPid = (await session.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid;
      return session;
    } };
    await owner.query("select pg_advisory_lock(hashtextextended($1, 1676))", [waitingTarget.email]);
    const deniedWaiting = assert.rejects(() => run(waitingTarget.email, waitingDependencies, waitingActor), InviteAuthorizationError);
    try {
      const deadline = Date.now() + 5000;
      let blocked = false;
      do {
        if (waitingPid) blocked = (await pool.query("select cardinality(pg_blocking_pids($1)) > 0 as blocked", [waitingPid])).rows[0].blocked;
        if (!blocked) await delay(25);
      } while (!blocked && Date.now() < deadline);
      assert.ok(blocked, "Actor must actually wait before demotion.");
      await pool.query("update organization_memberships set role='standard' where id=$1", [waitingActorRow.membershipId]);
    } finally { await owner.close(); await deniedWaiting; }
    assert.equal(creates, 0); assert.equal(reads, 1, "No provider read after queued actor lost Admin authority.");
    assert.deepEqual(await state(waitingTarget.email), beforeWaiting);
    stage = "cleanup failure cannot replace confirmed provider success";
    reset(); const closeFailure = email();
    const cleanupLoss: InviteDependencies = { ...dependencies, async connectDispatch() {
      const session = await connectInviteDispatch(target.databaseUrl);
      return { query: (text, values) => session.query(text, values), close: async () => {
        await session.close(); throw new Error("close result lost");
      } };
    } };
    assert.equal((await run(closeFailure, cleanupLoss)).status, "success"); assert.equal(creates, 1);
    assert.equal((await run(closeFailure)).status, "invited"); assert.equal(creates, 1);
    stage = "independent transactions serialize duplicate provisioning";
    reset(); const raced = email();
    let releaseFirst!: () => void, reachedFirst!: () => void, reachedSecond!: () => void;
    const firstHeld = new Promise<void>(resolve => { reachedFirst = resolve; });
    const secondAtLock = new Promise<void>(resolve => { reachedSecond = resolve; });
    const unblock = new Promise<void>(resolve => { releaseFirst = resolve; });
    let connectionNumber = 0, secondPid = 0;
    const concurrent: InviteDependencies = { ...dependencies, async connect() {
      const client = await pool.connect(); const n = ++connectionNumber;
      return { release: () => client.release(), query: async (text, values) => {
        if (n === 2 && text.startsWith("select pg_advisory_xact_lock")) {
          secondPid = (await client.query("select pg_backend_pid() as pid")).rows[0].pid;
          reachedSecond();
        }
        const result = await client.query(text, values);
        if (n === 1 && text.startsWith("insert into users")) { reachedFirst(); await unblock; }
        return result;
      } };
    } };
    async function waitForBarrier(reached: Promise<void>, running: ReturnType<typeof run>) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          reached,
          running.then(() => { throw new Error("Operation completed before reaching the expected concurrency seam."); }),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Concurrency seam timed out.")), 10000); }),
        ]);
      } finally { clearTimeout(timer); }
    }
    const firstRace = run(raced, concurrent);
    let secondRace: ReturnType<typeof run> | undefined;
    try {
      await waitForBarrier(firstHeld, firstRace);
      secondRace = run(raced, concurrent);
      await waitForBarrier(secondAtLock, secondRace);
      const deadline = Date.now() + 10000;
      let blocked = false;
      while (!blocked && Date.now() < deadline) {
        blocked = (await pool.query("select cardinality(pg_blocking_pids($1)) > 0 as blocked", [secondPid])).rows[0].blocked;
      }
      assert.ok(blocked, "Independent second backend must visibly wait on the first writer's lock.");
    } finally {
      releaseFirst();
      await Promise.allSettled([firstRace, ...(secondRace ? [secondRace] : [])]);
    }
    assert.ok(secondRace);
    const racedResults = await Promise.all([firstRace, secondRace]);
    assert.equal(racedResults.filter(result => result.status === "success").length, 1);
    assert.ok(racedResults.every(result => ["success", "review", "invited"].includes(result.status)));
    assert.equal(creates, 1); assert.equal((await state(raced)).length, 1);
    assert.equal((await run(raced)).status, "invited"); assert.equal(creates, 1);
    stage = "actor demotion before dispatch";
    reset(); const revokedActor = identity(email());
    const revokedFixture = await fixture("admin", "active", revokedActor.id, revokedActor.emailAddresses[0].emailAddress);
    onInspect = async () => { if (reads === 2) await pool.query("update organization_memberships set role='standard' where id=$1", [revokedFixture.membershipId]); };
    await assert.rejects(() => run(email(), dependencies, revokedActor), InviteAuthorizationError);
    assert.equal(creates, 0);
    stage = "pagination inconsistency fails closed";
    assert.deepEqual(await collectInvitePages(async offset => ({data: offset ? [{id:"b"}] : [{id:"a"}],totalCount:2})),[{id:"a"},{id:"b"}]);
    await assert.rejects(() => collectInvitePages(async () => ({data:[{id:"a"}],totalCount:2})));
    await assert.rejects(() => collectInvitePages(async () => ({data:[],totalCount:1})));
    assert.deepEqual(await state(untouched.email),baseline);
    console.log("PASS actual Invite operation + Development writer: authorization, outcomes, preserved state, local/provider failures, ambiguity, explicit retries, first login, pagination");
  } catch (error) {
    console.error("Failed stage",stage); throw error;
  } finally {
    const ownedUsers = (await pool.query("select id from users where email like $1", [scope])).rows.map(row => row.id);
    await cleanupSyntheticDisableEvents({ databaseUrl: target.databaseUrl, kind: "invite",
      run: marker.slice("qa-10n-676-".length), userIds: ownedUsers });
    await pool.query("delete from organization_memberships where user_id in (select id from users where email like $1)",[scope]);
    await pool.query("delete from users where email like $1",[scope]);
    assert.equal((await pool.query("select count(*)::int n from users where email like $1",[scope])).rows[0].n,0);
    await pool.end();
    console.log("Synthetic Development fixture residue: zero. Provider above was controlled, no email sent.");
  }
}
main().catch(() => { process.exitCode = 1; });
