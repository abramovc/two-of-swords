import { retrieveApplicationArtifact } from "@/modules/applications-api/retrieval";
import { partnerApi } from "@/modules/applications-api/transport";
import { ApiError } from "@/modules/applications-api/input";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ applicationId: string; artifactVersionId: string; kind: string }> }) {
  const params = await context.params;
  return partnerApi(request, "applications:read", "read", async (db, target, actor) => {
    if (new URL(request.url).search) throw new ApiError(400,"invalid_request");
    return retrieveApplicationArtifact(db, target, actor, params.applicationId, params.artifactVersionId, params.kind);
  });
}
