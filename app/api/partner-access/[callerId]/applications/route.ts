import { partnerInspectionApi } from "@/modules/applications-api/inspection";
import { listInspectionApplications } from "@/modules/applications-api/inspection-queries";
import { apiResponse } from "@/modules/applications-api/transport";
export const dynamic = "force-dynamic";
export async function GET(request: Request, { params }: { params: Promise<{ callerId: string }> }) {
  return partnerInspectionApi(request, (await params).callerId, async (db, target, _actor, context) => apiResponse({
    identity: { organizationId: target.organizationId, organizationName: target.organizationName,
      clerkOrganizationId: target.clerkOrganizationId, environment: target.environment, issuer: target.clerkIssuer,
      userId: context.actor.userId, clerkUserId: context.actor.clerkUserId, callerId: target.callerId,
      mode: context.kind === "platform_inspection" ? "inspection" : "partner" },
    applications: await listInspectionApplications(db, target),
  }));
}
