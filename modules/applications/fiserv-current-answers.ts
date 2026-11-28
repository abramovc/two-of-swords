import {
  getFiservDraftData,
  sanitizeFiservDraftSensitiveData,
  type FiservDraftData,
} from "./fiserv-draft";
import { getFiservApplicationFieldContractVersion } from "./fiserv-field-contract-version";
import {
  FISERV_V3_FIELD_DEFINITIONS,
  getFiservDraftPathValue,
} from "./fiserv-v2-field-contract";
import { normalizeFiservNormalFieldValue } from "./fiserv-v2-field-validation";

export function hasApplicationCurrentAnswers(value: unknown) {
  return getFiservApplicationFieldContractVersion(value) === 3;
}

/** Safe transport projection. Session review is runtime evidence, never answers. */
export function getApplicationCurrentAnswers(
  draftData: unknown,
  sessionData?: Record<string, unknown>,
): Record<string, unknown> & FiservDraftData {
  return {
    ...sanitizeFiservDraftSensitiveData(getFiservDraftData(draftData)),
    ...(sessionData?.review ? { review: sessionData.review } : {}),
  };
}

function setAnswer(draft: object, path: string, value: unknown) {
  const parts = path.split(".");
  let parent: unknown = draft;
  for (const [index, part] of parts.slice(0, -1).entries()) {
    const record = parent as Record<string, unknown>;
    record[part] ??= parts[index + 1] === "0" ? [] : {};
    parent = record[part];
  }
  (parent as Record<string, unknown>)[parts[parts.length - 1]] = value;
}

/** Only declared ordinary fields may enter Application JSON. Missing means untouched. */
export function updateApplicationCurrentAnswerRows(
  current: Record<string, unknown>,
  section: string,
  rows: { fieldKey?: string; value?: string }[],
) {
  const draft = getApplicationCurrentAnswers(current);
  const changedPaths = new Set<string>();
  for (const row of rows) {
    const field = FISERV_V3_FIELD_DEFINITIONS.find(
      (field) => field.fieldKey === row.fieldKey,
    );
    if (
      !field ||
      field.storageBoundary !== "normal_packet_data" ||
      field.internalSection !== (section === "owners" ? "owner" : section)
    )
      continue;
    changedPaths.add(field.draftPath);
    const normalized = normalizeFiservNormalFieldValue({
      fieldId: field.id,
      value: row.value ?? "",
      contractVersion: 3,
    });
    setAnswer(
      draft,
      field.draftPath,
      field.valueType === "boolean"
        ? normalized === ""
          ? null
          : ["true", "yes", "1", "on"].includes(normalized.toLowerCase())
        : normalized,
    );
  }
  const normalized = getApplicationCurrentAnswers(draft);
  if (!hasApplicationCurrentAnswers(current))
    return { ...current, ...normalized };

  // Normalize the read model, but never persist its defaults into omitted fields.
  // Only explicit edits and their established dependent values enter the patch.
  if (
    normalized.business.legalAddressSameAsBusiness === true &&
    [...changedPaths].some(
      (path) =>
        path === "business.legalAddressSameAsBusiness" ||
        path.startsWith("business.businessAddress.") ||
        path.startsWith("business.legalAddress.") ||
        path === "business.billingAddressSource",
    )
  ) {
    changedPaths.add("business.legalAddress");
    changedPaths.add("business.billingAddressSource");
  }
  if (changedPaths.has("processing.currentlyProcessesCreditCards"))
    changedPaths.add("processing.currentProcessor");
  if (changedPaths.has("processing.cardAcceptanceMethod"))
    changedPaths.add("processing.saleTransactionMethod");

  const result = structuredClone(current);
  for (const path of changedPaths)
    setAnswer(result, path, getFiservDraftPathValue(normalized, path));
  return result;
}

/** Preserve omitted public fields while allowing explicit empty, false and zero. */
export function seedApplicationCurrentAnswerForm(
  form: FormData,
  draft: unknown,
) {
  for (const field of FISERV_V3_FIELD_DEFINITIONS) {
    if (
      field.storageBoundary !== "normal_packet_data" ||
      !field.publicFormFieldName
    )
      continue;
    if (!form.has(field.publicFormFieldName)) {
      const value = getFiservDraftPathValue(draft, field.draftPath);
      form.set(field.publicFormFieldName, value == null ? "" : String(value));
    }
  }
  const source = getFiservDraftData(draft);
  for (const key of [
    "advertisingMethods",
    "employeeCount",
    "terminalCount",
  ] as const) {
    if (!form.has(key)) form.set(key, source.business[key]);
  }
  if (!form.has("hasAdditionalOwners25Pct"))
    form.set(
      "hasAdditionalOwners25Pct",
      source.ownersMeta.hasAdditionalOwners25Pct,
    );
}
