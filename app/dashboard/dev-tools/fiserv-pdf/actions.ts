"use server";

import { notFound } from "next/navigation";

import { getCurrentAppContext } from "@/lib/app-context";
import { isAdmin } from "@/lib/visibility";
import { generateFiservPdfFromCanonicalValues } from "@/modules/applications/fiserv-pdf-generation";
import {
  buildFiservPdfFixtureValues,
  getFiservPdfFixtureScenario,
} from "@/modules/applications/fiserv-pdf-fixtures";
import {
  getFiservProtectedValueFixtureStatus,
  setupFiservProtectedValueFixture,
} from "@/modules/applications/fiserv-pdf-fixtures/protected-value-fixture.server";
import { FISERV_PDF_TEMPLATE_IDENTITY } from "@/modules/applications/fiserv-pdf-mapping";

export async function generateFiservPdfFixtureAction(scenarioId: string) {
  const appContext = await getCurrentAppContext();

  if (!isAdmin(appContext)) {
    notFound();
  }

  const scenario = getFiservPdfFixtureScenario(scenarioId);

  if (!scenario) {
    throw new Error("Unknown fixture scenario.");
  }

  const output = await generateFiservPdfFromCanonicalValues({
    templateId: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
    templateVersion: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
    generationMode: scenario.mode,
    scenarioId: scenario.id,
    valuesByCanonicalKey: buildFiservPdfFixtureValues(scenario),
  });

  return {
    scenarioId: scenario.id,
    report: output.report,
    filename: output.filename,
    pdfBase64: output.pdfBytes
      ? Buffer.from(output.pdfBytes).toString("base64")
      : null,
  };
}

export async function getFiservProtectedValueFixtureStatusAction() {
  const appContext = await getCurrentAppContext();

  if (!isAdmin(appContext)) {
    notFound();
  }

  return getFiservProtectedValueFixtureStatus(appContext);
}

export async function setupFiservProtectedValueFixtureAction() {
  const appContext = await getCurrentAppContext();

  if (!isAdmin(appContext)) {
    notFound();
  }

  return setupFiservProtectedValueFixture(appContext);
}
