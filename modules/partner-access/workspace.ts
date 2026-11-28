import "server-only";
import { auth } from "@clerk/nextjs/server";
import { getPartnerRuntime } from "./runtime";
import { partnerTransaction, PartnerAccessDenied } from "./authority";
import { withPartnerInspectionCapability } from "./context";

export type SandboxWorkspaceAccess = { kind: "ready"; callerId: string } |
  { kind: "unavailable" | "ambiguous" };

/** Entry discovery only: no admission/ownership creation, internal activation or
 * cached authority. The destination reauthorizes every tab-bound inspection read. */
export async function resolveSandboxWorkspace(): Promise<SandboxWorkspaceAccess> {
  try {
    const runtime = getPartnerRuntime();
    const session = await auth();
    if (runtime?.environment !== "sandbox" || !session.userId || session.sessionClaims?.iss !== runtime.issuer) {
      return { kind: "unavailable" };
    }
    const candidates = await partnerTransaction(async db => (await db.query<{ callerId: string }>(`
      select distinct c.id as "callerId"
      from partner_engineer_admissions a
      join users u on u.id = a.user_id
      join partner_bindings b on b.id = a.binding_id
      join partner_callers c on c.binding_id = b.id
      where u.clerk_user_id = $1 and a.enabled and b.enabled and c.enabled
        and b.environment = $2 and b.clerk_issuer = $3
        and ($4::text is null or b.clerk_organization_id = $4)
        and 'applications:read' = any(c.capabilities)
      order by c.id limit 26`, [session.userId, runtime.environment, runtime.issuer, session.orgId ?? null])).rows);
    // Bound discovery work and fail closed rather than choosing a partial result.
    if (candidates.length > 25) return { kind: "ambiguous" };
    const eligible: string[] = [];
    for (const { callerId } of candidates) {
      try {
        await withPartnerInspectionCapability(callerId, "partner", async () => undefined);
        eligible.push(callerId);
        if (eligible.length > 1) return { kind: "ambiguous" };
      } catch (error) {
        if (!(error instanceof PartnerAccessDenied)) throw error;
      }
    }
    return eligible.length === 1 ? { kind: "ready", callerId: eligible[0] } : { kind: "unavailable" };
  } catch {
    // Provider/database/owner-eligibility outages never fall through internally.
    return { kind: "unavailable" };
  }
}
