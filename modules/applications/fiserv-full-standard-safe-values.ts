import {
  getFiservDraftPathValue,
  getFiservFieldById,
  getFiservFullStandardCanonicalFieldDefinition,
  type FiservCanonicalFieldDefinition,
  type FiservFullStandardFoundationFieldId,
} from "@/modules/applications/fiserv-v2-field-contract";

export type FiservFullStandardNormalSafeFieldId = Exclude<
  FiservFullStandardFoundationFieldId,
  "owner_ssn"
>;

export type FiservFullStandardSafeValueByFieldId = {
  [FieldId in FiservFullStandardNormalSafeFieldId]: FieldId extends "legal_address_same_as_business"
    ? boolean
    : string;
} & {
  owner_ssn: { lastFour: string };
};

export type FiservNormalPacketSafeFieldProvenance = {
  source: "applications_draft_data" | "public_submission_autosave_data";
  selection: "primary" | "fallback";
  fallback: "none" | "used" | "present_same" | "present_conflicts";
};

export type FiservProtectedOwnerIdentitySafeFieldProvenance = {
  source: "protected_owner_identity_storage";
  selection: "primary";
};

export type FiservSafeFieldProvenance =
  | FiservNormalPacketSafeFieldProvenance
  | FiservProtectedOwnerIdentitySafeFieldProvenance;

type ResolvedNormalSafeField = {
  [FieldId in FiservFullStandardNormalSafeFieldId]: {
    kind: "resolved";
    fieldId: FieldId;
    output: "safe_value";
    value: FiservFullStandardSafeValueByFieldId[FieldId];
    provenance: FiservNormalPacketSafeFieldProvenance;
  };
}[FiservFullStandardNormalSafeFieldId];

export type FiservSafeFieldResolution =
  | ResolvedNormalSafeField
  | {
      kind: "resolved";
      fieldId: "owner_ssn";
      output: "last_four_summary";
      value: FiservFullStandardSafeValueByFieldId["owner_ssn"];
      provenance: FiservProtectedOwnerIdentitySafeFieldProvenance;
    }
  | {
      kind: "unavailable";
      fieldId: FiservFullStandardFoundationFieldId;
      reason:
        | "missing"
        | "invalid_source"
        | "protected_unavailable"
        | "source_unavailable";
      provenance?: FiservSafeFieldProvenance;
    };

export type FiservSafeOwnerIdentitySsnSummarySnapshot = {
  ssnLast4: string;
};

export type FiservSafeOwnerIdentitySummarySource =
  | { kind: "not_loaded" }
  | { kind: "missing" }
  | {
      kind: "available";
      value: FiservSafeOwnerIdentitySsnSummarySnapshot;
    };

export type FiservApplicationAutosaveSnapshot =
  | { kind: "not_available" }
  | { kind: "available"; value: unknown };

export type FiservApplicationSafeValueContext = {
  kind: "application";
  applicationDraftData: unknown;
  publicSubmissionAutosaveData: FiservApplicationAutosaveSnapshot;
  ownerIdentitySummary: FiservSafeOwnerIdentitySummarySource;
};

export type FiservPublicSessionSafeValueContext = {
  kind: "public_session";
  publicSubmissionAutosaveData: unknown;
  ownerIdentitySummary: FiservSafeOwnerIdentitySummarySource;
};

export type FiservFullStandardSafeValueContext =
  | FiservApplicationSafeValueContext
  | FiservPublicSessionSafeValueContext;

type NormalFieldValue = string | boolean;

type NormalFieldValueCandidate =
  | { kind: "absent" }
  | { kind: "present_blank" }
  | { kind: "invalid" }
  | { kind: "value"; value: NormalFieldValue };

function assertNever(_value: never, message: string): never {
  throw new Error(message);
}

function getNormalFieldCandidate({
  definition,
  source,
}: {
  definition: FiservCanonicalFieldDefinition;
  source: unknown;
}): NormalFieldValueCandidate {
  const legacyField = getFiservFieldById(definition.id);

  if (!legacyField) {
    throw new Error("Missing legacy Fiserv draft-path compatibility field.");
  }

  if (legacyField.sensitivity === "protected") {
    throw new Error("Protected fields cannot resolve through normal packet data.");
  }

  const value = getFiservDraftPathValue(source, legacyField.draftPath);

  if (value === undefined) {
    return { kind: "absent" };
  }

  if (definition.valueType === "boolean") {
    return typeof value === "boolean"
      ? { kind: "value", value }
      : { kind: "invalid" };
  }

  if (typeof value !== "string") {
    return { kind: "invalid" };
  }

  return value.trim().length > 0
    ? { kind: "value", value }
    : { kind: "present_blank" };
}

function normalProvenance({
  source,
  selection,
  fallback,
}: FiservNormalPacketSafeFieldProvenance): FiservNormalPacketSafeFieldProvenance {
  return { source, selection, fallback };
}

function unavailableNormalField({
  fieldId,
  reason,
  provenance,
}: {
  fieldId: FiservFullStandardNormalSafeFieldId;
  reason: Extract<FiservSafeFieldResolution, { kind: "unavailable" }>["reason"];
  provenance?: FiservNormalPacketSafeFieldProvenance;
}): FiservSafeFieldResolution {
  return { kind: "unavailable", fieldId, reason, provenance };
}

function resolvedNormalField({
  fieldId,
  value,
  provenance,
}: {
  fieldId: FiservFullStandardNormalSafeFieldId;
  value: NormalFieldValue;
  provenance: FiservNormalPacketSafeFieldProvenance;
}): FiservSafeFieldResolution {
  return {
    kind: "resolved",
    fieldId,
    output: "safe_value",
    value,
    provenance,
  } as ResolvedNormalSafeField;
}

function resolveApplicationNormalField({
  context,
  definition,
}: {
  context: FiservApplicationSafeValueContext;
  definition: FiservCanonicalFieldDefinition;
}): FiservSafeFieldResolution {
  const fieldId = definition.id as FiservFullStandardNormalSafeFieldId;
  const primary = getNormalFieldCandidate({
    definition,
    source: context.applicationDraftData,
  });
  const primaryProvenance = normalProvenance({
    source: "applications_draft_data",
    selection: "primary",
    fallback: "none",
  });

  if (primary.kind === "invalid") {
    return unavailableNormalField({
      fieldId,
      reason: "invalid_source",
      provenance: primaryProvenance,
    });
  }

  if (primary.kind === "present_blank") {
    return unavailableNormalField({
      fieldId,
      reason: "missing",
      provenance: primaryProvenance,
    });
  }

  const fallbackSnapshot = context.publicSubmissionAutosaveData;
  const fallback =
    fallbackSnapshot.kind === "available"
      ? getNormalFieldCandidate({
          definition,
          source: fallbackSnapshot.value,
        })
      : null;

  if (primary.kind === "value") {
    const fallbackState =
      fallback?.kind === "value"
        ? fallback.value === primary.value
          ? "present_same"
          : "present_conflicts"
        : "none";

    return resolvedNormalField({
      fieldId,
      value: primary.value,
      provenance: normalProvenance({
        ...primaryProvenance,
        fallback: fallbackState,
      }),
    });
  }

  if (!fallback) {
    return unavailableNormalField({ fieldId, reason: "missing" });
  }

  const fallbackProvenance = normalProvenance({
    source: "public_submission_autosave_data",
    selection: "fallback",
    fallback: "used",
  });

  if (fallback.kind === "invalid") {
    return unavailableNormalField({
      fieldId,
      reason: "invalid_source",
      provenance: fallbackProvenance,
    });
  }

  if (fallback.kind === "absent" || fallback.kind === "present_blank") {
    return unavailableNormalField({ fieldId, reason: "missing" });
  }

  return resolvedNormalField({
    fieldId,
    value: fallback.value,
    provenance: fallbackProvenance,
  });
}

function resolvePublicSessionNormalField({
  context,
  definition,
}: {
  context: FiservPublicSessionSafeValueContext;
  definition: FiservCanonicalFieldDefinition;
}): FiservSafeFieldResolution {
  const fieldId = definition.id as FiservFullStandardNormalSafeFieldId;
  const candidate = getNormalFieldCandidate({
    definition,
    source: context.publicSubmissionAutosaveData,
  });
  const provenance = normalProvenance({
    source: "public_submission_autosave_data",
    selection: "primary",
    fallback: "none",
  });

  if (candidate.kind === "invalid") {
    return unavailableNormalField({
      fieldId,
      reason: "invalid_source",
      provenance,
    });
  }

  if (candidate.kind === "absent" || candidate.kind === "present_blank") {
    return unavailableNormalField({ fieldId, reason: "missing" });
  }

  return resolvedNormalField({ fieldId, value: candidate.value, provenance });
}

function resolveNormalPacketData({
  context,
  definition,
}: {
  context: FiservFullStandardSafeValueContext;
  definition: FiservCanonicalFieldDefinition;
}): FiservSafeFieldResolution {
  if (definition.sensitivity === "protected") {
    throw new Error("Protected fields cannot resolve through normal packet data.");
  }

  if (definition.safeOutput.kind !== "safe_value") {
    throw new Error("Normal packet fields must use the canonical safe_value output.");
  }

  switch (context.kind) {
    case "application":
      return resolveApplicationNormalField({ context, definition });
    case "public_session":
      return resolvePublicSessionNormalField({ context, definition });
    default:
      return assertNever(context, "Unsupported Full Standard safe-value context");
  }
}

function resolveOwnerIdentitySsn({
  context,
  definition,
}: {
  context: FiservFullStandardSafeValueContext;
  definition: FiservCanonicalFieldDefinition;
}): FiservSafeFieldResolution {
  if (definition.id !== "owner_ssn") {
    throw new Error("Owner Identity adapter only supports the owner_ssn proof field.");
  }

  if (definition.safeOutput.kind !== "last_four_summary") {
    throw new Error(
      "Owner SSN must use the canonical last_four_summary output.",
    );
  }

  const summary = context.ownerIdentitySummary;
  const provenance: FiservProtectedOwnerIdentitySafeFieldProvenance = {
    source: "protected_owner_identity_storage",
    selection: "primary",
  };

  switch (summary.kind) {
    case "not_loaded":
      return {
        kind: "unavailable",
        fieldId: "owner_ssn",
        reason: "source_unavailable",
      };
    case "missing":
      return { kind: "unavailable", fieldId: "owner_ssn", reason: "missing" };
    case "available":
      if (!/^\d{4}$/.test(summary.value.ssnLast4)) {
        return {
          kind: "unavailable",
          fieldId: "owner_ssn",
          reason: "protected_unavailable",
          provenance,
        };
      }

      return {
        kind: "resolved",
        fieldId: "owner_ssn",
        output: "last_four_summary",
        value: { lastFour: summary.value.ssnLast4 },
        provenance,
      };
    default:
      return assertNever(summary, "Unsupported Owner Identity summary source");
  }
}

/**
 * Resolves a known canonical definition. The canonical-ID entry point below is
 * the public runtime API; this narrow export exists for synthetic contract
 * fixtures that prove an unsupported storage boundary fails loudly.
 */
export function resolveSafeFullStandardCanonicalDefinition({
  context,
  definition,
}: {
  context: FiservFullStandardSafeValueContext;
  definition: FiservCanonicalFieldDefinition;
}): FiservSafeFieldResolution {
  switch (definition.storageBoundary.kind) {
    case "normal_packet_data":
      return resolveNormalPacketData({ context, definition });
    case "protected":
      switch (definition.storageBoundary.boundary) {
        case "owner_identity":
          return resolveOwnerIdentitySsn({ context, definition });
        default:
          return assertNever(
            definition.storageBoundary.boundary,
            "Unsupported protected Full Standard storage boundary",
          );
      }
    default:
      return assertNever(
        definition.storageBoundary,
        "Unsupported Full Standard storage boundary",
      );
  }
}

/**
 * Resolves one canonical Full Standard foundation field from authorized,
 * preloaded snapshots. It never loads storage, decrypts values, or accepts an
 * output-mode override.
 */
export function resolveSafeFullStandardField({
  context,
  fieldId,
}: {
  context: FiservFullStandardSafeValueContext;
  fieldId: FiservFullStandardFoundationFieldId;
}): FiservSafeFieldResolution {
  const definition = getFiservFullStandardCanonicalFieldDefinition(fieldId);

  if (!definition) {
    throw new Error("Unknown Full Standard foundation field ID.");
  }

  return resolveSafeFullStandardCanonicalDefinition({ context, definition });
}

/**
 * Resolves an ordered field list by repeatedly applying the canonical-ID
 * primitive to the same preloaded context. It performs no I/O or caching.
 */
export function resolveSafeFullStandardFields({
  context,
  fieldIds,
}: {
  context: FiservFullStandardSafeValueContext;
  fieldIds: readonly FiservFullStandardFoundationFieldId[];
}): readonly FiservSafeFieldResolution[] {
  return fieldIds.map((fieldId) =>
    resolveSafeFullStandardField({ context, fieldId }),
  );
}
