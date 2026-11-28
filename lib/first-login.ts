import "server-only";

import { Pool } from "@neondatabase/serverless";
import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

import { getDb } from "@/db/client";
import {
  appContextLookupQuery,
  findAppContextForClerkUser,
  getVerifiedClerkEmails,
  type AppContextLookup,
  type ClerkUserIdentity,
} from "@/lib/read-only-app-context";

type FirstLoginDatabase = {
  query<Row extends Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: Row[]; rowCount: number | null }>;
};

export type ActiveAppContextLookup = AppContextLookup & {
  membershipStatus: "active";
};

function sameIdentity(left: AppContextLookup, right: AppContextLookup) {
  return left.userId === right.userId && left.userEmail === right.userEmail &&
    left.membershipId === right.membershipId && left.organizationId === right.organizationId;
}

/** The product writer. readCommitted must use a fresh, independent DB snapshot. */
export async function resolveFirstLoginAppContext({
  clerkUser,
  expectedContext,
  database,
  readCommitted,
}: {
  clerkUser: ClerkUserIdentity;
  expectedContext: AppContextLookup;
  database: FirstLoginDatabase;
  readCommitted: () => Promise<AppContextLookup | null>;
}): Promise<ActiveAppContextLookup | null> {
  if (getVerifiedClerkEmails(clerkUser).length === 0) return null;

  try {
    await database.query("begin isolation level serializable");
    const lookup = new PgDialect().sqlToQuery(
      sql`${appContextLookupQuery(clerkUser)} for update of u, m for share of o`,
    );
    const { rows } = await database.query<AppContextLookup>(lookup.sql, lookup.params);
    if (rows.length !== 1 || !sameIdentity(rows[0], expectedContext) ||
        !["invited", "active"].includes(rows[0].membershipStatus)) {
      await database.query("rollback");
      return null;
    }
    const candidate = rows[0];

    // Locks protect the joined authority; predicates also express the permitted
    // transition. No role, capability, email or organization is written here.
    if (!candidate.userClerkUserId || candidate.userName !== clerkUser.fullName) {
      const user = await database.query(
        `update users set clerk_user_id = $1, name = $2, updated_at = now()
         where id = $3 and email = $4
           and (clerk_user_id is null or clerk_user_id = $1)
         returning id`,
        [clerkUser.id, clerkUser.fullName, candidate.userId, candidate.userEmail],
      );
      if (user.rowCount !== 1) throw new Error("First-login binding changed.");
    }

    if (candidate.membershipStatus === "invited") {
      const membership = await database.query(
        `update organization_memberships set status = 'active', updated_at = now(),
           first_joined_at = coalesce(first_joined_at, now())
         where id = $1 and user_id = $2 and organization_id = $3
           and status = 'invited'
         returning id`,
        [candidate.membershipId, candidate.userId, candidate.organizationId],
      );
      if (membership.rowCount !== 1) throw new Error("First-login membership changed.");
    }
    await database.query("commit");
  } catch {
    // A failed command/COMMIT response does not prove rollback. Rollback only
    // releases a transaction that is still open; never undo a committed grant.
    await database.query("rollback").catch(() => undefined);
  }

  // Always verify persisted authority, even after an acknowledged commit. A
  // lost result can authorize only this same user/membership/org, already bound
  // and active. This also reconciles a serialization loser when a parallel
  // first login bound the same identity. Unavailable readback throws.
  const committed = await readCommitted();
  if (
    !committed ||
    !sameIdentity(committed, expectedContext) ||
    committed.userClerkUserId !== clerkUser.id ||
    committed.membershipStatus !== "active"
  ) return null;

  return { ...committed, membershipStatus: "active" };
}

export async function activateAppContextForClerkUser(
  clerkUser: ClerkUserIdentity,
): Promise<ActiveAppContextLookup | null> {
  if (getVerifiedClerkEmails(clerkUser).length === 0) return null;
  const readCommitted = async () => (await findAppContextForClerkUser({
    clerkUser,
    db: getDb(),
  })).appContext;
  const current = await readCommitted();
  if (!current || current.membershipStatus === "disabled") return null;
  // Established, unchanged sessions need only the authoritative read. Reserve
  // the connected transaction for binding, activation or a name update.
  if (
    current.membershipStatus === "active" &&
    current.userClerkUserId === clerkUser.id &&
    current.userName === clerkUser.fullName
  ) return { ...current, membershipStatus: "active" };

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set.");

  // neon-http cannot run an interactive transaction. Match the existing
  // connected-Pool transaction pattern; readback uses the separate HTTP client.
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  pool.on("error", () => undefined);
  try {
    const client = await pool.connect();
    try {
      return await resolveFirstLoginAppContext({
        clerkUser,
        expectedContext: current,
        database: client,
        readCommitted,
      });
    } finally {
      client.release();
    }
  } finally {
    await pool.end().catch(() => undefined);
  }
}
