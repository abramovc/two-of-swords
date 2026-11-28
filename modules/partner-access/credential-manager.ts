import "server-only";
import { auth, clerkClient } from "@clerk/nextjs/server";
import type { PoolClient } from "@neondatabase/serverless";
import { getPartnerRuntime } from "./runtime";
import { hasProductionApproval, lockCaller, partnerTransaction, PartnerAccessDenied,
  type CallerAuthority } from "./authority";

export type CredentialManager = {
  target: CallerAuthority;
  userId: string | null;
  principalId?: string;
  clerkUserId: string;
};

/** Separate from read/inspection authority: disabled use must not trap revocation. */
export async function withCredentialManager<T>(callerId: string, purpose: "issue" | "manage",
  run: (db: PoolClient, manager: CredentialManager, recheck: () => Promise<void>) => Promise<T>): Promise<T> {
  const runtime = getPartnerRuntime();
  const session = await auth({ acceptsToken: "session_token" });
  if (!runtime || !session.userId || session.sessionClaims?.iss !== runtime.issuer) throw new PartnerAccessDenied();
  const provider = await clerkClient();
  const clerkUserId = session.userId;
  return partnerTransaction(async db => {
    // One operation at a time, including provider reconciliation, per caller.
    await db.query("select pg_advisory_xact_lock(hashtextextended($1, 906))", [callerId]);
    const personal = await db.query("select id from partner_personal_integrations where caller_id=$1", [callerId]);
    if (personal.rows.length) throw new PartnerAccessDenied();
    const target = await lockCaller(db, callerId, runtime, purpose === "manage");
    if (session.orgId && session.orgId !== target.clerkOrganizationId) throw new PartnerAccessDenied();
    const { rows } = await db.query<{ userId: string }>(`select u.id as "userId"
      from partner_engineer_admissions a join users u on u.id = a.user_id
      where a.binding_id = $1 and a.enabled and u.clerk_user_id = $2
      for share of a, u`, [target.bindingId, clerkUserId]);
    if (rows.length !== 1) throw new PartnerAccessDenied();
    const recheck = async () => {
      const user = await provider.users.getUser(clerkUserId);
      const membership = await provider.organizations.getOrganizationMembershipList({
        organizationId: target.clerkOrganizationId, userId: [clerkUserId], limit: 2,
      });
      if (user.id !== clerkUserId || user.banned || user.locked || membership.totalCount !== 1 ||
        membership.data.length !== 1 || membership.data[0].organization.id !== target.clerkOrganizationId ||
        membership.data[0].publicUserData?.userId !== clerkUserId || membership.data[0].role !== "org:admin" ||
        (purpose === "issue" && !hasProductionApproval(target))) throw new PartnerAccessDenied();
    };
    await recheck();
    return run(db, { target, userId: rows[0].userId, clerkUserId }, recheck);
  });
}
