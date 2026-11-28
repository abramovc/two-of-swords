import { FISERV_PDF_MAPPING_ENTRIES } from "./contract";
import {
  getFiservFieldById,
  type FiservSafeOutputPosture,
} from "@/modules/applications/fiserv-v2-field-contract";
import type {
  FiservPdfInventory,
  FiservPdfInventoryContractTargetRecord,
  FiservPdfInventoryContractValidationSummary,
  FiservPdfInventoryFieldKind,
} from "./inventory-types";
import type {
  FiservPdfMappingEntry,
  FiservPdfProtectedFieldMetadata,
  FiservPdfTarget,
} from "./types";

export type FiservPdfCanonicalFieldLink = {
  canonicalKey: string;
  canonicalFieldId: string;
  product: "full_standard" | null;
  runtimePackage: "fiserv" | null;
  sensitivity: "non_sensitive" | "business_sensitive" | "protected";
  approvedValueSources: readonly string[] | null;
  safeOutputKind: string | null;
};

export type FiservPdfCanonicalFieldLinkFinding = {
  canonicalKey: string;
  canonicalFieldId: string | null;
  reason:
    | "canonical_field_missing"
    | "canonical_field_link_missing"
    | "draft_path_mismatch"
    | "public_form_field_name_mismatch"
    | "runtime_field_key_mismatch"
    | "full_standard_package_mismatch"
    | "composite_child_mismatch"
    | "sensitivity_mismatch"
    | "source_not_approved_by_field_contract"
    | "protected_field_uses_generic_source"
    | "protected_safe_output_mismatch";
};

export type FiservPdfCanonicalFieldLinkValidation = {
  links: readonly FiservPdfCanonicalFieldLink[];
  findings: readonly FiservPdfCanonicalFieldLinkFinding[];
};

type NamedTarget = {
  canonicalKey: string;
  status: FiservPdfMappingEntry["status"];
  confidence: FiservPdfMappingEntry["confidence"];
  target: FiservPdfTarget;
};

function isNamedAcroFormTarget(target: FiservPdfTarget): boolean {
  return target.behavior === "named_acroform_field";
}

function approvedFieldSourcesForMappingSource(
  source: FiservPdfMappingEntry["source"]["source"],
) {
  if (source === "fiserv_v2_field_contract") {
    return ["applications_draft_data", "public_submission_autosave_data"] as const;
  }
  if (source === "public_submission_owner_identity_records") {
    return ["protected_owner_identity_storage"] as const;
  }
  if (source === "public_submission_bank_accounts") {
    return ["protected_bank_storage"] as const;
  }
  return [] as const;
}

function requiresCanonicalFieldLink(entry: FiservPdfMappingEntry) {
  return (
    entry.source.source === "fiserv_v2_field_contract" &&
    (entry.transform !== "metadata_only" ||
      Boolean(entry.source.publicFormFieldName))
  );
}

function expectedGenericSafeOutput(
  safeOutput: FiservSafeOutputPosture,
): FiservPdfProtectedFieldMetadata["genericSafeOutput"] | null {
  switch (safeOutput.kind) {
    case "masked_summary":
    case "last_four_summary":
    case "presence_only_summary":
    case "protected_unavailable":
      return safeOutput.kind;
    case "safe_value":
    case "output_only":
      return null;
  }
}

function hasMatchingProtectedSafeOutput({
  safeOutput,
  protectedField,
}: {
  safeOutput: FiservSafeOutputPosture;
  protectedField: FiservPdfMappingEntry["protectedField"];
}) {
  const expectedOutput = expectedGenericSafeOutput(safeOutput);

  if (!expectedOutput || !protectedField) {
    return false;
  }

  if (protectedField.genericSafeOutput !== expectedOutput) {
    return false;
  }

  return expectedOutput === "protected_unavailable"
    ? protectedField.genericAccess === "unavailable"
    : protectedField.genericAccess === "summary_only";
}

/**
 * Derives the downstream register's canonical-field view from the existing
 * Fiserv field contract. It validates links only; it does not resolve values,
 * read protected storage, or authorize generic raw access.
 */
export function validateFiservPdfCanonicalFieldLinks(
  entries: readonly FiservPdfMappingEntry[] = FISERV_PDF_MAPPING_ENTRIES,
): FiservPdfCanonicalFieldLinkValidation {
  const links: FiservPdfCanonicalFieldLink[] = [];
  const findings: FiservPdfCanonicalFieldLinkFinding[] = [];

  for (const entry of entries) {
    const canonicalFieldId = entry.source.canonicalFieldId;
    if (!canonicalFieldId) {
      if (requiresCanonicalFieldLink(entry)) {
        findings.push({
          canonicalKey: entry.canonicalKey,
          canonicalFieldId: null,
          reason: "canonical_field_link_missing",
        });
      }
      continue;
    }

    const field = getFiservFieldById(canonicalFieldId, 3);
    if (!field) {
      findings.push({
        canonicalKey: entry.canonicalKey,
        canonicalFieldId,
        reason: "canonical_field_missing",
      });
      continue;
    }

    const fieldContract = field.fullStandardContract;
    links.push({
      canonicalKey: entry.canonicalKey,
      canonicalFieldId,
      product: fieldContract?.package.product ?? null,
      runtimePackage: fieldContract?.package.runtimePackage ?? null,
      sensitivity: field.sensitivity ?? "non_sensitive",
      approvedValueSources: fieldContract?.approvedValueSources ?? null,
      safeOutputKind: fieldContract?.safeOutput.kind ?? null,
    });

    if ((field.sensitivity ?? "non_sensitive") !== entry.sensitivity) {
      findings.push({
        canonicalKey: entry.canonicalKey,
        canonicalFieldId,
        reason: "sensitivity_mismatch",
      });
    }

    if (field.sensitivity === "protected" && entry.source.source === "fiserv_v2_field_contract") {
      findings.push({
        canonicalKey: entry.canonicalKey,
        canonicalFieldId,
        reason: "protected_field_uses_generic_source",
      });
    }

    if (
      fieldContract &&
      !approvedFieldSourcesForMappingSource(entry.source.source).some((source) =>
        fieldContract.approvedValueSources.includes(source),
      )
    ) {
      findings.push({
        canonicalKey: entry.canonicalKey,
        canonicalFieldId,
        reason: "source_not_approved_by_field_contract",
      });
    }

    if (
      fieldContract &&
      (fieldContract.package.product !== "full_standard" ||
        fieldContract.package.runtimePackage !== "fiserv")
    ) {
      findings.push({
        canonicalKey: entry.canonicalKey,
        canonicalFieldId,
        reason: "full_standard_package_mismatch",
      });
    }

    const compositeChild = entry.source.compositeChildId
      ? field.compositeChildren?.find(
          (child) => child.id === entry.source.compositeChildId,
        )
      : null;
    if (entry.source.compositeChildId && !compositeChild) {
      findings.push({
        canonicalKey: entry.canonicalKey,
        canonicalFieldId,
        reason: "composite_child_mismatch",
      });
    }
    const expectedDraftPath = compositeChild?.draftPath ?? field.draftPath;
    const expectedPublicFormFieldName =
      compositeChild?.publicFormFieldName ?? field.publicFormFieldName;
    const expectedRuntimeFieldKey = compositeChild
      ? compositeChild.publicFormFieldName
      : field.runtimeFieldKey;

    if (entry.source.draftPath !== expectedDraftPath) {
      findings.push({
        canonicalKey: entry.canonicalKey,
        canonicalFieldId,
        reason: "draft_path_mismatch",
      });
    }
    if (entry.source.publicFormFieldName !== expectedPublicFormFieldName) {
      findings.push({
        canonicalKey: entry.canonicalKey,
        canonicalFieldId,
        reason: "public_form_field_name_mismatch",
      });
    }
    if (entry.source.runtimeFieldKey !== expectedRuntimeFieldKey) {
      findings.push({
        canonicalKey: entry.canonicalKey,
        canonicalFieldId,
        reason: "runtime_field_key_mismatch",
      });
    }

    if (
      field.sensitivity === "protected" &&
      fieldContract &&
      !hasMatchingProtectedSafeOutput({
        safeOutput: fieldContract.safeOutput,
        protectedField: entry.protectedField,
      })
    ) {
      findings.push({
        canonicalKey: entry.canonicalKey,
        canonicalFieldId,
        reason: "protected_safe_output_mismatch",
      });
    }
  }

  return { links, findings };
}

function expectedTypeCompatible(
  expected: FiservPdfTarget["fieldType"] | undefined,
  actual: FiservPdfInventoryFieldKind | undefined,
): boolean {
  if (!expected || !actual) {
    return true;
  }
  if (expected === "text") {
    return actual === "text" || actual === "signature";
  }
  if (expected === "checkbox") {
    return actual === "checkbox" || actual === "radio";
  }
  if (expected === "radio") {
    return actual === "checkbox" || actual === "radio" || actual === "push_button";
  }
  if (expected === "signature") {
    return actual === "signature" || actual === "text";
  }
  return true;
}

export function getFiservPdfEligibleNamedTargets(
  entries: readonly FiservPdfMappingEntry[] = FISERV_PDF_MAPPING_ENTRIES,
): readonly NamedTarget[] {
  return entries.flatMap((entry) =>
    (entry.targets ?? [])
      .filter(isNamedAcroFormTarget)
      .filter(() => entry.status !== "target_missing")
      .map((target) => ({
        canonicalKey: entry.canonicalKey,
        status: entry.status,
        confidence: entry.confidence,
        target,
      })),
  );
}

export function validateFiservPdfInventoryContractTargets(
  inventory: FiservPdfInventory,
  entries: readonly FiservPdfMappingEntry[] = FISERV_PDF_MAPPING_ENTRIES,
): FiservPdfInventoryContractValidationSummary {
  const fieldsByName = new Map(inventory.fields.map((field) => [field.fullName, field]));
  const widgetsByName = new Map<string, number>();
  for (const widget of inventory.widgets) {
    widgetsByName.set(widget.fieldName, (widgetsByName.get(widget.fieldName) ?? 0) + 1);
  }

  const eligibleTargets = getFiservPdfEligibleNamedTargets(entries);
  const uniqueTargets = new Map<string, FiservPdfInventoryContractTargetRecord>();
  const ownersByDestination = new Map<string, Set<string>>();
  const missingNamedTargets: FiservPdfInventoryContractTargetRecord[] = [];
  const incompatibleTargetTypes: FiservPdfInventoryContractTargetRecord[] = [];
  const repeatedTargetFindings: FiservPdfInventoryContractTargetRecord[] = [];
  const lowConfidenceTargetsPresent: FiservPdfInventoryContractTargetRecord[] = [];
  const unresolvedNamedTargetsPresent: FiservPdfInventoryContractTargetRecord[] = [];
  const excludedEntriesByReason: Record<string, number> = {};

  for (const entry of entries) {
    const targets = entry.targets ?? [];
    const namedTargets = targets.filter(isNamedAcroFormTarget);
    for (const target of targets) {
      if (
        target.behavior !== "named_acroform_field" &&
        target.behavior !== "graphical_or_coordinate_destination"
      ) {
        continue;
      }
      const owners = ownersByDestination.get(target.fieldName) ?? new Set<string>();
      owners.add(entry.canonicalKey);
      ownersByDestination.set(target.fieldName, owners);
    }
    if (targets.some((target) => target.behavior === "agreement_text")) {
      excludedEntriesByReason.agreement_text =
        (excludedEntriesByReason.agreement_text ?? 0) +
        targets.filter((target) => target.behavior === "agreement_text").length;
    }
    if (targets.some((target) => target.behavior === "metadata_only")) {
      excludedEntriesByReason.metadata_only =
        (excludedEntriesByReason.metadata_only ?? 0) + 1;
    }
    if (targets.some((target) => target.behavior === "graphical_or_coordinate_destination")) {
      excludedEntriesByReason.graphical_or_coordinate_destination =
        (excludedEntriesByReason.graphical_or_coordinate_destination ?? 0) + 1;
    }
    if (namedTargets.length === 0) {
      excludedEntriesByReason.no_named_acroform_target =
        (excludedEntriesByReason.no_named_acroform_target ?? 0) + 1;
    }
    if (entry.status === "target_missing") {
      excludedEntriesByReason.target_missing =
        (excludedEntriesByReason.target_missing ?? 0) + namedTargets.length;
    }
  }

  for (const item of eligibleTargets) {
    const field = fieldsByName.get(item.target.fieldName);
    const record: FiservPdfInventoryContractTargetRecord = {
      canonicalKey: item.canonicalKey,
      status: item.status,
      confidence: item.confidence,
      fieldName: item.target.fieldName,
      expectedFieldType: item.target.fieldType ?? null,
      actualFieldKind: field?.fieldKind ?? null,
      widgetCount: widgetsByName.get(item.target.fieldName) ?? 0,
    };
    if (!uniqueTargets.has(item.target.fieldName)) {
      uniqueTargets.set(item.target.fieldName, record);
    }
    if (!field) {
      missingNamedTargets.push(record);
      continue;
    }
    if (!expectedTypeCompatible(item.target.fieldType, field.fieldKind)) {
      incompatibleTargetTypes.push(record);
    }
    if (record.widgetCount > 1) {
      repeatedTargetFindings.push(record);
    }
    if (item.status === "mapped_low_confidence" || item.confidence !== "high") {
      lowConfidenceTargetsPresent.push(record);
    }
    if (
      item.status === "source_missing" ||
      item.status === "product_decision_required" ||
      item.status === "future_implementation_required"
    ) {
      unresolvedNamedTargetsPresent.push(record);
    }
  }

  return {
    contractEntryCount: entries.length,
    eligibleNamedTargetsChecked: uniqueTargets.size,
    eligibleNamedTargets: [...uniqueTargets.values()].sort((a, b) =>
      a.fieldName.localeCompare(b.fieldName),
    ),
    missingNamedTargets: missingNamedTargets.sort((a, b) =>
      a.fieldName.localeCompare(b.fieldName),
    ),
    incompatibleTargetTypes: incompatibleTargetTypes.sort((a, b) =>
      a.fieldName.localeCompare(b.fieldName),
    ),
    duplicateDestinationOwners: [...ownersByDestination.entries()]
      .filter(([, owners]) => owners.size > 1)
      .map(([fieldName, owners]) => ({
        fieldName,
        canonicalKeys: [...owners].sort(),
      }))
      .sort((a, b) => a.fieldName.localeCompare(b.fieldName)),
    repeatedTargetFindings: repeatedTargetFindings.sort((a, b) =>
      a.fieldName.localeCompare(b.fieldName),
    ),
    lowConfidenceTargetsPresent: lowConfidenceTargetsPresent.sort((a, b) =>
      `${a.fieldName}:${a.canonicalKey}`.localeCompare(`${b.fieldName}:${b.canonicalKey}`),
    ),
    unresolvedNamedTargetsPresent: unresolvedNamedTargetsPresent.sort((a, b) =>
      `${a.fieldName}:${a.canonicalKey}`.localeCompare(`${b.fieldName}:${b.canonicalKey}`),
    ),
    excludedEntriesByReason,
  };
}
