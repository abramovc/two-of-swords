import { getCurrentAppContext } from "@/lib/app-context";
import { voidFiservFinalArtifactVersion } from "@/modules/applications/fiserv-final-artifacts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type FiservArtifactVoidRouteContext = {
  params: Promise<{
    id: string;
    artifactVersionId: string;
  }>;
};

export async function POST(
  _request: Request,
  { params }: FiservArtifactVoidRouteContext,
) {
  const { id, artifactVersionId } = await params;
  const appContext = await getCurrentAppContext();
  const result = await voidFiservFinalArtifactVersion({
    appContext,
    applicationId: id,
    artifactVersionId,
  });

  return Response.json(result, {
    headers: {
      "Cache-Control": "private, no-store",
    },
    status: result.ok ? 200 : result.status,
  });
}
