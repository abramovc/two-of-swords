import { notFound } from "next/navigation";

import { FiservPdfFixtureTool } from "@/components/dev-tools/fiserv-pdf-fixture-tool";
import { getCurrentAppContext } from "@/lib/app-context";
import { isAdmin } from "@/lib/visibility";
import { getFiservProtectedValueFixtureStatus } from "@/modules/applications/fiserv-pdf-fixtures/protected-value-fixture.server";
import { listFiservPdfFixtureScenarios } from "@/modules/applications/fiserv-pdf-fixtures";
import { FISERV_PDF_TEMPLATE_IDENTITY } from "@/modules/applications/fiserv-pdf-mapping";

export const dynamic = "force-dynamic";

export default async function FiservPdfDevToolPage() {
  const appContext = await getCurrentAppContext();

  if (!isAdmin(appContext)) {
    notFound();
  }

  return (
    <FiservPdfFixtureTool
      initialProtectedValueFixtureStatus={await getFiservProtectedValueFixtureStatus(appContext)}
      scenarios={listFiservPdfFixtureScenarios()}
      templateIdentity={FISERV_PDF_TEMPLATE_IDENTITY}
    />
  );
}
