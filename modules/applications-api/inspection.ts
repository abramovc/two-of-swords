import "server-only";
import type { PoolClient } from "@neondatabase/serverless";
import { withPartnerInspectionCapability, type PartnerReadContext } from "@/modules/partner-access/context";
import { PartnerAccessDenied, type PartnerTarget } from "@/modules/partner-access/authority";
import type { RetrievalActor } from "./retrieval";
import { ApiError } from "./input";
import { apiErrorResponse, countAttempt } from "./transport";

/** Dedicated JSON/download boundary for 912's future client; never an SSR read model. */
export async function partnerInspectionApi(request: Request, callerId: string,
  run: (db: PoolClient, target: PartnerTarget, actor: RetrievalActor, context: PartnerReadContext) => Promise<Response>) {
  try {
    const query = new URL(request.url).searchParams;
    if ([...query.keys()].some(k => k !== "inspection") || query.getAll("inspection").length > 1 ||
      (query.has("inspection") && query.get("inspection") !== "1")) throw new ApiError(400,"invalid_request");
    return await withPartnerInspectionCapability(callerId,query.get("inspection") === "1" ? "inspection" : "partner",async (db, context) => {
      const limited = await countAttempt(db,context.target,"read");
      if (limited) return apiErrorResponse(limited);
      await db.query("savepoint api_operation");
      try { return await run(db,context.target,{ kind: context.kind === "partner_read" ? "partner_user" : "platform_inspection",
        userId: context.actor.userId,clerkUserId: context.actor.clerkUserId }, context); }
      catch (error) {
        await db.query("rollback to savepoint api_operation");
        return apiErrorResponse(error instanceof ApiError ? error : new ApiError(503,"service_unavailable"));
      }
    });
  } catch (error) {
    return apiErrorResponse(error instanceof ApiError ? error : error instanceof PartnerAccessDenied ?
      new ApiError(403,"capability_denied") : new ApiError(503,"service_unavailable"));
  }
}
