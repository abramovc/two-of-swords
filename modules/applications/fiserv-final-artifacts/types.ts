import type { AppContext } from "@/lib/visibility";

export const FISERV_FINAL_ARTIFACT_CERTIFICATE_FORMAT_VERSION =
  "fiserv-esignature-certificate:v4";
export const FISERV_SIGNATURE_RENDERER_VERSION =
  "typed-times-italic-section8:v2";
export const FISERV_SIGNATURE_RENDERER_FONT_IDENTITY =
  "reportlab-times-italic-standard-font";
export const FISERV_FINAL_COMPOSITION_VERSION = "fiserv-final-composition:v5";

export type FiservSignerAuthority =
  "owner" | "authorized_officer" | "authorized_representative" | "other";

export type CompletedSigningEvidence = {
  signatureAppearanceVersion?: string;
  id: string;
  organizationId: string;
  applicationId: string;
  signerTypedLegalName: string;
  confirmedInitials: string;
  signerEmail: string;
  signerTitle: string;
  signerAuthority: FiservSignerAuthority;
  signerAuthorityOtherExplanation: string | null;
  authorityAffirmedAt: Date;
  esignConsentAcceptedAt: Date;
  disclosureVersion: string;
  ceremonyVersion: string;
  completedAt: Date;
  timezone: string;
  evidenceFingerprint: string;
  isSyntheticFixture: boolean;
};

export type FiservFinalizationInput = {
  appContext: AppContext;
  applicationId: string;
  useSyntheticEvidence?: boolean;
};

export type FiservFinalizationResult =
  | {
      ok: true;
      artifactVersionId: string;
      artifactVersion: number;
      status: "finalized";
      finalizationFingerprint: string;
      signedPdfChecksumSha256: string;
      certificateChecksumSha256: string;
      reusedExisting: boolean;
      isSyntheticFixture: boolean;
    }
  | {
      ok: true;
      artifactVersionId: string;
      artifactVersion: number;
      status: "preparing";
      finalizationFingerprint: string;
      reusedExisting: true;
      isSyntheticFixture: false;
    }
  | {
      ok: false;
      status: 400 | 403 | 404 | 409 | 502;
      code: string;
      message: string;
      artifactVersionId?: string;
    };

export type FiservFinalArtifactDownloadKind =
  "signed_pdf" | "esignature_certificate";
