import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { DisplayOwnerAssignment } from "./display-owner";
/** Display identity only, inside the existing active-Admin/request receipt transaction. */
export async function assignDisplayOwner(
  db: Database,
  org: string,
  i: DisplayOwnerAssignment,
  reject: (code: "denied" | "conflict") => never,
) {
  if (
    i.owner.kind === "partner" &&
    !(
      await db.query(
        `select 1 from earnings_payees where organization_id=$1 and id=$2 for share`,
        [org, i.owner.id],
      )
    ).rows.length
  )
    return reject("denied");
  if (
    i.owner.kind === "user" &&
    !(
      await db.query(
        `select 1 from organization_memberships where organization_id=$1 and user_id=$2 and status='active' for share`,
        [org, i.owner.id],
      )
    ).rows.length
  )
    return reject("denied");
  const before = (
    await db.query<{
      kind: string | null;
      partnerId: string | null;
      userId: string | null;
      revision: number;
    }>(
      `select display_owner_kind as kind, primary_partner_id as "partnerId",display_owner_user_id as "userId",operational_revision as revision from merchants where organization_id=$1 and id=$2 for update`,
      [org, i.merchantId],
    )
  ).rows[0];
  if (!before) return reject("denied");
  if (
    before.revision !== i.expectedRevision ||
    before.kind !== i.expected.kind ||
    before.partnerId !== i.expected.partnerId ||
    before.userId !== i.expected.userId
  )
    return reject("conflict");
  const partner = i.owner.kind === "partner" ? i.owner.id : null,
    user = i.owner.kind === "user" ? i.owner.id : null;
  if (
    before.kind === i.owner.kind &&
    before.partnerId === partner &&
    before.userId === user
  )
    return { merchantId: i.merchantId, before, after: before, changed: false };
  const after = (
    await db.query(
      `update merchants set display_owner_kind=$3,primary_partner_id=$4,display_owner_user_id=$5,operational_revision=operational_revision+1,updated_at=greatest(updated_at,clock_timestamp()) where organization_id=$1 and id=$2 returning display_owner_kind as kind,primary_partner_id as "partnerId",display_owner_user_id as "userId",operational_revision as revision`,
      [org, i.merchantId, i.owner.kind, partner, user],
    )
  ).rows[0];
  return { merchantId: i.merchantId, before, after, changed: true };
}
/** Operational selectors reuse linked Partner/user identity, without creating a payee or access. */
export async function readDisplayOwnerOptions(db: Database, org: string) {
  const partners = (
    await db.query<{ id: string; name: string; user_id: string | null }>(
      `select id,coalesce(business_name,name) as name,case when user_link_evidence is not null then user_id end as user_id from earnings_payees where organization_id=$1 order by name,id`,
      [org],
    )
  ).rows;
  const users = (
    await db.query<{ id: string; name: string }>(
      `select u.id,coalesce(u.name,u.email) as name from users u join organization_memberships m on m.user_id=u.id where m.organization_id=$1 and m.status='active' order by name,u.id`,
      [org],
    )
  ).rows;
  const linked = new Set(partners.map((p) => p.user_id).filter(Boolean));
  return [
    ...partners.map((p) => ({
      kind: "partner" as const,
      id: p.id,
      name: p.name,
    })),
    ...users
      .filter((u) => !linked.has(u.id))
      .map((u) => ({ kind: "user" as const, ...u })),
    { kind: "company" as const, id: null, name: "Two of Swords" },
    { kind: "unassigned" as const, id: null, name: "Unassigned" },
  ];
}
