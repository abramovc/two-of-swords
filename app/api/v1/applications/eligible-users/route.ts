import { eligibleUsers } from "@/modules/applications-api/service";
import { partnerApi, apiResponse } from "@/modules/applications-api/transport";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return partnerApi(request, "applications:eligible-users:read", "read", async (db, target) =>
    apiResponse(await eligibleUsers(db, target, new URL(request.url))));
}
