import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import { verifiedBonusUserSql } from "./identity";
import { validBonusMonth, type BonusActor, type BonusRead, type BonusRevision } from "./contracts";

async function lockViewer(db: Database, actor: BonusActor, admin: boolean) {
  return (await db.query(`select u.id from users u join organization_memberships m on m.user_id=u.id
    where m.organization_id=$1 and m.user_id=$2 and u.clerk_user_id=$3 and ${verifiedBonusUserSql}
    ${admin ? "and m.role='admin'" : ""} for share of m,u`, [actor.organizationId, actor.userId, actor.clerkUserId])).rows.length > 0;
}

export async function readBonusEditor(db: Database, actor: BonusActor, month: string): Promise<BonusRead> {
  if (!validBonusMonth(month)) return { ok: false, error: "invalid" };
  try {
    await db.query("begin");
    if (!await lockViewer(db, actor, true)) { await db.query("rollback"); return { ok: false, error: "denied" }; }
    const users = (await db.query<{ id: string; name: string; email: string }>(`select u.id,coalesce(u.name,u.email) as name,u.email
      from users u join organization_memberships m on m.user_id=u.id where m.organization_id=$1 and ${verifiedBonusUserSql}
      and (m.bonus_eligible or exists (select 1 from user_bonus_revisions b
        where b.organization_id=m.organization_id and b.user_id=u.id and b.bonus_month=$2))
      order by lower(coalesce(u.name,u.email)),u.id for share of m,u`, [actor.organizationId,month])).rows;
    const history = (await db.query<BonusRevision & { userId: string }>(`select b.id,b.user_id as "userId",b.revision,b.cents::text,
      (lag(b.cents) over(partition by b.user_id order by b.revision))::text as "beforeCents",
      coalesce(u.name,u.email) as actor,b.created_at::text as "createdAt",b.published_at::text as "publishedAt"
      from user_bonus_revisions b join users u on u.id=b.actor_user_id
      where b.organization_id=$1 and b.bonus_month=$2 order by b.revision desc`, [actor.organizationId, month])).rows;
    await db.query("commit");
    return { ok: true, value: { month, users: users.map(u => ({ ...u, revisions: history.filter(r => r.userId === u.id) })) } };
  } catch { await db.query("rollback").catch(() => undefined); return { ok: false, error: "unavailable" }; }
}

export type PublishedBonus = { id: string; month: string; revision: number; cents: string; publishedAt: string };
/** 946 handoff: actor MUST come from authenticated context. No caller-supplied subject.
 * Null means no publication; zero is a published value. No residual/manual join. */
export async function readLatestPublishedBonus(db: Database, actor: BonusActor): Promise<
  { ok: true; value: PublishedBonus | null } | { ok: false; error: "denied" | "unavailable" }
> {
  try {
    await db.query("begin");
    if (!await lockViewer(db, actor, false)) { await db.query("rollback"); return { ok: false, error: "denied" }; }
    const row = (await db.query<PublishedBonus>(`select id,bonus_month::text as month,revision,cents::text,published_at::text as "publishedAt"
      from user_bonus_revisions where organization_id=$1 and user_id=$2
      order by bonus_month desc,revision desc limit 1`, [actor.organizationId, actor.userId])).rows[0];
    await db.query("commit"); return { ok: true, value: row ?? null };
  } catch { await db.query("rollback").catch(() => undefined); return { ok: false, error: "unavailable" }; }
}
