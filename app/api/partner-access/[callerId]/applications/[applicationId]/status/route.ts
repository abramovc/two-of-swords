import { retrieveApplicationStatus } from "@/modules/applications-api/retrieval";
import { partnerInspectionApi } from "@/modules/applications-api/inspection";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ callerId: string; applicationId: string }> }) {
  const params = await context.params;
  return partnerInspectionApi(request, params.callerId, async (db, target, actor) => {
    return retrieveApplicationStatus(db, target, params.applicationId, actor);
  });
}
