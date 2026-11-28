import "server-only";

import * as Sentry from "@sentry/nextjs";
import { sql } from "drizzle-orm";

import { getDb } from "@/db/client";

import { permitsInternalIdentity } from "@/modules/partner-access/internal-boundary";

import { isSandboxWorkspace } from "@/lib/sandbox-workspace";

const DEFAULT_ORGANIZATION_SLUG = "two-of-swords-internal";

export type ClerkUserIdentity = {
  id: string;
  fullName: string | null;
  emailAddresses: Array<{
    emailAddress: string;
    verification?: { status?: string | null } | null;
  }>;
};

export type AppContextLookup = {
  userId: string;
  userEmail: string;
  userName: string | null;
  userClerkUserId: string | null;
  organizationId: string;
  organizationName: string;
  membershipId: string;
  membershipRole: "admin" | "standard";
  membershipStatus: "invited" | "active" | "disabled";
  membershipCanRevealSensitiveData: boolean;
};

export type ReadOnlyCurrentAppContext = {
  user: {
    id: string;
    email: string;
    name: string | null;
  };
  organization: {
    id: string;
    name: string;
  };
  membership: {
    id: string;
    role: "admin" | "standard";
    status: "invited" | "active";
    canRevealSensitiveData: boolean;
  };
};

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function getVerifiedClerkEmails(clerkUser: ClerkUserIdentity) {
  return Array.from(new Set(
    clerkUser.emailAddresses
      .filter(
        (emailAddress) =>
          emailAddress.verification?.status === "verified" &&
          emailAddress.emailAddress.trim().length > 0,
      )
      .map((emailAddress) => normalizeEmail(emailAddress.emailAddress)),
  ));
}

/** Shared identity predicate for preauthorization, locked activation and readback. */
export function appContextLookupQuery(clerkUser: ClerkUserIdentity) {
  const emails = getVerifiedClerkEmails(clerkUser);
  // Keep exact normalized stored-email eligibility. Case/whitespace variants are
  // conflicts to review, not additional identities we silently make eligible.
  return sql`
    select u.id as "userId", u.email as "userEmail", u.name as "userName",
      u.clerk_user_id as "userClerkUserId",
      o.id as "organizationId", o.name as "organizationName",
      m.id as "membershipId", m.role as "membershipRole",
      m.status as "membershipStatus",
      m.can_reveal_sensitive_data as "membershipCanRevealSensitiveData"
    from users u
    join organization_memberships m on m.user_id = u.id
    join organizations o on o.id = m.organization_id
    where o.slug = ${DEFAULT_ORGANIZATION_SLUG}
      and u.email = any(${sql.param(emails)}::text[])
      and (u.clerk_user_id is null or u.clerk_user_id = ${clerkUser.id})
      and not exists (
        select 1 from users other_user
        where other_user.id <> u.id
          and (lower(btrim(other_user.email)) = any(${sql.param(emails)}::text[])
            or other_user.clerk_user_id = ${clerkUser.id})
      )`;
}

function toReadOnlyCurrentAppContext(
  appContext: AppContextLookup,
): ReadOnlyCurrentAppContext {
  return {
    user: {
      id: appContext.userId,
      email: appContext.userEmail,
      name: appContext.userName,
    },
    organization: {
      id: appContext.organizationId,
      name: appContext.organizationName,
    },
    membership: {
      id: appContext.membershipId,
      role: appContext.membershipRole,
      status: appContext.membershipStatus === "invited" ? "invited" : "active",
      canRevealSensitiveData: appContext.membershipCanRevealSensitiveData,
    },
  };
}

export async function findAppContextForClerkUser({
  clerkUser,
  db,
}: {
  clerkUser: ClerkUserIdentity;
  db: ReturnType<typeof getDb>;
}) {
  const verifiedEmails = getVerifiedClerkEmails(clerkUser);

  if (verifiedEmails.length === 0) {
    return { verifiedEmails, appContext: null };
  }

  const { rows } = await db.execute<AppContextLookup>(appContextLookupQuery(clerkUser));

  return { verifiedEmails, appContext: rows.length === 1 ? rows[0] : null };
}

/**
 * Resolves the current internal identity without activating memberships or
 * binding/updating the local user. Use only for pre-write authorization.
 */
export async function getReadOnlyCurrentAppContext({
  clerkUser: suppliedClerkUser,
  db: suppliedDb,
  purpose = "workspace",
}: {
  purpose?: "workspace" | "partner-inspection";
  clerkUser?: ClerkUserIdentity | null;
  db?: ReturnType<typeof getDb>;
} = {}): Promise<ReadOnlyCurrentAppContext | null> {
  if (isSandboxWorkspace() && purpose !== "partner-inspection") return null;
  const clerkUser =
    suppliedClerkUser === undefined
      ? await import("@clerk/nextjs/server").then(({ currentUser }) =>
          currentUser(),
        )
      : suppliedClerkUser;

  if (!clerkUser) {
    return null;
  }

  if (suppliedClerkUser === undefined) {
    const session = await import("@clerk/nextjs/server").then(({ auth }) => auth());
    if (session.userId !== clerkUser.id || !await permitsInternalIdentity(clerkUser.id, session.orgId)) return null;
  } else if (!await permitsInternalIdentity(clerkUser.id)) return null;

  const { appContext } = await findAppContextForClerkUser({
    clerkUser,
    db: suppliedDb ?? getDb(),
  });

  if (
    !appContext ||
    appContext.membershipStatus === "disabled" ||
    (appContext.userClerkUserId && appContext.userClerkUserId !== clerkUser.id)
  ) {
    return null;
  }

  const currentAppContext = toReadOnlyCurrentAppContext(appContext);

  Sentry.setUser({
    id: currentAppContext.user.id,
    email: currentAppContext.user.email,
  });

  return currentAppContext;
}
