import { ApiError } from "@/modules/applications-api/input";
import { normalizeReissueInput, reissueHandoff, REISSUE_MAX_BODY_BYTES } from "@/modules/applications-api/reissue";
import { partnerApi, readCreateBody, apiResponse } from "@/modules/applications-api/transport";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request, context: { params: Promise<{ applicationId: string }> }) {
  return partnerApi(request, "applications:handoff:reissue", "reissue", async (db, target, actor) => {
    if (new URL(request.url).search) throw new ApiError(400, "invalid_request");
    const { applicationId } = await context.params;
    return apiResponse(await reissueHandoff(db, target, actor, applicationId,
      normalizeReissueInput(await readCreateBody(request, REISSUE_MAX_BODY_BYTES))));
  });
}
