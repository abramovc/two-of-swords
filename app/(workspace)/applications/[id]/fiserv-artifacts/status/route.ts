import { notFound } from "next/navigation";

import { getCurrentAppContext } from "@/lib/app-context";
import { getFiservFinalArtifactStatus } from "@/modules/applications/fiserv-final-artifacts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type FiservArtifactStatusRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(
  _request: Request,
  { params }: FiservArtifactStatusRouteContext,
) {
  const { id } = await params;
  const appContext = await getCurrentAppContext();
  const status = await getFiservFinalArtifactStatus({
    appContext,
    applicationId: id,
  });

  if (!status) {
    notFound();
  }

  return Response.json(status, {
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}
