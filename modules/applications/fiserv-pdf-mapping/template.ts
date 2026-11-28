import type { FiservPdfTemplateIdentity } from "./types";

export const FISERV_PDF_TEMPLATE_IDENTITY = {
  templateId: "fiserv-citizens-mpa",
  templateVersion: "v2905-2026",
  sourceFilename: "Fiserv_v2905_2026_Citizens_MPA.pdf",
  recommendedCanonicalFilename: "fiserv-citizens-mpa-v2905-2026.pdf",
  sha256: "aed1e0979e24d3857e3cb400aec956b68468bf7c4f5c574036d7f87932fc8884",
  pageCount: 10,
  uniqueFieldCount: 1188,
  widgetCount: 1006,
  fieldInventoryFingerprint:
    "69b825f465354b6721406e54b6596a11c3b822241640d145e8b0e73f8c6dc52e",
  fingerprintProvenance: "algorithm:v1",
  fingerprintAlgorithmOwnerIssue: "10N-331",
  notes: [
    "The source PDF is bundled at assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf for deterministic template inspection.",
    "The field inventory fingerprint is produced by the 10N-331 algorithm:v1 inventory workflow.",
  ],
} as const satisfies FiservPdfTemplateIdentity;
