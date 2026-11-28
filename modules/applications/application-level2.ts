import type { ApplicationDetailWorkspaceData } from "@/app/dashboard/applications/[id]/application-detail-workspace";
import {
  FISERV_V3_FIELD_DEFINITIONS,
  getFiservDraftPathValue,
} from "./fiserv-v2-field-contract";
import { formatFiservMccDisplay } from "./fiserv-mcc-options";
import { getFiservDraftData } from "./fiserv-draft";

export const APPLICATION_SUBJECTS = [
  "Business",
  "Owners",
  "Processing",
  "Bank",
  "Pricing",
  "Equipment",
] as const;
export type ApplicationSubject = (typeof APPLICATION_SUBJECTS)[number];
export type OrdinarySection = "business" | "owners" | "processing";
export type Level2Row =
  ApplicationDetailWorkspaceData["detailSections"]["business"][number] & {
    unit?: "currency" | "percent";
    source?: string;
  };
export type ApplicationLevel2Data = Pick<
  ApplicationDetailWorkspaceData,
  | "id"
  | "statusLabel"
  | "archivedAt"
  | "signedInputsLocked"
  | "canEditApplicationAnswers"
  | "canOfferSensitiveDataReveal"
  | "currentAnswers"
  | "acceptedSubmissionId"
  | "signingWriteAuthority"
  | "pricingSnapshot"
  | "fiservSetupSource"
  | "fiservSetup"
  | "isFiserv"
  | "showBankTab"
  | "showPricingTab"
> & {
  rows: Record<OrdinarySection | "bank", Level2Row[]>;
  completionLink: string | null;
  showSource: boolean;
};

export type ApplicationLevel2Source = Pick<
  ApplicationDetailWorkspaceData,
  | keyof Omit<ApplicationLevel2Data, "rows" | "completionLink" | "showSource">
  | "detailSections"
  | "completionLinkLabel"
  | "completionLinkUnavailable"
  | "opportunitySources"
>;

/** Reuse authorized, masked rows; ordinary v3 values follow the field catalogue. */
export function toApplicationLevel2Data(
  application: ApplicationLevel2Source,
): ApplicationLevel2Data {
  const {
    id,
    statusLabel,
    archivedAt,
    signedInputsLocked,
    canEditApplicationAnswers,
    canOfferSensitiveDataReveal,
    currentAnswers,
    acceptedSubmissionId,
    signingWriteAuthority,
    pricingSnapshot,
    fiservSetupSource,
    fiservSetup,
    isFiserv,
    showBankTab,
    showPricingTab,
  } = application;
  const rows: ApplicationLevel2Data["rows"] = { ...application.detailSections };
  if (currentAnswers && canEditApplicationAnswers) {
    const draft = getFiservDraftData(currentAnswers);
    for (const section of [
      "business",
      "owners",
      "processing",
      "bank",
    ] as const) {
      rows[section] = FISERV_V3_FIELD_DEFINITIONS.filter(
        (field) =>
          field.internalSection === (section === "owners" ? "owner" : section),
      ).map((field) => {
        const safe = application.detailSections[section].find(
          (row) => row.fieldKey === field.fieldKey,
        );
        if (field.storageBoundary !== "normal_packet_data") {
          const missing =
            !safe?.value || safe.value === "To be completed by merchant";
          return {
            fieldKey: field.fieldKey,
            label: field.label,
            readOnly: true,
            value: missing
              ? "Merchant completes"
              : section === "owners"
                ? "On file"
                : safe.value,
          };
        }
        const raw = getFiservDraftPathValue(draft, field.draftPath);
        return {
          fieldKey: field.fieldKey,
          label: field.label,
          value: raw == null ? "" : String(raw),
          options:
            field.valueType === "boolean"
              ? ["true", "false"]
              : field.options?.map((option) => option.value),
          optionLabels:
            field.valueType === "boolean"
              ? { true: "Yes", false: "No" }
              : Object.fromEntries(
                  (field.options ?? []).map((option) => [
                    option.value,
                    option.label,
                  ]),
                ),
          type:
            field.valueType === "date"
              ? "date"
              : field.valueType === "email"
                ? "email"
                : "text",
          unit: field.unit ?? undefined,
        };
      });
    }
  }
  // Apply to editable and locked rows alike. Current values (including clears)
  // and lifecycle status never change historical handoff attribution.
  for (const section of ["business", "owners", "processing", "bank"] as const) {
    rows[section] = rows[section].map((row) => ({
      ...row,
      ...(row.fieldKey && application.opportunitySources?.[row.fieldKey]
        ? { source: application.opportunitySources[row.fieldKey] }
        : {}),
    }));
  }
  return {
    id,
    statusLabel,
    archivedAt,
    signedInputsLocked,
    canEditApplicationAnswers,
    canOfferSensitiveDataReveal,
    currentAnswers,
    acceptedSubmissionId,
    signingWriteAuthority,
    pricingSnapshot,
    fiservSetupSource,
    fiservSetup,
    isFiserv,
    showBankTab,
    showPricingTab,
    rows,
    showSource: application.opportunitySources != null,
    completionLink:
      !archivedAt &&
      !application.completionLinkUnavailable &&
      /^https?:\/\//.test(application.completionLinkLabel)
        ? application.completionLinkLabel
        : null,
  };
}

export function visibleLevel2Rows(rows: Level2Row[]): Level2Row[] {
  const same =
    rows.find((row) => row.fieldKey === "legal_address_same_as_business")
      ?.value === "true";
  const processing =
    rows.find((row) => row.fieldKey === "currently_processing_credit_cards")
      ?.value === "true";
  const mirrors: Record<string, string> = {
    legal_address: "business_address",
    legal_city: "business_city",
    legal_state: "business_state",
    legal_zip: "business_zip",
  };
  return rows
    .filter(
      (row) =>
        !row.editOnly &&
        !(row.fieldKey === "billing_address_source" && same) &&
        !(row.fieldKey === "current_processor" && !processing),
    )
    .map((row) =>
      same && row.fieldKey && mirrors[row.fieldKey]
        ? {
            ...row,
            value:
              rows.find(
                (candidate) => candidate.fieldKey === mirrors[row.fieldKey!],
              )?.value ?? "",
            readOnly: true,
          }
        : row,
    );
}

/** Section Save carries deliberate edits, including an explicit empty choice. */
export function changedLevel2Rows(rows: Level2Row[], baseline: Level2Row[]) {
  return rows.filter(
    (row) =>
      !row.readOnly &&
      row.value !==
        baseline.find((original) => original.fieldKey === row.fieldKey)?.value,
  );
}

export function displayLevel2Value(row: Level2Row) {
  const value = row.value ?? "";
  if (!value) return "—";
  if (row.fieldKey === "business_industry")
    return formatFiservMccDisplay(value);
  if (row.optionLabels?.[value]) return row.optionLabels[value];
  if (row.displayValue !== undefined) return row.displayValue;
  if (row.unit === "currency" && Number.isFinite(Number(value)))
    return Number(value).toLocaleString("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: Number.isInteger(Number(value)) ? 0 : 2,
    });
  if (row.unit === "percent") return `${value.replace(/%$/, "")}%`;
  if (row.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value))
    return new Date(`${value}T00:00:00`).toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
    });
  return row.displayValue ?? value;
}
