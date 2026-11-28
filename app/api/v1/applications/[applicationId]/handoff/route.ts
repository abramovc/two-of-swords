import { ApiError } from "@/modules/applications-api/input";
import { handoffProjection } from "@/modules/applications-api/service";
import { partnerApi, apiResponse } from "@/modules/applications-api/transport";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ applicationId: string }> }) {
  return partnerApi(request, "applications:read", "read", async (db, target) => {
    if (new URL(request.url).search) throw new ApiError(400, "invalid_request");
    const { applicationId } = await context.params;
    return apiResponse(await handoffProjection(db, target, applicationId));
  });
}
