import "server-only";
import { visibleMerchantIds } from "@/modules/residuals/published-queries";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { ResidualActor } from "@/modules/residuals/foundation";
import type {
  PartnerRow,
  PartnerDetail,
  TermRow,
  DocumentRow,
} from "./contracts";
import { uuid } from "@/modules/merchants/accounts";
// Recheck persisted membership and verified identity; context role alone is not authority.
export const partnerAccessSql = `exists(select 1 from organization_memberships member join users viewer on viewer.id=member.user_id where member.organization_id=p.organization_id and member.user_id=$2 and member.status='active' and (member.role='admin' or (p.user_id=viewer.id and p.user_link_evidence is not null and viewer.clerk_user_id is not null)))`;
const columns = `p.id,p.name,p.email,p.phone,p.business_name as "businessName",p.kind,p.updated_at::text as stamp,p.user_id as "userId",case when u.id is null then null when m.status='active' then 'Active workspace access' else 'No active workspace access' end as access,(select count(distinct s.merchant_id)::int from residual_term_schedules s left join merchant_accounts a on a.id=s.account_id where s.organization_id=p.organization_id and s.payee_id=p.id and s.merchant_id is not null and exists(select 1 from residual_term_versions committed where committed.schedule_id=s.id) and (s.account_id is null or a.merchant_id=s.merchant_id)) as "merchantCount"`;
const joins = `left join users u on u.id=p.user_id left join organization_memberships m on m.user_id=p.user_id and m.organization_id=p.organization_id`;
export async function readPartners(
  db: Database,
  actor: ResidualActor,
  own = false,
): Promise<PartnerRow[]> {
  return (
    await db.query<PartnerRow>(
      `select ${columns} from earnings_payees p ${joins} where p.organization_id=$1 and ${partnerAccessSql} and ($3::boolean=false or p.user_id=$2) order by lower(p.name),p.id`,
      [actor.organizationId, actor.userId, own],
    )
  ).rows;
}
export async function readPartner(
  db: Database,
  actor: ResidualActor,
  id: string,
): Promise<PartnerDetail | null> {
  if (!uuid(id)) return null;
  const p = (
    await db.query<PartnerRow>(
      `select ${columns} from earnings_payees p ${joins} where p.organization_id=$1 and ${partnerAccessSql} and p.id=$3`,
      [actor.organizationId, actor.userId, id],
    )
  ).rows[0];
  if (!p) return null;
  const admin = !!(
    await db.query(
      `select 1 from organization_memberships where organization_id=$1 and user_id=$2 and status='active' and role='admin'`,
      [actor.organizationId, actor.userId],
    )
  ).rows.length;
  const month = (
    await db.query<{ month: string }>(
      `select date_trunc('month',current_date)::date::text as month`,
    )
  ).rows[0].month;
  const schedule = (
    await db.query<{ id: string; generation: number }>(
      `select id,generation from residual_term_schedules where organization_id=$1 and payee_id=$2 and merchant_id is null and component=$3`,
      [
        actor.organizationId,
        id,
        p.kind === "agent" ? "primary" : "merchant_referral",
      ],
    )
  ).rows[0];
  const terms = schedule
    ? (
        await db.query<TermRow>(
          `select t.id,t.schedule_id as "scheduleId",t.effective_month::text as month,t.generation,(t.low_rate*100)::text as low,(t.moderate_rate*100)::text as moderate,(t.high_rate*100)::text as high,(t.rate*100)::text as rate,case when c.id is not null then 'Cancelled' when exists(select 1 from residual_term_versions newer where newer.schedule_id=t.schedule_id and newer.effective_month=t.effective_month and newer.generation>t.generation) then 'Superseded' when t.id=current_term.id then 'Current' when t.effective_month>$3::date then 'Scheduled' else 'Past' end as status,coalesce(u.name,u.email,'Recorded user') as actor,t.reason,c.reason as "cancellationReason" from residual_term_versions t left join residual_term_cancellations c on c.term_version_id=t.id left join users u on u.id=t.actor_user_id left join lateral residual_effective_term($1,$2,$3::date) current_term on true where t.organization_id=$1 and t.schedule_id=$2 order by t.effective_month desc,t.generation desc`,
          [actor.organizationId, schedule.id, month],
        )
      ).rows
    : [];
  const documents = (
    await db.query<DocumentRow>(
      `select a.id,a.filename,a.manifest as evidence,coalesce(u.name,u.email,'Recorded user') as actor,a.status,a.actor_user_id=$3 as own,a.request_id as "requestId" from residual_artifacts a left join users u on u.id=a.actor_user_id where a.organization_id=$1 and a.payee_id=$2 and a.kind='agreement' and (a.status='committed' or $4) order by a.manifest->>'signedOn' desc nulls last,a.created_at desc`,
      [actor.organizationId, id, actor.userId, admin],
    )
  ).rows;
  const candidates = admin
    ? (
        await db.query<{ id: string; name: string; email: string }>(
          `select u.id,coalesce(u.name,u.email) as name,u.email from users u join organization_memberships m on m.user_id=u.id where m.organization_id=$1 and m.status='active' and u.clerk_user_id is not null and not exists(select 1 from users other where other.id<>u.id and (other.clerk_user_id=u.clerk_user_id or lower(btrim(other.email))=lower(btrim(u.email)))) and not exists(select 1 from earnings_payees other where other.organization_id=$1 and other.user_id=u.id and other.id<>$2) order by lower(coalesce(u.name,u.email))`,
          [actor.organizationId, id],
        )
      ).rows
    : [];
  const merchants = (
    await db.query<PartnerDetail["merchants"][number]>(
      `select merchant.id,coalesce(merchant.display_name,merchant.dba_name,merchant.legal_name,'Merchant') as name,coalesce(jsonb_agg(distinct jsonb_build_object('id',a.id,'provider',a.provider,'kind',a.kind,'identifier',a.identifier,'namespace',a.namespace)) filter(where a.id is not null),'[]'::jsonb) as accounts from residual_term_schedules s join merchants merchant on merchant.id=s.merchant_id and merchant.organization_id=s.organization_id left join merchant_accounts a on (s.account_id is null or a.id=s.account_id) and a.organization_id=s.organization_id and a.merchant_id=s.merchant_id where s.organization_id=$1 and s.payee_id=$2 and exists(select 1 from residual_term_versions committed where committed.schedule_id=s.id) and (s.account_id is null or a.id is not null) group by merchant.id order by name`,
      [actor.organizationId, id],
    )
  ).rows;
  const visible = await visibleMerchantIds(db, actor);
  // These reads span statements. A revoked/relinked viewer or demoted Admin
  // must not receive the privileged snapshot collected before that change.
  const stillAllowed = await db.query(
    `select 1 from earnings_payees p where p.organization_id=$1 and p.id=$3 and ${partnerAccessSql} and exists(select 1 from organization_memberships m where m.organization_id=$1 and m.user_id=$2 and m.status='active' and (m.role='admin')=$4::boolean)`,
    [actor.organizationId, actor.userId, id, admin],
  );
  if (!stillAllowed.rows.length) return null;
  // Standard users receive no other identity candidates or workspace access metadata.
  return {
    partner: {
      ...p,
      ...(!admin
        ? {
            name: p.businessName || p.name,
            email: null,
            phone: null,
            businessName: null,
            userId: null,
            access: null,
            stamp: "",
          }
        : {}),
    },
    admin,
    month,
    scheduleId: schedule?.id ?? null,
    generation: schedule?.generation ?? 0,
    terms,
    documents,
    candidates,
    merchants: merchants.map(m => ({ ...m, canOpenMerchant: visible.has(m.id) })),
  };
}
