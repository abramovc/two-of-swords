import "server-only";
import { sql } from "drizzle-orm";
import { merchants } from "@/db/schema";

/** Independent Merchant access plus the existing active-Application read path.
 * This predicate does not grant access to any Application or its children.
 */
export function merchantVisibility(appContext: {
  organization: { id: string };
  user: { id: string };
}) {
  return sql`${merchants.organizationId} = ${appContext.organization.id}::uuid and exists (
    select 1 from organization_memberships mm
    where mm.organization_id = ${merchants.organizationId} and mm.user_id = ${appContext.user.id}::uuid and mm.status = 'active'
      and (mm.role = 'admin' or ${merchants.ownerUserId} = mm.user_id or ${merchants.assigneeUserId} = mm.user_id
        or exists (select 1 from applications ma where ma.organization_id = ${merchants.organizationId}
          and ma.merchant_id = ${merchants.id} and ma.archived_at is null
          and (ma.owner_user_id = mm.user_id or ma.assignee_user_id = mm.user_id)))
  )`;
}
