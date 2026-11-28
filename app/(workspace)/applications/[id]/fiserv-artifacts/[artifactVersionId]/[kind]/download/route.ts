import { notFound } from "next/navigation";

import { getCurrentAppContext } from "@/lib/app-context";
import {
  getFiservFinalArtifactDownload,
  type FiservFinalArtifactDownloadKind,
} from "@/modules/applications/fiserv-final-artifacts";
import { sanitizeDocumentFilename } from "@/modules/online-forms/document-storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type FiservArtifactDownloadRouteContext = {
  params: Promise<{
    id: string;
    artifactVersionId: string;
    kind: string;
  }>;
};

function isDownloadKind(
  value: string,
): value is FiservFinalArtifactDownloadKind {
  return value === "signed_pdf" || value === "esignature_certificate";
}

function getContentDisposition(filename: string) {
  const safeFilename = sanitizeDocumentFilename(filename).replace(/"/g, "");

  return `attachment; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`;
}

export async function GET(
  _request: Request,
  { params }: FiservArtifactDownloadRouteContext,
) {
  const { id, artifactVersionId, kind } = await params;
  if (!isDownloadKind(kind)) {
    notFound();
  }

  const appContext = await getCurrentAppContext();
  const artifact = await getFiservFinalArtifactDownload({
    appContext,
    applicationId: id,
    artifactVersionId,
    kind,
  });

  if (!artifact) {
    notFound();
  }

  return new Response(artifact.bytes, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": getContentDisposition(artifact.safeFilename),
      "Content-Length": String(artifact.sizeBytes),
      "Content-Type": artifact.mimeType,
    },
  });
}
