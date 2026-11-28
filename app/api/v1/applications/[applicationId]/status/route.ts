import { retrieveApplicationStatus } from "@/modules/applications-api/retrieval";
import { partnerApi } from "@/modules/applications-api/transport";
import { ApiError } from "@/modules/applications-api/input";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ applicationId: string }> }) {
  const params = await context.params;
  return partnerApi(request, "applications:read", "read", async (db, target) => {
    if (new URL(request.url).search) throw new ApiError(400,"invalid_request");
    return retrieveApplicationStatus(db, target, params.applicationId);
  });
}
