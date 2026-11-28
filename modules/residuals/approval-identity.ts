import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { ResidualActor } from "./foundation";
// The authenticated request binding is checked under the same locks as capability.
// Names and emails identify display/evidence only; they never grant approval.
export async function approvalIdentity(
  db: Database,
  actor: ResidualActor,
  lock = false,
) {
  if (!actor.clerkUserId) return null;
  return (
    (
      await db.query<{ name: string }>(
        `select coalesce(u.name,u.email) as name
    from users u join organization_memberships m on m.user_id=u.id
    where m.organization_id=$1 and u.id=$2 and u.clerk_user_id=$3
      and m.status='active' and m.role='admin' and m.can_approve_residuals
      and u.email=lower(btrim(u.email))
      and not exists(select 1 from users other where other.id<>u.id
        and (other.clerk_user_id=u.clerk_user_id or lower(btrim(other.email))=u.email))
    ${lock ? "for share of u,m" : ""}`,
        [actor.organizationId, actor.userId, actor.clerkUserId],
      )
    ).rows[0] ?? null
  );
}
