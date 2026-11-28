import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { PrimaryPartnerAssignment } from "./primary-partner";

/** Only called inside runResidualMutation's Admin/request-locked transaction.
 * Its immutable receipt is the assignment audit and response-loss recovery.
 */
export async function assignPrimaryPartner(
  db: Database,
  organizationId: string,
  input: PrimaryPartnerAssignment,
  reject: (code: "denied" | "conflict") => never,
) {
  if (input.partnerId && !(await db.query(
    `select id from earnings_payees where id=$1 and organization_id=$2 for share`,
    [input.partnerId, organizationId],
  )).rows.length) return reject("denied");
  const before = (await db.query<{ primaryPartnerId: string | null; revision: number; kind: string | null }>(
    `select display_owner_kind as kind,primary_partner_id as "primaryPartnerId",operational_revision as revision
     from merchants where id=$1 and organization_id=$2 for update`,
    [input.merchantId, organizationId],
  )).rows[0];
  if (!before) return reject("denied");
  if (before.revision !== input.expectedRevision || before.primaryPartnerId !== input.expectedPartnerId)
    return reject("conflict");
  if (before.primaryPartnerId === input.partnerId && (before.kind === null || before.kind === "partner" || before.kind === "unassigned"))
    return { merchantId: input.merchantId, before, after: before, changed: false };
  const after = (await db.query<{ primaryPartnerId: string | null; revision: number; kind: string | null }>(
    `update merchants set primary_partner_id=$3, display_owner_user_id=null, display_owner_kind=case when display_owner_kind is null then null when $3::uuid is null then 'unassigned' else 'partner' end, operational_revision=operational_revision+1,
     updated_at=greatest(updated_at,clock_timestamp()) where id=$1 and organization_id=$2
     returning display_owner_kind as kind,primary_partner_id as "primaryPartnerId",operational_revision as revision`,
    [input.merchantId, organizationId, input.partnerId],
  )).rows[0];
  return { merchantId: input.merchantId, before, after, changed: true };
}
