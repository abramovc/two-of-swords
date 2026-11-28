import "server-only";
import { partnerTransaction, PartnerAccessDenied } from "./authority";
import { productionEligibility, productionIssuer } from "./personal-identity";
import type { ProductionPrincipal } from "./personal-contract";
export async function setPersonalProductionApproval(actor: ProductionPrincipal, ownerUserId: string, approved: boolean) {
  return partnerTransaction(async db => {
    // Freeze canonical memberships before reading grants, consistent with the disable trigger.
    await db.query(`select m.id from organization_memberships m join organizations o on o.id=m.organization_id
      where m.user_id=any($1::uuid[]) and o.slug='two-of-swords-internal' order by m.id for update of m`,[[actor.userId,ownerUserId]]);
    const admin=await productionEligibility(actor,db);
    if (!admin.active || !admin.admin) throw new PartnerAccessDenied();
    const {rows}=await db.query(`select clerk_user_id from users where id=$1`,[ownerUserId]);
    if (!rows[0]?.clerk_user_id) throw new PartnerAccessDenied();
    const owner={issuer:productionIssuer(),userId:ownerUserId,clerkUserId:rows[0].clerk_user_id};
    if (approved && !(await productionEligibility(owner,db)).active) throw new PartnerAccessDenied();
    await db.query(`insert into partner_personal_grants(user_id,approved_at,approved_by_user_id)
      values($1,case when $2 then now() else null end,case when $2 then $3::uuid else null end)
      on conflict(user_id) do update set approved_at=excluded.approved_at,approved_by_user_id=excluded.approved_by_user_id,updated_at=now()`,[ownerUserId,approved,actor.userId]);
    await db.query(`update partner_bindings b set production_approved_at=g.approved_at,production_approved_by_user_id=g.approved_by_user_id,updated_at=now()
      from partner_callers c join partner_personal_integrations i on i.caller_id=c.id
      join partner_principals p on p.id=i.owner_principal_id join partner_personal_grants g on g.user_id=p.source_user_id
      where c.binding_id=b.id and b.environment='production' and p.source_issuer=$1 and p.source_user_id=$2`,[actor.issuer,ownerUserId]);
    await db.query(`insert into partner_personal_grant_events(user_id,actor_user_id,action) values($1,$2,$3)`,[ownerUserId,actor.userId,approved?'approved':'approval_removed']);
    return {status:'complete'};
  },{lockTimeoutMs:5000,statementTimeoutMs:15000});
}
