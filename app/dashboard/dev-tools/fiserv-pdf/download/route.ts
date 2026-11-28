import { notFound } from "next/navigation";

import { getCurrentAppContext } from "@/lib/app-context";
import { isAdmin } from "@/lib/visibility";
import { generateFiservPdfFromCanonicalValues } from "@/modules/applications/fiserv-pdf-generation";
import {
  buildFiservPdfFixtureValues,
  getFiservPdfFixtureScenario,
} from "@/modules/applications/fiserv-pdf-fixtures";
import { FISERV_PDF_TEMPLATE_IDENTITY } from "@/modules/applications/fiserv-pdf-mapping";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function getContentDisposition(filename: string) {
  const safeFilename = filename.replace(/[^a-zA-Z0-9._-]/g, "-");

  return `attachment; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`;
}

export async function GET(request: Request) {
  const appContext = await getCurrentAppContext();

  if (!isAdmin(appContext)) {
    notFound();
  }

  const requestUrl = new URL(request.url);
  const scenarioId = requestUrl.searchParams.get("scenarioId");
  const scenario = scenarioId ? getFiservPdfFixtureScenario(scenarioId) : null;

  if (!scenario) {
    notFound();
  }

  const output = await generateFiservPdfFromCanonicalValues({
    templateId: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
    templateVersion: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
    generationMode: scenario.mode,
    scenarioId: scenario.id,
    valuesByCanonicalKey: buildFiservPdfFixtureValues(scenario),
  });

  if (!output.pdfBytes || !output.filename || !output.report.success) {
    notFound();
  }

  return new Response(Buffer.from(output.pdfBytes), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": getContentDisposition(output.filename),
      "Content-Length": String(output.pdfBytes.byteLength),
      "Content-Type": "application/pdf",
    },
  });
}
