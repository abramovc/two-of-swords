import { notFound } from "next/navigation";

import { getCurrentAppContext } from "@/lib/app-context";
import {
  createApplicationDocumentsZip,
  getApplicationDocumentDownloadFiles,
} from "@/modules/online-forms/document-downloads";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type ApplicationDocumentsDownloadAllRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(
  _request: Request,
  { params }: ApplicationDocumentsDownloadAllRouteContext,
) {
  const { id } = await params;
  const appContext = await getCurrentAppContext();
  const files = await getApplicationDocumentDownloadFiles({
    appContext,
    applicationId: id,
  });

  if (!files || files.length === 0) {
    notFound();
  }

  const zipResult = await createApplicationDocumentsZip(files);

  if (!zipResult) {
    notFound();
  }

  if (!zipResult.ok) {
    return Response.json(
      {
        error: "document_download_failed",
        failedFileCount: zipResult.failedFileCount,
        failedFiles: zipResult.failedFiles,
        message: "Some visible documents could not be downloaded.",
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
        status: 502,
      },
    );
  }

  return new Response(new Uint8Array(zipResult.zip), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `attachment; filename="application-${id.slice(0, 8)}-documents.zip"`,
      "Content-Length": String(zipResult.zip.length),
      "Content-Type": "application/zip",
    },
  });
}
