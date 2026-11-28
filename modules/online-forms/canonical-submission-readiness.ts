import { FISERV_V3_FIELD_DEFINITIONS } from "@/modules/applications/fiserv-v2-field-contract";
import { validateFiservPublicDraftSection } from "@/modules/applications/fiserv-v2-field-validation";

const protectedNames = new Set(
  FISERV_V3_FIELD_DEFINITIONS.filter(
    (field) => field.storageBoundary !== "normal_packet_data",
  ).map((field) => field.publicFormFieldName),
);

/** Existing v3 completion semantics; protected inputs remain presence-only. */
export function getCanonicalSubmissionCompletionError({
  draft,
  ownerFields,
  hasBank,
}: {
  draft: Record<string, unknown>;
  ownerFields: string[];
  hasBank: boolean;
}) {
  for (const section of ["business", "owner", "processing"] as const) {
    const { fieldErrors } = validateFiservPublicDraftSection({
      section,
      source: draft,
    });
    if (Object.keys(fieldErrors).some((name) => !protectedNames.has(name)))
      return `Complete ${section === "owner" ? "owner information" : `${section} details`} before submitting.`;
  }
  if (!ownerFields.includes("date_of_birth") || !ownerFields.includes("ssn"))
    return "Complete owner information before submitting.";
  if (!hasBank) return "Save your bank account before submitting.";
  return null;
}
