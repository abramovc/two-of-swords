import "server-only";

import { FISERV_PDF_TEMPLATE_IDENTITY } from "@/modules/applications/fiserv-pdf-mapping";

import { runFiservPythonHelper } from "./python";
import { createFiservSignatureAppearancePlan } from "./signature-renderer";
import { formatFiservVisibleSignedDate } from "./signed-date";
import type { CompletedSigningEvidence } from "./types";

const FINAL_COMPOSITION_MAX_REQUEST_BYTES = 1_500_000;
const FINAL_COMPOSITION_MAX_RESPONSE_BYTES = 4_000_000;

const SIGNER_TEXT_FIELDS = [
  {
    fieldName: "Signature1.Name",
    pageNumber: 8,
    rect: [90.028, 404.836, 198.685, 418.504],
    value: "signerName",
  },
  {
    fieldName: "Signature1.Title",
    pageNumber: 8,
    rect: [218.927, 421.523, 289.255, 435.19],
    value: "signerTitle",
  },
  {
    fieldName: "Signature1.Date",
    pageNumber: 8,
    rect: [218.927, 404.693, 289.255, 416.083],
    value: "signedDate",
  },
  {
    fieldName: "MerchantRep.Initials1",
    pageNumber: 1,
    rect: [555.383, 17.498, 593.061, 31.417],
    value: "initials",
  },
  {
    fieldName: "MerchantRep.Initials2",
    pageNumber: 2,
    rect: [554.853, 12.322, 592.533, 26.242],
    value: "initials",
  },
  {
    fieldName: "MerchantRep.Initials3",
    pageNumber: 3,
    rect: [554.682, 13.085, 592.362, 27.004],
    value: "initials",
  },
  {
    fieldName: "MerchantRep.Initials4",
    pageNumber: 4,
    rect: [554.722, 16.453, 592.402, 30.372],
    value: "initials",
  },
  {
    fieldName: "MerchantRep.Initials4",
    pageNumber: 5,
    rect: [554.722, 16.78, 592.402, 30.699],
    value: "initials",
  },
  {
    fieldName: "MerchantRep.Initials5",
    pageNumber: 6,
    rect: [554.644, 14.323, 592.324, 28.242],
    value: "initials",
  },
  {
    fieldName: "MerchantRep.Initials5",
    pageNumber: 7,
    rect: [554.644, 10.894, 592.324, 24.814],
    value: "initials",
  },
] as const;

function valueForTextField(
  value: (typeof SIGNER_TEXT_FIELDS)[number]["value"],
  evidence: CompletedSigningEvidence,
) {
  if (value === "signerName") {
    return evidence.signerTypedLegalName;
  }
  if (value === "signerTitle") {
    return evidence.signerTitle;
  }
  if (value === "signedDate") {
    return formatFiservVisibleSignedDate({
      completedAt: evidence.completedAt,
      timezone: evidence.timezone,
    }).date;
  }

  return evidence.confirmedInitials;
}

function buildTextOverlays(evidence: CompletedSigningEvidence) {
  return SIGNER_TEXT_FIELDS.map((field) => ({
    fieldName: field.fieldName,
    pageNumber: field.pageNumber,
    rect: field.rect,
    text: valueForTextField(field.value, evidence),
    fontName: "Helvetica",
  }));
}

export type FiservFinalPdfCompositionResult =
  | {
      ok: true;
      pdfBytes: Buffer;
      rendererVersion: string;
      signatureAppearanceFingerprint: string;
      fontIdentity: string;
      finalCompositionVersion: string;
      populatedFields: string[];
      signatureDestinations: string[];
      flatteningPolicy: "pypdf_materialize_widgets_overlay_then_remove_widgets";
    }
  | { ok: false; error: string };

export async function composeFiservFinalSignedPdf({
  draftPdfBytes,
  evidence,
}: {
  draftPdfBytes: Uint8Array;
  evidence: CompletedSigningEvidence;
}): Promise<FiservFinalPdfCompositionResult> {
  const appearance = createFiservSignatureAppearancePlan({
    confirmedTypedLegalName: evidence.signerTypedLegalName,
    signatureAppearanceVersion: evidence.signatureAppearanceVersion,
  });
  const textOverlays = buildTextOverlays(evidence);
  const result = await runFiservPythonHelper({
    script: "scripts/fiserv-pdf/finalize-signed-artifact.py",
    fallbackError: "Fiserv final PDF composition failed.",
    maxRequestBytes: FINAL_COMPOSITION_MAX_REQUEST_BYTES,
    maxResponseBytes: FINAL_COMPOSITION_MAX_RESPONSE_BYTES,
    payload: {
      schemaVersion: evidence.signatureAppearanceVersion === undefined
        ? "fiserv-finalize-signed-artifact:v1"
        : "fiserv-finalize-signed-artifact:v2",
      ...(evidence.signatureAppearanceVersion === undefined ? {} : {
        signatureAppearanceVersion: evidence.signatureAppearanceVersion,
        fontIdentity: appearance.fontIdentity,
      }),
      templateId: FISERV_PDF_TEMPLATE_IDENTITY.templateId,
      templateVersion: FISERV_PDF_TEMPLATE_IDENTITY.templateVersion,
      pdfBase64: Buffer.from(draftPdfBytes).toString("base64"),
      textFields: {},
      textOverlays,
      signatures: appearance.signatures,
    },
  });

  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  return {
    ok: true,
    pdfBytes: result.bytes,
    rendererVersion: appearance.rendererVersion,
    signatureAppearanceFingerprint: appearance.appearanceFingerprint,
    fontIdentity: appearance.fontIdentity,
    finalCompositionVersion: appearance.finalCompositionVersion,
    populatedFields: textOverlays.map((field) => field.fieldName),
    signatureDestinations: appearance.signatures.map((signature) => signature.fieldName),
    flatteningPolicy: "pypdf_materialize_widgets_overlay_then_remove_widgets",
  };
}
