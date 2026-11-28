import "server-only";

import { FISERV_PDF_TEMPLATE_IDENTITY } from "@/modules/applications/fiserv-pdf-mapping";

import { signatureAppearanceProfile } from "./appearance-profile";
import { runFiservPythonHelper } from "./python";
import { formatFiservVisibleSignedDate } from "./signed-date";
import {
  type CompletedSigningEvidence,
} from "./types";

const CERTIFICATE_SCHEMA_VERSION = "fiserv-render-signature-certificate:v1";
const CERTIFICATE_MAX_REQUEST_BYTES = 32_000;
const CERTIFICATE_MAX_RESPONSE_BYTES = 128_000;

export type FiservCertificatePayload = {
  ceremonyReference: string;
  signerName: string;
  signerEmail: string;
  signerTitle: string;
  signerAuthority: string;
  signingMode: "typed";
  consentAccepted: "yes";
  authorityAffirmed: "yes";
  disclosureVersion: string;
  ceremonyVersion: string;
  completedAt: string;
  visibleSignedDate: string;
  timezoneDisplayRule: string;
  templateIdentity: string;
  mappingIdentity: string;
  signatureRendererVersion: string;
  signatureFontIdentity?: string;
  finalCompositionVersion: string;
  finalPdfChecksumSha256: string;
  certificateFormatVersion: string;
  evidenceSource: "production ceremony" | "synthetic fixture";
};

export function buildFiservCertificatePayload({
  evidence,
  finalPdfChecksumSha256,
  mappingFingerprint,
  mappingIdentity,
  templateIdentity,
  signatureRendererVersion,
  finalCompositionVersion,
}: {
  evidence: CompletedSigningEvidence;
  finalPdfChecksumSha256: string;
  mappingFingerprint: string;
  mappingIdentity?: string;
  templateIdentity?: string;
  signatureRendererVersion: string;
  finalCompositionVersion: string;
}): FiservCertificatePayload {
  const appearance = signatureAppearanceProfile(evidence.signatureAppearanceVersion);
  const visibleSignedDate = formatFiservVisibleSignedDate({
    completedAt: evidence.completedAt,
    timezone: evidence.timezone,
  });

  return {
    ceremonyReference: evidence.evidenceFingerprint.slice(0, 16),
    signerName: evidence.signerTypedLegalName,
    signerEmail: evidence.signerEmail,
    signerTitle: evidence.signerTitle,
    signerAuthority:
      evidence.signerAuthority === "other" &&
      evidence.signerAuthorityOtherExplanation
        ? `other - ${evidence.signerAuthorityOtherExplanation}`
        : evidence.signerAuthority,
    signingMode: "typed",
    consentAccepted: "yes",
    authorityAffirmed: "yes",
    disclosureVersion: evidence.disclosureVersion,
    ceremonyVersion: evidence.ceremonyVersion,
    completedAt: evidence.completedAt.toISOString(),
    visibleSignedDate: visibleSignedDate.date,
    timezoneDisplayRule: visibleSignedDate.displayRule,
    templateIdentity:
      templateIdentity ??
      `${FISERV_PDF_TEMPLATE_IDENTITY.templateId} ${FISERV_PDF_TEMPLATE_IDENTITY.templateVersion} ${FISERV_PDF_TEMPLATE_IDENTITY.sha256}`,
    mappingIdentity: mappingIdentity ?? mappingFingerprint,
    signatureRendererVersion,
    finalCompositionVersion,
    finalPdfChecksumSha256,
    certificateFormatVersion: appearance.certificateFormatVersion,
    ...(evidence.signatureAppearanceVersion === undefined ? {} : {
      signatureFontIdentity: appearance.fontIdentity,
    }),
    evidenceSource: evidence.isSyntheticFixture
      ? "synthetic fixture"
      : "production ceremony",
  };
}

export async function renderFiservCertificatePdf(
  payload: FiservCertificatePayload,
) {
  return runFiservPythonHelper({
    script: "scripts/fiserv-pdf/render-certificate.py",
    fallbackError: "Fiserv certificate generation failed.",
    maxRequestBytes: CERTIFICATE_MAX_REQUEST_BYTES,
    maxResponseBytes: CERTIFICATE_MAX_RESPONSE_BYTES,
    payload: {
      schemaVersion: CERTIFICATE_SCHEMA_VERSION,
      certificate: payload,
    },
  });
}
