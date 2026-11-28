import "server-only";
import { getApplicationOpportunitySources } from "./opportunity-source";
import { getOverviewSignatureState, getOverviewStandingTimestamps } from "./application-overview";
import { getApplicationOverviewSigningEvidence } from "./application-overview-signing";
import { getFriendlyApplicationReference } from "@/modules/applications/application-reference";
import {
  getApplicationCurrentAnswers,
  hasApplicationCurrentAnswers,
} from "@/modules/applications/fiserv-current-answers";
import { formatOperationalTimestamp } from "@/lib/datetime";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import {
  and,
  eq,
} from "drizzle-orm";
import {
  type ApplicationDetailWorkspaceData,
} from "@/app/dashboard/applications/[id]/application-detail-workspace";
import {
  getOwnerIdentityFieldSummary,
  getOwnerIdentityFieldSummaryValue,
  type PublicSubmissionOwnerIdentityFieldSummary,
} from "@/components/online-forms/public-owner-identity-summary";
import { getDb } from "@/db/client";
import {
  publicSubmissionBankAccounts,
  type PublicSubmissionBankAccountMaskedSummary,
} from "@/db/schema";
import { getCurrentAppContext } from "@/lib/app-context";
import { isAdmin } from "@/lib/visibility";
import { getApplicationActivity } from "@/modules/applications/activity";
import { getApplicationPromotionEligibility } from "@/modules/applications/application-promotion";
import { getSafeMerchantPromotionProfile } from "@/modules/applications/application-promotion-profile";
import {
  getApplicationForOrganization,
} from "@/modules/applications/queries";
import { getApplicationOwnerDisplay } from "@/modules/applications/owner-display";
import {
  getApplicationResponsibilityCapabilities,
  listEligibleApplicationAssignees,
} from "@/modules/applications/responsibility";
import {
  formatApplicationStatus,
  getApplicationStatusDate,
  isApplicationStatus,
} from "@/modules/applications/status";
import {
  getApplicationDocumentStateWithFiles,
  type DocumentRequestRowWithFiles,
} from "@/modules/online-forms/document-request-rows";
import { getDocumentRequirementDisplay } from "@/modules/online-forms/document-requirement-display";
import { getPublicSubmissionOwnerIdentityMaskedSummariesForSession } from "@/modules/online-forms/owner-identity-records";
import {
  getPackagePolicyByRuntimeKey,
  getRuntimePackageDisplayName,
  isRuntimePacketPackageKey,
} from "@/modules/package-policy";
import {
  getEffectiveStandardPreApplicationDraftData,
  getStandardPreApplicationDraftData,
  type StandardPreApplicationDraftData,
} from "@/modules/applications/standard-pre-application-draft";
import { getStandardFieldOptions } from "@/modules/applications/standard-pre-application-field-contract";
import {
  FISERV_DELIVERY_TIMEFRAME_OPTIONS,
  FISERV_REFUND_POLICY_OPTIONS,
  getEffectiveFiservDraftData,
  getFiservDraftData,
  type FiservDraftData,
} from "@/modules/applications/fiserv-draft";
import { formatFiservMccDisplay } from "@/modules/applications/fiserv-mcc-options";
import {
  getFiservPricingLabel,
  isFiservPricingMode,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import {
  FISERV_CARD_ACCEPTANCE_METHOD_OPTIONS,
  FISERV_US_STATE_OPTION_VALUES,
  getFiservFieldOptionLabel,
  getFiservFieldOptionValues,
  getFiservFieldLabel,
} from "@/modules/applications/fiserv-v2-field-contract";
import {
  getFiservApplicationFieldContractVersion,
  usesModernFiservProcessingContract,
} from "@/modules/applications/fiserv-field-contract-version";
import { getFiservSetupData } from "@/modules/applications/fiserv-setup";
import { getFiservFinalArtifactStatus } from "@/modules/applications/fiserv-final-artifacts";
import { hasAcceptedFiservExecution } from "@/modules/applications/fiserv-accepted-execution-authority";
import { getSensitiveDataRevealAvailability } from "@/modules/applications/sensitive-data-reveal";
import {
  getApplicationDetailCompletionLinkState,
  getFullStandardWorkspaceLifecycleLabel,
} from "@/modules/applications/full-standard-completion-link-usability";
import { getFullStandardCompletionLinkSource, getFullStandardCompletionLinkReadinessForSource } from "./full-standard-completion-link-action-core";

function getValidDate(value: unknown) {
  if (!value) {
    return null;
  }

  const date =
    value instanceof Date
      ? value
      : typeof value === "string" || typeof value === "number"
        ? new Date(value)
        : null;

  return date && !Number.isNaN(date.getTime()) ? date : null;
}

function formatDateTime(value: unknown, fallback = "Not available") {
  const date = getValidDate(value);

  if (!date) {
    return fallback;
  }

  return formatOperationalTimestamp(date, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDate(value: unknown, fallback = "Not available") {
  const date = getValidDate(value);

  if (!date) {
    return fallback;
  }

  return formatOperationalTimestamp(date, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatOptionalDateTime(value: unknown) {
  const date = getValidDate(value);

  return date ? formatDateTime(date) : null;
}

function formatPacketPackage(packetPackage: string | null | undefined) {
  return getRuntimePackageDisplayName(packetPackage, "Not selected");
}

function getStandardFieldOptionValues(fieldId: string) {
  return getStandardFieldOptions(fieldId).map((option) => option.value);
}

function formatSignatureRequired(
  signatureRequired: boolean | null | undefined,
) {
  if (signatureRequired === true) {
    return "Signature required";
  }

  if (signatureRequired === false) {
    return "Signature not required";
  }

  return "Not selected";
}

function getPricingDataValues(pricingData: Record<string, unknown> | null) {
  if (!pricingData) {
    return [];
  }

  return [
    pricingData.monthlyFee,
    pricingData.transactionFee,
    pricingData.rateMarkup,
    pricingData.midQualifiedRate,
    pricingData.nonQualifiedRate,
    pricingData.annualFee,
    pricingData.gatewayFee,
    pricingData.chargebackFee,
    pricingData.pciComplianceFee,
    pricingData.pricingNotes,
  ].filter((value) => typeof value === "string" && value.trim().length > 0);
}

const PRICING_DETAIL_FIELDS = [
  { key: "rateMarkup", label: "Qualified rate", suffix: "%" },
  { key: "midQualifiedRate", label: "Mid-qualified rate", suffix: "%" },
  { key: "nonQualifiedRate", label: "Non-qualified rate", suffix: "%" },
  { key: "transactionFee", label: "Transaction fee", prefix: "$" },
  { key: "monthlyFee", label: "Monthly fee", prefix: "$" },
  { key: "annualFee", label: "Annual fee", prefix: "$" },
  { key: "gatewayFee", label: "Gateway fee", prefix: "$" },
  { key: "chargebackFee", label: "Chargeback fee", prefix: "$" },
  { key: "pciComplianceFee", label: "PCI compliance fee", prefix: "$" },
  { key: "pricingNotes", label: "Pricing notes" },
] as const;

function formatPricingValue({
  value,
  prefix,
  suffix,
}: {
  value: string;
  prefix?: string;
  suffix?: string;
}) {
  if (prefix && !value.startsWith(prefix)) {
    return `${prefix}${value}`;
  }

  if (suffix && !value.endsWith(suffix)) {
    return `${value}${suffix}`;
  }

  return value;
}

function formatPricingTemplateLabel(templateKey: string) {
  return templateKey
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function getApplicationPackagePolicy(packetPackage: string | null | undefined) {
  return packetPackage && isRuntimePacketPackageKey(packetPackage)
    ? getPackagePolicyByRuntimeKey(packetPackage)
    : null;
}

function isStandardPreApplicationPacket(
  packetPackage: string | null | undefined,
) {
  return packetPackage === "pre_application";
}

function isFiservPacket(packetPackage: string | null | undefined) {
  return packetPackage === "fiserv";
}

function getFiservFinalArtifactDownloadUrl({
  applicationId,
  artifactVersionId,
  kind,
}: {
  applicationId: string;
  artifactVersionId: string;
  kind: "signed_pdf" | "esignature_certificate";
}) {
  return `/applications/${encodeURIComponent(applicationId)}/fiserv-artifacts/${encodeURIComponent(artifactVersionId)}/${kind}/download`;
}

function formatPricingSummary(
  pricing: {
    pricingMode: string | null;
    selectedPricingTemplateKey: string | null;
    pricingData: Record<string, unknown>;
    modifiedFromTemplate: boolean;
  } | null,
  emptyLabel = "Not selected",
) {
  if (!pricing?.pricingMode) {
    return emptyLabel;
  }

  if (pricing.modifiedFromTemplate) {
    return "Custom pricing / modified from template";
  }

  if (
    pricing.pricingMode === "template" &&
    pricing.selectedPricingTemplateKey
  ) {
    return formatPricingTemplateLabel(pricing.selectedPricingTemplateKey);
  }

  if (pricing.pricingMode === "custom") {
    const fiservPricingMode = pricing.pricingData.fiservPricingMode;

    if (
      typeof fiservPricingMode === "string" &&
      isFiservPricingMode(fiservPricingMode)
    ) {
      return getFiservPricingLabel(fiservPricingMode);
    }

    return getPricingDataValues(pricing.pricingData).length > 0
      ? "Custom pricing started"
      : "Custom pricing selected";
  }

  return emptyLabel;
}

function getPricingDetailRows(
  pricing: {
    pricingMode: string | null;
    selectedPricingTemplateKey: string | null;
    pricingData: Record<string, unknown>;
    modifiedFromTemplate: boolean;
  } | null,
) {
  if (!pricing?.pricingMode) {
    return [];
  }

  const rows: { label: string; value: string }[] = [
    { label: "Mode", value: formatPricingTemplateLabel(pricing.pricingMode) },
  ];

  if (pricing.selectedPricingTemplateKey) {
    rows.push({
      label: "Template",
      value: formatPricingTemplateLabel(pricing.selectedPricingTemplateKey),
    });
  }

  if (pricing.modifiedFromTemplate) {
    rows.push({ label: "Modified", value: "Yes" });
  }

  for (const field of PRICING_DETAIL_FIELDS) {
    const value = pricing.pricingData[field.key];

    if (typeof value !== "string" || !value.trim()) {
      continue;
    }

    rows.push({
      label: field.label,
      value: formatPricingValue({
        value: value.trim(),
        prefix: "prefix" in field ? field.prefix : undefined,
        suffix: "suffix" in field ? field.suffix : undefined,
      }),
    });
  }

  return rows;
}

function getRecipientName(recipient: { firstName: string; lastName: string }) {
  return `${recipient.firstName} ${recipient.lastName}`.trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getRecordString(data: Record<string, unknown>, fieldName: string) {
  const value = data[fieldName];

  return typeof value === "string" ? value.trim() : "";
}

function getPublicSubmissionBusiness(
  publicSubmission: { autosaveData: Record<string, unknown> } | null,
) {
  return isRecord(publicSubmission?.autosaveData.business)
    ? publicSubmission.autosaveData.business
    : {};
}

function getPublicSubmissionOwner(
  publicSubmission: { autosaveData: Record<string, unknown> } | null,
) {
  const owners = publicSubmission?.autosaveData.owners;

  return Array.isArray(owners) && owners.length > 0 && isRecord(owners[0])
    ? owners[0]
    : {};
}

function getOwnerDisplayName(owner: Record<string, unknown>) {
  const firstLastName = [
    getRecordString(owner, "firstName"),
    getRecordString(owner, "lastName"),
  ]
    .filter(Boolean)
    .join(" ");

  return firstLastName || getRecordString(owner, "fullName");
}

function getPublicSubmissionProcessing(
  publicSubmission: { autosaveData: Record<string, unknown> } | null,
) {
  return isRecord(publicSubmission?.autosaveData.processing)
    ? publicSubmission.autosaveData.processing
    : {};
}

function formatAddress(data: Record<string, unknown>) {
  return [
    getRecordString(data, "streetAddress"),
    getRecordString(data, "city"),
    getRecordString(data, "state"),
    getRecordString(data, "zip"),
  ]
    .filter(Boolean)
    .join(", ");
}

function formatPercent(value: string) {
  return value && !value.includes("%") ? `${value}%` : value;
}

function formatPaymentMix(processing: Record<string, unknown>) {
  const cardPresent = getRecordString(processing, "cardPresent");
  const cardNotPresent = getRecordString(processing, "cardNotPresent");
  const motoKeyed = getRecordString(processing, "motoKeyed");

  return cardPresent || cardNotPresent || motoKeyed
    ? `${formatPercent(cardPresent || "0")} in-person / ${formatPercent(
        cardNotPresent || "0",
      )} e-commerce / ${formatPercent(motoKeyed || "0")} MOTO/keyed`
    : "";
}

function formatAccountType(value: string) {
  return value
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function formatMaskedAccount(last4: string, prefix: string) {
  return last4 ? `${prefix}${last4}` : "";
}

const MERCHANT_COMPLETED_BANK_VALUE = "To be completed by merchant";
const MERCHANT_COMPLETED_OWNER_IDENTITY_VALUE =
  "To be completed by merchant";

function getFiservBankRowsFromSummary(
  bankSummary: PublicSubmissionBankAccountMaskedSummary | null,
): ApplicationDetailWorkspaceData["detailSections"]["bank"] {
  if (!bankSummary) {
    return [
      {
        fieldKey: "bank_name",
        label: getFiservFieldLabel("bank_name"),
        value: MERCHANT_COMPLETED_BANK_VALUE,
        readOnly: true,
      },
      {
        fieldKey: "bank_account_type",
        label: getFiservFieldLabel("bank_account_type"),
        value: MERCHANT_COMPLETED_BANK_VALUE,
        readOnly: true,
      },
      {
        fieldKey: "bank_routing_number",
        label: getFiservFieldLabel("bank_routing_number"),
        value: MERCHANT_COMPLETED_BANK_VALUE,
        readOnly: true,
      },
      {
        fieldKey: "bank_account_number",
        label: getFiservFieldLabel("bank_account_number"),
        value: MERCHANT_COMPLETED_BANK_VALUE,
        readOnly: true,
      },
    ];
  }

  return [
    {
      fieldKey: "bank_name",
      label: getFiservFieldLabel("bank_name"),
      value: bankSummary.bankName,
      readOnly: true,
    },
    {
      fieldKey: "bank_account_type",
      label: getFiservFieldLabel("bank_account_type"),
      value: formatAccountType(bankSummary.accountType),
      readOnly: true,
    },
    {
      fieldKey: "bank_routing_number",
      label: getFiservFieldLabel("bank_routing_number"),
      value: formatMaskedAccount(bankSummary.routingLast4 ?? "", "•••••"),
      empty: "Masked after save",
      mono: true,
      readOnly: true,
    },
    {
      fieldKey: "bank_account_number",
      label: getFiservFieldLabel("bank_account_number"),
      value: formatMaskedAccount(bankSummary.accountLast4, "••••••"),
      empty: "Masked after save",
      mono: true,
      readOnly: true,
    },
  ];
}

function formatFiservPaymentMix(processing: FiservDraftData["processing"]) {
  const paymentMix = processing.saleTransactionMethod;

  return [
    `${formatPercent(paymentMix.cardPresentSwipedInPerson || "0")} in-person`,
    `${formatPercent(paymentMix.keyed || "0")} keyed`,
    `${formatPercent(paymentMix.mailTelephoneOrder || "0")} MOTO`,
    `${formatPercent(paymentMix.internetEcommerce || "0")} e-commerce`,
  ].join(" / ");
}

function getPublicSubmissionContactEmail(
  publicSubmission: {
    email: string | null;
    autosaveData: Record<string, unknown>;
  } | null,
) {
  return (
    publicSubmission?.email ||
    getRecordString(getPublicSubmissionOwner(publicSubmission), "email") ||
    "Not provided"
  );
}

function getPublicSubmissionContactName(
  publicSubmission: { autosaveData: Record<string, unknown> } | null,
) {
  const owner = getPublicSubmissionOwner(publicSubmission);

  return getOwnerDisplayName(owner) || "Not provided";
}

function formatPublicSubmissionSource(sourceType: string | null | undefined) {
  if (sourceType === "individual_packet") {
    return "Individual packet";
  }

  if (sourceType === "evergreen_online_form") {
    return "Reusable online form";
  }

  return "Public submission";
}

function formatPackageSourceLabel(value: string | null | undefined) {
  return value === "Fiserv packet" ? "Full Standard Application packet" : value;
}

function getPublicSubmissionSourceLabel(
  publicSubmission: { formSnapshot: Record<string, unknown> } | null,
) {
  if (!publicSubmission) {
    return "Individual packet";
  }

  return (
    getRecordString(publicSubmission.formSnapshot, "publicTitle") ||
    getRecordString(publicSubmission.formSnapshot, "name") ||
    formatPackageSourceLabel(
      getRecordString(publicSubmission.formSnapshot, "sourceLabel"),
    ) ||
    formatPublicSubmissionSource(
      getRecordString(publicSubmission.formSnapshot, "sourceType"),
    )
  );
}

function getReusableOnlineFormLabel(publicSubmission: {
  formSnapshot: Record<string, unknown>;
  onlineApplicationFormName?: string | null;
  onlineApplicationFormPublicTitle?: string | null;
  onlineApplicationFormSlug?: string | null;
}) {
  return (
    publicSubmission.onlineApplicationFormPublicTitle?.trim() ||
    publicSubmission.onlineApplicationFormName?.trim() ||
    getPublicSubmissionSourceLabel(publicSubmission) ||
    publicSubmission.onlineApplicationFormSlug?.trim() ||
    "Reusable online form"
  );
}

function formatShortIdentifier(value: string) {
  return value.length <= 14
    ? value
    : `${value.slice(0, 8)}...${value.slice(-4)}`;
}

function isMeaningfulSourceValue(value: string | null | undefined) {
  const trimmedValue = value?.trim();

  return Boolean(trimmedValue && trimmedValue !== "Not provided");
}

function formatCompactAttributionValue(value: string) {
  const trimmedValue = value.trim();

  if (!trimmedValue) {
    return "";
  }

  try {
    const url = new URL(trimmedValue);
    const pathParts = url.pathname.split("/").filter(Boolean);
    const pathDisplay =
      pathParts.length > 2
        ? `/${pathParts[0]}/.../${pathParts[pathParts.length - 1]}`
        : url.pathname === "/"
          ? ""
          : url.pathname;
    const queryDisplay = url.search ? "?..." : "";
    const hashDisplay = url.hash ? "#..." : "";
    const displayValue = `${url.host}${pathDisplay}${queryDisplay}${hashDisplay}`;

    return displayValue.length <= 54
      ? displayValue
      : `${displayValue.slice(0, 34)}...${displayValue.slice(-14)}`;
  } catch {
    return trimmedValue.length <= 54
      ? trimmedValue
      : `${trimmedValue.slice(0, 34)}...${trimmedValue.slice(-14)}`;
  }
}

function getCompactAttributionValue(value: string | null | undefined) {
  const trimmedValue = value?.trim();

  return trimmedValue
    ? {
        value: trimmedValue,
        displayValue: formatCompactAttributionValue(trimmedValue),
      }
    : null;
}

function getApplicationSourcePersonRows({
  primaryRecipient,
  publicSubmission,
  packetPackage,
  signatureRequired,
}: {
  primaryRecipient: {
    firstName: string;
    lastName: string;
    email: string;
  } | null;
  publicSubmission: {
    email: string | null;
    autosaveData: Record<string, unknown>;
  } | null;
  packetPackage: string | null | undefined;
  signatureRequired: boolean | null | undefined;
}): ApplicationDetailWorkspaceData["sourcePersonRows"] {
  if (primaryRecipient) {
    const recipientName = getRecipientName(primaryRecipient);
    const rows: ApplicationDetailWorkspaceData["sourcePersonRows"] = [];

    if (isMeaningfulSourceValue(primaryRecipient.email)) {
      rows.push({
        label: "Recipient",
        value: primaryRecipient.email,
        icon: "mail",
      });
    } else if (isMeaningfulSourceValue(recipientName)) {
      rows.push({ label: "Recipient", value: recipientName });
    }

    if (
      (packetPackage === "fiserv" || signatureRequired === true) &&
      isMeaningfulSourceValue(recipientName)
    ) {
      rows.push({ label: signatureRequired === true ? "Intended signer" : "Recipient name", value: recipientName });
    }

    return rows;
  }

  if (!publicSubmission) {
    return [];
  }

  const recipientEmail = getPublicSubmissionContactEmail(publicSubmission);
  const ownerName = getPublicSubmissionContactName(publicSubmission);
  const rows: ApplicationDetailWorkspaceData["sourcePersonRows"] = [];

  if (isMeaningfulSourceValue(recipientEmail)) {
    rows.push({ label: "Recipient", value: recipientEmail, icon: "mail" });
  }

  if (isMeaningfulSourceValue(ownerName) && ownerName !== recipientEmail) {
    rows.push({ label: "Merchant contact", value: ownerName });
  }

  return rows;
}

function getApplicationSourceDisplay({
  application,
  publicSubmission,
  completionLink,
  packageName,
}: {
  application: {
    id: string;
    externalReference: string | null;
    createdByCallerId?: string | null;
  };
  publicSubmission: {
    id: string;
    sourceType: string | null;
    formSnapshot: Record<string, unknown>;
    onlineApplicationFormId?: string | null;
    individualPacketCompletionLinkId?: string | null;
    onlineApplicationFormName?: string | null;
    onlineApplicationFormPublicTitle?: string | null;
    onlineApplicationFormSlug?: string | null;
  } | null;
  completionLink: { id: string } | null;
  packageName: string;
}) {
  const applicationReference = getFriendlyApplicationReference(application);
  const packetLinkId =
    publicSubmission?.individualPacketCompletionLinkId ??
    completionLink?.id ??
    null;
  const supportReferences: ApplicationDetailWorkspaceData["supportReferences"] =
    [
      {
        label: "Application UUID",
        value: application.id,
        displayValue: formatShortIdentifier(application.id),
      },
    ];

  if (publicSubmission) {
    supportReferences.push({
      label: "Public session",
      value: publicSubmission.id,
      displayValue: formatShortIdentifier(publicSubmission.id),
    });
  }

  if (publicSubmission?.onlineApplicationFormId) {
    supportReferences.push({
      label: "Online Form",
      value: publicSubmission.onlineApplicationFormId,
      displayValue: formatShortIdentifier(
        publicSubmission.onlineApplicationFormId,
      ),
    });
  }

  if (packetLinkId) {
    supportReferences.push({
      label: "Packet link",
      value: packetLinkId,
      displayValue: formatShortIdentifier(packetLinkId),
    });
  }

  if (publicSubmission?.sourceType === "evergreen_online_form") {
    return {
      applicationReference,
      sourceLabel: "Reusable online form",
      sourceDetailLabel: "Form",
      sourceDetail: getReusableOnlineFormLabel(publicSubmission),
      supportReferences,
    };
  }

  const origin = publicSubmission?.formSnapshot.sourceMetadata as {
    createdFrom?: string; onlineApplicationFormId?: string;
  } | undefined;
  if (origin?.createdFrom === "online_form") {
    if (origin.onlineApplicationFormId && !supportReferences.some((reference) => reference.label === "Online Form" && reference.value === origin.onlineApplicationFormId)) supportReferences.push({
      label: "Online Form", value: origin.onlineApplicationFormId,
      displayValue: formatShortIdentifier(origin.onlineApplicationFormId),
    });
    return { applicationReference, sourceLabel: "Online form", sourceDetailLabel: "Form",
      sourceDetail: getRecordString(publicSubmission!.formSnapshot, "sourceLabel"), supportReferences };
  }

  if (publicSubmission?.sourceType === "individual_packet" || completionLink) {
    return {
      applicationReference,
      sourceLabel: "Individual packet",
      sourceDetailLabel: "Packet",
      sourceDetail: publicSubmission
        ? getPublicSubmissionSourceLabel(publicSubmission)
        : packageName === "Not selected"
          ? "Created from setup launcher"
          : packageName,
      supportReferences,
    };
  }

  if (publicSubmission) {
    return {
      applicationReference,
      sourceLabel: formatPublicSubmissionSource(publicSubmission.sourceType),
      sourceDetailLabel: "Source",
      sourceDetail: getPublicSubmissionSourceLabel(publicSubmission),
      supportReferences,
    };
  }

  return {
    applicationReference,
    sourceLabel: application.createdByCallerId ? "Partner API" : "Internal draft",
    sourceDetailLabel: null,
    sourceDetail: null,
    supportReferences,
  };
}

function getUtmAttributionRows(
  utmParams: Record<string, unknown> | null | undefined,
) {
  return Object.entries(utmParams ?? {})
    .filter((entry): entry is [string, string] => {
      const [key, value] = entry;

      return (
        key.trim().length > 0 &&
        typeof value === "string" &&
        value.trim().length > 0
      );
    })
    .sort(([leftKey], [rightKey]) => leftKey.localeCompare(rightKey))
    .map(([key, value]) => ({ key, value }));
}

function getApplicationDisplayName(application: {
  merchantDbaName: string | null;
  merchantDisplayName?: string | null;
  merchantLegalName: string | null;
  draftData?: Record<string, unknown>;
  publicSubmission: {
    email: string | null;
    formSnapshot: Record<string, unknown>;
    autosaveData: Record<string, unknown>;
  } | null;
}) {
  const standardDraft = getStandardPreApplicationDraftData(
    application.draftData,
  );
  const fiservDraft = getFiservDraftData(application.draftData);
  const publicBusiness = getPublicSubmissionBusiness(
    application.publicSubmission,
  );
  const publicBusinessName =
    getRecordString(publicBusiness, "dba") ||
    getRecordString(publicBusiness, "legalName");
  const draftBusinessName =
    standardDraft.business.dba ||
    standardDraft.business.legalName ||
    fiservDraft.business.dba ||
    fiservDraft.business.legalName;
  const publicEmail = application.publicSubmission?.email?.trim() ?? "";
  const publicSourceName = application.publicSubmission
    ? getPublicSubmissionSourceLabel(application.publicSubmission)
    : "";

  return (
    (application.merchantDisplayName?.trim() || null) ??
    application.merchantDbaName ??
    application.merchantLegalName ??
    (draftBusinessName || null) ??
    (publicBusinessName || null) ??
    (publicEmail || null) ??
    (publicSourceName || "New application")
  );
}

function getDocumentNote({
  document,
  packetPackage,
}: {
  document: DocumentRequestRowWithFiles;
  packetPackage: string | null | undefined;
}) {
  const display = getDocumentRequirementDisplay({
    packetPackage,
    row: document,
    hasFiles: document.files.length > 0,
  });

  if (document.files.length === 0) {
    return (
      display.helperText ??
      (display.requirement === "optional"
        ? "Not required for submission"
        : "Awaiting upload")
    );
  }

  const hasMerchantUpload = document.files.some(
    (file) => file.uploadedByType === "merchant",
  );
  const hasInternalUpload = document.files.some(
    (file) => file.uploadedByType === "internal_user",
  );

  if (hasMerchantUpload && hasInternalUpload) {
    return `${document.files.length} files attached · merchant and internal uploads`;
  }

  if (hasInternalUpload) {
    return "Satisfied by agent upload";
  }

  if (hasMerchantUpload) {
    return "Received from merchant";
  }

  return `${document.files.length} file${document.files.length === 1 ? "" : "s"} attached`;
}

function getApplicationDocuments({
  applicationId,
  documentRequestRows,
  kind,
  packetPackage,
}: {
  applicationId: string;
  documentRequestRows: DocumentRequestRowWithFiles[];
  kind: "requested" | "supporting";
  packetPackage: string | null | undefined;
}): ApplicationDetailWorkspaceData["documents"] {
  if (documentRequestRows.length === 0) {
    return kind === "requested"
      ? [
          {
            id: null,
            requestKey: null,
            name: "Package documents",
            note: "No package document requirements configured yet",
            status: "pending",
            requirementLevel: "requested",
            source: "package_default",
            files: [],
          },
        ]
      : [];
  }

  return documentRequestRows.map((document) => {
    const display = getDocumentRequirementDisplay({
      packetPackage,
      row: document,
      hasFiles: document.files.length > 0,
    });

    return {
      id: document.id,
      requestKey: document.requestKey,
      name: kind === "supporting" ? document.label : display.label,
      note:
        kind === "supporting"
          ? `${document.files.length} file${document.files.length === 1 ? "" : "s"} attached`
          : getDocumentNote({ document, packetPackage }),
      status:
        kind === "supporting"
          ? "supporting"
          : document.files.length > 0
            ? "received"
            : display.requirement === "optional"
              ? "optional"
              : "pending",
      requirementLevel: document.requirementLevel,
      source: document.source,
      files: document.files.map((file) => ({
        ...file,
        downloadUrl: `/applications/${encodeURIComponent(applicationId)}/documents/${encodeURIComponent(file.id)}/download`,
      })),
    };
  });
}

function getDetailSections({
  application,
  publicSubmission,
  recipientName,
  isSubmitted,
  showOwnerKycRow,
  standardDraft,
  fiservDraft,
  ownerIdentitySummaries,
}: {
  application: {
    merchantLegalName: string | null;
    merchantDbaName: string | null;
    merchantWebsite: string | null;
  };
  publicSubmission: { autosaveData: Record<string, unknown> } | null;
  recipientName: string;
  isSubmitted: boolean;
  showOwnerKycRow: boolean;
  standardDraft: StandardPreApplicationDraftData | null;
  fiservDraft: FiservDraftData | null;
  ownerIdentitySummaries: PublicSubmissionOwnerIdentityFieldSummary[];
}): ApplicationDetailWorkspaceData["detailSections"] {
  const business =
    standardDraft?.business ?? getPublicSubmissionBusiness(publicSubmission);
  const owner =
    standardDraft?.owner ?? getPublicSubmissionOwner(publicSubmission);
  const processing =
    standardDraft?.processing ??
    getPublicSubmissionProcessing(publicSubmission);
  const ein = getRecordString(business, "ein");
  const empty = "Not filled yet";
  if (fiservDraft) {
    const fiservContractVersion =
      getFiservApplicationFieldContractVersion(fiservDraft);
    const fiservOwner = fiservDraft.owners[0];
    const dateOfBirthSummary = getOwnerIdentityFieldSummary({
      summaries: ownerIdentitySummaries,
      ownerIndex: 0,
      fieldKey: "date_of_birth",
    });
    const ssnSummary = getOwnerIdentityFieldSummary({
      summaries: ownerIdentitySummaries,
      ownerIndex: 0,
      fieldKey: "ssn",
    });
    const ownerIdentityRows: ApplicationDetailWorkspaceData["detailSections"]["owners"] =
      [];

    ownerIdentityRows.push(
      {
        fieldKey: "owner_date_of_birth",
        label: getFiservFieldLabel("owner_date_of_birth"),
        value: dateOfBirthSummary
          ? getOwnerIdentityFieldSummaryValue(dateOfBirthSummary)
          : MERCHANT_COMPLETED_OWNER_IDENTITY_VALUE,
        readOnly: true,
      },
      {
        fieldKey: "owner_ssn",
        label: getFiservFieldLabel("owner_ssn"),
        value: ssnSummary
          ? getOwnerIdentityFieldSummaryValue(ssnSummary)
          : MERCHANT_COMPLETED_OWNER_IDENTITY_VALUE,
        mono: Boolean(ssnSummary),
        readOnly: true,
      },
    );

    return {
      business: [
        {
          fieldKey: "business_legal_name",
          label: getFiservFieldLabel("business_legal_name"),
          value: fiservDraft.business.legalName,
          empty,
        },
        {
          fieldKey: "business_dba",
          label: getFiservFieldLabel("business_dba"),
          value: fiservDraft.business.dba,
          empty,
        },
        {
          fieldKey: "business_tax_id",
          label: getFiservFieldLabel("business_tax_id"),
          value: fiservDraft.business.taxId,
          empty,
          mono: true,
        },
        {
          fieldKey: "business_start_date",
          label: getFiservFieldLabel("business_start_date"),
          value: fiservDraft.business.businessStartDate,
          type: "date",
          empty,
        },
        {
          fieldKey: "business_industry",
          label: getFiservFieldLabel("business_industry"),
          value: fiservDraft.business.industry,
          displayValue: formatFiservMccDisplay(fiservDraft.business.industry),
          empty,
        },
        {
          fieldKey: "business_email",
          label: getFiservFieldLabel("business_email"),
          value: fiservDraft.business.email,
          empty,
        },
        {
          fieldKey: "business_phone",
          label: getFiservFieldLabel("business_phone"),
          value: fiservDraft.business.phone,
          empty,
        },
        {
          fieldKey: "business_website",
          label: getFiservFieldLabel("business_website"),
          value: fiservDraft.business.website,
          empty,
        },
        {
          fieldKey: "company_structure",
          label: getFiservFieldLabel("company_structure"),
          value: fiservDraft.business.companyStructure,
          options: getFiservFieldOptionValues(
            "company_structure",
            fiservContractVersion,
          ),
          empty,
        },
        {
          fieldKey: "state_filed",
          label: getFiservFieldLabel("state_filed"),
          value: fiservDraft.business.stateFiled,
          options: [...FISERV_US_STATE_OPTION_VALUES],
          empty,
        },
        {
          fieldKey: "products_services_sold",
          label: getFiservFieldLabel("products_services_sold"),
          value: fiservDraft.business.productsServicesSold,
          empty,
        },
        {
          fieldKey: "has_additional_owners_25_pct",
          label: getFiservFieldLabel("has_additional_owners_25_pct"),
          value: fiservDraft.ownersMeta.hasAdditionalOwners25Pct,
          empty,
          options: ["Yes", "No"],
        },
        {
          fieldKey: "business_address",
          label: getFiservFieldLabel("business_address"),
          value: fiservDraft.business.businessAddress.street,
          empty,
        },
        {
          fieldKey: "business_city",
          label: getFiservFieldLabel("business_city"),
          value: fiservDraft.business.businessAddress.city,
          empty,
        },
        {
          fieldKey: "business_state",
          label: getFiservFieldLabel("business_state"),
          value: fiservDraft.business.businessAddress.state,
          options: [...FISERV_US_STATE_OPTION_VALUES],
          empty,
        },
        {
          fieldKey: "business_zip",
          label: getFiservFieldLabel("business_zip"),
          value: fiservDraft.business.businessAddress.zip,
          empty,
        },
        {
          fieldKey: "legal_address_same_as_business",
          label: getFiservFieldLabel("legal_address_same_as_business"),
          value: fiservDraft.business.legalAddressSameAsBusiness
            ? "true"
            : "false",
          displayValue: fiservDraft.business.legalAddressSameAsBusiness
            ? "Yes"
            : "No",
          inputKind: "checkbox",
          empty,
        },
        {
          fieldKey: "legal_address",
          label: getFiservFieldLabel("legal_address"),
          value: fiservDraft.business.legalAddress.street,
          empty,
        },
        {
          fieldKey: "legal_city",
          label: getFiservFieldLabel("legal_city"),
          value: fiservDraft.business.legalAddress.city,
          empty,
        },
        {
          fieldKey: "legal_state",
          label: getFiservFieldLabel("legal_state"),
          value: fiservDraft.business.legalAddress.state,
          options: [...FISERV_US_STATE_OPTION_VALUES],
          empty,
        },
        {
          fieldKey: "legal_zip",
          label: getFiservFieldLabel("legal_zip"),
          value: fiservDraft.business.legalAddress.zip,
          empty,
        },
        ...(fiservContractVersion === 3
          ? [
              {
                fieldKey: "billing_address_source",
                label: "Billing address",
                value: fiservDraft.business.legalAddressSameAsBusiness
                  ? ""
                  : (fiservDraft.business.billingAddressSource ?? ""),
                displayValue: fiservDraft.business.legalAddressSameAsBusiness
                  ? "Same as business address"
                  : fiservDraft.business.billingAddressSource === "business"
                    ? "Business address"
                    : fiservDraft.business.billingAddressSource === "legal"
                      ? "Legal address"
                      : "",
                options: ["business", "legal"],
                optionLabels: {
                  business: "Business address",
                  legal: "Legal address",
                },
                empty,
              },
            ]
          : []),
      ],
      owners: [
        {
          fieldKey: "owner_first_name",
          label: getFiservFieldLabel("owner_first_name"),
          value: fiservOwner.firstName,
          empty,
        },
        {
          fieldKey: "owner_last_name",
          label: getFiservFieldLabel("owner_last_name"),
          value: fiservOwner.lastName,
          empty,
        },
        {
          fieldKey: "owner_email",
          label: getFiservFieldLabel("owner_email"),
          value: fiservOwner.email,
          empty,
        },
        {
          fieldKey: "owner_phone",
          label: getFiservFieldLabel("owner_phone"),
          value: fiservOwner.phone,
          empty,
        },
        {
          fieldKey: "owner_home_address",
          label: getFiservFieldLabel("owner_home_address"),
          value: fiservOwner.homeAddress.street,
          empty,
        },
        {
          fieldKey: "owner_home_city",
          label: getFiservFieldLabel("owner_home_city"),
          value: fiservOwner.homeAddress.city,
          empty,
        },
        {
          fieldKey: "owner_home_state",
          label: getFiservFieldLabel("owner_home_state"),
          value: fiservOwner.homeAddress.state,
          options: [...FISERV_US_STATE_OPTION_VALUES],
          empty,
        },
        {
          fieldKey: "owner_home_zip",
          label: getFiservFieldLabel("owner_home_zip"),
          value: fiservOwner.homeAddress.zip,
          empty,
        },
        {
          fieldKey: "owner_title",
          label: getFiservFieldLabel("owner_title"),
          value: fiservOwner.title,
          empty,
        },
        {
          fieldKey: "owner_ownership_pct",
          label: getFiservFieldLabel("owner_ownership_pct"),
          value: fiservOwner.ownershipPct,
          empty,
          mono: true,
        },
        ...ownerIdentityRows,
      ],
      processing: [
        ...(usesModernFiservProcessingContract(fiservContractVersion)
          ? [
              {
                fieldKey: "card_acceptance_method",
                label: getFiservFieldLabel(
                  "card_acceptance_method",
                  fiservContractVersion === 3 ? 3 : undefined,
                ),
                value: fiservDraft.processing.cardAcceptanceMethod,
                displayValue: getFiservFieldOptionLabel(
                  "card_acceptance_method",
                  fiservDraft.processing.cardAcceptanceMethod,
                  fiservContractVersion === 3 ? 3 : undefined,
                ),
                options: FISERV_CARD_ACCEPTANCE_METHOD_OPTIONS.map(
                  (option) => option.value,
                ),
                optionLabels: Object.fromEntries(
                  FISERV_CARD_ACCEPTANCE_METHOD_OPTIONS.map((option) => [
                    option.value,
                    option.label,
                  ]),
                ),
                helpText:
                  "Choose the option that best describes how you normally accept payments.",
                empty,
              },
            ]
          : [
              {
                fieldKey: "sale_transaction_method",
                label: "Sale Transaction Method (total must equal 100%)",
                value: formatFiservPaymentMix(fiservDraft.processing),
                empty,
                mono: true,
              },
              {
                fieldKey: "sale_transaction_method_card_present",
                label: "Card-present / swiped / in-person %",
                value:
                  fiservDraft.processing.saleTransactionMethod
                    .cardPresentSwipedInPerson,
                empty,
                mono: true,
                editOnly: true,
              },
              {
                fieldKey: "sale_transaction_method_keyed",
                label: "Keyed %",
                value: fiservDraft.processing.saleTransactionMethod.keyed,
                empty,
                mono: true,
                editOnly: true,
              },
              {
                fieldKey: "sale_transaction_method_moto",
                label: "Mail / telephone order %",
                value:
                  fiservDraft.processing.saleTransactionMethod
                    .mailTelephoneOrder,
                empty,
                mono: true,
                editOnly: true,
              },
              {
                fieldKey: "sale_transaction_method_ecommerce",
                label: "Internet / e-commerce %",
                value:
                  fiservDraft.processing.saleTransactionMethod
                    .internetEcommerce,
                empty,
                mono: true,
                editOnly: true,
              },
            ]),
        {
          fieldKey: "gross_monthly_sales_volume",
          label: getFiservFieldLabel(
            "gross_monthly_sales_volume",
            fiservContractVersion === 3 ? 3 : undefined,
          ),
          value: fiservDraft.processing.grossMonthlySalesVolume,
          empty,
          mono: true,
        },
        ...(usesModernFiservProcessingContract(fiservContractVersion)
          ? [
              {
                fieldKey: "processing_average_ticket",
                label: getFiservFieldLabel(
                  "processing_average_ticket",
                  fiservContractVersion === 3 ? 3 : undefined,
                ),
                value: fiservDraft.processing.averageTicket,
                empty,
                mono: true,
              },
            ]
          : []),
        {
          fieldKey: "highest_ticket_amount",
          label: getFiservFieldLabel(
            "highest_ticket_amount",
            fiservContractVersion === 3 ? 3 : undefined,
          ),
          value: fiservDraft.processing.highestTicketAmount,
          empty,
          mono: true,
        },
        ...(usesModernFiservProcessingContract(fiservContractVersion)
          ? [
              {
                fieldKey: "currently_processing_credit_cards",
                label: getFiservFieldLabel(
                  "currently_processing_credit_cards",
                  fiservContractVersion === 3 ? 3 : undefined,
                ),
                value:
                  fiservDraft.processing.currentlyProcessesCreditCards === null
                    ? ""
                    : String(
                        fiservDraft.processing.currentlyProcessesCreditCards,
                      ),
                displayValue:
                  fiservDraft.processing.currentlyProcessesCreditCards === null
                    ? ""
                    : fiservDraft.processing.currentlyProcessesCreditCards
                      ? "Yes"
                      : "No",
                options: ["true", "false"],
                optionLabels: { true: "Yes", false: "No" },
                empty,
              },
              {
                fieldKey: "current_processor",
                label: getFiservFieldLabel(
                  "current_processor",
                  fiservContractVersion === 3 ? 3 : undefined,
                ),
                value: fiservDraft.processing.currentProcessor,
                empty,
              },
            ]
          : []),
        {
          fieldKey: "transaction_to_delivery_timeframe",
          label: getFiservFieldLabel(
            "transaction_to_delivery_timeframe",
            fiservContractVersion === 3 ? 3 : undefined,
          ),
          value: fiservDraft.processing.averageTransactionToDeliveryTimeframe,
          empty,
          options: [...FISERV_DELIVERY_TIMEFRAME_OPTIONS],
        },
        {
          fieldKey: "refund_policy_type",
          label: getFiservFieldLabel(
            "refund_policy_type",
            fiservContractVersion === 3 ? 3 : undefined,
          ),
          value: fiservDraft.processing.refundPolicyType,
          empty,
          options: [...FISERV_REFUND_POLICY_OPTIONS],
        },
      ],
      bank: getFiservBankRowsFromSummary(null),
    };
  }

  if (standardDraft) {
    return {
      business: [
        {
          fieldKey: "business_legal_name",
          label: "Legal Business Name",
          value: standardDraft.business.legalName,
          empty,
        },
        {
          fieldKey: "business_dba",
          label: "DBA",
          value: standardDraft.business.dba,
          empty,
        },
        {
          fieldKey: "business_tax_id",
          label: "Tax ID (EIN)",
          value: standardDraft.business.ein,
          empty,
          mono: true,
        },
        {
          fieldKey: "business_company_structure",
          label: "Type of ownership",
          value: standardDraft.business.entityType,
          empty,
          options: getStandardFieldOptionValues("business_company_structure"),
        },
        {
          fieldKey: "business_industry",
          label: "Industry",
          value: standardDraft.business.industry,
          displayValue: formatFiservMccDisplay(standardDraft.business.industry),
          empty,
        },
        {
          fieldKey: "business_description",
          label: "Business description",
          value: standardDraft.business.businessDescription,
          empty,
        },
        {
          fieldKey: "business_phone",
          label: "Business phone",
          value: standardDraft.business.phone,
          empty,
        },
        {
          fieldKey: "business_start_date",
          label: "Business start date",
          value: standardDraft.business.businessStartDate,
          inputMode: "numeric",
          maxLength: 10,
          placeholder: "MM/DD/YYYY",
          inputFormat: "standardDate",
          empty,
        },
        {
          fieldKey: "business_website",
          label: "Website",
          value: standardDraft.business.website,
          empty,
        },
        {
          fieldKey: "business_address",
          label: "Business address",
          value: standardDraft.business.streetAddress,
          empty,
        },
        {
          fieldKey: "business_city",
          label: "City",
          value: standardDraft.business.city,
          empty,
        },
        {
          fieldKey: "business_state",
          label: "State",
          value: standardDraft.business.state,
          options: getStandardFieldOptionValues("business_state"),
          empty,
        },
        {
          fieldKey: "business_zip",
          label: "Zip",
          value: standardDraft.business.zip,
          empty,
        },
      ],
      owners: [
        {
          fieldKey: "owner_first_name",
          label: "First name",
          value: standardDraft.owner.firstName,
          empty,
        },
        {
          fieldKey: "owner_last_name",
          label: "Last name",
          value: standardDraft.owner.lastName,
          empty,
        },
        {
          fieldKey: "owner_email",
          label: "Email",
          value: standardDraft.owner.email,
          empty,
        },
        {
          fieldKey: "owner_phone",
          label: "Phone number",
          value: standardDraft.owner.phone,
          empty,
        },
        {
          fieldKey: "owner_title",
          label: "Title",
          value: standardDraft.owner.title,
          empty,
        },
        {
          fieldKey: "owner_ownership_pct",
          label: "Ownership pct",
          value: standardDraft.owner.ownershipPct,
          empty,
          mono: true,
        },
        {
          fieldKey: "owner_home_address",
          label: "Home address",
          value: standardDraft.owner.homeAddress,
          empty,
        },
        {
          fieldKey: "owner_city",
          label: "City",
          value: standardDraft.owner.city,
          empty,
        },
        {
          fieldKey: "owner_state",
          label: "State",
          value: standardDraft.owner.state,
          options: getStandardFieldOptionValues("owner_state"),
          empty,
        },
        {
          fieldKey: "owner_zip",
          label: "Zip",
          value: standardDraft.owner.zip,
          empty,
        },
        {
          fieldKey: "owner_country",
          label: "Country",
          value: standardDraft.owner.country,
          empty,
        },
      ],
      processing: [
        {
          fieldKey: "processing_monthly_volume",
          label: "Average monthly card volume",
          value: standardDraft.processing.monthlyVolume,
          empty,
          mono: true,
        },
        {
          fieldKey: "processing_average_ticket",
          label: "Average transaction amount",
          value: standardDraft.processing.averageTicket,
          empty,
          mono: true,
        },
        {
          fieldKey: "processing_payment_mix",
          label: "Payment mix",
          value: formatPaymentMix(standardDraft.processing),
          empty,
          mono: true,
        },
        {
          fieldKey: "processing_card_present",
          label: "Card-present %",
          value: standardDraft.processing.cardPresent,
          empty,
          mono: true,
          editOnly: true,
        },
        {
          fieldKey: "processing_card_not_present",
          label: "E-commerce / online %",
          value: standardDraft.processing.cardNotPresent,
          empty,
          mono: true,
          editOnly: true,
        },
        {
          fieldKey: "processing_moto_keyed",
          label: "MOTO / keyed %",
          value: standardDraft.processing.motoKeyed,
          empty,
          mono: true,
          editOnly: true,
        },
        {
          fieldKey: "processing_fulfillment_timing",
          label: "Products/services delivered in",
          value: standardDraft.processing.fulfillmentTiming,
          options: getStandardFieldOptionValues(
            "processing_fulfillment_timing",
          ),
          empty,
        },
      ],
      bank: [],
    };
  }

  const ownerRows: ApplicationDetailWorkspaceData["detailSections"]["owners"] =
    [
      {
        label: "Primary owner",
        value:
          getOwnerDisplayName(owner) ||
          (recipientName === "Not provided" ? undefined : recipientName),
      },
      { label: "Title", value: getRecordString(owner, "title") },
      { label: "Phone", value: getRecordString(owner, "phone") },
      {
        label: "Ownership",
        value: formatPercent(
          getRecordString(owner, "ownershipPct") ||
            getRecordString(owner, "ownership"),
        ),
        empty: isSubmitted ? "Not available" : "Collected at submission",
      },
      { label: "Country", value: getRecordString(owner, "country") },
    ];

  if (showOwnerKycRow) {
    ownerRows.push({
      label: "KYC",
      value: undefined,
      empty: isSubmitted ? "Not available" : "Pending merchant",
    });
  }

  return {
    business: [
      {
        label: "Legal Business Name",
        value:
          getRecordString(business, "legalName") ||
          application.merchantLegalName ||
          undefined,
      },
      {
        label: "DBA",
        value:
          getRecordString(business, "dba") ||
          application.merchantDbaName ||
          undefined,
      },
      { label: "Entity type", value: getRecordString(business, "entityType") },
      {
        label: "Business start date",
        value: getRecordString(business, "businessStartDate"),
      },
      {
        label: "EIN",
        value: ein || undefined,
        empty: "Not filled yet",
        mono: true,
      },
      { label: "Business phone", value: getRecordString(business, "phone") },
      {
        label: "Business description / products-services",
        value:
          getRecordString(business, "businessDescription") ||
          getRecordString(processing, "productsServices"),
      },
      {
        label: "Address",
        value: formatAddress(business) || undefined,
      },
      {
        label: "Website",
        value:
          getRecordString(business, "website") ||
          application.merchantWebsite ||
          undefined,
      },
    ],
    owners: ownerRows,
    processing: [
      {
        label: "Monthly volume",
        value: getRecordString(processing, "monthlyVolume"),
        mono: true,
      },
      {
        label: "Average ticket",
        value: getRecordString(processing, "averageTicket"),
        mono: true,
      },
      {
        label: "Payment mix",
        value: formatPaymentMix(processing),
        mono: true,
      },
      {
        label: "Card-present %",
        value: getRecordString(processing, "cardPresent"),
        mono: true,
        editOnly: true,
      },
      {
        label: "E-commerce / online %",
        value: getRecordString(processing, "cardNotPresent"),
        mono: true,
        editOnly: true,
      },
      {
        label: "MOTO / keyed %",
        value: getRecordString(processing, "motoKeyed"),
        mono: true,
        editOnly: true,
      },
      {
        label: "Fulfillment timing",
        value: getRecordString(processing, "fulfillmentTiming"),
      },
      {
        label: "TPP cardholder data",
        value: getRecordString(processing, "usesTppCardholderData"),
        options: ["Yes", "No"],
      },
      {
        label: "MCC",
        value: getRecordString(business, "industry"),
        empty: "Not configured",
      },
    ],
    bank: [],
  };
}

function getCompletionLinkUrl({
  publicPath,
  requestHeaders,
}: {
  publicPath: string | null | undefined;
  requestHeaders: Awaited<ReturnType<typeof headers>>;
}) {
  if (!publicPath) {
    return "Completion link is not available yet";
  }

  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (process.env.NODE_ENV === "production" ? "https" : "http");

  return host ? `${protocol}://${host}${publicPath}` : publicPath;
}

function isCopyableCompletionLink(value: string) {
  return (
    value.startsWith("http://") ||
    value.startsWith("https://") ||
    value.startsWith("/")
  );
}

async function getApplicationBankSummary({
  publicSubmissionId,
  organizationId,
}: {
  publicSubmissionId: string | null | undefined;
  organizationId: string;
}) {
  if (!publicSubmissionId) {
    return null;
  }

  const db = getDb();
  const [bankAccount] = await db
    .select({
      maskedSummary: publicSubmissionBankAccounts.maskedSummary,
    })
    .from(publicSubmissionBankAccounts)
    .where(
      and(
        eq(
          publicSubmissionBankAccounts.publicSubmissionSessionId,
          publicSubmissionId,
        ),
        eq(publicSubmissionBankAccounts.organizationId, organizationId),
        eq(publicSubmissionBankAccounts.purpose, "deposits_and_withdrawals"),
      ),
    );

  return bankAccount?.maskedSummary ?? null;
}

function getBankDetails({
  bankSummary,
  documents,
  fiservDraft,
}: {
  bankSummary: PublicSubmissionBankAccountMaskedSummary | null;
  documents: ApplicationDetailWorkspaceData["documents"];
  fiservDraft?: FiservDraftData | null;
}): ApplicationDetailWorkspaceData["bankDetails"] {
  const voidedCheck = documents.find((document) =>
    document.name.toLowerCase().includes("voided"),
  );

  if (bankSummary) {
    if (fiservDraft) {
      return {
        provided: true,
        rows: getFiservBankRowsFromSummary(bankSummary),
      };
    }

    return {
      provided: true,
      rows: [
        {
          label: "Account holder",
          value: undefined,
          empty: "Masked after save",
        },
        { label: "Bank name", value: bankSummary.bankName },
        {
          label: "Account type",
          value: formatAccountType(bankSummary.accountType),
        },
        {
          label: "Routing number",
          value: formatMaskedAccount(bankSummary.routingLast4 ?? "", "•••••"),
          empty: "Masked after save",
          mono: true,
        },
        {
          label: "Account number",
          value: formatMaskedAccount(bankSummary.accountLast4, "••••••"),
          empty: "Masked after save",
          mono: true,
        },
        {
          label: "Voided check",
          value: voidedCheck?.status === "received" ? "Received" : undefined,
          empty: "Not available",
        },
      ],
    };
  }

  if (fiservDraft) {
    const bankRows = getFiservBankRowsFromSummary(null);

    return {
      provided: false,
      rows: bankRows,
    };
  }

  return {
    provided: false,
    rows: [],
  };
}

function getApplicationNoteAuthorLabel({
  name,
  email,
}: {
  name: string | null;
  email: string | null;
}) {
  return name?.trim() || email?.trim() || "Former user";
}

export async function loadApplicationDetail(id: string) {
  const appContext = await getCurrentAppContext();
  const application = await getApplicationForOrganization({
    applicationId: id,
    appContext,
  });

  if (!application) {
    notFound();
  }

  const applicationPackagePolicy = getApplicationPackagePolicy(
    application.packetSetup?.packetPackage,
  );
  const requestHeaders = await headers();
  const isStandardPreApplication = isStandardPreApplicationPacket(
    application.packetSetup?.packetPackage,
  );
  const isFiserv = isFiservPacket(application.packetSetup?.packetPackage);
  const signedInputsLockedPromise = isFiserv
    ? hasAcceptedFiservExecution({
        applicationId: application.id,
        organizationId: appContext.organization.id,
      })
    : Promise.resolve(false);
  const standardDraft = isStandardPreApplication
    ? getEffectiveStandardPreApplicationDraftData({
        draftData: application.draftData,
        autosaveData: application.publicSubmission?.autosaveData,
      })
    : null;
  const fiservDraft = isFiserv
    ? getEffectiveFiservDraftData({
        draftData: application.draftData,
        autosaveData: application.publicSubmission?.autosaveData,
      })
    : null;
  const showBankTab =
    applicationPackagePolicy?.visibility.visibleSections.includes("banking") ??
    true;
  const showOwnerKycRow = !isStandardPreApplication;
  const isPricingRequired =
    applicationPackagePolicy?.pricing.requirement === "required";
  const pricingSummary = formatPricingSummary(
    application.pricing,
    applicationPackagePolicy?.pricing.allowEmpty && !isPricingRequired
      ? "No pricing shown"
      : "Not selected",
  );
  const pricingRows = getPricingDetailRows(application.pricing);
  const publicSubmission = application.publicSubmission;
  const applicationDisplayName = getApplicationDisplayName(application);
  const primaryRecipient = application.recipients[0] ?? null;
  const ownerName = application.ownerUserId ? getApplicationOwnerDisplay({
    name: application.ownerUserName,
    email: application.ownerUserEmail,
  }) : "Unassigned";
  const responsibilityCapabilities =
    getApplicationResponsibilityCapabilities({
      actor: {
        userId: appContext.user.id,
        role: appContext.membership.role,
      },
      application,
    });
  const eligibleAssignees =
    application.archivedAt === null &&
    responsibilityCapabilities.canReassignAssignee
      ? await listEligibleApplicationAssignees(getDb(), {
          organizationId: appContext.organization.id,
          userId: appContext.user.id,
        })
      : [];
  const packageName = formatPacketPackage(
    application.packetSetup?.packetPackage,
  );
  const sourceDisplay = getApplicationSourceDisplay({
    application,
    publicSubmission,
    completionLink: application.completionLink,
    packageName,
  });
  const applicationStatus = isApplicationStatus(application.status)
    ? application.status
    : "pending";
  const createdLabel = formatDate(application.createdAt);
  const updatedLabel = formatDateTime(application.updatedAt);
  const signedInputsLocked = await signedInputsLockedPromise;
  const signingEvidence = isFiserv
    ? await getApplicationOverviewSigningEvidence({
        applicationId: application.id,
        organizationId: appContext.organization.id,
      })
    : { acceptedAt: null, awaiting: false };
  const canonicalAcquired = isFiserv && application.draftData?.fiservApplicationFieldContractVersion === 3 &&
    application.draftData?.documentRequestOwnershipVersion === 1 &&
    application.packetSetup?.signatureRequired === true && Boolean(application.packetSetup.signatureAddedAt && application.packetSetup.signatureAddedByUserId);
  const canonicalUnsigned = isFiserv &&
    application.draftData?.fiservApplicationFieldContractVersion === 3 &&
    application.packetSetup?.signatureRequired === false;
  const isSubmitted = canonicalAcquired ? signedInputsLocked : canonicalUnsigned
    ? Boolean(application.acceptedSubmission)
    : applicationStatus === "submitted" ||
      publicSubmission?.status === "submitted" ||
      Boolean(publicSubmission?.submittedAt);
  const canonicalCompletion = isFiserv && application.draftData?.fiservApplicationFieldContractVersion === 3;
  const linkSource =
    canonicalCompletion && !isSubmitted
      ? await getFullStandardCompletionLinkSource({
          applicationId: application.id,
          organizationId: appContext.organization.id,
        })
      : null;
  const recipientName = primaryRecipient
    ? getRecipientName(primaryRecipient)
    : publicSubmission
      ? getPublicSubmissionContactName(publicSubmission)
      : "Not provided";
  const recipientEmail = primaryRecipient
    ? primaryRecipient.email
    : publicSubmission
      ? getPublicSubmissionContactEmail(publicSubmission)
      : "Not provided";
  const sourcePersonRows = getApplicationSourcePersonRows({
    primaryRecipient,
    publicSubmission,
    packetPackage: application.packetSetup?.packetPackage,
    signatureRequired: application.packetSetup?.signatureRequired,
  });
  const applicationReference = sourceDisplay.applicationReference;
  const processorLabel = application.processorTarget ?? "Undecided";
  const promotionProfile = getSafeMerchantPromotionProfile({
    draftData: application.draftData,
    autosaveData: publicSubmission?.autosaveData ?? null
  });
  const promotionLegalName = promotionProfile.legalName;
  const canPromoteApplications = isAdmin(appContext);
  const promotionEligibility = getApplicationPromotionEligibility({
    isAdmin: canPromoteApplications,
    status: applicationStatus,
    merchantId: application.merchantId,
    hasLegalName: Boolean(promotionLegalName)
  });
  const submittedLabel =
    formatOptionalDateTime(application.acceptedSubmission?.submittedAt ?? publicSubmission?.submittedAt) ??
    (isSubmitted ? "Not available" : "Not submitted yet");
  const linkOpenedAtLabel =
    formatOptionalDateTime(application.continuationLinkLastOpenedAt) ??
    formatOptionalDateTime(application.completionLink?.lastOpenedAt);
  const isReusableInProgress =
    (applicationStatus === "in_progress" || applicationStatus === "draft") &&
    publicSubmission?.sourceType === "evergreen_online_form" &&
    publicSubmission.status !== "submitted";
  const isIndividualPacketInProgress =
    publicSubmission?.sourceType === "individual_packet" &&
    publicSubmission.status !== "submitted" &&
    !publicSubmission.submittedAt;
  const applicationDetailCompletionLinkState =
    getApplicationDetailCompletionLinkState(application.completionLink);
  const hasApplicationDetailCompletionLink =
    canonicalCompletion &&
    application.completionLink?.setupSnapshot.applicationAccessContractVersion !== 1 &&
    (applicationDetailCompletionLinkState === "usable" ||
    applicationDetailCompletionLinkState === "unusable");
  const completionLinkLabel = !canonicalCompletion
    ? "Completion link is unavailable"
    : applicationDetailCompletionLinkState === "unusable"
      ? "Completion link is not available yet"
    : getCompletionLinkUrl({
        publicPath: application.completionLink?.publicPath,
        requestHeaders,
      });
  const intakeLinkReady = Boolean(linkSource && getFullStandardCompletionLinkReadinessForSource(linkSource).ready);
  const canEnsureFullStandardCompletionLink =
    canonicalCompletion && intakeLinkReady && applicationDetailCompletionLinkState === "none";
  const completionLinkUnavailable =
    !canonicalCompletion || applicationDetailCompletionLinkState === "unusable" ||
    (!isCopyableCompletionLink(completionLinkLabel) && !canEnsureFullStandardCompletionLink);
  const statusChangedAt = getApplicationStatusDate({
    status: applicationStatus,
    statusChangedAt: application.statusChangedAt,
    submittedAt: publicSubmission?.submittedAt,
    publicSubmissionCreatedAt: publicSubmission?.createdAt,
    createdAt: application.createdAt,
    updatedAt: application.updatedAt,
  });
  const progressStatusLabel = isSubmitted
    ? "Submitted"
    : canonicalAcquired ? (applicationStatus === "draft" ? "Draft" : "In progress")
    : isReusableInProgress || isIndividualPacketInProgress
      ? "In progress"
      : getFullStandardWorkspaceLifecycleLabel({
          completionLinkState: applicationDetailCompletionLinkState,
          setupComplete: intakeLinkReady,
          hasCopyableLink: isCopyableCompletionLink(completionLinkLabel),
          hasOpenedLink: Boolean(linkOpenedAtLabel),
        });
  const utmAttributionRows = getUtmAttributionRows(publicSubmission?.utmParams);
  const documentState = await getApplicationDocumentStateWithFiles({
    organizationId: appContext.organization.id,
    applicationId: application.id,
    packetPackage: application.packetSetup?.packetPackage ?? "",
    publicSubmissionSession: publicSubmission
      ? {
          id: publicSubmission.id,
          organizationId: appContext.organization.id,
          formSnapshot: publicSubmission.formSnapshot,
        }
      : null,
  });
  const documents = getApplicationDocuments({
    applicationId: application.id,
    documentRequestRows: documentState.requestedRows,
    kind: "requested",
    packetPackage: application.packetSetup?.packetPackage,
  });
  const supportingDocuments = getApplicationDocuments({
    applicationId: application.id,
    documentRequestRows: documentState.supportingRows,
    kind: "supporting",
    packetPackage: application.packetSetup?.packetPackage,
  });
  const bankSummary = showBankTab
    ? await getApplicationBankSummary({
        publicSubmissionId: publicSubmission?.id,
        organizationId: appContext.organization.id,
      })
    : null;
  const ownerIdentitySummaries =
    isFiserv && publicSubmission
      ? await getPublicSubmissionOwnerIdentityMaskedSummariesForSession({
          organizationId: appContext.organization.id,
          publicSubmissionSessionId: publicSubmission.id,
        })
      : [];
  const fiservFinalArtifactStatus = isFiserv
    ? await getFiservFinalArtifactStatus({
        appContext,
        applicationId: application.id,
      })
    : null;
  const authoritativeArtifactVersion =
    fiservFinalArtifactStatus?.artifactVersion ?? null;
  const hasArtifactVersionRecords =
    (fiservFinalArtifactStatus?.versions.length ?? 0) > 0;
  const authoritativeArtifactState: NonNullable<
    ApplicationDetailWorkspaceData["fiservFinalArtifacts"]
  >["state"] =
    fiservFinalArtifactStatus?.state === "finalized"
      ? "finalized"
      : fiservFinalArtifactStatus?.state === "preparing"
        ? "preparing"
        : fiservFinalArtifactStatus?.state === "failed"
          ? "failed"
          : "not_finalized";
  const hasAuthoritativeFinalizedPair =
    fiservFinalArtifactStatus?.state === "finalized" &&
    authoritativeArtifactVersion?.signedApplication.available === true &&
    authoritativeArtifactVersion.signatureCertificate.available === true;
  const hasSensitiveDataRevealPrerequisites =
    appContext.membership.canRevealSensitiveData === true &&
    application.archivedAt === null &&
    !hasAuthoritativeFinalizedPair;
  const sensitiveDataRevealAvailability = hasSensitiveDataRevealPrerequisites
    ? await getSensitiveDataRevealAvailability({
        applicationId: application.id,
        organizationId: appContext.organization.id,
        packetPackage: application.packetSetup?.packetPackage ?? null
      }).catch(() => "integrity_unavailable" as const)
    : "none";
  const fiservFinalArtifacts: ApplicationDetailWorkspaceData["fiservFinalArtifacts"] =
    hasArtifactVersionRecords
      ? {
          state: authoritativeArtifactState,
          artifactVersion: authoritativeArtifactVersion?.version ?? null,
          finalizedLabel: authoritativeArtifactVersion?.finalizedAt
            ? formatDateTime(authoritativeArtifactVersion.finalizedAt)
            : null,
          isSyntheticFixture:
            authoritativeArtifactVersion?.isSyntheticFixture === true,
          signedPdfDownloadUrl:
            hasAuthoritativeFinalizedPair && authoritativeArtifactVersion
              ? getFiservFinalArtifactDownloadUrl({
                  applicationId: application.id,
                  artifactVersionId: authoritativeArtifactVersion.id,
                  kind: "signed_pdf",
                })
              : null,
          certificateDownloadUrl:
            hasAuthoritativeFinalizedPair && authoritativeArtifactVersion
              ? getFiservFinalArtifactDownloadUrl({
                  applicationId: application.id,
                  artifactVersionId: authoritativeArtifactVersion.id,
                  kind: "esignature_certificate",
                })
              : null,
        }
      : null;
  const bankDetails = getBankDetails({
    bankSummary,
    documents,
    fiservDraft,
  });
  const detailSections = getDetailSections({
    application,
    publicSubmission,
    recipientName,
    isSubmitted,
    showOwnerKycRow,
    standardDraft,
    fiservDraft,
    ownerIdentitySummaries,
  });

  if (bankSummary) {
    detailSections.bank = bankDetails.rows;
  }

  const activity = getApplicationActivity(application).map((item) => ({
    ...item,
    timeLabel: formatDateTime(item.occurredAt),
    body: item.id.startsWith("note:")
      ? application.notes.find((note) => `note:${note.id}` === item.id)?.body
      : undefined,
    origin: undefined as string | undefined,
  }));
  for (const note of application.notes.filter((note) => note.opportunityId)) {
    activity.push({
      id: `inherited-note:${note.id}`,
      label: "Note added",
      actor: getApplicationNoteAuthorLabel({ name: note.createdByUserName, email: note.createdByUserEmail }),
      occurredAt: new Date(note.createdAt).toISOString(),
      timeLabel: formatDateTime(note.createdAt),
      body: note.body,
      origin: "Opportunity",
    });
  }
  if (signedInputsLocked && signingEvidence.acceptedAt) {
    activity.push({
      id: `signature-completed:${application.id}`,
      label: "Electronic signature completed",
      actor: "Merchant",
      occurredAt: new Date(signingEvidence.acceptedAt).toISOString(),
      timeLabel: formatDateTime(signingEvidence.acceptedAt),
      body: undefined,
      origin: undefined,
    });
  }
  activity.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id));
  const workspaceData: ApplicationDetailWorkspaceData = {
    opportunitySources: await getApplicationOpportunitySources({ applicationId: application.id, appContext }),
    overview: {
      signatureState: getOverviewSignatureState({
        signatureRequired: application.packetSetup?.signatureRequired ?? null,
        accepted: signedInputsLocked,
        awaiting: signingEvidence.awaiting,
        artifacts: fiservFinalArtifacts,
      }),
      signedAtLabel: signedInputsLocked ? formatOptionalDateTime(signingEvidence.acceptedAt) : null,
      ...getOverviewStandingTimestamps(application),
      canArchive: isAdmin(appContext),
      activity,
    },
    id: application.id,
    displayName: applicationDisplayName,
    status: applicationStatus,
    statusLabel: formatApplicationStatus(applicationStatus),
    statusChangedAt: new Date(statusChangedAt),
    archivedAt: application.archivedAt,
    archivedByUserId: application.archivedByUserId,
    progressStatusLabel,
    acceptedSubmissionId: application.acceptedSubmission?.id ?? null,
    signingWriteAuthority: application.signingWriteAuthority ?? undefined,
    canAddSignature: isFiserv && application.draftData?.fiservApplicationFieldContractVersion === 3 && application.draftData?.documentRequestOwnershipVersion === 1 && application.packetSetup?.signatureRequired === false && !application.archivedAt && ["draft", "in_progress", "submitted"].includes(application.status) && !signedInputsLocked,
    view: isSubmitted ? "submitted" : "draft",
    packageName,
    originLabel: application.fromOpportunity
      ? "Opportunity"
      : application.createdByCallerId
        ? "Partner API"
        : (isRecord(application.draftData?.applicationEntry) && application.draftData.applicationEntry.kind === "online_form") ||
            ["Online form", "Reusable online form"].includes(sourceDisplay.sourceLabel)
          ? "Online form"
          : application.externalReference?.startsWith("application-start:")
            ? "Internal"
            : "Not recorded",
    opportunityPath: application.activityOpportunityId ? `/opportunities/${application.activityOpportunityId}` : null,
    sourceLabel: sourceDisplay.sourceLabel,
    sourceDetailLabel: sourceDisplay.sourceDetailLabel,
    sourceDetail: sourceDisplay.sourceDetail,
    sourceUtmRows: utmAttributionRows,
    sourceReferrer: getCompactAttributionValue(publicSubmission?.referrer),
    sourceLandingPage: getCompactAttributionValue(
      publicSubmission?.landingPageUrl,
    ),
    sourceEmbedOriginLabel: publicSubmission?.embedOrigin || null,
    sourcePersonRows,
    applicationReference,
    supportReferences: sourceDisplay.supportReferences,
    processorLabel,
    organizationName: appContext.organization.name,
    createdLabel,
    updatedLabel,
    ownerName,
    assignee: {
      userId: application.assigneeUserId,
      name: application.assigneeUserName,
      email: application.assigneeUserEmail,
    },
    waitingOn: application.waitingOn,
    responsibilityCapabilities,
    canEditApplicationAnswers: canonicalCompletion,
    canEditOperationalDetails:
      application.archivedAt === null &&
      responsibilityCapabilities.canUpdateWaitingOn,
    operationalDetails: {
      middeskUrl: application.middeskUrl,
      hubspotUrl: application.hubspotUrl,
      processor: application.processor,
      gateway: application.gateway,
    },
    eligibleAssignees,
    pricingSummary,
    pricingRows,
    pricingSnapshot: application.pricing
      ? {
          pricingMode: application.pricing.pricingMode,
          selectedPricingTemplateKey:
            application.pricing.selectedPricingTemplateKey,
          pricingData: application.pricing.pricingData,
          modifiedFromTemplate: application.pricing.modifiedFromTemplate,
          updatedLabel: formatDateTime(application.pricing.updatedAt),
        }
      : null,
    currentAnswers: isFiserv && hasApplicationCurrentAnswers(application.draftData) ? getApplicationCurrentAnswers(application.draftData) : undefined,
    fiservSetup: isFiserv ? getFiservSetupData(application.draftData) : null,
    fiservSetupSource: isRecord(application.draftData?.fiservSetup) ? application.draftData.fiservSetup : null,
    isFiserv,
    signedInputsLocked,
    canOfferSensitiveDataReveal:
      hasSensitiveDataRevealPrerequisites &&
      sensitiveDataRevealAvailability !== "none",
    signatureRequired: application.packetSetup?.signatureRequired ?? null,
    fiservFinalArtifacts,
    isStandardPreApplication,
    showPricingTab: isFiserv || pricingRows.length > 0,
    signatureLabel: signedInputsLocked ? (hasAuthoritativeFinalizedPair ? "Completed" : "Accepted · finalizing") : application.packetSetup?.signatureRequired === true ? "Outstanding" : formatSignatureRequired(
      application.packetSetup?.signatureRequired,
    ),
    recipientName,
    recipientEmail,
    merchantId: application.merchantId,
    merchantPath: application.merchantId
      ? `/merchants/${application.merchantId}`
      : null,
    merchantStatus: application.merchantId
      ? "Linked Merchant"
      : "Not promoted to Merchant yet",
    promoteDetails: {
      merchantName:
        promotionLegalName ||
        applicationDisplayName ||
        "Unnamed merchant",
      product:
        application.productType === "payment_processing"
          ? "Payment Processing"
          : application.productType,
      packageSource: `${packageName} / ${sourceDisplay.sourceLabel}`,
      partner: processorLabel,
      reference: applicationReference,
    },
    promotionHasLegalName: Boolean(promotionLegalName),
    canPromoteApplications,
    promoteDisabledReason:
      promotionEligibility.state === "disabled"
        ? promotionEligibility.disabledReason
        : null,
    submittedLabel,
    completionLinkLabel,
    completionLinkTitle: "Lifecycle Stage",
    completionLinkHelp: !canonicalCompletion
      ? "Legacy completion is unavailable. Start a new Application if this opportunity is pursued again."
      : "Shows merchant/public completion progress for this packet. Copy the packet-specific link when the merchant needs to finish requested application details.",
    completionLinkUnavailable,
    canEnsureFullStandardCompletionLink,
    hasApplicationDetailCompletionLink,
    fullStandardSetup: null,
    linkOpenedAtLabel,
    documents,
    supportingDocuments,
    requestedDocumentCount: documentState.requestedCount,
    receivedRequestedDocumentCount: documentState.receivedRequestedCount,
    activeDocumentFileCount: documentState.activeFileCount,
    downloadAllDocumentsUrl: `/applications/${encodeURIComponent(application.id)}/documents/download-all`,
    detailSections,
    bankDetails,
    showBankTab,
    noteScope: `${appContext.organization.id}:${appContext.user.id}:application:${application.id}`,
    canCreateNotes: !application.archivedAt || isAdmin(appContext),
    notes: application.notes.map((note) => ({
      id: note.id,
      opportunityId: note.opportunityId,
      createdAt: note.createdAt.toISOString(),
      who: getApplicationNoteAuthorLabel({
        name: note.createdByUserName,
        email: note.createdByUserEmail,
      }),
      when: formatDateTime(note.createdAt),
      body: note.body, mentions: note.mentions,
    })),
    activity: getApplicationActivity(application).map((item) => ({
      opportunityHref: item.opportunityHref,
      id: item.id,
      label: item.label,
      time: `${item.actor} · ${formatDateTime(item.occurredAt)}`,
      done: true,
    })),
    admin: [],
    adminAttention: "",
  };

  return { application: workspaceData, organizationId: appContext.organization.id, userId: appContext.user.id };
}
