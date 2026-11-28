import { normalizeCreateInput, ApiError } from "@/modules/applications-api/input";
import { createOrRecover } from "@/modules/applications-api/service";
import { partnerApi, readCreateBody, apiResponse } from "@/modules/applications-api/transport";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return partnerApi(request, "applications:create", "create", async (db, target) => {
    if (new URL(request.url).search) throw new ApiError(400, "invalid_request");
    const result = await createOrRecover(db, target, normalizeCreateInput(await readCreateBody(request)));
    return apiResponse(result, result.disposition === "created" ? 201 : 200);
  });
}
