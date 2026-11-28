import "server-only";
import { auth, clerkClient, currentUser } from "@clerk/nextjs/server";
import { getReadOnlyCurrentAppContext } from "@/lib/read-only-app-context";
import { assertPersonalCallerEligible } from "./personal-identity";
import { getPartnerRuntime } from "./runtime";
import {
  hasProductionApproval, lockCaller, partnerTransaction, PartnerAccessDenied,
  type PartnerTarget, type PartnerTransactionBounds,
} from "./authority";

export type PartnerReadContext = {
  kind: "partner_read" | "platform_inspection";
  actor: { userId: string; clerkUserId: string; name: string | null };
  target: PartnerTarget;
};

/** Real Clerk session + current provider membership. No email-based admission,
 * local internal activation, membership fabrication, or fallback on provider error.
 */
async function withResolvedPartnerAccess<T>(callerId: string, mode: "partner" | "inspection",
  purpose: "read" | "issue_credentials", run: (db: import("@neondatabase/serverless").PoolClient, context: PartnerReadContext) => Promise<T>, bounds?: PartnerTransactionBounds): Promise<T> {
  const runtime = getPartnerRuntime();
  if (!runtime) throw new PartnerAccessDenied();
  const session = await auth();
  if (!session.userId || session.sessionClaims?.iss !== runtime.issuer) throw new PartnerAccessDenied();
  const user = await currentUser();
  if (!user || user.id !== session.userId || user.banned || user.locked) throw new PartnerAccessDenied();
  const internal = mode === "inspection" ? await getReadOnlyCurrentAppContext({ purpose: "partner-inspection" }) : null;
  if (mode === "inspection" && (!internal || internal.membership.status !== "active" || purpose !== "read")) {
    throw new PartnerAccessDenied();
  }
  return partnerTransaction(async (db) => {
    const target = await lockCaller(db, callerId, runtime);
    if (mode === "inspection") {
      // Current local membership and grant share-lock with disablement. Never
      // replace the real actor with a target-tenant member or inferred admin.
      const { rows } = await db.query(`select g.id from partner_inspection_grants g
        join organization_memberships m on m.user_id = g.actor_user_id
        join users u on u.id = m.user_id
        join organizations o on o.id = m.organization_id
        where g.caller_id = $1 and g.actor_user_id = $2 and g.enabled
          and m.id = $3 and m.status = 'active' and o.slug = 'two-of-swords-internal'
          and u.clerk_user_id = $4
        for share of g, m, u, o`, [callerId, internal!.user.id, internal!.membership.id, user.id]);
      if (rows.length !== 1) throw new PartnerAccessDenied();
      return run(db, { kind: "platform_inspection", actor: { userId: internal!.user.id, clerkUserId: user.id, name: user.fullName }, target });
    }
    if (session.orgId && session.orgId !== target.clerkOrganizationId) throw new PartnerAccessDenied();
    const { rows } = await db.query<{ userId: string }>(`select u.id as "userId"
      from partner_engineer_admissions a join users u on u.id = a.user_id
      where a.binding_id = $1 and a.enabled and u.clerk_user_id = $2
      for share of a, u`, [target.bindingId, user.id]);
    if (rows.length !== 1) throw new PartnerAccessDenied();
    const provider = await clerkClient();
    const membership = await provider.organizations.getOrganizationMembershipList({
      organizationId: target.clerkOrganizationId, userId: [user.id], limit: 2,
    });
    if (membership.totalCount !== 1 || membership.data.length !== 1 ||
        membership.data[0].organization.id !== target.clerkOrganizationId ||
        membership.data[0].publicUserData?.userId !== user.id) throw new PartnerAccessDenied();
    if (purpose === "issue_credentials" &&
        (membership.data[0].role !== "org:admin" || !hasProductionApproval(target))) throw new PartnerAccessDenied();
    await assertPersonalCallerEligible(db, callerId);
    return run(db, { kind: "partner_read", actor: { userId: rows[0].userId, clerkUserId: user.id, name: user.fullName }, target });
  }, bounds);
}

export async function resolvePartnerAccess(callerId: string, mode: "partner" | "inspection" = "partner",
  purpose: "read" | "issue_credentials" = "read"): Promise<PartnerReadContext> {
  return withResolvedPartnerAccess(callerId, mode, purpose, async (_db, context) => context);
}

/** Purpose-specific retrieval: real actor and current admission locks survive through audit COMMIT. */
export async function withPartnerInspectionCapability<T>(callerId: string, mode: "partner" | "inspection",
  run: (db: import("@neondatabase/serverless").PoolClient, context: PartnerReadContext) => Promise<T>) {
  return withResolvedPartnerAccess(callerId, mode, "read", async (db, context) => {
    const target = await lockCaller(db, callerId, getPartnerRuntime()!);
    if (!hasProductionApproval(target) || !target.capabilities.includes("applications:read")) throw new PartnerAccessDenied();
    return run(db, context);
  }, { lockTimeoutMs: 5000, statementTimeoutMs: 15000 });
}

/** Eligibility only. 906 must reauthorize at issuance; no credential is issued here. */
export async function assertPartnerCredentialIssuance(callerId: string) {
  return resolvePartnerAccess(callerId, "partner", "issue_credentials");
}
