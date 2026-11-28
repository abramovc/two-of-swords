import { getCurrentAppContext } from "@/lib/app-context";
import { finalizeFiservApplicationArtifacts } from "@/modules/applications/fiserv-final-artifacts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type FiservArtifactFinalizeRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function POST(
  request: Request,
  { params }: FiservArtifactFinalizeRouteContext,
) {
  const { id } = await params;
  const appContext = await getCurrentAppContext();
  const body = (await request.json().catch(() => ({}))) as {
    useSyntheticEvidence?: unknown;
  };
  const result = await finalizeFiservApplicationArtifacts({
    appContext,
    applicationId: id,
    useSyntheticEvidence: body.useSyntheticEvidence === true,
  });

  return Response.json(result, {
    headers: {
      "Cache-Control": "private, no-store",
    },
    status: result.ok
      ? result.status === "preparing"
        ? 202
        : 200
      : result.status,
  });
}
