import { formatFiservMccDisplay } from "@/modules/applications/fiserv-mcc-options";
import {
  getEffectiveFiservBillingAddressSource,
  getFiservDraftData,
} from "@/modules/applications/fiserv-draft";
import { getFiservApplicationFieldContractVersion } from "@/modules/applications/fiserv-field-contract-version";
import {
  getFiservFullStandardCanonicalFieldDefinition,
  getFiservFieldLabel,
  type FiservFullStandardFoundationFieldId,
} from "@/modules/applications/fiserv-v2-field-contract";
import {
  getFiservFullStandardPackageFieldRule,
  type FiservFullStandardReviewSurfaceRule,
} from "@/modules/applications/fiserv-full-standard-field-rules";
import {
  resolveSafeFullStandardFields,
  type FiservFullStandardNormalSafeFieldId,
  type FiservSafeFieldResolution,
} from "@/modules/applications/fiserv-full-standard-safe-values";

const INDEPENDENT_REVIEW_FIELD_IDS = [
  "business_legal_name",
  "business_dba",
  "business_tax_id",
  "business_start_date",
  "business_industry",
  "business_email",
  "business_phone",
  "business_website",
  "company_structure",
  "state_filed",
  "products_services_sold",
] as const satisfies readonly FiservFullStandardNormalSafeFieldId[];

const BUSINESS_ADDRESS_FIELD_IDS = [
  "business_address",
  "business_city",
  "business_state",
  "business_zip",
] as const satisfies readonly FiservFullStandardNormalSafeFieldId[];

const LEGAL_ADDRESS_FIELD_IDS = [
  "legal_address",
  "legal_city",
  "legal_state",
  "legal_zip",
] as const satisfies readonly FiservFullStandardNormalSafeFieldId[];

const BASE_MERCHANT_REVIEW_BUSINESS_FIELD_IDS = [
  ...INDEPENDENT_REVIEW_FIELD_IDS,
  ...BUSINESS_ADDRESS_FIELD_IDS,
  "legal_address_same_as_business",
] as const satisfies readonly FiservFullStandardNormalSafeFieldId[];

/**
 * The merchant Review Business adoption is intentionally limited to the
 * current Full Standard Business foundation and its address control. It never
 * requests the protected owner_ssn field.
 */
export const FISERV_MERCHANT_REVIEW_BUSINESS_FIELD_IDS = [
  ...INDEPENDENT_REVIEW_FIELD_IDS,
  ...BUSINESS_ADDRESS_FIELD_IDS,
  "legal_address_same_as_business",
  ...LEGAL_ADDRESS_FIELD_IDS,
] as const satisfies readonly FiservFullStandardNormalSafeFieldId[];

export type FiservMerchantReviewBusinessFieldId =
  (typeof FISERV_MERCHANT_REVIEW_BUSINESS_FIELD_IDS)[number];

export type FiservMerchantReviewBusinessRow = {
  canonicalFieldId:
    | (typeof INDEPENDENT_REVIEW_FIELD_IDS)[number]
    | "business_address_aggregate"
    | "legal_address_aggregate"
    | "billing_address_source"
    | "has_additional_owners_25_pct";
  label: string;
  value: string;
};

export type FiservMerchantReviewBusinessProjection = {
  rows: readonly FiservMerchantReviewBusinessRow[];
  /** Safe, presentation-ready values for the existing collapsed Business card. */
  summary: string;
};

type ResolutionByFieldId = ReadonlyMap<
  FiservFullStandardFoundationFieldId,
  FiservSafeFieldResolution
>;

function getReviewLabel(fieldId: FiservFullStandardFoundationFieldId) {
  const review: FiservFullStandardReviewSurfaceRule =
    getFiservFullStandardPackageFieldRule(fieldId).review;

  return (
    review.labelOverride ??
    getFiservFullStandardCanonicalFieldDefinition(fieldId).label
  );
}

function getResolvedString({
  resolutions,
  fieldId,
}: {
  resolutions: ResolutionByFieldId;
  fieldId: FiservFullStandardNormalSafeFieldId;
}) {
  const resolution = resolutions.get(fieldId);

  return resolution?.kind === "resolved" &&
    resolution.output === "safe_value" &&
    typeof resolution.value === "string"
    ? resolution.value.trim()
    : null;
}

function getResolvedBoolean({
  resolutions,
  fieldId,
}: {
  resolutions: ResolutionByFieldId;
  fieldId: "legal_address_same_as_business";
}) {
  const resolution = resolutions.get(fieldId);

  return resolution?.kind === "resolved" &&
    resolution.output === "safe_value" &&
    typeof resolution.value === "boolean"
    ? resolution.value
    : null;
}

function hasResolvedRequiredAggregateMembers({
  resolutions,
  fieldIds,
  aggregate,
}: {
  resolutions: ResolutionByFieldId;
  fieldIds: readonly FiservFullStandardNormalSafeFieldId[];
  aggregate: "business_address" | "legal_address";
}) {
  return fieldIds.every((fieldId) => {
    const packageRule = getFiservFullStandardPackageFieldRule(fieldId);
    const requirement = packageRule.requirement;
    const isRequiredForCurrentAggregate =
      requirement.kind === "required" ||
      (aggregate === "legal_address" &&
        requirement.kind === "conditional" &&
        requirement.condition.kind === "legal_address_differs_from_business");

    return !isRequiredForCurrentAggregate ||
      getResolvedString({ resolutions, fieldId }) !== null;
  });
}

function hasIndependentReviewPolicy(
  fieldId: (typeof INDEPENDENT_REVIEW_FIELD_IDS)[number],
) {
  const review = getFiservFullStandardPackageFieldRule(fieldId).review;

  return (
    review.visible &&
    review.summary === "safe_output" &&
    review.presentation.kind === "independent_row"
  );
}

function hasAggregateReviewPolicy({
  fieldIds,
  aggregate,
}: {
  fieldIds: readonly FiservFullStandardNormalSafeFieldId[];
  aggregate: "business_address" | "legal_address";
}) {
  return fieldIds.every((fieldId) => {
    const review = getFiservFullStandardPackageFieldRule(fieldId).review;

    return (
      !review.visible &&
      review.summary === "omit" &&
      review.presentation.kind === "aggregate_input" &&
      review.presentation.aggregate === aggregate
    );
  });
}

function hasPresentationControlPolicy() {
  const review = getFiservFullStandardPackageFieldRule(
    "legal_address_same_as_business",
  ).review;

  return (
    !review.visible &&
    review.summary === "omit" &&
    review.presentation.kind === "presentation_control"
  );
}

/** Merchant Review formatting only; it never changes the stored safe value. */
export function formatFiservMerchantReviewEin(value: string) {
  if (!/^(?:\d{9}|\d{2}-\d{7})$/.test(value)) {
    return null;
  }

  const digits = value.replace(/\D/g, "");

  return `${digits.slice(0, 2)}-${digits.slice(2)}`;
}

function formatAddress(parts: readonly (string | null)[]) {
  const [street, city, state, zip] = parts;
  const stateAndZip = [state, zip].filter(Boolean).join(" ");
  const value = [street, city, stateAndZip].filter(Boolean).join(", ");

  return value || null;
}

function formatBusinessCardSummary({
  resolutions,
}: {
  resolutions: ResolutionByFieldId;
}) {
  const cityState = [
    getResolvedString({ resolutions, fieldId: "business_city" }),
    getResolvedString({ resolutions, fieldId: "business_state" }),
  ]
    .filter(Boolean)
    .join(", ");
  const websiteOrEmail =
    getResolvedString({ resolutions, fieldId: "business_website" }) ??
    getResolvedString({ resolutions, fieldId: "business_email" });
  const summary = [
    getResolvedString({ resolutions, fieldId: "business_legal_name" }),
    cityState,
    websiteOrEmail,
  ]
    .filter(Boolean)
    .join(" · ");

  return summary || "Ready to review";
}

function projectIndependentRow({
  resolutions,
  fieldId,
}: {
  resolutions: ResolutionByFieldId;
  fieldId: (typeof INDEPENDENT_REVIEW_FIELD_IDS)[number];
}): FiservMerchantReviewBusinessRow | null {
  if (!hasIndependentReviewPolicy(fieldId)) {
    return null;
  }

  const resolvedValue = getResolvedString({ resolutions, fieldId });
  if (!resolvedValue) {
    return null;
  }

  const value =
    fieldId === "business_tax_id"
      ? formatFiservMerchantReviewEin(resolvedValue)
      : fieldId === "business_industry"
        ? formatFiservMccDisplay(resolvedValue)
        : resolvedValue;

  return value
    ? { canonicalFieldId: fieldId, label: getReviewLabel(fieldId), value }
    : null;
}

function projectAddressRow({
  resolutions,
  fieldIds,
  aggregate,
  rowFieldId,
}: {
  resolutions: ResolutionByFieldId;
  fieldIds: readonly FiservFullStandardNormalSafeFieldId[];
  aggregate: "business_address" | "legal_address";
  rowFieldId: "business_address_aggregate" | "legal_address_aggregate";
}): FiservMerchantReviewBusinessRow | null {
  if (
    !hasAggregateReviewPolicy({ fieldIds, aggregate }) ||
    !hasResolvedRequiredAggregateMembers({ resolutions, fieldIds, aggregate })
  ) {
    return null;
  }

  const value = formatAddress(
    fieldIds.map((fieldId) => getResolvedString({ resolutions, fieldId })),
  );

  return value
    ? {
        canonicalFieldId: rowFieldId,
        label: getReviewLabel(fieldIds[0]),
        value,
      }
    : null;
}

/**
 * Projects the direct persisted public-session autosave snapshot into the
 * Fiserv merchant Review Business rows. This is not an Application fallback,
 * effective-draft merger, protected loader, or cross-consumer renderer.
 */
export function projectFiservMerchantReviewBusiness({
  autosaveData,
}: {
  autosaveData: unknown;
}): FiservMerchantReviewBusinessProjection {
  const resolutions = new Map(
    resolveSafeFullStandardFields({
      context: {
        kind: "public_session",
        publicSubmissionAutosaveData: autosaveData,
        ownerIdentitySummary: { kind: "not_loaded" },
      },
      fieldIds: BASE_MERCHANT_REVIEW_BUSINESS_FIELD_IDS,
    }).map((resolution) => [resolution.fieldId, resolution] as const),
  );

  const rows = INDEPENDENT_REVIEW_FIELD_IDS.map((fieldId) =>
    projectIndependentRow({ resolutions, fieldId }),
  ).filter((row): row is FiservMerchantReviewBusinessRow => row !== null);
  const businessAddress = projectAddressRow({
    resolutions,
    fieldIds: BUSINESS_ADDRESS_FIELD_IDS,
    aggregate: "business_address",
    rowFieldId: "business_address_aggregate",
  });
  const legalAddressSameAsBusiness = getResolvedBoolean({
    resolutions,
    fieldId: "legal_address_same_as_business",
  });
  if (legalAddressSameAsBusiness === false) {
    for (const resolution of resolveSafeFullStandardFields({
      context: {
        kind: "public_session",
        publicSubmissionAutosaveData: autosaveData,
        ownerIdentitySummary: { kind: "not_loaded" },
      },
      fieldIds: LEGAL_ADDRESS_FIELD_IDS,
    })) {
      resolutions.set(resolution.fieldId, resolution);
    }
  }

  const legalAddress =
    hasPresentationControlPolicy() && legalAddressSameAsBusiness === true
      ? {
          canonicalFieldId: "legal_address_aggregate" as const,
          label: getReviewLabel("legal_address"),
          value: "Same as business address",
        }
      : hasPresentationControlPolicy() && legalAddressSameAsBusiness === false
        ? projectAddressRow({
            resolutions,
            fieldIds: LEGAL_ADDRESS_FIELD_IDS,
            aggregate: "legal_address",
            rowFieldId: "legal_address_aggregate",
          })
        : null;
  const draft = getFiservDraftData(autosaveData);
  const contractVersion =
    getFiservApplicationFieldContractVersion(autosaveData);
  const billingAddressSource = getEffectiveFiservBillingAddressSource(draft);
  const billingAddress =
    contractVersion === 3 && billingAddressSource
      ? {
          canonicalFieldId: "billing_address_source" as const,
          label: "Billing address",
          value: draft.business.legalAddressSameAsBusiness
            ? "Same as business address"
            : billingAddressSource === "business"
              ? "Business address"
              : "Legal address",
        }
      : null;

  return {
    rows: [
      ...rows,
      ...(contractVersion === 3 && draft.ownersMeta.hasAdditionalOwners25Pct
        ? [{
            canonicalFieldId: "has_additional_owners_25_pct" as const,
            label: getFiservFieldLabel("has_additional_owners_25_pct", 3),
            value: draft.ownersMeta.hasAdditionalOwners25Pct,
          }]
        : []),
      businessAddress,
      legalAddress,
      billingAddress,
    ].filter(
      (row): row is FiservMerchantReviewBusinessRow => row !== null,
    ),
    summary: formatBusinessCardSummary({ resolutions }),
  };
}
