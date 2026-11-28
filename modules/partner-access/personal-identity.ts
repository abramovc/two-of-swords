import { credentialPhase } from "./credential-timing";
import "server-only";
import { auth, clerkClient } from "@clerk/nextjs/server";
import type { PoolClient } from "@neondatabase/serverless";
import { getReadOnlyCurrentAppContext } from "@/lib/read-only-app-context";
import { partnerTransaction, PartnerAccessDenied, validCallerId } from "./authority";
import { getPartnerRuntime } from "./runtime";
import { callService } from "./personal-service";
import type { ProductionPrincipal } from "./personal-contract";

export function productionIssuer() {
  const issuer = process.env.DEVELOPER_PRODUCTION_ISSUER;
  if (!issuer || !/^https:\/\/[a-zA-Z0-9.-]+$/.test(issuer)) throw new Error("Production identity unavailable");
  return issuer;
}
export function isPrincipal(value: unknown): value is ProductionPrincipal {
  if (!value || typeof value !== "object") return false;
  const p = value as ProductionPrincipal;
  return p.issuer === productionIssuer() && validCallerId(p.userId) && /^user_[a-zA-Z0-9]+$/.test(p.clerkUserId);
}
export function samePrincipal(a: ProductionPrincipal, b: ProductionPrincipal) {
  return a.issuer === b.issuer && a.userId === b.userId && a.clerkUserId === b.clerkUserId;
}
export async function currentProductionPrincipal() {
  const runtime = getPartnerRuntime(), session = await auth({ acceptsToken: "session_token" });
  if (runtime?.environment !== "production" || runtime.issuer !== productionIssuer() || session.sessionClaims?.iss !== runtime.issuer || !session.userId || session.orgId) throw new PartnerAccessDenied();
  const user = await credentialPhase("clerk_user", async () => (await clerkClient()).users.getUser(session.userId!));
  if (user.banned || user.locked) throw new PartnerAccessDenied();
  const context = await credentialPhase("context_read", () => getReadOnlyCurrentAppContext({ clerkUser: user }));
  if (!context || context.membership.status !== "active") throw new PartnerAccessDenied();
  const principal = { issuer: runtime.issuer, userId: context.user.id, clerkUserId: user.id };
  if (!(await productionEligibility(principal)).active) throw new PartnerAccessDenied();
  return principal;
}

export async function productionEligibility(principal: ProductionPrincipal, db?: PoolClient) {
  if (!isPrincipal(principal) || getPartnerRuntime()?.environment !== "production" || getPartnerRuntime()?.issuer !== principal.issuer) throw new PartnerAccessDenied();
  const read = async (connection: PoolClient) => {
    const { rows } = await connection.query<{ active: boolean; admin: boolean; approved: boolean }>(`select
      m.status = 'active' as active, m.role = 'admin' as admin,
      (m.status = 'active' and g.approved_at is not null) as approved
      from users u join organization_memberships m on m.user_id = u.id
      join organizations o on o.id = m.organization_id
      left join partner_personal_grants g on g.user_id = u.id
      where u.id = $1 and u.clerk_user_id = $2 and o.slug = 'two-of-swords-internal'`, [principal.userId, principal.clerkUserId]);
    if (rows.length !== 1) throw new PartnerAccessDenied();
    return rows[0];
  };
  return db ? read(db) : partnerTransaction(read);
}
export async function currentEligibility(owner: ProductionPrincipal) {
  if (!isPrincipal(owner)) throw new PartnerAccessDenied();
  if (getPartnerRuntime()?.environment === "production") return productionEligibility(owner);
  const result = await callService<{ active: boolean; admin: boolean; approved: boolean }>("eligibility", owner);
  if (!result || typeof result.active !== "boolean" || typeof result.admin !== "boolean" || typeof result.approved !== "boolean") throw new Error("Eligibility unavailable");
  return result;
}
export async function authorizePersonal(actor: ProductionPrincipal, owner: ProductionPrincipal, cleanup: boolean, issue: boolean) {
  const actual = await currentEligibility(actor);
  if (!actual.active || (cleanup ? !actual.admin || issue : !samePrincipal(actor, owner))) throw new PartnerAccessDenied();
  const target = samePrincipal(actor, owner) ? actual : await currentEligibility(owner);
  if (!cleanup && !target.active) throw new PartnerAccessDenied();
  if (issue && getPartnerRuntime()?.environment === "production" && !target.approved) throw new PartnerAccessDenied();
  return target;
}
export async function ensurePrincipal(db: PoolClient, source: ProductionPrincipal): Promise<string> {
  if (!isPrincipal(source)) throw new PartnerAccessDenied();
  await db.query(`insert into partner_principals(source_issuer,source_user_id,source_clerk_user_id)
    values($1,$2,$3) on conflict(source_issuer,source_user_id) do nothing`, [source.issuer, source.userId, source.clerkUserId]);
  const { rows } = await db.query(`select id from partner_principals where source_issuer=$1 and source_user_id=$2 and source_clerk_user_id=$3`, [source.issuer,source.userId,source.clerkUserId]);
  if (rows.length !== 1) throw new PartnerAccessDenied(); return rows[0].id;
}
// Applies to new personally owned callers only. Legacy shared callers keep their authority.
export async function assertPersonalCallerEligible(db: PoolClient, callerId: string) {
  const { rows } = await db.query(`select p.source_issuer as issuer, p.source_user_id as "userId", p.source_clerk_user_id as "clerkUserId"
    from partner_personal_integrations i join partner_principals p on p.id=i.owner_principal_id where i.caller_id=$1`, [callerId]);
  if (!rows.length) return;
  const eligibility = await currentEligibility(rows[0]);
  if (!eligibility.active || (getPartnerRuntime()?.environment === "production" && !eligibility.approved)) throw new PartnerAccessDenied();
}
