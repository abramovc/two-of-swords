import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type PoolClient, type QueryResultRow } from "@neondatabase/serverless";
import { config } from "dotenv";

import { getDb } from "@/db/client";
import { activateAppContextForClerkUser, resolveFirstLoginAppContext } from "@/lib/first-login";
import {
  findAppContextForClerkUser,
  getReadOnlyCurrentAppContext,
  type ClerkUserIdentity,
} from "@/lib/read-only-app-context";
import { verifyFullStandardSetupIntegrationTarget } from "@/scripts/qa/full-standard-setup-integration-target";

config({ path: ".env.local", quiet: true });
let stage = "target verification";

function barrier() {
  let release!: () => void;
  const reached = new Promise<void>((resolve) => { release = resolve; });
  return { reached, release };
}

async function main() {
  assert.equal(process.env.FIRST_LOGIN_INTEGRATION_ALLOW, "1", "Explicit synthetic Development QA opt-in required.");
  const target = await verifyFullStandardSetupIntegrationTarget({ ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1",
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL,
  });
  console.log("Verified Development target:", target.target);
  // Direct connections keep backend PIDs stable for the observable lock proof.
  const directUrl = new URL(target.databaseUrl);
  directUrl.hostname = directUrl.hostname.replace("-pooler", "");
  const pool = new Pool({ connectionString: directUrl.toString(), max: 3 });
  const observer = await pool.connect();
  const writer = await pool.connect();
  const competitor = await pool.connect();
  const marker = `qa-10n-677-${randomUUID()}`;
  const scope = `${marker}%`;
  let sequence = 0;
  const readCommitted = async (clerkUser: ClerkUserIdentity) =>
    (await findAppContextForClerkUser({ clerkUser, db: getDb() })).appContext;
  const resolve = async (clerkUser: ClerkUserIdentity, database = writer,
    readback = () => readCommitted(clerkUser)) => {
    const expectedContext = await readCommitted(clerkUser);
    return expectedContext ? resolveFirstLoginAppContext({
      clerkUser, expectedContext, database, readCommitted: readback,
    }) : null;
  };

  async function fixture(options: {
    status?: "invited" | "active" | "disabled";
    role?: "standard" | "admin";
    capability?: boolean;
    binding?: string;
    organizationId?: string;
  } = {}) {
    const email = `${marker}-${++sequence}@example.test`;
    const clerkUser: ClerkUserIdentity = {
      id: options.binding ?? `${marker}-clerk-${sequence}`,
      fullName: "Synthetic Clerk Name",
      emailAddresses: [{ emailAddress: email, verification: { status: "verified" } }],
    };
    const { rows: [user] } = await observer.query(
      "insert into users (email, name, clerk_user_id) values ($1, 'Synthetic Local Name', $2) returning id",
      [email, options.binding ?? null],
    );
    const { rows: [membership] } = await observer.query(
      `insert into organization_memberships
       (user_id, organization_id, role, status, can_reveal_sensitive_data)
       values ($1, $2, $3, $4, $5) returning id`,
      [user.id, options.organizationId ?? internalOrg.id, options.role ?? "standard",
        options.status ?? "invited", options.capability ?? false],
    );
    return { userId: user.id as string, membershipId: membership.id as string, clerkUser, email };
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>;
  async function state(f: Fixture) {
    const { rows } = await observer.query(
      `select u.id, u.email, u.name, u.clerk_user_id,
        u.created_at::text, u.updated_at::text,
        m.id as membership_id, m.organization_id, m.user_id,
        m.role, m.status, m.can_reveal_sensitive_data, m.updated_at::text as membership_updated_at,
        m.first_joined_at::text
       from users u join organization_memberships m on m.user_id = u.id where u.id = $1`,
      [f.userId],
    );
    return rows;
  }
  async function deniedUnchanged(f: Fixture) {
    const before = await state(f);
    assert.equal(await resolve(f.clerkUser), null);
    assert.deepEqual(await state(f), before);
  }
  async function waitForBlocked(pid: number) {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const { rows: [row] } = await observer.query(
        "select cardinality(pg_blocking_pids($1)) > 0 as blocked", [pid],
      );
      if (row.blocked) return;
    }
    assert.fail("Independent actor did not reach the database lock barrier.");
  }
  function intercept(
    client: PoolClient,
    run: (text: string, execute: () => Promise<{ rows: QueryResultRow[]; rowCount: number | null }>) =>
      Promise<{ rows: QueryResultRow[]; rowCount: number | null }>,
  ) {
    return {
      query: async <Row extends QueryResultRow>(text: string, values?: unknown[]) =>
        await run(text, () => client.query(text, values)) as { rows: Row[]; rowCount: number | null },
    };
  }

  const { rows: [internalOrg] } = await observer.query(
    "select id, name, slug, updated_at::text from organizations where slug = 'two-of-swords-internal'",
  );
  assert.ok(internalOrg);
  try {
    assert.equal((await observer.query("select id from users where email like $1", [scope])).rowCount, 0);
    const normal = await fixture();
    normal.clerkUser.emailAddresses.push({ emailAddress: `  ${normal.email.toUpperCase()}  `, verification: { status: "verified" } });
    const untouched = await fixture();
    const untouchedBefore = await state(untouched);
    stage = "normal read-only lookup";
    const before = (await state(normal))[0];
    const readOnly = await getReadOnlyCurrentAppContext({ clerkUser: normal.clerkUser });
    assert.equal(readOnly?.membership.status, "invited");
    assert.deepEqual(await state(normal), [before]);
    assert.equal(before.clerk_user_id, null);
    assert.equal(before.status, "invited");
    assert.equal(before.first_joined_at, null);
    // Production connection wrapper + shared resolver + actual two-table writer.
    stage = "normal production wrapper";
    const active = await activateAppContextForClerkUser(normal.clerkUser);
    assert.equal(active?.userId, normal.userId);
    assert.equal(active?.membershipStatus, "active");
    assert.equal(active?.membershipRole, "standard");
    assert.equal(active?.membershipCanRevealSensitiveData, false);
    assert.equal(active?.userName, normal.clerkUser.fullName);
    const after = (await state(normal))[0];
    assert.equal(after.clerk_user_id, normal.clerkUser.id);
    assert.equal(after.status, "active");
    assert.ok(after.first_joined_at);
    assert.equal(after.first_joined_at, after.membership_updated_at);
    for (const key of ["id", "email", "created_at", "membership_id", "organization_id", "user_id", "role", "can_reveal_sensitive_data"]) {
      assert.deepEqual(after[key], before[key]);
    }
    assert.equal((await activateAppContextForClerkUser(normal.clerkUser))?.userId, normal.userId);
    assert.deepEqual(await state(normal), [after], "Repeat login must not rewrite unchanged state.");
    console.log("PASS normal Standard first login, read-only preflight, persisted return, unchanged permissions and repeat login");

    // Prior-version active rows have no recorded join; a name refresh is not a join.
    const historical = await fixture({ status: "active", binding: `${marker}-historical` });
    assert.equal((await resolve(historical.clerkUser))?.membershipStatus, "active");
    assert.equal((await state(historical))[0].first_joined_at, null);

    stage = "protected states";
    const conflicting = await fixture({ binding: `${marker}-different-clerk` });
    conflicting.clerkUser.id = `${marker}-requesting-clerk`;
    await deniedUnchanged(conflicting);
    assert.equal(await getReadOnlyCurrentAppContext({ clerkUser: conflicting.clerkUser }), null);
    await deniedUnchanged(await fixture({ status: "disabled" }));
    const { rows: [otherOrg] } = await observer.query(
      "insert into organizations (name, slug) values ('Synthetic First Login QA', $1) returning id", [marker],
    );
    await deniedUnchanged(await fixture({ organizationId: otherOrg.id }));
    const unverified = await fixture();
    unverified.clerkUser.emailAddresses[0].verification = { status: "unverified" };
    await deniedUnchanged(unverified);
    console.log("PASS conflicting binding, disabled, wrong organization and unverified identity leave rows unchanged");

    stage = "ambiguous identities";
    const multiple = await fixture();
    const second = await fixture();
    multiple.clerkUser.emailAddresses.push(...second.clerkUser.emailAddresses);
    const secondBefore = await state(second);
    await deniedUnchanged(multiple);
    assert.equal(await getReadOnlyCurrentAppContext({ clerkUser: multiple.clerkUser }), null);
    assert.deepEqual(await state(second), secondBefore);
    const variant = await fixture();
    await observer.query("insert into users (email) values ($1)", [variant.email.toUpperCase()]);
    await deniedUnchanged(variant);
    const boundElsewhere = await fixture();
    await observer.query("insert into users (email, clerk_user_id) values ($1, $2)",
      [`${marker}-elsewhere@example.test`, boundElsewhere.clerkUser.id]);
    await deniedUnchanged(boundElsewhere);
    console.log("PASS multiple verified-email candidates, case collision and Clerk ID owned by another local row");

    stage = "prior-state compatibility";
    for (const options of [
      { status: "active" as const },
      { binding: `${marker}-prebound` },
      { status: "active" as const, role: "admin" as const, capability: true, binding: `${marker}-admin` },
    ]) {
      const prior = await fixture(options);
      const result = await resolve(prior.clerkUser);
      assert.equal(result?.membershipStatus, "active");
      assert.equal(result?.membershipRole, options.role ?? "standard");
      assert.equal(result?.membershipCanRevealSensitiveData, options.capability ?? false);
    }
    console.log("PASS existing active/unbound, prebound/invited and active Admin/capability compatibility");

    stage = "rollback and commit ambiguity";
    const rolledBack = await fixture();
    const rolledBackBefore = await state(rolledBack);
    const beforeCommitFailure = intercept(writer, async (text, execute) => {
      if (text.startsWith("update organization_memberships")) throw new Error("Synthetic activation failure");
      return execute();
    });
    assert.equal(await resolveFirstLoginAppContext({ clerkUser: rolledBack.clerkUser,
      expectedContext: (await readCommitted(rolledBack.clerkUser))!,
      database: beforeCommitFailure, readCommitted: () => readCommitted(rolledBack.clerkUser) }), null);
    assert.deepEqual(await state(rolledBack), rolledBackBefore, "Binding must roll back with activation.");
    assert.equal((await resolve(rolledBack.clerkUser))?.membershipStatus, "active");

    const lost = await fixture();
    let lostCommit = false;
    const lostResponse = intercept(writer, async (text, execute) => {
      const result = await execute();
      if (text === "commit") { lostCommit = true; throw new Error("Synthetic lost COMMIT response"); }
      return result;
    });
    const recovered = await resolveFirstLoginAppContext({ clerkUser: lost.clerkUser,
      expectedContext: (await readCommitted(lost.clerkUser))!,
      database: lostResponse, readCommitted: () => readCommitted(lost.clerkUser) });
    assert.equal(lostCommit, true);
    assert.equal(recovered?.userId, lost.userId);
    assert.equal((await state(lost))[0].clerk_user_id, lost.clerkUser.id);
    assert.equal((await state(lost))[0].status, "active");
    assert.ok((await state(lost))[0].first_joined_at, "Lost COMMIT response retains atomic join fact.");
    await assert.rejects(resolve(lost.clerkUser, writer, async () => { throw new Error("Readback unavailable"); }), /Readback unavailable/);
    assert.equal(await resolve(lost.clerkUser, writer, async () => ({ ...recovered!, membershipId: randomUUID() })), null);
    console.log("PASS atomic rollback, retry, committed-but-response-lost recovery, unavailable/mismatched readback denial");

    // Winner commits a protected change while login is demonstrably waiting on
    // its lock. Independent pinned sessions, not Promise.all on a shared client.
    const { rows: [{ pid: writerPid }] } = await writer.query("select pg_backend_pid() as pid");
    for (const change of ["disable", "binding", "organization"] as const) {
      stage = `concurrent ${change} wins`;
      const race = await fixture();
      await competitor.query("begin");
      if (change === "binding") {
        await competitor.query("update users set clerk_user_id = $1 where id = $2", [`${marker}-winner`, race.userId]);
      } else if (change === "disable") {
        await competitor.query("update organization_memberships set status = 'disabled' where id = $1", [race.membershipId]);
      } else {
        await competitor.query("update organization_memberships set organization_id = $1 where id = $2", [otherOrg.id, race.membershipId]);
      }
      const pending = resolve(race.clerkUser);
      try { await waitForBlocked(writerPid); }
      finally { await competitor.query("commit"); }
      assert.equal(await pending, null);
      const final = (await state(race))[0];
      assert.equal(final.clerk_user_id, change === "binding" ? `${marker}-winner` : null);
      assert.equal(final.status, change === "disable" ? "disabled" : "invited");
      assert.equal(final.organization_id, change === "organization" ? otherOrg.id : internalOrg.id);
    }
    console.log("PASS lock-controlled concurrent disable, conflicting binding and organization move win");

    stage = "parallel first logins of the same identity";
    const parallel = await fixture();
    const parallelExpected = (await readCommitted(parallel.clerkUser))!;
    const firstLocked = barrier();
    const releaseFirst = barrier();
    let serializationLoser = false;
    const first = resolveFirstLoginAppContext({
      clerkUser: parallel.clerkUser, expectedContext: parallelExpected,
      database: intercept(writer, async (text, execute) => {
        const result = await execute();
        if (text.includes("for update of u, m")) { firstLocked.release(); await releaseFirst.reached; }
        return result;
      }),
      readCommitted: () => readCommitted(parallel.clerkUser),
    });
    await Promise.race([firstLocked.reached, first.then(() => assert.fail("First login missed its lock barrier."))]);
    const { rows: [{ pid: secondPid }] } = await competitor.query("select pg_backend_pid() as pid");
    const secondLogin = resolveFirstLoginAppContext({
      clerkUser: parallel.clerkUser, expectedContext: parallelExpected,
      database: intercept(competitor, async (_text, execute) => {
        try { return await execute(); }
        catch (error) { serializationLoser = (error as { code?: string }).code === "40001"; throw error; }
      }),
      readCommitted: () => readCommitted(parallel.clerkUser),
    });
    try { await waitForBlocked(secondPid); }
    finally { releaseFirst.release(); }
    assert.equal((await first)?.userId, parallel.userId);
    assert.equal((await secondLogin)?.userId, parallel.userId);
    assert.equal(serializationLoser, true);
    assert.equal((await state(parallel))[0].clerk_user_id, parallel.clerkUser.id);
    assert.equal((await state(parallel))[0].status, "active");
    assert.ok((await state(parallel))[0].first_joined_at);
    console.log("PASS parallel same-identity login reconciles the serialization loser to the committed winner");

    // Reverse lock order: login owns the lock; disable queues behind it and
    // commits before readback. The writer must return denied, never its old row.
    stage = "login commits before disable/readback";
    const reverse = await fixture();
    const locked = barrier();
    const releaseWriter = barrier();
    const held = intercept(writer, async (text, execute) => {
      const result = await execute();
      if (text.includes("for update of u, m")) { locked.release(); await releaseWriter.reached; }
      return result;
    });
    const { rows: [{ pid: competitorPid }] } = await competitor.query("select pg_backend_pid() as pid");
    const disableDone = barrier();
    const pending = resolveFirstLoginAppContext({ clerkUser: reverse.clerkUser, database: held,
      expectedContext: (await readCommitted(reverse.clerkUser))!,
      readCommitted: async () => { await disableDone.reached; return readCommitted(reverse.clerkUser); } });
    await Promise.race([
      locked.reached,
      pending.then(() => assert.fail("Login returned before reaching its lock barrier.")),
    ]);
    const disabling = competitor.query("update organization_memberships set status = 'disabled' where id = $1", [reverse.membershipId]);
    try { await waitForBlocked(competitorPid); }
    finally { releaseWriter.release(); }
    try { assert.equal((await disabling).rowCount, 1); }
    finally { disableDone.release(); }
    assert.equal(await pending, null);
    const reverseFinal = (await state(reverse))[0];
    assert.equal(reverseFinal.clerk_user_id, reverse.clerkUser.id);
    assert.equal(reverseFinal.status, "disabled");
    assert.deepEqual(await state(untouched), untouchedBefore);
    assert.deepEqual((await observer.query("select id, name, slug, updated_at::text from organizations where id = $1", [internalOrg.id])).rows, [internalOrg]);
    console.log("PASS post-commit disable denies access; unrelated user and organization unchanged");
  } finally {
    await writer.query("rollback").catch(() => undefined);
    await competitor.query("rollback").catch(() => undefined);
    // Derive cleanup from the run marker, including inserts whose result was lost.
    const membershipIds = (await observer.query(
      "select m.id from organization_memberships m join users u on u.id = m.user_id where lower(u.email) like $1", [scope],
    )).rows.map((row) => row.id);
    await observer.query("delete from users where lower(email) like $1", [scope]);
    await observer.query("delete from organizations where slug = $1", [marker]);
    assert.equal((await observer.query("select id from users where lower(email) like $1", [scope])).rowCount, 0);
    assert.equal((await observer.query("select id from organizations where slug = $1", [marker])).rowCount, 0);
    assert.equal((await observer.query("select id from organization_memberships where id = any($1::uuid[])", [membershipIds])).rowCount, 0);
    console.log("Cleanup verified: zero scoped user/membership/organization residue.");
    writer.release(); competitor.release(); observer.release();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(`First-login integration failed at ${stage}.`);
  if (error instanceof assert.AssertionError) console.error(error);
  else if (error instanceof Error) {
    console.error(error.stack?.split("\n").filter((line) => line.trim().startsWith("at ")).join("\n"));
    const cause = error.cause as { code?: string } | undefined;
    console.error("Database error code:", cause?.code);
  }
  process.exitCode = 1;
});
