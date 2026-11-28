import { notFound } from "next/navigation";

import { getCurrentAppContext } from "@/lib/app-context";
import {
  getApplicationDocumentDownloadFile,
  getPrivateDocumentStream,
} from "@/modules/online-forms/document-downloads";
import { sanitizeDocumentFilename } from "@/modules/online-forms/document-storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type ApplicationDocumentDownloadRouteContext = {
  params: Promise<{
    id: string;
    documentId: string;
  }>;
};

function getContentDisposition(filename: string) {
  const safeFilename = sanitizeDocumentFilename(filename).replace(/"/g, "");

  return `attachment; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`;
}

export async function GET(
  _request: Request,
  { params }: ApplicationDocumentDownloadRouteContext,
) {
  const { id, documentId } = await params;
  const appContext = await getCurrentAppContext();
  const file = await getApplicationDocumentDownloadFile({
    appContext,
    applicationId: id,
    fileId: documentId,
  });

  if (!file) {
    notFound();
  }

  const stream = await getPrivateDocumentStream(file);

  if (!stream) {
    notFound();
  }

  return new Response(stream, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": getContentDisposition(file.safeDisplayFilename),
      "Content-Length": String(file.sizeBytes),
      "Content-Type": file.mimeType,
    },
  });
}
