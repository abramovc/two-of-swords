import { fingerprint } from "./crypto";
import { signatureAppearanceProfile } from "./appearance-profile";

const SIGNATURE_DESTINATIONS = [
  {
    fieldName: "AgreementApproval.Section8.Signature",
    pageNumber: 8,
    rect: [58.406, 421.288, 198.518, 435.19],
  },
] as const;

export type FiservSignatureAppearancePlan = {
  rendererVersion: string;
  fontIdentity: string;
  finalCompositionVersion: string;
  certificateFormatVersion: string;
  appearanceFingerprint: string;
  signatures: Array<{
    fieldName: string;
    pageNumber: number;
    rect: readonly number[];
    text: string;
  }>;
};

export function createFiservSignatureAppearancePlan({
  confirmedTypedLegalName,
  signatureAppearanceVersion,
}: {
  confirmedTypedLegalName: string;
  signatureAppearanceVersion?: string;
}): FiservSignatureAppearancePlan {
  const profile = signatureAppearanceProfile(signatureAppearanceVersion);
  const text = confirmedTypedLegalName.replace(/\s+/g, " ").trim();
  const signatures = SIGNATURE_DESTINATIONS.map((destination) => ({
    ...destination,
    text,
  }));

  return {
    ...profile,
    appearanceFingerprint: fingerprint({
      rendererVersion: profile.rendererVersion,
      fontIdentity: profile.fontIdentity,
      signatures,
    }),
    signatures,
  };
}
