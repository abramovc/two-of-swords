import type { FiservValueType } from "./fiserv-v2-field-contract";
import type { FiservV3FieldDefinition } from "./fiserv-v3-field-semantics";
import type { FiservPdfMappingEntry } from "./fiserv-pdf-mapping/types";

export const FISERV_V3_CONSUMER_SURFACES = [
  "merchant",
  "internal",
  "internal_edit",
  "merchant_review",
  "signed_review",
  "pdf",
  "signing",
] as const;
export type FiservV3ConsumerSurface =
  (typeof FISERV_V3_CONSUMER_SURFACES)[number];

/** Consumer assertions, not field definitions, value loaders, or storage permission. */
export type FiservV3ConsumerBinding = {
  fieldId: string;
  surface: FiservV3ConsumerSurface;
  targets: readonly string[];
  access: "ordinary" | "safe_summary" | "protected_boundary";
  accepts: FiservValueType;
  unit: "currency" | "percent" | null;
  options?: readonly string[];
  condition: "always" | "legal_address_differs" | "currently_processing";
  exclusion?: string;
};

/** Observations across applicable states, not a registry copied from the bindings. */
export type FiservV3ConsumerEvidence = Record<
  FiservV3ConsumerSurface,
  ReadonlySet<string>
>;

/** Deliberately finite: compare bindings with 735 and independently observed consumers. */
export function checkFiservV3ConsumerConformance(
  fields: readonly FiservV3FieldDefinition[],
  bindings: readonly FiservV3ConsumerBinding[],
  evidence: FiservV3ConsumerEvidence,
) {
  const findings: string[] = [];
  const fail = (id: string, surface: string, reason: string) =>
    findings.push(`${id} / ${surface}: ${reason}`);
  const byId = new Map(fields.map((field) => [field.id, field]));
  for (const binding of bindings) {
    const field = byId.get(binding.fieldId);
    if (!field) {
      fail(binding.fieldId, binding.surface, "unknown or removed field");
      continue;
    }
    const category = binding.surface.endsWith("_review")
      ? "review"
      : binding.surface === "internal_edit"
        ? "internal"
        : binding.surface;
    const applicability =
      field.consumers[category as keyof typeof field.consumers];
    if (binding.exclusion !== undefined) {
      if (
        !binding.exclusion.trim() ||
        applicability.kind !== "excluded" ||
        !applicability.reason.trim()
      )
        fail(field.id, binding.surface, "unjustified exclusion");
      if (binding.targets.length)
        fail(field.id, binding.surface, "excluded binding has active targets");
      continue;
    }
    if (applicability.kind === "excluded")
      fail(field.id, binding.surface, "exclusion must be explicit");
    if (!binding.targets.length)
      fail(field.id, binding.surface, "missing concrete target");
    for (const target of binding.targets) {
      if (!evidence[binding.surface].has(target))
        fail(field.id, binding.surface, `missing target ${target}`);
    }
    if (
      binding.surface === "merchant" &&
      field.storageBoundary === "normal_packet_data" &&
      !binding.targets.includes(
        `${field.publicSection}:${field.publicFormFieldName}`,
      )
    )
      fail(field.id, binding.surface, "stale public control name");
    if (
      (binding.surface === "internal" || binding.surface === "internal_edit") &&
      !binding.targets.includes(field.fieldKey)
    )
      fail(field.id, binding.surface, "stale internal row key");
    if (binding.accepts !== field.valueType || binding.unit !== field.unit)
      fail(field.id, binding.surface, "incompatible type or unit");
    if (
      binding.options &&
      JSON.stringify([...binding.options].sort()) !==
        JSON.stringify(
          (field.options ?? []).map((option) => option.value).sort(),
        )
    )
      fail(field.id, binding.surface, "incompatible options");
    const condition =
      field.requirement === "legal_address_differs" ||
      field.requirement === "currently_processing"
        ? field.requirement
        : "always";
    if (binding.condition !== condition)
      fail(field.id, binding.surface, "stale conditional participation");
    const protectedBoundary =
      field.storageBoundary !== "normal_packet_data" ||
      field.sensitivity === "protected";
    if (protectedBoundary && binding.access === "ordinary")
      fail(field.id, binding.surface, "protected field has ordinary binding");
    if (
      protectedBoundary &&
      [
        "internal",
        "internal_edit",
        "merchant_review",
        "signed_review",
      ].includes(binding.surface) &&
      binding.access !== "safe_summary"
    )
      fail(field.id, binding.surface, "generic display requires safe summary");
  }
  for (const field of fields) {
    for (const surface of FISERV_V3_CONSUMER_SURFACES) {
      const matches = bindings.filter(
        (binding) =>
          binding.fieldId === field.id && binding.surface === surface,
      );
      if (matches.length !== 1)
        fail(
          field.id,
          surface,
          matches.length
            ? "duplicate binding"
            : "missing required binding or exclusion",
        );
    }
  }
  return findings;
}

/** Numeric direct mappings must retain their units; enum/derived transforms stay specialized. */
export function checkFiservV3PdfBindingTransforms(
  bindings: readonly FiservV3ConsumerBinding[],
  mappings: readonly FiservPdfMappingEntry[],
) {
  return bindings
    .filter((binding) => binding.surface === "pdf" && !binding.exclusion)
    .flatMap((binding) =>
      binding.targets.flatMap((target) => {
        const entry = mappings.find((entry) => entry.canonicalKey === target);
        if (
          !entry ||
          entry.status !== "mapped" ||
          entry.source.canonicalFieldId !== binding.fieldId
        )
          return [];
        const expected =
          binding.unit === "currency"
            ? "currency"
            : binding.unit === "percent"
              ? "percentage"
              : null;
        return expected && entry.transform !== expected
          ? [
              `${binding.fieldId} / pdf: ${target} requires ${expected} transform`,
            ]
          : [];
      }),
    );
}
