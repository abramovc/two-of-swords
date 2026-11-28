import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { getPartnerRuntime } from "./runtime";

/** No active Organization may silently fall back to the fixed internal workspace.
 * Known partner identities remain excluded even with a stale/deselected org or
 * disabled admission. Unconfigured deployments do not require the new schema.
 */
export async function permitsInternalIdentity(userId: string, orgId?: string | null) {
  if (orgId) return false;
  const runtime = getPartnerRuntime();
  if (!runtime) return !process.env.PARTNER_ACCESS_ENVIRONMENT?.trim();
  const { rows } = await getDb().execute(sql`
    select a.id from partner_engineer_admissions a
    join users u on u.id = a.user_id
    join partner_bindings b on b.id = a.binding_id
    where u.clerk_user_id = ${userId} and b.clerk_issuer = ${runtime.issuer}
    limit 1
  `);
  return rows.length === 0;
}
