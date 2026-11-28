import "server-only";

import { randomUUID } from "node:crypto";
import { Client, Pool } from "@neondatabase/serverless";
import { PgDialect } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { parseInviteUserInput, type InviteUserResult } from "@/lib/invite-user-contract";
import { createInviteProvider, type InviteProvider, type InviteProviderSnapshot } from "@/lib/invite-user-provider";
import { appContextLookupQuery, getVerifiedClerkEmails, type AppContextLookup, type ClerkUserIdentity } from "@/lib/read-only-app-context";

export type InviteDatabase = {
  query<Row extends Record<string, unknown>>(text: string, values?: unknown[]):
    Promise<{ rows: Row[]; rowCount: number | null }>;
};
type InviteConnection = InviteDatabase & { release(): void };
export type InviteDispatchSession = InviteDatabase & { close(): Promise<void> };
export type InviteDependencies = {
  database: InviteDatabase;
  connect(): Promise<InviteConnection>;
  connectDispatch(): Promise<InviteDispatchSession>;
  provider: InviteProvider;
};
type TargetUser = { id: string; email: string; name: string | null; clerk_user_id: string | null };
type TargetMembership = {
  id: string; user_id: string; organization_id: string; role: string;
  status: string; can_reveal_sensitive_data: boolean;
};
type LocalState = { actor: AppContextLookup; users: TargetUser[]; memberships: TargetMembership[] };

export class InviteAuthorizationError extends Error {
  constructor() { super("Active Admin access is required."); }
}

/** Session locks require a direct backend, never transaction-mode PgBouncer. */
export async function connectInviteDispatch(databaseUrl: string): Promise<InviteDispatchSession> {
  const direct = new URL(databaseUrl);
  if (!["postgres:", "postgresql:"].includes(direct.protocol) || !direct.hostname.endsWith(".neon.tech")) {
    throw new Error("Invitation coordination requires a direct Neon connection.");
  }
  direct.hostname = direct.hostname.replace(/-pooler\./, ".");
  const client = new Client({ connectionString: direct.toString(), connectionTimeoutMillis: 5000, query_timeout: 12000 });
  let lost = false;
  let ended = false;
  let closing: Promise<void> | undefined;
  const close = () => closing ??= ended ? Promise.resolve() : new Promise<void>((resolve, reject) => {
    // Register before end(): this driver can emit end synchronously on a broken
    // socket, and its own second end() promise need not settle after that event.
    client.once("end", resolve);
    client.end().then(resolve, reject);
  });
  client.on("error", () => { lost = true; });
  client.on("end", () => { lost = true; ended = true; });
  try {
    await client.connect();
    return {
      query: (text, values) => {
        if (lost) throw new Error("Invitation coordination was lost.");
        return client.query(text, values);
      },
      // Closing this dedicated session releases its locks, including when an
      // acquisition result is lost. It is never returned to a pool for reuse.
      close,
    };
  } catch (error) {
    await close().catch(() => undefined);
    throw error;
  }
}

async function actorContext(database: InviteDatabase, identity: ClerkUserIdentity, lock: boolean) {
  const statement = new PgDialect().sqlToQuery(lock
    ? sql`${appContextLookupQuery(identity)} for share of u, m, o`
    : appContextLookupQuery(identity));
  const { rows } = await database.query<AppContextLookup>(statement.sql, statement.params);
  if (rows.length !== 1 || rows[0].membershipRole !== "admin" ||
      rows[0].membershipStatus !== "active" || rows[0].userClerkUserId !== identity.id) {
    throw new InviteAuthorizationError();
  }
  return rows[0];
}

async function readLocal(database: InviteDatabase, identity: ClerkUserIdentity, email: string, lock = false): Promise<LocalState> {
  const actor = await actorContext(database, identity, lock);
  const { rows: users } = await database.query<TargetUser>(
    `select id, email, name, clerk_user_id from users where lower(btrim(email)) = $1${lock ? " for update" : ""}`,
    [email],
  );
  const { rows: memberships } = await database.query<TargetMembership>(
    `select id, user_id, organization_id, role, status, can_reveal_sensitive_data
     from organization_memberships where user_id = any($1::uuid[])${lock ? " for update" : ""}`,
    [users.map((user) => user.id)],
  );
  return { actor, users, memberships };
}

function localKind(state: LocalState, email: string): "new" | "ready" | "member" | "review" {
  const [user] = state.users;
  const [membership] = state.memberships;
  if (!state.users.length && !state.memberships.length) return "new";
  if (state.users.length !== 1 || user.email !== email || state.memberships.length > 1) return "review";
  if (!membership) return user.clerk_user_id === null ? "new" : "review";
  if (membership.organization_id !== state.actor.organizationId) return "review";
  if (membership.status === "active" && user.clerk_user_id && ["admin", "standard"].includes(membership.role)) return "member";
  if (membership.status === "invited" && membership.role === "standard" &&
      !membership.can_reveal_sensitive_data && user.clerk_user_id === null) return "ready";
  return "review";
}

async function classify(
  database: InviteDatabase, local: LocalState, provider: InviteProviderSnapshot, email: string,
): Promise<"create" | "member" | "invited" | "review"> {
  const kind = localKind(local, email);
  if (kind === "review") return "review";
  if (provider.users.length) {
    if (kind !== "member" || provider.users.length !== 1) return "review";
    const user = provider.users[0];
    if (user.banned || user.locked || user.id !== local.users[0].clerk_user_id ||
        !getVerifiedClerkEmails(user).includes(email)) return "review";
    // Reuse verified-email admission's unambiguous all-verified-alias predicate. A provider ID or
    // matching primary email alone does not prove healthy Two of Swords membership.
    const statement = new PgDialect().sqlToQuery(appContextLookupQuery(user));
    const { rows } = await database.query<AppContextLookup>(statement.sql, statement.params);
    return rows.length === 1 && rows[0].userId === local.users[0].id &&
      rows[0].membershipId === local.memberships[0].id && rows[0].membershipStatus === "active" &&
      rows[0].userClerkUserId === user.id ? "member" : "review";
  }
  if (kind === "member") return "review";
  const pending = provider.invitations.filter((invitation) => invitation.status === "pending" && !invitation.revoked);
  if (pending.length === 1 && kind === "ready") return "invited";
  // Pending without coherent local access, multiple pending, or terminal-only
  // history belongs to Clerk/operator review. Never repair deliberate removal.
  if (provider.invitations.length) return "review";
  return "create";
}

function sameTarget(expected: LocalState, current: LocalState) {
  return expected.actor.userId === current.actor.userId &&
    expected.actor.membershipId === current.actor.membershipId &&
    expected.actor.organizationId === current.actor.organizationId &&
    expected.users[0]?.id === current.users[0]?.id &&
    expected.memberships[0]?.id === current.memberships[0]?.id;
}

async function provision(
  identity: ClerkUserIdentity, input: { name: string; email: string },
  initial: LocalState, dependencies: InviteDependencies,
): Promise<LocalState | InviteUserResult> {
  const client = await dependencies.connect();
  let expected: LocalState | undefined;
  let failed = false;
  try {
    await client.query("begin isolation level serializable");
    await client.query("select pg_advisory_xact_lock(hashtextextended($1, 676))", [input.email]);
    const current = await readLocal(client, identity, input.email, true);
    if (!sameTarget(initial, current) || !["new", "ready"].includes(localKind(current, input.email))) {
      await client.query("rollback");
      return { status: "review" };
    }
    if (!current.users.length) {
      const id = randomUUID();
      await client.query("insert into users (id, email, name, clerk_user_id) values ($1, $2, $3, null)", [id, input.email, input.name]);
      current.users.push({ id, email: input.email, name: input.name, clerk_user_id: null });
    }
    if (!current.memberships.length) {
      const id = randomUUID();
      await client.query(
        `insert into organization_memberships (id, user_id, organization_id, role, status, can_reveal_sensitive_data)
         values ($1, $2, $3, 'standard', 'invited', false)`,
        [id, current.users[0].id, current.actor.organizationId],
      );
      current.memberships.push({ id, user_id: current.users[0].id, organization_id: current.actor.organizationId,
        role: "standard", status: "invited", can_reveal_sensitive_data: false });
    }
    expected = current;
    const written = await readLocal(client, identity, input.email, true);
    if (!sameTarget(current, written) || localKind(written, input.email) !== "ready") throw new Error("Local invitation state changed.");
    await client.query("commit");
  } catch (error) {
    failed = true;
    await client.query("rollback").catch(() => undefined);
    if (error instanceof InviteAuthorizationError) throw error;
  } finally {
    client.release();
  }
  // This independent connection/snapshot is mandatory after *both* acknowledged
  // and ambiguous commits. An exception never authorizes send or compensation.
  const committed = await readLocal(dependencies.database, identity, input.email);
  if (expected && sameTarget(expected, committed) && localKind(committed, input.email) === "ready") return committed;
  if (failed && localKind(committed, input.email) === "new") return { status: "error" };
  return { status: "review" };
}

/** Actual product operation. Tests may substitute only provider/connection seams. */
export async function executeInviteUser(
  identity: ClerkUserIdentity | null, value: unknown, dependencies: InviteDependencies,
): Promise<InviteUserResult> {
  if (!identity) throw new InviteAuthorizationError();
  // Authorization deliberately precedes validation and every target/provider read.
  await actorContext(dependencies.database, identity, false);
  const input = parseInviteUserInput(value);
  if (!input) return { status: "review" };
  let local: LocalState;
  let dispatch: InviteDispatchSession | undefined;
  try {
    local = await readLocal(dependencies.database, identity, input.email);
    if (localKind(local, input.email) === "review") return { status: "review" };
    const before = await dependencies.provider.inspect(input.email);
    const outcome = await classify(dependencies.database, local, before, input.email);
    if (outcome !== "create") return { status: outcome };
    const ready = await provision(identity, input, local, dependencies);
    if ("status" in ready) return ready;
    local = ready;
    // Local commit/readback precedes this separate, transaction-free session
    // lock. Clerk's ignoreExisting:false does not exclude concurrent POSTs.
    dispatch = await dependencies.connectDispatch();
    await dispatch.query("set lock_timeout = '10s'");
    await dispatch.query("select pg_advisory_lock(hashtextextended($1, 1676))", [input.email]);
    // A waiting caller must observe the preceding caller's provider outcome and
    // fresh authority/access. Never carry its old empty snapshot into POST.
    await actorContext(dependencies.database, identity, false);
    const provider = await dependencies.provider.inspect(input.email);
    const current = await readLocal(dependencies.database, identity, input.email);
    if (!sameTarget(local, current)) return { status: "review" };
    const outcomeNow = await classify(dependencies.database, current, provider, input.email);
    if (outcomeNow !== "create") return { status: outcomeNow };
    if (localKind(current, input.email) !== "ready") return { status: "review" };
    local = current;
    await dispatch.query("select 1"); // Fail closed if the owning session was lost before POST.

    let sendError: unknown;
    try {
      const result = await dependencies.provider.create(input.email);
      if (result?.id && result.emailAddress?.trim().toLowerCase() === input.email &&
          result.status === "pending" && !result.revoked) {
        // Only this acknowledged create correlates the provider receipt to this
        // actor/organization. A pending lookup (including reconciliation after
        // response loss) cannot establish that attribution. This secondary write
        // never changes the confirmed business outcome or authorizes a resend.
        // Reuse the dedicated session's bounded query timeout for capture.
        try {
          await dispatch.query(
            `update organization_memberships m
             set invitation_confirmed_at = now(), invitation_confirmed_by_user_id = $4,
                 invitation_provider_id = $5
             where m.id = $1 and m.user_id = $2 and m.organization_id = $3
               and m.invitation_confirmed_at is null
               and exists (select 1 from users u where u.id = m.user_id and u.email = $6)
               and exists (select 1 from organization_memberships actor
                 where actor.id = $7 and actor.user_id = $4 and actor.organization_id = $3)`,
            [local.memberships[0].id, local.users[0].id, local.actor.organizationId,
              local.actor.userId, result.id, input.email, local.actor.membershipId],
          );
        } catch { /* Secondary capture cannot replace confirmed success. */ }
        return { status: "success" };
      }
    } catch (error) {
      sendError = error;
    }
    // Keep coordination through ambiguous-result reconciliation. Never send
    // twice in one invocation, including after a definite provider rejection.
    await actorContext(dependencies.database, identity, false);
    const reconciledProvider = await dependencies.provider.inspect(input.email);
    const reconciledLocal = await readLocal(dependencies.database, identity, input.email);
    if (!sameTarget(local, reconciledLocal)) return { status: "review" };
    const reconciled = await classify(dependencies.database, reconciledLocal, reconciledProvider, input.email);
    if (reconciled !== "create") return { status: reconciled };
    if (localKind(reconciledLocal, input.email) !== "ready") return { status: "review" };
    const error = sendError as { errors?: Array<{ code?: string }>; retryAfter?: number } | undefined;
    if (error?.errors?.some(({ code }) => code === "duplicate_record" || code === "form_identifier_exists")) {
      return { status: "review" };
    }
    // D3: complete clean reconciliation permits an explicit guarded attempt,
    // without claiming that empty reads prove the original POST never executed.
    const retryAfterSeconds = typeof error?.retryAfter === "number" && Number.isFinite(error.retryAfter)
      ? Math.max(0, Math.min(error.retryAfter, 86400)) : undefined;
    return { status: "error", ...(retryAfterSeconds ? { retryAfterSeconds } : {}) };
  } catch (error) {
    if (error instanceof InviteAuthorizationError) throw error;
    return { status: "review" };
  } finally {
    // Cleanup is not a receipt write or a reason to replace confirmed success.
    await dispatch?.close().catch(() => undefined);
  }
}

export async function inviteUserForIdentity(identity: ClerkUserIdentity | null, value: unknown) {
  if (!identity) throw new InviteAuthorizationError();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) return { status: "error" } as const;
  const pool = new Pool({ connectionString: databaseUrl, max: 2 });
  pool.on("error", () => undefined);
  try {
    return await executeInviteUser(identity, value, {
      database: pool, connect: () => pool.connect(),
      connectDispatch: () => connectInviteDispatch(databaseUrl), provider: createInviteProvider(),
    });
  } finally {
    await pool.end().catch(() => undefined);
  }
}
