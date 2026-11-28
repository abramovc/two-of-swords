import { retrieveApplicationArtifact } from "@/modules/applications-api/retrieval";
import { partnerInspectionApi } from "@/modules/applications-api/inspection";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ callerId: string; applicationId: string; artifactVersionId: string; kind: string }> }) {
  const params = await context.params;
  return partnerInspectionApi(request, params.callerId, async (db, target, actor) => {
    return retrieveApplicationArtifact(db, target, actor, params.applicationId, params.artifactVersionId, params.kind);
  });
}
