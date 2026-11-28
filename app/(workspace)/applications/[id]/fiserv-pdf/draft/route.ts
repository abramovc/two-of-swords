import { notFound } from "next/navigation";

import { generateFiservApplicationDraftPdf } from "@/modules/applications/fiserv-pdf-generation/application-draft";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type FiservDraftPdfRouteContext = {
  params: Promise<{
    id: string;
  }>;
};

function getContentDisposition(filename: string) {
  const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, "-");

  return `attachment; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`;
}

export async function GET(
  _request: Request,
  { params }: FiservDraftPdfRouteContext,
) {
  const { id } = await params;
  const result = await generateFiservApplicationDraftPdf({ applicationId: id });

  if (!result.ok) {
    if (result.status === 404) {
      notFound();
    }

    const headers = new Headers({
      "Cache-Control": "private, no-store",
      "Content-Type": "text/plain; charset=utf-8",
    });

    if (result.code) {
      headers.set("X-Fiserv-Draft-Error-Code", result.code);
    }

    return new Response(result.message, {
      headers,
      status: result.status,
    });
  }

  return new Response(Buffer.from(result.output.pdfBytes), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": getContentDisposition(result.output.filename),
      "Content-Length": String(result.output.pdfBytes.byteLength),
      "Content-Type": "application/pdf",
    },
  });
}
