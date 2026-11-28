"use client";

import { formatOperationalTimestamp } from "@/lib/datetime";
import { useActionState, useEffect, useMemo, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  ExternalLink,
  FileText,
  Landmark,
  Link2Off,
  Users,
} from "lucide-react";

import { PublicFormStickyActionBar } from "@/components/online-forms/public-form-sticky-action-bar";
import { FiservAdvancedPricingToggle } from "@/components/online-forms/fiserv-advanced-pricing-toggle";
import {
  getOwnerIdentityFieldSummary,
  getOwnerIdentityFieldSummaryValue,
  type PublicSubmissionOwnerIdentityFieldSummary,
} from "@/components/online-forms/public-owner-identity-summary";
import type { PublicSubmissionBankAccountMaskedSummary } from "@/db/schema";
import {
  submitPublicSubmissionSession,
  type SubmitPublicSubmissionSessionState,
} from "@/modules/online-forms/actions";
import type { PublicSubmissionDocumentSummary } from "@/modules/online-forms/document-storage";
import { getPublicFormDocumentsSummary } from "@/modules/online-forms/public-form-document-summary";
import type { PublicFormRequestedDocument } from "@/modules/online-forms/public-requested-documents";
import {
  getFiservV3ProcessingReviewRows,
  getFiservV3ProcessingReviewSummary,
} from "@/modules/applications/fiserv-v3-processing-review";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import { formatFiservMccDisplay } from "@/modules/applications/fiserv-mcc-options";
import {
  projectFiservMerchantReviewBusiness,
  type FiservMerchantReviewBusinessProjection,
} from "@/modules/applications/fiserv-merchant-review-business";
import {
  getFiservCompositeFieldLabel,
  getFiservFieldOptionLabel,
  getFiservFieldLabel,
} from "@/modules/applications/fiserv-v2-field-contract";
import {
  getFiservApplicationFieldContractVersion,
  usesModernFiservProcessingContract,
} from "@/modules/applications/fiserv-field-contract-version";
import {
  validateFiservPublicDraftSection,
  type FiservFieldErrorMap,
} from "@/modules/applications/fiserv-v2-field-validation";
import { getStandardFieldLabel } from "@/modules/applications/standard-pre-application-field-contract";
import {
  FOUR_MODEL_PRICING_REVISION,
  type FiservPublicPricingDisclosure,
  type FiservPublicPricingDisclosureRow,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import {
  captureWorkflowEvent,
  getPublicFormRouteTemplate,
  type WorkflowBlockerCode,
} from "@/modules/workflow/client-analytics";
import { getRuntimePackageDisplayName } from "@/modules/package-policy";

type PublicFormReviewStepProps = {
  form: {
    slug: string;
    productType: string;
    packetPackage: string;
    pricingMode?: string | null;
    selectedPricingTemplateKey?: string | null;
    pricingData?: Record<string, unknown> | null;
    signatureRequired?: boolean | null;
    isApplicationDetailFullStandard?: boolean;
  };
  currentSession: {
    autosaveData: Record<string, unknown>;
  };
  bankSummary: PublicSubmissionBankAccountMaskedSummary | null;
  ownerIdentitySummaries: PublicSubmissionOwnerIdentityFieldSummary[];
  documentSummaries: PublicSubmissionDocumentSummary[];
  showPricing: boolean;
  fiservPricingDisclosure: FiservPublicPricingDisclosure | null;
  reviewLinks: PublicFormReviewLink[];
  showReviewLinks: boolean;
  requestedDocuments: PublicFormRequestedDocument[];
  showRequestedDocuments: boolean;
  showBankSection: boolean;
  onEditBusiness: () => void;
  onEditOwners: () => void;
  onEditProcessing: () => void;
  onEditBank: () => void;
  onEditDocuments: () => void;
  onBackToDocuments: () => void;
};

type SummaryRow = {
  label: string;
  value: string;
};

type FiservReviewSectionStatus = {
  section: "business" | "owner" | "processing" | "bank";
  label: string;
  fieldErrors: FiservFieldErrorMap;
};

type PublicFormReviewLink = {
  linkKey: string;
  label: string;
  url: string | null;
  requiredForReview: boolean;
};

const reviewFormId = "public-form-review";
const INITIAL_SUBMIT_STATE = {
  formError: null,
} satisfies SubmitPublicSubmissionSessionState;
const legacyNonFiservPricingTemplateLabels: Record<string, string> = {
  "standard-payment-processing": "Standard Retail",
  "cardconnect-starter": "High Volume",
};
const pricingFieldRows = [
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

function getSubmitBlockerCode(message: string | null): WorkflowBlockerCode {
  const normalized = message?.toLowerCase() ?? "";

  if (normalized.includes("session")) {
    return "session_expired";
  }

  if (normalized.includes("pricing")) {
    return "pricing_missing";
  }

  if (normalized.includes("document")) {
    return "missing_required_document";
  }

  if (normalized.includes("review")) {
    return "validation_failed";
  }

  if (normalized.includes("required") || normalized.includes("missing")) {
    return "missing_required_field";
  }

  return message ? "validation_failed" : "unknown";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getStringValue(data: Record<string, unknown>, key: string) {
  const value = data[key];

  return typeof value === "string" ? value.trim() : "";
}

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

function joinSummaryParts(parts: string[]) {
  const summary = parts.filter(Boolean).join(" · ");

  return summary || "Ready to review";
}

function formatAverageTicketSummary(value: string) {
  const amount = value.trim();

  if (!amount) {
    return "";
  }

  return `${amount.startsWith("$") ? amount : `$${amount}`} average ticket`;
}

function formatLabel(value: string) {
  return value
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return formatOperationalTimestamp(date, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatMaskedEin(value: string) {
  const digits = value.replace(/\D/g, "");

  if (digits.length < 4) {
    return "";
  }

  return `••-••••${digits.slice(-3)}`;
}

function isFiservPacket(packetPackage: string) {
  return packetPackage === "fiserv";
}

function getBusinessData(autosaveData: Record<string, unknown>) {
  return isRecord(autosaveData.business) ? autosaveData.business : {};
}

function getSignerData(autosaveData: Record<string, unknown>) {
  const owners = autosaveData.owners;

  return Array.isArray(owners) && isRecord(owners[0]) ? owners[0] : {};
}

function getProcessingData(autosaveData: Record<string, unknown>) {
  return isRecord(autosaveData.processing) ? autosaveData.processing : {};
}

function getPaymentMix(processing: Record<string, unknown>) {
  const cardPresent = getStringValue(processing, "cardPresent");
  const cardNotPresent = getStringValue(processing, "cardNotPresent");
  const motoKeyed = getStringValue(processing, "motoKeyed");

  return cardPresent || cardNotPresent || motoKeyed
    ? `${cardPresent || "0"}% in-person / ${
        cardNotPresent || "0"
      }% e-commerce / ${motoKeyed || "0"}% MOTO/keyed`
    : "";
}

export function getBusinessRows(
  autosaveData: Record<string, unknown>,
  packetPackage: string,
  fiservBusinessProjection: FiservMerchantReviewBusinessProjection | null,
): SummaryRow[] {
  if (isFiservPacket(packetPackage)) {
    if (!fiservBusinessProjection) {
      return [];
    }

    const independentRows = fiservBusinessProjection.rows.filter(
      (row) =>
        row.canonicalFieldId !== "business_address_aggregate" &&
        row.canonicalFieldId !== "legal_address_aggregate",
    );
    const addressRows = fiservBusinessProjection.rows.filter(
      (row) =>
        row.canonicalFieldId === "business_address_aggregate" ||
        row.canonicalFieldId === "legal_address_aggregate",
    );

    return [
      ...independentRows,
      ...(getFiservApplicationFieldContractVersion(autosaveData) === 3
        ? []
        : [{
            label: getFiservFieldLabel("has_additional_owners_25_pct"),
            value: getFiservLegacyAdditionalOwnersValue(autosaveData),
          }]),
      ...addressRows,
    ].filter((row) => row.value);
  }

  const business = getBusinessData(autosaveData);
  const isStandardPreApplication = packetPackage === "pre_application";
  const standardLabel = (fieldId: string, fallbackLabel: string) =>
    isStandardPreApplication ? getStandardFieldLabel(fieldId) : fallbackLabel;
  const address = [
    getStringValue(business, "streetAddress"),
    getStringValue(business, "city"),
    getStringValue(business, "state"),
    getStringValue(business, "zip"),
  ]
    .filter(Boolean)
    .join(", ");

  return [
    {
      label: standardLabel("business_legal_name", "Legal Business Name"),
      value: getStringValue(business, "legalName"),
    },
    {
      label: standardLabel("business_dba", "DBA"),
      value: getStringValue(business, "dba"),
    },
    {
      label: standardLabel("business_company_structure", "Entity type"),
      value: getStringValue(business, "entityType"),
    },
    {
      label: standardLabel("business_industry", "Industry"),
      value: formatFiservMccDisplay(getStringValue(business, "industry")),
    },
    {
      label: standardLabel("business_tax_id", "EIN"),
      value: formatMaskedEin(getStringValue(business, "ein")),
    },
    {
      label: standardLabel("business_start_date", "Business start date"),
      value: getStringValue(business, "businessStartDate"),
    },
    {
      label: standardLabel("business_phone", "Business phone"),
      value: getStringValue(business, "phone"),
    },
    {
      label: standardLabel("business_website", "Website"),
      value: getStringValue(business, "website"),
    },
    {
      label: standardLabel("business_description", "Business description"),
      value: getStringValue(business, "businessDescription"),
    },
    { label: standardLabel("business_address", "Business address"), value: address },
  ].filter((row) => row.value);
}

function getFiservLegacyAdditionalOwnersValue(
  autosaveData: Record<string, unknown>,
) {
  const ownersMeta = isRecord(autosaveData.ownersMeta)
    ? autosaveData.ownersMeta
    : {};

  return getStringValue(ownersMeta, "hasAdditionalOwners25Pct");
}

function getNonFiservBusinessSummary(
  autosaveData: Record<string, unknown>,
) {
  const business = getBusinessData(autosaveData);
  const cityState = [
    getStringValue(business, "city"),
    getStringValue(business, "state"),
  ]
    .filter(Boolean)
    .join(", ");

  return joinSummaryParts([
    getStringValue(business, "legalName"),
    cityState,
    getStringValue(business, "website") || getStringValue(business, "email"),
  ]);
}

export function getOwnerRows(
  autosaveData: Record<string, unknown>,
  packetPackage: string,
  ownerIdentitySummaries: PublicSubmissionOwnerIdentityFieldSummary[] = [],
): SummaryRow[] {
  if (isFiservPacket(packetPackage)) {
    const fiservDraft = getFiservDraftData(autosaveData);
    const signer = fiservDraft.owners[0];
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
    const personalAddress = [
      signer.homeAddress.street,
      signer.homeAddress.city,
      signer.homeAddress.state,
      signer.homeAddress.zip,
    ]
      .filter(Boolean)
      .join(", ");

    return [
      {
        label: getFiservFieldLabel("owner_first_name"),
        value: signer.firstName,
      },
      { label: getFiservFieldLabel("owner_last_name"), value: signer.lastName },
      { label: getFiservFieldLabel("owner_title"), value: signer.title },
      { label: getFiservFieldLabel("owner_email"), value: signer.email },
      { label: getFiservFieldLabel("owner_phone"), value: signer.phone },
      {
        label: getFiservFieldLabel("owner_home_address"),
        value: personalAddress,
      },
      {
        label: getFiservFieldLabel("owner_ownership_pct"),
        value: signer.ownershipPct,
      },
      {
        label: getFiservFieldLabel("owner_date_of_birth"),
        value: dateOfBirthSummary
          ? getOwnerIdentityFieldSummaryValue(dateOfBirthSummary)
          : "",
      },
      {
        label: getFiservFieldLabel("owner_ssn"),
        value: ssnSummary ? getOwnerIdentityFieldSummaryValue(ssnSummary) : "",
      },
    ].filter((row) => row.value);
  }

  const signer = getSignerData(autosaveData);
  const isStandardPreApplication = packetPackage === "pre_application";
  const standardLabel = (fieldId: string, fallbackLabel: string) =>
    isStandardPreApplication ? getStandardFieldLabel(fieldId) : fallbackLabel;
  const fullName = getStringValue(signer, "fullName");
  const [splitFirstName = "", ...lastNameParts] = fullName
    .split(/\s+/)
    .filter(Boolean);
  const firstName = getStringValue(signer, "firstName") || splitFirstName;
  const lastName =
    getStringValue(signer, "lastName") || lastNameParts.join(" ");
  const personalAddress = [
    getStringValue(signer, "homeAddress"),
    getStringValue(signer, "city"),
    getStringValue(signer, "state"),
    getStringValue(signer, "zip"),
  ]
    .filter(Boolean)
    .join(", ");

  return [
    { label: standardLabel("owner_first_name", "First name"), value: firstName },
    { label: standardLabel("owner_last_name", "Last name"), value: lastName },
    {
      label: standardLabel("owner_title", "Title"),
      value: getStringValue(signer, "title"),
    },
    {
      label: standardLabel("owner_email", "Email"),
      value: getStringValue(signer, "email"),
    },
    {
      label: standardLabel("owner_phone", "Phone"),
      value: getStringValue(signer, "phone"),
    },
    {
      label: standardLabel("owner_home_address", "Home address"),
      value: personalAddress,
    },
    {
      label: standardLabel("owner_country", "Country"),
      value: getStringValue(signer, "country"),
    },
    {
      label: standardLabel("owner_ownership_pct", "Ownership percentage"),
      value: getStringValue(signer, "ownershipPct"),
    },
  ].filter((row) => row.value);
}

function getOwnerSummary(
  autosaveData: Record<string, unknown>,
  packetPackage: string,
) {
  if (isFiservPacket(packetPackage)) {
    const signer = getFiservDraftData(autosaveData).owners[0];

    return joinSummaryParts([
      [signer.firstName, signer.lastName].filter(Boolean).join(" "),
      signer.title,
      signer.email,
    ]);
  }

  const signer = getSignerData(autosaveData);
  const fullName = getStringValue(signer, "fullName");
  const firstLastName = [
    getStringValue(signer, "firstName"),
    getStringValue(signer, "lastName"),
  ]
    .filter(Boolean)
    .join(" ");

  return joinSummaryParts([
    firstLastName || fullName,
    getStringValue(signer, "title"),
    getStringValue(signer, "email"),
  ]);
}

export function getProcessingRows(
  autosaveData: Record<string, unknown>,
  isStandardPreApplication: boolean,
  packetPackage: string,
): SummaryRow[] {
  if (isFiservPacket(packetPackage)) {
    const processing = getFiservDraftData(autosaveData).processing;
    const contractVersion =
      getFiservApplicationFieldContractVersion(autosaveData);

    if (contractVersion === 3) {
      return getFiservV3ProcessingReviewRows(getFiservDraftData(autosaveData));
    }

    if (usesModernFiservProcessingContract(contractVersion)) {
      return [
        {
          label: getFiservFieldLabel("card_acceptance_method"),
          value: getFiservFieldOptionLabel(
            "card_acceptance_method",
            processing.cardAcceptanceMethod,
          ),
        },
        {
          label: getFiservFieldLabel("processing_average_ticket"),
          value: processing.averageTicket,
        },
        {
          label: getFiservFieldLabel("currently_processing_credit_cards"),
          value:
            processing.currentlyProcessesCreditCards === null
              ? ""
              : processing.currentlyProcessesCreditCards
                ? "Yes"
                : "No",
        },
        ...(processing.currentlyProcessesCreditCards === true
          ? [
              {
                label: getFiservFieldLabel("current_processor"),
                value: processing.currentProcessor,
              },
            ]
          : []),
      ].filter((row) => row.value);
    }

    const paymentMix = processing.saleTransactionMethod;
    const paymentMixValue = [
      `${paymentMix.cardPresentSwipedInPerson || "0"}% in-person`,
      `${paymentMix.keyed || "0"}% keyed`,
      `${paymentMix.mailTelephoneOrder || "0"}% MOTO`,
      `${paymentMix.internetEcommerce || "0"}% e-commerce`,
    ].join(" / ");

    return [
      {
        label: getFiservFieldLabel("sale_transaction_method"),
        value: paymentMixValue,
      },
      {
        label: getFiservCompositeFieldLabel(
          "sale_transaction_method",
          "cardPresentSwipedInPerson",
        ),
        value: paymentMix.cardPresentSwipedInPerson
          ? `${paymentMix.cardPresentSwipedInPerson}%`
          : "",
      },
      {
        label: getFiservCompositeFieldLabel("sale_transaction_method", "keyed"),
        value: paymentMix.keyed ? `${paymentMix.keyed}%` : "",
      },
      {
        label: getFiservCompositeFieldLabel(
          "sale_transaction_method",
          "mailTelephoneOrder",
        ),
        value: paymentMix.mailTelephoneOrder
          ? `${paymentMix.mailTelephoneOrder}%`
          : "",
      },
      {
        label: getFiservCompositeFieldLabel(
          "sale_transaction_method",
          "internetEcommerce",
        ),
        value: paymentMix.internetEcommerce
          ? `${paymentMix.internetEcommerce}%`
          : "",
      },
      {
        label: getFiservFieldLabel("gross_monthly_sales_volume"),
        value: processing.grossMonthlySalesVolume,
      },
      {
        label: getFiservFieldLabel("highest_ticket_amount"),
        value: processing.highestTicketAmount,
      },
      {
        label: getFiservFieldLabel("transaction_to_delivery_timeframe"),
        value: processing.averageTransactionToDeliveryTimeframe,
      },
      {
        label: getFiservFieldLabel("refund_policy_type"),
        value: processing.refundPolicyType,
      },
    ].filter((row) => row.value);
  }

  const processing = getProcessingData(autosaveData);
  const standardLabel = (fieldId: string, fallbackLabel: string) =>
    isStandardPreApplication ? getStandardFieldLabel(fieldId) : fallbackLabel;
  const paymentMix = getPaymentMix(processing);

  const rows: SummaryRow[] = [
    {
      label: standardLabel(
        "processing_monthly_volume",
        "Average Monthly Card Volume",
      ),
      value: getStringValue(processing, "monthlyVolume"),
    },
    {
      label: standardLabel(
        "processing_average_ticket",
        "Average Transaction Amount",
      ),
      value: getStringValue(processing, "averageTicket"),
    },
    { label: "Payment mix", value: paymentMix },
    {
      label: standardLabel(
        "processing_fulfillment_timing",
        "Products/services delivered in",
      ),
      value: getStringValue(processing, "fulfillmentTiming"),
    },
  ];

  if (!isStandardPreApplication) {
    rows.push({
      label: "TPP cardholder data",
      value: getStringValue(processing, "usesTppCardholderData"),
    });
  }

  if (isStandardPreApplication) {
    return rows.filter((row) => row.value);
  }

  return [
    ...rows,
    {
      label: "Highest ticket",
      value: getStringValue(processing, "highestTicket"),
    },
    {
      label: "Products/services",
      value: getStringValue(processing, "productsServices"),
    },
    {
      label: "Refund policy",
      value: getStringValue(processing, "refundPolicy"),
    },
    {
      label: "Previous processor",
      value: getStringValue(processing, "previousProcessor"),
    },
    {
      label: "Chargeback history",
      value: getStringValue(processing, "chargebackHistory"),
    },
  ].filter((row) => row.value);
}

function getFiservReviewSectionStatuses({
  autosaveData,
  bankSummary,
  ownerIdentitySummaries,
}: {
  autosaveData: Record<string, unknown>;
  bankSummary: PublicSubmissionBankAccountMaskedSummary | null;
  ownerIdentitySummaries: PublicSubmissionOwnerIdentityFieldSummary[];
}): FiservReviewSectionStatus[] {
  const fiservDraft = getFiservDraftData(autosaveData);
  const hasDateOfBirth = Boolean(
    getOwnerIdentityFieldSummary({
      summaries: ownerIdentitySummaries,
      ownerIndex: 0,
      fieldKey: "date_of_birth",
    }),
  );
  const hasSsn = Boolean(
    getOwnerIdentityFieldSummary({
      summaries: ownerIdentitySummaries,
      ownerIndex: 0,
      fieldKey: "ssn",
    }),
  );

  return [
    {
      section: "business",
      label: "Business details",
      fieldErrors: validateFiservPublicDraftSection({
        section: "business",
        source: fiservDraft,
      }).fieldErrors,
    },
    {
      section: "owner",
      label: "Owner information",
      fieldErrors: {
        ...validateFiservPublicDraftSection({
          section: "owner",
          source: fiservDraft,
        }).fieldErrors,
        ...(hasDateOfBirth
          ? {}
          : { dateOfBirth: "Save date of birth before submitting." }),
        ...(hasSsn ? {} : { ssn: "Save SSN before submitting." }),
      },
    },
    {
      section: "processing",
      label: "Processing profile",
      fieldErrors: validateFiservPublicDraftSection({
        section: "processing",
        source: fiservDraft,
      }).fieldErrors,
    },
    {
      section: "bank",
      label: "Bank account",
      fieldErrors: bankSummary
        ? {}
        : {
            bankAccount: "Save your bank account before submitting.",
          },
    },
  ];
}

function getFiservInvalidReviewSections(
  sectionStatuses: FiservReviewSectionStatus[],
) {
  return sectionStatuses.filter(
    (sectionStatus) => Object.keys(sectionStatus.fieldErrors).length > 0,
  );
}

function FiservApplicationValidationSummary({
  invalidSections,
}: {
  invalidSections: FiservReviewSectionStatus[];
}) {
  if (invalidSections.length === 0) {
    return null;
  }

  return (
    <div
      role="alert"
      className="mb-4 max-w-full rounded-xl border border-[#F59E0B]/25 bg-[#FFF7ED] px-4 py-3"
    >
      <p className="break-words text-[13px] font-medium text-[#172033] [overflow-wrap:anywhere]">
        Some application details still need attention.
      </p>
      <ul className="mt-2 space-y-1">
        {invalidSections.map((sectionStatus) => (
          <li
            key={sectionStatus.section}
            className="break-words text-[12px] text-[#92400E] [overflow-wrap:anywhere]"
          >
            {sectionStatus.label}: complete required fields before submitting.
          </li>
        ))}
      </ul>
    </div>
  );
}

function getProcessingSummary(
  autosaveData: Record<string, unknown>,
  packetPackage: string,
) {
  if (isFiservPacket(packetPackage)) {
    if (getFiservApplicationFieldContractVersion(autosaveData) === 3) {
      return getFiservV3ProcessingReviewSummary(
        getFiservV3ProcessingReviewRows(getFiservDraftData(autosaveData)),
      );
    }
    const processing = getFiservDraftData(autosaveData).processing;
    if (
      usesModernFiservProcessingContract(
        getFiservApplicationFieldContractVersion(autosaveData),
      )
    ) {
      return joinSummaryParts([
        getFiservFieldOptionLabel(
          "card_acceptance_method",
          processing.cardAcceptanceMethod,
        ),
        formatAverageTicketSummary(processing.averageTicket),
        processing.currentlyProcessesCreditCards === null
          ? ""
          : processing.currentlyProcessesCreditCards
            ? "Currently processing cards"
            : "Not currently processing cards",
        processing.currentlyProcessesCreditCards
          ? processing.currentProcessor
          : "",
      ]);
    }
    const paymentMix = processing.saleTransactionMethod;

    return joinSummaryParts([
      processing.grossMonthlySalesVolume,
      processing.highestTicketAmount,
      `${paymentMix.cardPresentSwipedInPerson || "0"}% in-person / ${
        paymentMix.keyed || "0"
      }% keyed / ${paymentMix.mailTelephoneOrder || "0"}% MOTO / ${
        paymentMix.internetEcommerce || "0"
      }% e-commerce`,
    ]);
  }

  const processing = getProcessingData(autosaveData);

  return joinSummaryParts([
    getStringValue(processing, "monthlyVolume"),
    getStringValue(processing, "averageTicket"),
    getPaymentMix(processing),
  ]);
}

export function getBankRows(
  bankSummary: PublicSubmissionBankAccountMaskedSummary | null,
): SummaryRow[] {
  if (!bankSummary) {
    return [];
  }

  return [
    { label: "Bank name", value: bankSummary.bankName },
    {
      label: "Account",
      value: `${formatLabel(bankSummary.accountType)} account ending in ${
        bankSummary.accountLast4
      }`,
    },
    {
      label: "Routing",
      value: bankSummary.routingLast4
        ? `Routing ending in ${bankSummary.routingLast4}`
        : "",
    },
    {
      label: "Saved",
      value: formatDate(bankSummary.savedAt),
    },
  ].filter((row) => row.value);
}

function getBankSummaryLabel(
  bankSummary: PublicSubmissionBankAccountMaskedSummary | null,
) {
  if (!bankSummary) {
    return "No bank account saved yet";
  }

  return `${formatLabel(bankSummary.accountType)} account ending in ${
    bankSummary.accountLast4
  }`;
}

function getPricingRows(form: PublicFormReviewStepProps["form"]): SummaryRow[] {
  const pricingData = isRecord(form.pricingData) ? form.pricingData : {};
  const selectedPricingTemplateKey = form.selectedPricingTemplateKey?.trim();
  const templateLabel = selectedPricingTemplateKey
    ? (legacyNonFiservPricingTemplateLabels[selectedPricingTemplateKey] ??
      selectedPricingTemplateKey)
    : "";
  const rows: SummaryRow[] = templateLabel
    ? [{ label: "Pricing template", value: templateLabel }]
    : [];

  pricingFieldRows.forEach((field) => {
    const value = getStringValue(pricingData, field.key);

    if (!value) {
      return;
    }

    rows.push({
      label: field.label,
      value: formatPricingValue({
        value,
        prefix: "prefix" in field ? field.prefix : undefined,
        suffix: "suffix" in field ? field.suffix : undefined,
      }),
    });
  });

  return rows;
}

function getRequirementForDocument(
  document: PublicSubmissionDocumentSummary,
  requestedDocuments: PublicFormRequestedDocument[],
): PublicFormRequestedDocument | undefined {
  return requestedDocuments.find(
    (documentRequirement) =>
      documentRequirement.requirementKey === document.requirementKey,
  );
}

function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-3 text-[12px] font-semibold uppercase tracking-[0.03em] text-[#7A8696]">
      {children}
    </h3>
  );
}

export function SummaryRows({ rows }: { rows: SummaryRow[] }) {
  if (rows.length === 0) {
    return (
      <div className="max-w-full rounded-xl border border-[#E5EAF0] px-4 py-3">
        <p className="break-words text-[13px] text-[#536170] [overflow-wrap:anywhere]">
          No information saved yet.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-full divide-y divide-[#EEF2F6] rounded-xl border border-[#E5EAF0]">
      {rows.map((row) => (
        <div
          key={row.label}
          className="flex min-w-0 flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
        >
          <span className="text-[13px] text-[#536170] sm:shrink-0">
            {row.label}
          </span>
          <span className="min-w-0 max-w-full whitespace-normal break-words text-left text-[14px] font-medium text-[#172033] [overflow-wrap:anywhere] sm:text-right">
            {row.value}
          </span>
        </div>
      ))}
    </div>
  );
}

function DocumentSummaryRows({
  documentSummaries,
  requestedDocuments,
  showRequestedDocuments,
}: {
  documentSummaries: PublicSubmissionDocumentSummary[];
  requestedDocuments: PublicFormRequestedDocument[];
  showRequestedDocuments: boolean;
}) {
  const hasRequestedDocuments =
    showRequestedDocuments && requestedDocuments.length > 0;
  const additionalDocuments = documentSummaries.filter(
    (document) =>
      !requestedDocuments.some(
        (documentRequirement) =>
          documentRequirement.requirementKey === document.requirementKey,
      ),
  );

  if (!hasRequestedDocuments && documentSummaries.length === 0) {
    return (
      <div className="max-w-full rounded-xl border border-[#E5EAF0] px-4 py-3">
        <p className="break-words text-[13px] text-[#536170] [overflow-wrap:anywhere]">
          No supporting documents are requested for this package yet.
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-full divide-y divide-[#EEF2F6] rounded-xl border border-[#E5EAF0]">
      {hasRequestedDocuments
        ? requestedDocuments.map((documentRequirement) => {
            const documents = documentSummaries.filter(
              (documentSummary) =>
                documentSummary.requirementKey ===
                documentRequirement.requirementKey,
            );
            const requirementLabel = documentRequirement.required
              ? null
              : documentRequirement.requirementLabel;
            const hasDocuments = documents.length > 0;
            const statusLabel = hasDocuments
              ? "Received"
              : requirementLabel;

            return (
              <div
                key={documentRequirement.requirementKey}
                className="min-w-0 px-4 py-3"
              >
                <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                  <div className="min-w-0 max-w-full">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="min-w-0 break-words text-[14px] font-medium text-[#172033] [overflow-wrap:anywhere]">
                        {documentRequirement.label}
                      </span>
                      {requirementLabel ? (
                        <span className="shrink-0 rounded bg-[#F5F7F9] px-1.5 py-0.5 text-[10px] font-medium text-[#7A8696]">
                          {requirementLabel}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 max-w-full break-words text-[12px] text-[#536170] [overflow-wrap:anywhere]">
                      {hasDocuments
                        ? `${documents.length} file${documents.length === 1 ? "" : "s"} uploaded`
                        : (documentRequirement.helperText ?? "Not uploaded yet")}
                    </p>
                  </div>
                  {statusLabel ? (
                    <span
                      className={`inline-flex shrink-0 self-start rounded-full px-2.5 py-1 text-[11px] font-medium ${
                        hasDocuments
                          ? "bg-[#EAF6F4] text-[#0B5E59]"
                          : "bg-[#F5F7F9] text-[#7A8696]"
                      }`}
                    >
                      {statusLabel}
                    </span>
                  ) : null}
                </div>
                {hasDocuments ? (
                  <div className="mt-2 grid gap-1.5">
                    {documents.map((document) => {
                      const uploadedAt = formatDate(document.uploadedAt);

                      return (
                        <p
                          key={document.id}
                          className="break-words text-[11px] text-[#7A8696] [overflow-wrap:anywhere]"
                        >
                          {document.safeDisplayFilename} /{" "}
                          {document.mimeCategory.toUpperCase()} /{" "}
                          {document.sizeLabel}
                          {uploadedAt ? ` / Uploaded ${uploadedAt}` : ""}
                        </p>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })
        : null}
      {additionalDocuments.map((document) => {
        const requirement = getRequirementForDocument(
          document,
          requestedDocuments,
        );
        const uploadedAt = formatDate(document.uploadedAt);

        return (
          <div key={document.id} className="min-w-0 px-4 py-3">
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
              <div className="min-w-0 max-w-full">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="min-w-0 break-words text-[14px] font-medium text-[#172033] [overflow-wrap:anywhere]">
                    {document.documentType}
                  </span>
                  {requirement?.required ? null : (
                    <span className="shrink-0 rounded bg-[#F5F7F9] px-1.5 py-0.5 text-[10px] font-medium text-[#7A8696]">
                      {requirement?.requirementLabel ?? "Additional"}
                    </span>
                  )}
                </div>
                <p className="mt-1 max-w-full break-words text-[12px] text-[#536170] [overflow-wrap:anywhere]">
                  {document.safeDisplayFilename}
                </p>
              </div>
              <span className="inline-flex shrink-0 self-start rounded-full bg-[#EAF6F4] px-2.5 py-1 text-[11px] font-medium text-[#0B5E59]">
                Uploaded
              </span>
            </div>
            <p className="mt-2 break-words text-[11px] text-[#7A8696] [overflow-wrap:anywhere]">
              {document.mimeCategory.toUpperCase()} / {document.sizeLabel}
              {uploadedAt ? ` / Uploaded ${uploadedAt}` : ""}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function ApplicationDetailSection({
  title,
  icon,
  summary,
  onChange,
  children,
}: {
  title: string;
  icon: ReactNode;
  summary: string;
  onChange: () => void;
  children: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="min-w-0 max-w-full rounded-xl border border-[#E5EAF0] bg-white">
      <div className="flex min-w-0 flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start sm:justify-between">
        <button
          type="button"
          onClick={() => setIsOpen((currentValue) => !currentValue)}
          aria-expanded={isOpen}
          className="flex min-w-0 flex-1 items-start gap-3 text-left"
        >
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#F5F7F9] text-[#7A8696]">
            {icon}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold text-[#172033]">
              {title}
            </span>
            <span className="mt-0.5 block max-w-full break-words text-[12px] leading-relaxed text-[#536170] [overflow-wrap:anywhere]">
              {summary}
            </span>
          </span>
          <ChevronDown
            className={`mt-1 size-4 shrink-0 text-[#7A8696] transition-transform ${
              isOpen ? "rotate-180" : ""
            }`}
            strokeWidth={1.5}
          />
        </button>
        <button
          type="button"
          onClick={onChange}
          className="shrink-0 self-start text-[12px] font-medium text-[#0F766E] transition-colors hover:text-[#0B5E59] hover:underline"
        >
          Change
        </button>
      </div>

      {isOpen ? (
        <div className="border-t border-[#EEF2F6] p-3">{children}</div>
      ) : null}
    </div>
  );
}

function PricingSchedule({ rows }: { rows: SummaryRow[] }) {
  return <SummaryRows rows={rows} />;
}

function FiservPricingRows({
  rows,
}: {
  rows: FiservPublicPricingDisclosureRow[];
}) {
  return (
    <>
      {rows.map((row) => (
        <div
          key={row.key}
          className="flex min-w-0 flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
        >
          <span className="min-w-0 break-words text-[13px] text-[#536170] [overflow-wrap:anywhere]">
            {row.label}
          </span>
          <span className="min-w-0 break-words text-left text-[14px] font-semibold text-[#172033] [overflow-wrap:anywhere] sm:text-right">
            {row.value}
          </span>
        </div>
      ))}
    </>
  );
}

function FiservPricingSchedule({
  disclosure,
  collapsibleAdvanced,
}: {
  disclosure: FiservPublicPricingDisclosure;
  collapsibleAdvanced: boolean;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false);

  return (
    <div className="max-w-full overflow-hidden rounded-xl border border-[#E5EAF0]">
      <div className="border-b border-[#E5EAF0] bg-[#F5F7F9] px-4 py-3">
        <p className="break-words text-[14px] font-semibold text-[#172033] [overflow-wrap:anywhere]">
          {disclosure.modeLabel}
        </p>
        <p className="mt-0.5 break-words text-[12px] text-[#7A8696] [overflow-wrap:anywhere]">
          {disclosure.modelLabel}
        </p>
      </div>
      <div className="divide-y divide-[#EEF2F6]">
        <div className="bg-white px-4 py-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.03em] text-[#7A8696]">
            Core Pricing
          </p>
        </div>
        <FiservPricingRows rows={disclosure.coreRows} />
        {disclosure.advancedRows.length > 0 ? (
          <>
            {collapsibleAdvanced ? (
              <FiservAdvancedPricingToggle
                expanded={advancedOpen}
                fieldCount={disclosure.advancedRows.length}
                onToggle={() => setAdvancedOpen((open) => !open)}
              />
            ) : (
              <div className="bg-white px-4 py-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.03em] text-[#7A8696]">
                  Advanced Pricing
                </p>
              </div>
            )}
            {!collapsibleAdvanced || advancedOpen ? (
              <FiservPricingRows rows={disclosure.advancedRows} />
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

function MissingFiservPricingSchedule() {
  return (
    <div className="max-w-full rounded-xl border border-[#E5EAF0] bg-[#FBFCFD] px-4 py-3">
      <p className="break-words text-[13px] font-medium text-[#172033] [overflow-wrap:anywhere]">
        Pricing details are not shown on this public review.
      </p>
      <p className="mt-1 break-words text-[12px] leading-relaxed text-[#536170] [overflow-wrap:anywhere]">
        You can continue submitting the application details requested here.
      </p>
    </div>
  );
}

function ReviewLegalResourceRows({
  reviewLinks,
  showReviewLinks,
}: {
  reviewLinks: PublicFormReviewLink[];
  showReviewLinks: boolean;
}) {
  if (!showReviewLinks || reviewLinks.length === 0) {
    return (
      <div className="max-w-full rounded-xl border border-[#E5EAF0] bg-[#FBFCFD] px-4 py-3">
        <p className="break-words text-[13px] text-[#536170] [overflow-wrap:anywhere]">
          Review/legal resources are not configured for this package yet.
        </p>
      </div>
    );
  }

  const hasConfiguredLinks = reviewLinks.some((link) => Boolean(link.url));

  return (
    <div className="max-w-full divide-y divide-[#EEF2F6] rounded-xl border border-[#E5EAF0]">
      {!hasConfiguredLinks ? (
        <div className="px-4 py-3">
          <p className="break-words text-[12px] leading-relaxed text-[#7A8696] [overflow-wrap:anywhere]">
            These resources are not configured for this demo package yet.
          </p>
        </div>
      ) : null}
      {reviewLinks.map((reviewLink) => {
        return (
          <div
            key={reviewLink.linkKey}
            className="flex min-w-0 items-center justify-between gap-4 px-4 py-3"
          >
            <div className="min-w-0 max-w-full">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="min-w-0 break-words text-[13px] font-medium text-[#172033] [overflow-wrap:anywhere]">
                  {reviewLink.label}
                </span>
                {reviewLink.url ? (
                  <span className="shrink-0 rounded bg-[#EAF6F4] px-1.5 py-0.5 text-[10px] font-medium text-[#0B5E59]">
                    Available
                  </span>
                ) : null}
              </div>
              {!reviewLink.url ? (
                <p className="mt-1 flex items-center gap-1.5 break-words text-[12px] text-[#7A8696] [overflow-wrap:anywhere]">
                  <Link2Off
                    className="size-3.5 shrink-0 text-[#A8B3C0]"
                    strokeWidth={1.5}
                  />
                  Unavailable in this demo package
                </p>
              ) : null}
            </div>

            {reviewLink.url ? (
              <a
                href={reviewLink.url}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex h-9 shrink-0 items-center justify-center gap-2 self-start rounded-lg border border-[#DCE3EA] px-3 text-[12px] font-medium text-[#3B4A5C] transition-colors hover:border-[#0F766E]/40 hover:text-[#0B5E59]"
              >
                Open
                <ExternalLink className="size-3.5" strokeWidth={1.5} />
              </a>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function PublicFormReviewStep({
  form,
  currentSession,
  bankSummary,
  ownerIdentitySummaries,
  documentSummaries,
  showPricing,
  fiservPricingDisclosure,
  reviewLinks,
  showReviewLinks,
  requestedDocuments,
  showRequestedDocuments,
  showBankSection,
  onEditBusiness,
  onEditOwners,
  onEditProcessing,
  onEditBank,
  onEditDocuments,
  onBackToDocuments,
}: PublicFormReviewStepProps) {
  const [reviewAcknowledged, setReviewAcknowledged] = useState(false);
  const [submitState, submitAction, isSubmitting] = useActionState(
    submitPublicSubmissionSession,
    INITIAL_SUBMIT_STATE,
  );
  const [submitClicked, setSubmitClicked] = useState(false);
  const isStandardPreApplication = form.packetPackage === "pre_application";
  const isFiserv = form.packetPackage === "fiserv";
  const isSignedFiserv =
    isFiserv &&
    form.isApplicationDetailFullStandard === true &&
    form.signatureRequired === true;
  const fiservBusinessProjection = isFiserv
    ? projectFiservMerchantReviewBusiness({
        autosaveData: currentSession.autosaveData,
      })
    : null;
  const packageLabel = getRuntimePackageDisplayName(
    form.packetPackage,
    formatLabel(form.packetPackage),
  );
  const formType: "individual" | "reusable" = form.slug.startsWith("packet/")
    ? "individual"
    : "reusable";
  const baseAnalyticsProperties = useMemo(
    () => ({
      workflow_area: "public_form" as const,
      route: getPublicFormRouteTemplate(form.slug),
      package_key: form.packetPackage,
      form_type: formType,
      packet_type: formType,
      pricing_mode: form.pricingMode ?? undefined,
    }),
    [form.packetPackage, form.pricingMode, form.slug, formType],
  );
  const businessRows = getBusinessRows(
    currentSession.autosaveData,
    form.packetPackage,
    fiservBusinessProjection,
  );
  const ownerRows = getOwnerRows(
    currentSession.autosaveData,
    form.packetPackage,
    ownerIdentitySummaries,
  );
  const processingRows = getProcessingRows(
    currentSession.autosaveData,
    isStandardPreApplication,
    form.packetPackage,
  );
  const bankRows = getBankRows(bankSummary);
  const pricingRows = getPricingRows(form);
  const fiservReviewSectionStatuses = isFiserv
    ? getFiservReviewSectionStatuses({
        autosaveData: currentSession.autosaveData,
        bankSummary,
        ownerIdentitySummaries,
      })
    : [];
  const invalidFiservReviewSections = getFiservInvalidReviewSections(
    fiservReviewSectionStatuses,
  );
  const isSubmitPending = isSubmitting || submitClicked;
  const isSubmitDisabled =
    !reviewAcknowledged ||
    isSubmitPending ||
    (isFiserv && invalidFiservReviewSections.length > 0);
  // 824/846 restores disclosure prospectively; historical review stays unchanged.
  const showFiservPricingSection = isFiserv &&
    fiservPricingDisclosure?.pricingRevision === FOUR_MODEL_PRICING_REVISION;
  const showPricingSection =
    showPricing && !isStandardPreApplication && !isFiserv;
  const showReviewLegalResourcesSection =
    !isStandardPreApplication && !isFiserv;
  const reviewTitle =
    isStandardPreApplication
      ? "Review application"
      : isFiserv
        ? "Review application"
      : showPricing
        ? "Review pricing & terms"
        : "Review terms & application";
  const reviewDescription =
    isStandardPreApplication
      ? "Review the Standard PreApplication details and requested document statuses before submitting."
      : isFiserv
        ? isSignedFiserv
          ? "Please review your application details before continuing to signing review."
          : "Please review your application details before submitting."
      : showPricing
        ? "Review your pricing, legal resources, and application details before submitting."
        : "Review your legal resources and application details before submitting.";
  const reviewAcknowledgement =
    isStandardPreApplication
      ? "I have reviewed the Standard PreApplication details shown above."
      : isFiserv
        ? "I have reviewed the application details shown above."
      : "I have reviewed the available legal/review resources and application details shown above.";

  useEffect(() => {
    if (submitState.formError) {
      setSubmitClicked(false);
      captureWorkflowEvent("workflow_public_submit_blocked", {
        ...baseAnalyticsProperties,
        blocker_code: getSubmitBlockerCode(submitState.formError),
        response_status: "blocked",
      });
    }
  }, [baseAnalyticsProperties, submitState.formError]);

  return (
    <>
      <form
        id={reviewFormId}
        action={submitAction}
        onSubmit={() => {
          captureWorkflowEvent("workflow_public_submit_attempted", {
            ...baseAnalyticsProperties,
            response_status: "attempted",
          });
          flushSync(() => setSubmitClicked(true));
        }}
        className="min-w-0 max-w-full p-5 sm:p-6"
      >
        <input type="hidden" name="slug" value={form.slug} />
        <input type="hidden" name="expectedAutosaveData" value={JSON.stringify(currentSession.autosaveData)} />
        <div className="mb-6 min-w-0">
          <h2 className="mb-1 text-[18px] font-semibold tracking-[-0.01em] text-[#172033]">
            {reviewTitle}
          </h2>
          <p className="break-words text-[13px] text-[#536170] [overflow-wrap:anywhere]">
            {reviewDescription}
          </p>
        </div>

        <div className="mb-6 min-w-0">
          <SectionHeading>Products included</SectionHeading>
          <div className="flex min-w-0 flex-wrap gap-2">
            <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-[#CDE5E1] bg-[#EAF6F4] px-3 py-1.5 text-[12px] font-medium text-[#0B5E59]">
              <CheckCircle2 className="size-3.5 shrink-0" strokeWidth={2} />
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                {formatLabel(form.productType)}
              </span>
            </span>
            <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-[#CDE5E1] bg-[#EAF6F4] px-3 py-1.5 text-[12px] font-medium text-[#0B5E59]">
              <CheckCircle2 className="size-3.5 shrink-0" strokeWidth={2} />
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                {packageLabel}
              </span>
            </span>
          </div>
        </div>

        {showFiservPricingSection ? (
          <div className="mb-6 min-w-0">
            <SectionHeading>Pricing schedule</SectionHeading>
            {fiservPricingDisclosure ? (
              <FiservPricingSchedule
                disclosure={fiservPricingDisclosure}
                collapsibleAdvanced={!isSignedFiserv}
              />
            ) : (
              <MissingFiservPricingSchedule />
            )}
          </div>
        ) : null}

        {showPricingSection ? (
          <div className="mb-6 min-w-0">
            <SectionHeading>Pricing schedule</SectionHeading>
            <PricingSchedule rows={pricingRows} />
          </div>
        ) : null}

        {showReviewLegalResourcesSection ? (
          <div className="mb-6 min-w-0">
            <SectionHeading>Review/legal resources</SectionHeading>
            <ReviewLegalResourceRows
              reviewLinks={reviewLinks}
              showReviewLinks={showReviewLinks}
            />
          </div>
        ) : null}

        <div className="mb-6 min-w-0">
          <SectionHeading>Application details</SectionHeading>
          {isFiserv ? (
            <FiservApplicationValidationSummary
              invalidSections={invalidFiservReviewSections}
            />
          ) : null}
          <div className="space-y-3">
            <ApplicationDetailSection
              title="Business details"
              icon={<Building2 className="size-4" strokeWidth={1.5} />}
              summary={
                fiservBusinessProjection?.summary ??
                getNonFiservBusinessSummary(currentSession.autosaveData)
              }
              onChange={onEditBusiness}
            >
              <SummaryRows rows={businessRows} />
              {isFiserv &&
              getFiservLegacyAdditionalOwnersValue(
                currentSession.autosaveData,
              ) === "Yes" ? (
                <p className="mt-2 break-words rounded-lg bg-[#F5F7F9] px-3 py-2 text-[12px] leading-relaxed text-[#536170] [overflow-wrap:anywhere]">
                  Additional owner details may be requested separately.
                </p>
              ) : null}
            </ApplicationDetailSection>

            <ApplicationDetailSection
              title="Owner information"
              icon={<Users className="size-4" strokeWidth={1.5} />}
              summary={getOwnerSummary(
                currentSession.autosaveData,
                form.packetPackage,
              )}
              onChange={onEditOwners}
            >
              <SummaryRows rows={ownerRows} />
            </ApplicationDetailSection>

            <ApplicationDetailSection
              title="Processing profile"
              icon={<CreditCard className="size-4" strokeWidth={1.5} />}
              summary={getProcessingSummary(
                currentSession.autosaveData,
                form.packetPackage,
              )}
              onChange={onEditProcessing}
            >
              <SummaryRows rows={processingRows} />
            </ApplicationDetailSection>

            {showBankSection ? (
              <ApplicationDetailSection
                title="Bank account"
                icon={<Landmark className="size-4" strokeWidth={1.5} />}
                summary={getBankSummaryLabel(bankSummary)}
                onChange={onEditBank}
              >
                <SummaryRows rows={bankRows} />
                <p className="mt-2 break-words text-[11px] leading-relaxed text-[#7A8696] [overflow-wrap:anywhere]">
                  Only masked bank details are shown. Changes require replacing
                  the account from scratch.
                </p>
              </ApplicationDetailSection>
            ) : null}

            <ApplicationDetailSection
              title="Documents received"
              icon={<FileText className="size-4" strokeWidth={1.5} />}
              summary={getPublicFormDocumentsSummary({
                documentSummaries,
                requestedDocuments,
                showRequestedDocuments,
              })}
              onChange={onEditDocuments}
            >
              <DocumentSummaryRows
                documentSummaries={documentSummaries}
                requestedDocuments={requestedDocuments}
                showRequestedDocuments={showRequestedDocuments}
              />
            </ApplicationDetailSection>
          </div>
        </div>

        <label className="flex min-w-0 cursor-pointer items-start gap-3 rounded-lg px-1 py-2">
          <input
            type="checkbox"
            name="reviewAcknowledged"
            value="true"
            checked={reviewAcknowledged}
            onChange={(event) => setReviewAcknowledged(event.target.checked)}
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className={`mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded border bg-white text-white transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[#0F766E]/20 ${
              reviewAcknowledged ? "border-[#0F766E]" : "border-[#DCE3EA]"
            }`}
          >
            <span
              className={`flex size-full items-center justify-center rounded ${
                reviewAcknowledged
                  ? "border-[#0F766E] bg-[#0F766E]"
                  : "bg-white"
              }`}
            >
              <Check
                className={`size-3 transition-opacity ${
                  reviewAcknowledged ? "opacity-100" : "opacity-0"
                }`}
                strokeWidth={3}
              />
            </span>
          </span>
          <span className="min-w-0 break-words text-[13px] leading-relaxed text-[#172033] [overflow-wrap:anywhere]">
            {reviewAcknowledgement}
          </span>
        </label>

        {submitState.formError ? (
          <p
            role="alert"
            className="mt-3 break-words rounded-lg bg-[#FFF7ED] px-3 py-2 text-[13px] text-[#B45309] [overflow-wrap:anywhere]"
          >
            {submitState.formError}
          </p>
        ) : null}

        <div className="mt-8 hidden items-center justify-between border-t border-[#EEF2F6] pt-6 lg:flex">
          <button
            type="submit"
            disabled={isSubmitDisabled}
            className={`order-2 flex h-[48px] items-center justify-center gap-2 rounded-xl px-6 text-[15px] font-semibold transition-all ${
              isSubmitDisabled
                ? "cursor-not-allowed bg-[#DCE3EA] text-[#7A8696]"
                : "bg-[#0F766E] text-white shadow-[0_2px_8px_rgba(15,118,110,0.20)] hover:bg-[#0B5E59]"
            }`}
          >
            {isSubmitPending
              ? isSignedFiserv
                ? "Continuing..."
                : "Submitting..."
              : isSignedFiserv
                ? "Continue to Review"
                : "Submit application"}
            <ArrowRight className="size-4" strokeWidth={2} />
          </button>
          <button
            type="button"
            onClick={onBackToDocuments}
            className="order-1 flex h-[44px] items-center gap-2 rounded-xl border border-[#DCE3EA] px-5 text-[14px] font-medium text-[#3B4A5C] transition-colors hover:bg-[#F5F7F9]"
          >
            <ArrowLeft className="size-4" strokeWidth={2} />
            Back
          </button>
        </div>
      </form>

      <PublicFormStickyActionBar
        formId={reviewFormId}
        submitLabel={isSignedFiserv ? "Continue to Review" : "Submit application"}
        pendingLabel={isSignedFiserv ? "Continuing..." : "Submitting..."}
        showBack
        onBack={onBackToDocuments}
        isPending={isSubmitPending}
        disabled={isSubmitDisabled}
      />
    </>
  );
}
