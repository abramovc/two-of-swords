import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { BASE_FISERV_PDF_FIXTURE_VALUES } from "@/modules/applications/fiserv-pdf-fixtures/base-fixture.server";
import { generateFiservPdfFromCanonicalValues } from "@/modules/applications/fiserv-pdf-generation/fill-fiserv-pdf";
import { FISERV_PDF_TEMPLATE_IDENTITY } from "@/modules/applications/fiserv-pdf-mapping";
import { composeFiservFinalSignedPdf } from "@/modules/applications/fiserv-final-artifacts/pdf-composition";
import { createFiservSignatureAppearancePlan } from "@/modules/applications/fiserv-final-artifacts/signature-renderer";
import {
  FISERV_FINAL_COMPOSITION_VERSION,
  FISERV_SIGNATURE_RENDERER_FONT_IDENTITY,
  FISERV_SIGNATURE_RENDERER_VERSION,
  type CompletedSigningEvidence,
} from "@/modules/applications/fiserv-final-artifacts/types";

const python =
  process.env.FISERV_PDF_PYTHON ??
  path.join(
    homedir(),
    ".cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3",
  );

const inspectScript = String.raw`
import base64, json, sys
from io import BytesIO
from pypdf import PdfReader
reader = PdfReader(BytesIO(base64.b64decode(sys.stdin.read())))
widgets = []
for page_number, page in enumerate(reader.pages, start=1):
    for annotation_ref in page.get('/Annots', []):
        annotation = annotation_ref.get_object()
        if annotation.get('/Subtype') == '/Widget':
            widgets.append(page_number)
print(json.dumps({
    'hasAcroForm': '/AcroForm' in reader.trailer['/Root'],
    'widgets': widgets,
    'pageText': {str(index + 1): (page.extract_text() or '') for index, page in enumerate(reader.pages)},
}))
`;

function inspect(pdfBytes: Uint8Array) {
  const result = spawnSync(python, ["-c", inspectScript], {
    input: Buffer.from(pdfBytes).toString("base64"),
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    hasAcroForm: boolean;
    widgets: number[];
    pageText: Record<string, string>;
  };
}

const evidence: CompletedSigningEvidence = {
  id: "33333333-3333-4333-8333-333333333333",
  organizationId: "11111111-1111-4111-8111-111111111111",
  applicationId: "22222222-2222-4222-8222-222222222222",
  signerTypedLegalName: "Avery Diagnostic Signer",
  confirmedInitials: "ADS",
  signerEmail: "signer@example.test",
  signerTitle: "Managing Member",
  signerAuthority: "owner",
  signerAuthorityOtherExplanation: null,
  authorityAffirmedAt: new Date("2026-08-27T19:30:00.000Z"),
  esignConsentAcceptedAt: new Date("2026-08-27T19:30:00.000Z"),
  disclosureVersion: "synthetic-v1",
  ceremonyVersion: "synthetic-v1",
  completedAt: new Date("2026-08-27T19:30:00.000Z"),
  timezone: "America/Phoenix",
  evidenceFingerprint: "a".repeat(64),
  isSyntheticFixture: true,
};

async function main() {
  const unsigned = await generateFiservPdfFromCanonicalValues({
    templateId: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
    templateVersion: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
    scenarioId: "10n-330-signed-golden-source",
    generationMode: "recognizable_synthetic",
    valuesByCanonicalKey: BASE_FISERV_PDF_FIXTURE_VALUES,
  });
  assert.equal(unsigned.report.success, true);
  assert.ok(unsigned.pdfBytes);

  const appearance = createFiservSignatureAppearancePlan({
    confirmedTypedLegalName: evidence.signerTypedLegalName,
  });
  assert.equal(appearance.rendererVersion, FISERV_SIGNATURE_RENDERER_VERSION);
  assert.equal(appearance.fontIdentity, FISERV_SIGNATURE_RENDERER_FONT_IDENTITY);
  assert.deepEqual(appearance.signatures, [{
    fieldName: "AgreementApproval.Section8.Signature",
    pageNumber: 8,
    rect: [58.406, 421.288, 198.518, 435.19],
    text: evidence.signerTypedLegalName,
  }]);

  const first = await composeFiservFinalSignedPdf({ draftPdfBytes: unsigned.pdfBytes, evidence });
  const second = await composeFiservFinalSignedPdf({ draftPdfBytes: unsigned.pdfBytes, evidence });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  if (!first.ok || !second.ok) return;
  assert.equal(Buffer.compare(first.pdfBytes, second.pdfBytes), 0);
  assert.equal(first.rendererVersion, FISERV_SIGNATURE_RENDERER_VERSION);
  assert.equal(FISERV_FINAL_COMPOSITION_VERSION, "fiserv-final-composition:v5");
  assert.deepEqual(first.signatureDestinations, ["AgreementApproval.Section8.Signature"]);
  assert.deepEqual(first.populatedFields, [
    "Signature1.Name",
    "Signature1.Title",
    "Signature1.Date",
    "MerchantRep.Initials1",
    "MerchantRep.Initials2",
    "MerchantRep.Initials3",
    "MerchantRep.Initials4",
    "MerchantRep.Initials4",
    "MerchantRep.Initials5",
    "MerchantRep.Initials5",
  ]);
  assert.ok(!first.populatedFields.some((name) => name.startsWith("ACH.")));
  assert.ok(!first.signatureDestinations.some((name) => name.startsWith("Guarantor")));

  const result = inspect(first.pdfBytes);
  assert.equal(result.hasAcroForm, false);
  assert.deepEqual(result.widgets, []);
  assert.match(result.pageText["1"], /qa-business@example\.test/);
  assert.doesNotMatch(result.pageText["10"], /qa-business@example\.test/);
  assert.match(result.pageText["8"], /Avery Diagnostic Signer/);
  assert.match(result.pageText["8"], /Managing Member/);
  assert.match(result.pageText["8"], /2026-08-27/);
  assert.match(result.pageText["10"], /\n100\n0\n0\n0$/);
  for (const page of ["1", "2", "3", "4", "5", "6", "7"]) {
    assert.match(result.pageText[page], /ADS/);
  }

  const outputPath = process.env.FISERV_SIGNED_GOLDEN_OUTPUT_PATH;
  if (outputPath) {
    mkdirSync(path.dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, first.pdfBytes);
  }
  console.log("Fiserv v3 Section 8 signing, seven initials, blank ACH/Guaranty, and flattening QA passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
