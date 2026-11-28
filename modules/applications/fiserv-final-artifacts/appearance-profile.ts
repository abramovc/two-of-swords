import noto from "@/assets/fonts/noto-sans/manifest.json";
import allura from "@/assets/fonts/allura/manifest.json";
import {
  FISERV_FINAL_ARTIFACT_CERTIFICATE_FORMAT_VERSION,
  FISERV_FINAL_COMPOSITION_VERSION,
  FISERV_SIGNATURE_RENDERER_FONT_IDENTITY,
  FISERV_SIGNATURE_RENDERER_VERSION,
} from "./types";

// Persisted at acceptance, never inferred from deployment or finalization time.
// Keep this mapping immutable when introducing any future appearance.
export const LEGACY_ALLURA_SIGNATURE_APPEARANCE_VERSION = "allura-regular-section8:v1";
export const PRIOR_ALLURA_SIGNATURE_APPEARANCE_VERSION = "allura-regular-section8:v2";
export const PRIOR_FALLBACK_SIGNATURE_APPEARANCE_VERSION = "noto-sans-section8:v1";
export const ALLURA_SIGNATURE_APPEARANCE_VERSION = "allura-regular-section8:v3";
export const FALLBACK_SIGNATURE_APPEARANCE_VERSION = "noto-sans-section8:v2";

export function isSupportedSignatureAppearance(value: unknown) {
  return value === undefined || value === ALLURA_SIGNATURE_APPEARANCE_VERSION
    || value === LEGACY_ALLURA_SIGNATURE_APPEARANCE_VERSION
    || value === PRIOR_ALLURA_SIGNATURE_APPEARANCE_VERSION
    || value === PRIOR_FALLBACK_SIGNATURE_APPEARANCE_VERSION
    || value === FALLBACK_SIGNATURE_APPEARANCE_VERSION;
}

export function signatureAppearanceProfile(version?: string) {
  if (!isSupportedSignatureAppearance(version)) {
    throw new Error("Unsupported Fiserv signature appearance.");
  }
  if (version === FALLBACK_SIGNATURE_APPEARANCE_VERSION || version === PRIOR_FALLBACK_SIGNATURE_APPEARANCE_VERSION) {
    return {
      rendererVersion: version === PRIOR_FALLBACK_SIGNATURE_APPEARANCE_VERSION
        ? "typed-noto-sans-section8-glyph-bounds:v1" : "typed-noto-sans-section8-glyph-bounds:v2",
      fontIdentity: `noto-sans-regular-ttf-sha256:${noto.fontSha256}`,
      finalCompositionVersion: version === PRIOR_FALLBACK_SIGNATURE_APPEARANCE_VERSION
        ? "fiserv-final-composition:v7" : "fiserv-final-composition:v8",
      certificateFormatVersion: "fiserv-esignature-certificate:v5",
    };
  }
  return version !== undefined
    ? {
        rendererVersion: version === LEGACY_ALLURA_SIGNATURE_APPEARANCE_VERSION
          ? "typed-allura-section8-glyph-bounds:v1"
          : version === PRIOR_ALLURA_SIGNATURE_APPEARANCE_VERSION
            ? "typed-allura-section8-glyph-bounds:v2" : "typed-allura-section8-glyph-bounds:v3",
        fontIdentity: `allura-regular-ttf-sha256:${allura.fontSha256}`,
        finalCompositionVersion: version === LEGACY_ALLURA_SIGNATURE_APPEARANCE_VERSION
          ? "fiserv-final-composition:v6"
          : version === PRIOR_ALLURA_SIGNATURE_APPEARANCE_VERSION
            ? "fiserv-final-composition:v7" : "fiserv-final-composition:v8",
        certificateFormatVersion: "fiserv-esignature-certificate:v5",
      }
    : {
        rendererVersion: FISERV_SIGNATURE_RENDERER_VERSION,
        fontIdentity: FISERV_SIGNATURE_RENDERER_FONT_IDENTITY,
        finalCompositionVersion: FISERV_FINAL_COMPOSITION_VERSION,
        certificateFormatVersion: FISERV_FINAL_ARTIFACT_CERTIFICATE_FORMAT_VERSION,
      };
}
