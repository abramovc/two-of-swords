"use client";

import { MentionInput, MentionText } from "@/components/workspace/mention-input";
import { getNoteContextAction } from "@/modules/notes/actions";
import type { Mentionable } from "@/modules/notes/mentions";
import { useNoteDraft } from "@/components/workspace/use-note-draft";
import { useConfirmedNotes } from "@/components/workspace/use-confirmed-notes";
import { addApplicationSignatureAction } from "@/modules/applications/actions";
import {
  createApplicationNoteAction,
  ensureFullStandardCompletionLinkAction,
  promoteApplicationToMerchantAction,
  saveFullStandardPacketSetup,
  updateApplicationFiservPricing,
  updateApplicationOwnerIdentityField,
  updateStandardPreApplicationDraftSection,
  type UpdateApplicationOwnerIdentityFieldResult,
} from "@/modules/applications/actions";
import { FISERV_INTERNAL_BUSINESS_FIELDS } from "@/modules/applications/fiserv-internal-business-fields";
import {
  useEffect,
  useRef,
  useId,
  useMemo,
  useState,
  useTransition,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  ClipboardList,
  Copy,
  CreditCard,
  Dot,
  Eye,
  ExternalLink,
  FileText,
  Landmark,
  Link2 as LinkIcon,
  Loader2,
  Mail,
  PenLine,
  Plus,
  ShieldCheck,
  Store,
  Tag,
  Clock,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAssistantPageContextRegistration } from "@/components/dashboard/assistant-page-context-provider";
import { useWorkspaceNarrow } from "@/components/dashboard/use-workspace-narrow";
import { FullStandardApplicationIcon } from "@/components/icons/full-standard-application-icon";
import { MccIndustryCombobox } from "@/components/applications/mcc-industry-combobox";
import { ApplicationStatusControl } from "@/components/applications/application-status-control";
import {
  ApplicationAssigneeControl,
  ApplicationWaitingOnControl,
  type ApplicationResponsibilityCapabilityProps,
  type EligibleApplicationAssigneeOption,
  type ApplicationAssigneeValue,
} from "@/components/applications/application-responsibility-controls";
import { PageBackLink } from "@/components/workspace";
import {
  ApplicationDetailSignedAgreementCard,
  type ApplicationDetailSignedAgreementState,
} from "@/components/applications/signed-agreement-download-link";
import {
  PromoteToMerchantModal,
  type PromoteDetails,
} from "@/components/applications/promote-to-merchant-modal";
import { SensitiveDataRevealModal } from "@/components/applications/sensitive-data-reveal-modal";
import { formatStandardDateInput } from "@/modules/applications/standard-pre-application-field-validation";
import {
  runFullStandardSetupFlow,
  type FullStandardSetupFlowResult,
} from "@/modules/applications/full-standard-setup-flow";
import { saveApplicationOperationalDetailsAction } from "@/modules/applications/operational-details-actions";
import {
  APPLICATION_OPERATIONAL_TEXT_MAX_LENGTH,
  APPLICATION_OPERATIONAL_URL_MAX_LENGTH,
  getSafeApplicationOperationalUrl,
  type ApplicationOperationalDetails,
  type ApplicationOperationalDetailsField,
  type ApplicationOperationalDetailsInput,
} from "@/modules/applications/operational-details";
import type { ApplicationStatus } from "@/modules/applications/status";
import {
  getApplicationPromotionEligibility,
  type ApplicationPromotionEconomicsInput,
  type ApplicationPromotionFieldErrors,
} from "@/modules/applications/application-promotion";
import {
  getFiservCorePricingFields,
  switchFiservPricingDraft,
  type FiservPricingDraft,
  type FiservPricingRevision,
  getFiservPricingModes,
  getFiservAdvancedPricingFields,
  getFiservPricingDraftFromData,
  getFiservPricingDraftSignature,
  getFiservPricingFieldLabel,
  getFiservPricingLabel,
  getFiservPricingPayload,
  type FiservPricingMode,
  type FiservPricingUnit,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import {
  type FiservSetupData,
} from "@/modules/applications/fiserv-setup";
import { formatFiservMccDisplay } from "@/modules/applications/fiserv-mcc-options";
import { captureWorkflowEvent } from "@/modules/workflow/client-analytics";
import {
  ASSISTANT_DOCUMENT_REQUEST_LIMIT,
  ASSISTANT_FILES_PER_REQUEST_LIMIT,
  capAssistantPageContextItems,
  createAssistantPageContextSnapshot,
} from "@/modules/assistant/page-context-snapshot";

export type ApplicationDetailWorkspaceData = {
  inspectionStatus?: { artifactState: string; signingDisposition: string | null };
  noteScope?: string;
  canCreateNotes?: boolean;
  overview?: import("@/modules/applications/application-overview").ApplicationOverviewData;
  currentAnswers?: Record<string, unknown>;
  id: string;
  displayName: string;
  status: ApplicationStatus;
  statusLabel: string;
  statusChangedAt: Date;
  archivedAt: Date | null;
  archivedByUserId: string | null;
  progressStatusLabel: string;
  view: View;
  packageName: string;
  sourceLabel: string;
  originLabel?: string;
  opportunityPath?: string | null;
  sourceDetailLabel: string | null;
  sourceDetail: string | null;
  sourceUtmRows: ApplicationDetailSourceUtmRow[];
  sourceReferrer: ApplicationDetailCopyValue | null;
  sourceLandingPage: ApplicationDetailCopyValue | null;
  sourceEmbedOriginLabel: string | null;
  sourcePersonRows: ApplicationDetailSourcePersonRow[];
  applicationReference: string;
  supportReferences: ApplicationDetailSupportReference[];
  processorLabel: string;
  organizationName: string;
  createdLabel: string;
  updatedLabel: string;
  ownerName: string;
  assignee: ApplicationAssigneeValue;
  waitingOn: "payline" | "merchant" | null;
  responsibilityCapabilities: ApplicationResponsibilityCapabilityProps;
  canEditApplicationAnswers: boolean;
  canEditOperationalDetails: boolean;
  operationalDetails: ApplicationOperationalDetails;
  eligibleAssignees: EligibleApplicationAssigneeOption[];
  pricingSummary: string;
  pricingRows: ApplicationDetailPricingRow[];
  pricingSnapshot: ApplicationDetailPricingSnapshot | null;
  fiservSetup: FiservSetupData | null;
  fiservSetupSource?: Record<string, unknown> | null;
  isFiserv: boolean;
  signedInputsLocked: boolean;
  canOfferSensitiveDataReveal: boolean;
  signatureRequired: boolean | null;
  fiservFinalArtifacts: ApplicationDetailFiservFinalArtifacts | null;
  isStandardPreApplication: boolean;
  showPricingTab: boolean;
  signatureLabel: string;
  recipientName: string;
  recipientEmail: string;
  merchantId: string | null;
  merchantPath: string | null;
  merchantStatus: string;
  promoteDetails: PromoteDetails;
  promotionHasLegalName: boolean;
  canPromoteApplications: boolean;
  promoteDisabledReason: string | null;
  submittedLabel: string;
  acceptedSubmissionId?: string | null;
  signingWriteAuthority?: string;
  canAddSignature?: boolean;
  completionLinkLabel: string;
  completionLinkTitle: string;
  completionLinkHelp: string;
  completionLinkUnavailable: boolean;
  canEnsureFullStandardCompletionLink: boolean;
  hasApplicationDetailCompletionLink: boolean;
  fullStandardSetup: {
    form: {
      legalBusinessName: string;
      primaryOwnerFirstName: string;
      primaryOwnerLastName: string;
      primaryOwnerEmail: string;
    };
  } | null;
  linkOpenedAtLabel: string | null;
  documents: ApplicationDetailDocument[];
  supportingDocuments: ApplicationDetailDocument[];
  requestedDocumentCount: number;
  receivedRequestedDocumentCount: number;
  activeDocumentFileCount: number;
  downloadAllDocumentsUrl: string;
  notes: ApplicationDetailNote[];
  activity: ApplicationDetailActivity[];
  admin: ApplicationDetailAdminItem[];
  adminAttention: string;
  detailSections: Record<ApplicationDetailSectionDataId, ApplicationDetailDataRow[]>;
  /** Safe original Opportunity handoff labels; null/absent for other origins. */
  opportunitySources?: Record<string, string> | null;
  bankDetails: ApplicationDetailBankDetails;
  showBankTab: boolean;
};

type ApplicationDetailSourceUtmRow = {
  key: string;
  value: string;
};

type ApplicationDetailCopyValue = {
  value: string;
  displayValue: string;
};

type ApplicationDetailSourcePersonRow = {
  label: "Recipient" | "Intended signer" | "Recipient name" | "Merchant contact";
  value: string;
  icon?: "mail";
};

type ApplicationDetailSupportReference = {
  label: string;
  value: string;
  displayValue: string;
};

type ApplicationDetailDataRow = {
  fieldKey?: string;
  label: string;
  value?: string;
  displayValue?: string;
  empty?: string;
  mono?: boolean;
  editOnly?: boolean;
  options?: string[];
  optionLabels?: Record<string, string>;
  type?: "date" | "email" | "password" | "text";
  inputMode?: "numeric" | "text";
  autoComplete?: string;
  maxLength?: number;
  placeholder?: string;
  inputFormat?: "standardDate";
  inputKind?: "checkbox";
  readOnly?: boolean;
  helpText?: string;
  error?: string;
};

type ApplicationDetailPricingRow = {
  label: string;
  value: string;
};

type ApplicationDetailPricingSnapshot = {
  pricingMode: string | null;
  selectedPricingTemplateKey: string | null;
  pricingData: Record<string, unknown>;
  modifiedFromTemplate: boolean;
  updatedLabel: string | null;
};

type ApplicationDetailFiservFinalArtifacts = {
  state: ApplicationDetailSignedAgreementState;
  artifactVersion: number | null;
  finalizedLabel: string | null;
  isSyntheticFixture: boolean;
  signedPdfDownloadUrl: string | null;
  certificateDownloadUrl: string | null;
};

type ApplicationDetailSectionDataId = "business" | "owners" | "processing" | "bank";

type ApplicationDetailBankDetails = {
  rows: ApplicationDetailDataRow[];
  provided: boolean;
};

type BankDraft = {
  accountHolder: string;
  bankName: string;
  accountType: string;
  routingNumber: string;
  accountNumber: string;
  voidedCheck: string;
};

type OwnerIdentityFieldKey = "date_of_birth" | "ssn";

type OwnerIdentityRowFieldKey = "owner_date_of_birth" | "owner_ssn";

type OwnerIdentityDraft = Record<OwnerIdentityFieldKey, string>;

type LocalFeedback = {
  tone: Tone;
  message: string;
} | null;

type ApplicationDetailDocument = {
  id: string | null;
  requestKey: string | null;
  name: string;
  note: string;
  status: DocStatus;
  requirementLevel: DocumentRequirementLevel;
  source: "package_default" | "agent_added" | "supporting_other";
  files: ApplicationDetailDocumentFile[];
  local?: boolean;
};

type DocumentRequirementLevel = "requested" | "required";

type ApplicationDetailDocumentFile = {
  id: string;
  safeDisplayFilename: string;
  uploadedAt: string;
  sizeLabel: string;
  mimeCategory: "pdf" | "image" | "file";
  uploadedByType: "merchant" | "internal_user" | "system";
  uploadedByLabel: string;
  downloadUrl: string;
};

type ApplicationDetailNote = {
  mentions?: import("@/modules/notes/mentions").NoteMention[];
  createdAt?: string;
  id: string;
  opportunityId?: string | null;
  who: string;
  when: string;
  body: string;
};

type ApplicationDetailActivity = {
  opportunityHref?: string;
  id: string;
  label: string;
  time: string;
  done: boolean;
};

type ApplicationDetailAdminItem = {
  label: string;
  icon: AdminIconKey;
  value: string;
  tone?: Tone;
  link?: boolean;
  pending?: boolean;
};

type View = "draft" | "submitted";
type DocStatus = "received" | "optional" | "pending" | "supporting";
type AdminIconKey =
  | "creditCard"
  | "externalLink"
  | "fileText"
  | "hash"
  | "rocket"
  | "server";
type SectionId =
  | "overview"
  | "business"
  | "owners"
  | "processing"
  | "bank"
  | "pricing"
  | "equipment";
type Tone = "neutral" | "blue" | "green" | "amber" | "teal" | "red";

const serif = {
  fontFamily: "var(--font-fraunces), Georgia, 'Times New Roman', serif"
};

const SECTIONS: { id: SectionId; label: string; icon: typeof Building2 }[] = [
  { id: "overview", label: "Overview", icon: ClipboardList },
  { id: "business", label: "Business", icon: Building2 },
  { id: "owners", label: "Owners", icon: Users },
  { id: "processing", label: "Processing", icon: BarChart3 },
  { id: "bank", label: "Bank", icon: Landmark },
  { id: "pricing", label: "Pricing", icon: CreditCard },
  { id: "equipment", label: "Equipment", icon: Wrench },
];

const PILL: Record<Tone, string> = {
  neutral: "bg-[#F1F4F7] text-[#536170]",
  blue: "bg-[#EAF2FF] text-[#2563A8]",
  green: "bg-[#E9F8EE] text-[#1B7F45]",
  amber: "bg-[#FFF3E9] text-[#B45309]",
  teal: "bg-[#EAF6F4] text-[#0F766E]",
  red: "bg-[#FDECEC] text-[#B42318]"
};

const DOT_TONE: Record<Tone, string> = {
  neutral: "bg-[#94A3B8]",
  blue: "bg-[#2563A8]",
  green: "bg-[#1B7F45]",
  amber: "bg-[#B45309]",
  teal: "bg-[#0F766E]",
  red: "bg-[#B42318]"
};

const PAYMENT_MIX_ROW_LABEL = "Payment mix";
const CARD_PRESENT_ROW_LABEL = "Card-present %";
const ECOMMERCE_ROW_LABEL = "E-commerce / online %";
const MOTO_ROW_LABEL = "MOTO / keyed %";
const FISERV_CARD_PRESENT_ROW_LABEL = "Card-present / swiped / in-person %";
const FISERV_KEYED_ROW_LABEL = "Keyed %";
const FISERV_MOTO_ROW_LABEL = "Mail / telephone order %";
const FISERV_ECOMMERCE_ROW_LABEL = "Internet / e-commerce %";

const EDITABLE_SECTION_LABELS: Record<ApplicationDetailSectionDataId, string[]> = {
  business: [
    "Legal name",
    "Legal Name",
    "DBA",
    "DBA Name",
    "Tax ID (EIN)",
    "Tax ID",
    "Type of ownership",
    "Date business started",
    "Date Business Started",
    "Industry",
    "Select Your Industry",
    "Business description",
    "Business start date",
    "Website",
    "Business phone",
    "Business address",
    "Business Address",
    "Business city",
    "Business state",
    "Business zip",
    "Legal address is the same as business address",
    "Legal address",
    "Legal Address",
    "Legal city",
    "Legal state",
    "Legal zip",
    "Business email address",
    "Company structure",
    "Company Structure",
    "State filed",
    "State Filed",
    "Merchandise/products/services sold",
    "Explanation of Type of Merchandise, Products or Services Sold",
    "Do you have additional owners with 25% or more ownership?",
    "Advertising methods",
    "Employees",
    "Registers/terminals",
    "City",
    "State",
    "Zip"
  ],
  owners: [
    "First name",
    "First Name",
    "Last name",
    "Last Name",
    "Email",
    "Phone number",
    "Phone Number",
    "Home address",
    "Home Address",
    "Owner home address",
    "Owner home city",
    "Owner home state",
    "Owner home zip",
    "City",
    "State",
    "Zip",
    "Zip Code",
    "Country",
    "Date of birth",
    "Date of Birth",
    "SSN",
    "Ownership pct",
    "Ownership Pct",
    "Title",
    "Additional owners 25%+?",
    "Do you have additional owners with 25% or more ownership?"
  ],
  processing: [
    "Average monthly card volume",
    "Average transaction amount",
    CARD_PRESENT_ROW_LABEL,
    ECOMMERCE_ROW_LABEL,
    MOTO_ROW_LABEL,
    FISERV_CARD_PRESENT_ROW_LABEL,
    FISERV_KEYED_ROW_LABEL,
    FISERV_MOTO_ROW_LABEL,
    FISERV_ECOMMERCE_ROW_LABEL,
    "Gross Monthly Sales Volume",
    "How do you accept card payments?",
    "Average ticket amount",
    "Do you currently process credit card payments?",
    "Who is your current processor?",
    "Highest ticket amount",
    "Highest Ticket Amount",
    "Previous processor",
    "Reason for leaving processor",
    "Automatic renewals/recurring?",
    "Average transaction-to-delivery timeframe",
    "What is the time frame from transaction to delivery?",
    "Customer deposit required?",
    "Percentage deposit required",
    "Refund policy",
    "What type of refund policy?",
    "Products/services delivered in",
    "TPP cardholder data"
  ],
  bank: [
    "Name of your bank",
    "Account type",
    "Account Type",
    "Routing number",
    "Routing Number",
    "Account number",
    "Account Number"
  ]
};

function getVisibleSections(application: ApplicationDetailWorkspaceData) {
  return SECTIONS.filter((section) => {
    if (section.id === "bank") {
      return application.showBankTab;
    }

    if (section.id === "pricing") {
      return application.showPricingTab;
    }

    if (section.id === "equipment") {
      return application.isFiserv;
    }

    return true;
  });
}

function getAssistantSafeDisplayLabel(
  value: string | null | undefined,
  fallback: string
) {
  const trimmed = value?.trim();

  return trimmed && !trimmed.includes("@") ? trimmed : fallback;
}

function getAssistantWaitingOnLabel(
  value: ApplicationDetailWorkspaceData["waitingOn"]
) {
  if (value === "payline") {
    return "Two of Swords";
  }

  if (value === "merchant") {
    return "Merchant";
  }

  return "None (shown as Complete in the queue)";
}

const EMPTY_BANK_DRAFT: BankDraft = {
  accountHolder: "",
  bankName: "",
  accountType: "",
  routingNumber: "",
  accountNumber: "",
  voidedCheck: ""
};

const EMPTY_OWNER_IDENTITY_DRAFT: OwnerIdentityDraft = {
  date_of_birth: "",
  ssn: ""
};

const OWNER_IDENTITY_FIELD_ROW_KEYS: Record<
  OwnerIdentityFieldKey,
  OwnerIdentityRowFieldKey
> = {
  date_of_birth: "owner_date_of_birth",
  ssn: "owner_ssn"
};

const OWNER_IDENTITY_FIELDS: Array<{
  fieldKey: OwnerIdentityFieldKey;
  placeholder: string;
  type: "date" | "password";
  mono?: boolean;
}> = [
  {
    fieldKey: "date_of_birth",
    placeholder: "YYYY-MM-DD",
    type: "date"
  },
  {
    fieldKey: "ssn",
    placeholder: "9 digits",
    type: "password",
    mono: true
  }
];

type OwnerIdentityReplacementField = (typeof OWNER_IDENTITY_FIELDS)[number];

function isOwnerIdentityRow(row: ApplicationDetailDataRow) {
  return (
    row.fieldKey === "owner_date_of_birth" || row.fieldKey === "owner_ssn"
  );
}

function getOwnerIdentityFieldKeyFromRow(
  row: ApplicationDetailDataRow
): OwnerIdentityFieldKey | null {
  if (row.fieldKey === "owner_date_of_birth") {
    return "date_of_birth";
  }

  if (row.fieldKey === "owner_ssn") {
    return "ssn";
  }

  return null;
}

function getOwnerIdentityFieldConfig(fieldKey: OwnerIdentityFieldKey) {
  return OWNER_IDENTITY_FIELDS.find((field) => field.fieldKey === fieldKey);
}

function getOwnerIdentityReplacementFields(
  application: ApplicationDetailWorkspaceData
): OwnerIdentityReplacementField[] {
  if (application.isFiserv) {
    return [];
  }

  if (application.isStandardPreApplication) {
    return [];
  }

  return [];
}

function isEditableSectionRow(
  id: ApplicationDetailSectionDataId,
  row: ApplicationDetailDataRow
) {
  return (
    (id === "business" && row.fieldKey === "business_legal_name") ||
    EDITABLE_SECTION_LABELS[id].includes(row.label)
  );
}

function getEditableRows(
  id: ApplicationDetailSectionDataId,
  rows: ApplicationDetailDataRow[]
) {
  return rows.filter(
    (row) =>
      isEditableSectionRow(id, row) &&
      !isOwnerIdentityRow(row) &&
      shouldShowFiservCurrentProcessorRow(row, rows)
  );
}

function shouldShowFiservCurrentProcessorRow(
  row: ApplicationDetailDataRow,
  rows: ApplicationDetailDataRow[]
) {
  return (
    row.fieldKey !== "current_processor" ||
    rows.find(
      (candidate) => candidate.fieldKey === "currently_processing_credit_cards"
    )?.value === "true"
  );
}

function getSameAsBusinessAddressRowValue(rows: ApplicationDetailDataRow[]) {
  return rows.find((row) => row.fieldKey === "legal_address_same_as_business")
    ?.value === "true";
}

function isFiservBusinessAddressRow(row: ApplicationDetailDataRow) {
  return [
    "business_address",
    "business_city",
    "business_state",
    "business_zip"
  ].includes(row.fieldKey ?? "");
}

function isFiservLegalAddressRow(row: ApplicationDetailDataRow) {
  return ["legal_address", "legal_city", "legal_state", "legal_zip"].includes(
    row.fieldKey ?? ""
  );
}

function getRowByFieldKey(
  rows: ApplicationDetailDataRow[],
  fieldKey: string
) {
  return rows.find((row) => row.fieldKey === fieldKey);
}

function syncFiservLegalAddressRows(
  rows: ApplicationDetailDataRow[]
): ApplicationDetailDataRow[] {
  const businessValues = new Map(
    rows
      .filter(isFiservBusinessAddressRow)
      .map((row) => [row.fieldKey, row.value ?? ""])
  );
  const legalToBusinessKey: Record<string, string> = {
    legal_address: "business_address",
    legal_city: "business_city",
    legal_state: "business_state",
    legal_zip: "business_zip"
  };

  return rows.map((row) => {
    const sourceKey = row.fieldKey ? legalToBusinessKey[row.fieldKey] : null;

    if (!sourceKey) {
      return row;
    }

    return {
      ...row,
      value: businessValues.get(sourceKey) ?? ""
    };
  });
}

function isPaymentMixBucket(label: string) {
  return (
    label === CARD_PRESENT_ROW_LABEL ||
    label === ECOMMERCE_ROW_LABEL ||
    label === MOTO_ROW_LABEL ||
    label === FISERV_CARD_PRESENT_ROW_LABEL ||
    label === FISERV_KEYED_ROW_LABEL ||
    label === FISERV_MOTO_ROW_LABEL ||
    label === FISERV_ECOMMERCE_ROW_LABEL
  );
}

function getRowValue(rows: ApplicationDetailDataRow[], label: string) {
  return rows.find((row) => row.label === label)?.value?.trim() ?? "";
}

function getRowKey(row: ApplicationDetailDataRow) {
  return row.fieldKey ?? row.label;
}

function getChangedDraftRowCount(
  currentRows: ApplicationDetailDataRow[],
  nextRows: ApplicationDetailDataRow[]
) {
  return nextRows.filter((row) => {
    const currentRow = currentRows.find(
      (candidate) => getRowKey(candidate) === getRowKey(row)
    );

    return currentRow && (currentRow.value ?? "") !== (row.value ?? "");
  }).length;
}

function getChangedFiservPricingFieldCount(
  pricing: FiservPricingMode,
  pricingContract: Parameters<typeof getFiservAdvancedPricingFields>[0],
  values: Record<string, string>,
  savedValues: Record<string, string>,
  pricingRevision?: FiservPricingRevision,
) {
  return [
    ...getFiservCorePricingFields(pricing, pricingRevision),
    ...getFiservAdvancedPricingFields(pricingContract),
  ].filter((field) => values[field.key] !== savedValues[field.key]).length;
}

function formatPercentPart(value: string) {
  const trimmedValue = value.trim();

  if (!trimmedValue) {
    return "0%";
  }

  return trimmedValue.includes("%") ? trimmedValue : `${trimmedValue}%`;
}

function formatPaymentMixRows(rows: ApplicationDetailDataRow[]) {
  if (rows.some((row) => row.label === FISERV_CARD_PRESENT_ROW_LABEL)) {
    const cardPresent = formatPercentPart(
      getRowValue(rows, FISERV_CARD_PRESENT_ROW_LABEL)
    );
    const keyed = formatPercentPart(getRowValue(rows, FISERV_KEYED_ROW_LABEL));
    const moto = formatPercentPart(getRowValue(rows, FISERV_MOTO_ROW_LABEL));
    const ecommerce = formatPercentPart(
      getRowValue(rows, FISERV_ECOMMERCE_ROW_LABEL)
    );

    return `${cardPresent} in-person / ${keyed} keyed / ${moto} MOTO / ${ecommerce} e-commerce`;
  }

  const cardPresent = formatPercentPart(getRowValue(rows, CARD_PRESENT_ROW_LABEL));
  const ecommerce = formatPercentPart(getRowValue(rows, ECOMMERCE_ROW_LABEL));
  const moto = formatPercentPart(getRowValue(rows, MOTO_ROW_LABEL));

  return `${cardPresent} in-person / ${ecommerce} e-commerce / ${moto} MOTO/keyed`;
}

function syncPaymentMixSummary(rows: ApplicationDetailDataRow[]) {
  return rows.map((row) =>
    row.label === PAYMENT_MIX_ROW_LABEL ||
    row.label === "Sale Transaction Method (total must equal 100%)"
      ? { ...row, value: formatPaymentMixRows(rows) }
      : row
  );
}

function isCopyableCompletionLink(value: string) {
  return value.startsWith("http://") || value.startsWith("https://");
}

function updateRowValue(
  rows: ApplicationDetailDataRow[],
  targetRow: ApplicationDetailDataRow,
  value: string
) {
  const nextRows = rows.map((row) =>
    getRowKey(row) === getRowKey(targetRow)
      ? {
          ...row,
          value,
          displayValue:
            row.fieldKey === "business_industry"
              ? formatFiservMccDisplay(value)
              : row.optionLabels
                ? row.optionLabels[value] ?? ""
                : row.inputKind === "checkbox"
                  ? value === "true"
                    ? "Yes"
                    : "No"
                  : row.displayValue
        }
      : row
  );
  const shouldSyncFiservLegalAddress =
    targetRow.fieldKey === "legal_address_same_as_business"
      ? value === "true"
      : getSameAsBusinessAddressRowValue(nextRows) &&
        isFiservBusinessAddressRow(targetRow);

  if (shouldSyncFiservLegalAddress) {
    return syncFiservLegalAddressRows(nextRows);
  }

  return isPaymentMixBucket(targetRow.label)
    ? syncPaymentMixSummary(nextRows)
    : nextRows;
}

function getDigitsOnly(value: string) {
  return value.replace(/\D/g, "");
}

function getLast4(value: string) {
  return getDigitsOnly(value).slice(-4);
}

function formatMaskedLocalValue(value: string, prefix: string) {
  const last4 = getLast4(value);

  return last4 ? `${prefix}${last4}` : "";
}

function getOwnerIdentitySummaryValue(
  summary: NonNullable<
    UpdateApplicationOwnerIdentityFieldResult["ownerIdentitySummary"]
  >
) {
  if (summary.fieldKey === "date_of_birth") {
    return "Date of birth saved";
  }

  return `SSN ending in ${summary.ssnLast4}`;
}

function getOwnerIdentityFieldClientError({
  fieldKey,
  value
}: {
  fieldKey: OwnerIdentityFieldKey;
  value: string;
}) {
  if (fieldKey === "date_of_birth") {
    const trimmedValue = value.trim();

    if (!trimmedValue) {
      return "Enter a valid date of birth.";
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedValue)) {
      return "Enter a valid date of birth.";
    }

    const [yearText, monthText, dayText] = trimmedValue.split("-");
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const date = new Date(Date.UTC(year, month - 1, day));
    const validDate =
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day;

    if (!validDate || date.getTime() > Date.now()) {
      return "Enter a valid date of birth.";
    }

    return null;
  }

  const digits = getDigitsOnly(value);

  return /^\d{9}$/.test(digits) ? null : "Enter a valid SSN.";
}

function updateOwnerIdentityRowWithSummary(
  rows: ApplicationDetailDataRow[],
  summary: NonNullable<
    UpdateApplicationOwnerIdentityFieldResult["ownerIdentitySummary"]
  >
) {
  const rowFieldKey = OWNER_IDENTITY_FIELD_ROW_KEYS[summary.fieldKey];
  const summaryValue = getOwnerIdentitySummaryValue(summary);

  return rows.map((row) =>
    row.fieldKey === rowFieldKey
      ? {
          ...row,
          value: summaryValue,
          displayValue: undefined
        }
      : row
  );
}

function getLocalBankRows(draft: BankDraft): ApplicationDetailDataRow[] {
  return [
    { label: "Account holder", value: draft.accountHolder },
    { label: "Bank name", value: draft.bankName },
    { label: "Account type", value: draft.accountType },
    {
      label: "Routing number",
      value: formatMaskedLocalValue(draft.routingNumber, "•••••"),
      empty: "Masked after save",
      mono: true
    },
    {
      label: "Account number",
      value: formatMaskedLocalValue(draft.accountNumber, "••••"),
      empty: "Masked after save",
      mono: true
    },
    {
      label: "Voided check",
      value: draft.voidedCheck || "Replacement staged locally"
    },
    {
      label: "Status",
      value: "Replacement staged locally"
    }
  ];
}

function getSavedSectionDisplayRows(
  section: ApplicationDetailSectionDataId,
  rows: ApplicationDetailDataRow[]
) {
  if (section === "owners") {
    return rows.map((row) => {
      if (isOwnerIdentityRow(row)) {
        return row;
      }

      if (row.label === "SSN") {
        return {
          ...row,
          displayValue: formatMaskedLocalValue(row.value ?? "", "•••-••-"),
          empty: row.empty ?? "Masked after save"
        };
      }

      return row;
    });
  }

  if (section === "business") {
    return rows.map((row) => {
      if (row.fieldKey === "business_industry") {
        return {
          ...row,
          displayValue: formatFiservMccDisplay(row.value ?? "")
        };
      }

      return row.inputKind === "checkbox"
        ? {
            ...row,
            displayValue: row.value === "true" ? "Yes" : "No"
          }
        : row;
    });
  }

  if (section !== "bank") {
    return rows;
  }

  return rows.map((row) => {
    if (
      section === "bank" &&
      (row.label === "Routing number" || row.label === "Routing Number")
    ) {
      return {
        ...row,
        displayValue: formatMaskedLocalValue(row.value ?? "", "•••••"),
        empty: row.empty ?? "Masked after save"
      };
    }

    if (
      section === "bank" &&
      (row.label === "Account number" || row.label === "Account Number")
    ) {
      return {
        ...row,
        displayValue: formatMaskedLocalValue(row.value ?? "", "••••"),
        empty: row.empty ?? "Masked after save"
      };
    }

    return row;
  });
}

function statusTone(status: string): Tone {
  switch (status) {
    case "Link ready":
    case "Link available":
    case "Opened":
      return "blue";
    case "In progress":
      return "amber";
    case "Needs changes":
      return "red";
    case "Submitted":
      return "green";
    default:
      return "neutral";
  }
}

function StatusDot({ tone }: { tone: Tone }) {
  return <span className={cn("size-2 shrink-0 rounded-full", DOT_TONE[tone])} />;
}

function Pill({
  tone = "neutral",
  children
}: {
  tone?: Tone;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
        PILL[tone]
      )}
    >
      {children}
    </span>
  );
}

function Card({
  className,
  children
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-[12px] border border-[#E5EAF0] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]",
        className
      )}
    >
      {children}
    </div>
  );
}

function CardHead({
  icon: Icon,
  title,
  right
}: {
  icon?: typeof Building2;
  title: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2F6] px-5 py-3.5">
      <div className="flex min-w-0 items-center gap-2">
        {Icon ? (
          <Icon
            className="size-4 shrink-0 text-[#94A3B8]"
            strokeWidth={1.8}
          />
        ) : null}
        <h2 className="truncate text-[13.5px] font-semibold tracking-[-0.01em] text-[#172033]">
          {title}
        </h2>
      </div>
      {right ? <div className="min-w-0 max-w-full shrink-0">{right}</div> : null}
    </div>
  );
}

function InlineFeedback({ feedback }: { feedback: NonNullable<LocalFeedback> }) {
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-[8px] px-3 py-2.5 text-[11.5px] leading-relaxed",
        PILL[feedback.tone]
      )}
    >
      <StatusDot tone={feedback.tone} />
      <span>{feedback.message}</span>
    </div>
  );
}

function FieldRow({
  label,
  children,
  muted
}: {
  label: string;
  children: React.ReactNode;
  muted?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5 py-2 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <span className="shrink-0 text-[12px] text-[#7A8696]">{label}</span>
      <span
        className={cn(
          "min-w-0 break-words text-left text-[12.5px] [overflow-wrap:anywhere] sm:truncate sm:text-right",
          muted ? "text-[#A6B0BC]" : "font-medium text-[#172033]"
        )}
      >
        {children}
      </span>
    </div>
  );
}

function SupportReferenceRow({
  reference
}: {
  reference: ApplicationDetailSupportReference;
}) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }

    const timeoutId = window.setTimeout(() => setCopied(false), 1600);

    return () => window.clearTimeout(timeoutId);
  }, [copied]);

  async function copyReference() {
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(reference.value);
      setCopied(true);
    } catch {
      setCopied(false);
      setCopyError(true);
    }
  }

  return (
    <div className="flex flex-col gap-1.5 py-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <span className="shrink-0 text-[11.5px] text-[#7A8696]">
        {reference.label}
      </span>
      <span className="inline-flex min-w-0 items-center gap-1.5 text-left sm:justify-end">
        <span className="min-w-0 truncate font-mono text-[11.5px] font-medium text-[#536170]">
          {reference.displayValue}
        </span>
        <button
          type="button"
          onClick={copyReference}
          className={cn(
            "inline-flex size-6 shrink-0 items-center justify-center rounded-[7px] transition-colors",
            copied
              ? "bg-[#EAF6F4] text-[#0F766E]"
              : "text-[#0F766E] hover:bg-[#EAF6F4] hover:text-[#0B5E59]"
          )}
          aria-label={`Copy ${reference.label}`}
        >
          {copied ? (
            <Check className="size-3.5" strokeWidth={2.3} />
          ) : (
            <Copy className="size-3.5" strokeWidth={2} />
          )}
        </button>
      </span>
      {copyError && <span role="alert">Could not copy. Try again.</span>}
    </div>
  );
}

function CopyableAttributionRow({
  label,
  item
}: {
  label: string;
  item: ApplicationDetailCopyValue;
}) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }

    const timeoutId = window.setTimeout(() => setCopied(false), 1600);

    return () => window.clearTimeout(timeoutId);
  }, [copied]);

  async function copyValue() {
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(item.value);
      setCopied(true);
    } catch {
      setCopied(false);
      setCopyError(true);
    }
  }

  return (
    <div className="flex flex-col gap-1.5 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <span className="shrink-0 text-[12px] text-[#7A8696]">{label}</span>
      <span className="inline-flex min-w-0 items-center gap-1.5 text-left sm:justify-end">
        <span className="min-w-0 truncate font-mono text-[11.5px] font-medium text-[#536170]">
          {item.displayValue}
        </span>
        <button
          type="button"
          onClick={copyValue}
          className={cn(
            "inline-flex size-6 shrink-0 items-center justify-center rounded-[7px] transition-colors",
            copied
              ? "bg-[#EAF6F4] text-[#0F766E]"
              : "text-[#0F766E] hover:bg-[#EAF6F4] hover:text-[#0B5E59]"
          )}
          aria-label={`Copy ${label}`}
        >
          {copied ? (
            <Check className="size-3.5" strokeWidth={2.3} />
          ) : (
            <Copy className="size-3.5" strokeWidth={2} />
          )}
        </button>
      </span>
      {copyError && <span role="alert">Could not copy. Try again.</span>}
    </div>
  );
}

function DataRow({
  label,
  value,
  empty,
  mono,
  helpText
}: {
  label: string;
  value?: string;
  empty?: string;
  mono?: boolean;
  helpText?: string;
}) {
  const isEmpty = !value;

  return (
    <div className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <span className="shrink-0 text-[12.5px] text-[#7A8696]">{label}</span>
      <span className="min-w-0 text-left sm:text-right">
        {isEmpty ? (
          <span className="block break-words text-[12.5px] italic text-[#B6BECB] [overflow-wrap:anywhere]">
            {empty ?? "Not provided"}
          </span>
        ) : (
          <span
            className={cn(
              "block break-words text-[13px] font-medium text-[#172033] [overflow-wrap:anywhere]",
              mono && "font-mono tabular-nums"
            )}
          >
            {value}
          </span>
        )}
        {helpText ? (
          <span className="mt-1 block break-words text-[11.5px] leading-relaxed text-[#7A8696] [overflow-wrap:anywhere]">
            {helpText}
          </span>
        ) : null}
      </span>
    </div>
  );
}

function getStandardDateTextInputValue(value: string) {
  const trimmedValue = value.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmedValue);

  if (isoMatch) {
    const [, year, month, day] = isoMatch;

    return `${month}/${day}/${year}`;
  }

  return formatStandardDateInput(trimmedValue);
}

function EditableField({
  name,
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  optional,
  mono,
  options,
  optionLabels,
  inputKind,
  readOnly,
  helpText,
  error,
  inputMode,
  autoComplete,
  maxLength,
  inputFormat
}: {
  name?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "date" | "text" | "email" | "password";
  optional?: boolean;
  mono?: boolean;
  options?: string[];
  optionLabels?: Record<string, string>;
  inputKind?: "checkbox";
  readOnly?: boolean;
  helpText?: string;
  error?: string;
  inputMode?: "numeric" | "text";
  autoComplete?: string;
  maxLength?: number;
  inputFormat?: "standardDate";
}) {
  const inputValue =
    inputFormat === "standardDate" ? getStandardDateTextInputValue(value) : value;
  const formatNextValue =
    inputFormat === "standardDate" ? formatStandardDateInput : (next: string) => next;

  if (inputKind === "checkbox") {
    return (
      <label className="flex scroll-mb-28 cursor-pointer items-start gap-2 rounded-lg px-1 py-2 text-left lg:scroll-mb-0">
        <span className="relative mt-0.5 flex size-4 shrink-0">
          <input
            name={name}
            type="checkbox"
            checked={value === "true"}
            onChange={(event) =>
              onChange(event.target.checked ? "true" : "false")
            }
            onFocus={(event) =>
              scrollFocusedFieldAboveMobileFooter(event.currentTarget)
            }
            className="peer size-4 cursor-pointer appearance-none rounded-[4px] border border-[#D0D5DD] bg-white transition-colors checked:border-[#0F766E] checked:bg-[#0F766E] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/20 focus-visible:ring-offset-1"
          />
          <Check
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 text-white opacity-0 transition-opacity peer-checked:opacity-100"
            strokeWidth={3}
          />
        </span>
        <span>
          <span className="block text-[12.5px] font-medium leading-tight text-[#172033]">
            {label}
          </span>
          {helpText ? (
            <span className="mt-1 block text-[12px] leading-5 text-[#7A8696]">
              {helpText}
            </span>
          ) : null}
        </span>
      </label>
    );
  }

  return (
    <label className="flex scroll-mb-28 flex-col gap-1.5 lg:scroll-mb-0">
      <span className="text-[12px] font-medium text-[#536170]">
        {label}
        {optional ? (
          <span className="ml-1 font-normal text-[#94A3B8]">(optional)</span>
        ) : null}
      </span>
      {options ? (
        <select
          name={name}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onFocus={(event) =>
            scrollFocusedFieldAboveMobileFooter(event.currentTarget)
          }
          disabled={readOnly}
          className={cn(
            "h-[36px] w-full scroll-mb-28 rounded-[8px] border border-[#E5EAF0] px-3 text-[13px] text-[#172033] transition-colors focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 lg:scroll-mb-0",
            readOnly ? "bg-[#F8FAFC] text-[#536170]" : "bg-white"
          )}
        >
          <option value="">{placeholder ?? "Select..."}</option>
          {options.map((option) => (
            <option key={option} value={option}>
              {optionLabels?.[option] ?? option}
            </option>
          ))}
        </select>
      ) : (
        <input
          name={name}
          type={type}
          value={inputValue}
          inputMode={inputMode}
          autoComplete={autoComplete}
          maxLength={maxLength}
          onChange={(event) => onChange(formatNextValue(event.target.value))}
          onInput={(event) => onChange(formatNextValue(event.currentTarget.value))}
          onKeyUp={(event) => onChange(formatNextValue(event.currentTarget.value))}
          onFocus={(event) =>
            scrollFocusedFieldAboveMobileFooter(event.currentTarget)
          }
          placeholder={placeholder}
          readOnly={readOnly}
          className={cn(
            "h-[36px] w-full scroll-mb-28 rounded-[8px] border border-[#E5EAF0] px-3 text-[13px] text-[#172033] placeholder:text-[#94A3B8] transition-colors focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 lg:scroll-mb-0",
            readOnly ? "bg-[#F8FAFC] text-[#536170]" : "bg-white",
            mono && "font-mono tabular-nums"
          )}
        />
      )}
      {helpText ? (
        <span className="text-[11.5px] leading-relaxed text-[#7A8696]">
          {helpText}
        </span>
      ) : null}
      {error ? (
        <span className="text-[11.5px] leading-relaxed text-[#B42318]">
          {error}
        </span>
      ) : null}
    </label>
  );
}

function FiservBusinessEditableFields({
  draftRows,
  isSameAs,
  fieldErrors,
  onDraftRowsChange
}: {
  draftRows: ApplicationDetailDataRow[];
  isSameAs: boolean;
  fieldErrors: Record<string, string>;
  onDraftRowsChange: (rows: ApplicationDetailDataRow[]) => void;
}) {
  const renderField = (
    row: ApplicationDetailDataRow | undefined,
    options?: { readOnly?: boolean; helpText?: string }
  ) => {
    if (!row) {
      return null;
    }

    if (row.fieldKey === "business_industry") {
      return (
        <div key={getRowKey(row)} className="sm:col-span-2">
          <MccIndustryCombobox
            name={row.fieldKey}
            label={row.label}
            value={row.value ?? ""}
            onChange={(value) =>
              onDraftRowsChange(updateRowValue(draftRows, row, value))
            }
            placeholder="Search industry or MCC"
            variant="compact"
            disabled={row.readOnly || options?.readOnly}
            helpText={options?.helpText ?? row.helpText}
            error={fieldErrors[getRowKey(row)]}
          />
        </div>
      );
    }

    return (
      <EditableField
        key={getRowKey(row)}
        name={row.fieldKey}
        label={row.label}
        value={
          row.fieldKey === "billing_address_source" && isSameAs
            ? "business"
            : row.value ?? ""
        }
        onChange={(value) =>
          onDraftRowsChange(updateRowValue(draftRows, row, value))
        }
        placeholder={row.placeholder ?? row.empty ?? row.label}
        type={row.type}
        mono={row.mono}
        options={row.options}
        optionLabels={row.optionLabels}
        inputKind={row.inputKind}
        readOnly={row.readOnly || options?.readOnly}
        helpText={options?.helpText ?? row.helpText}
        error={fieldErrors[getRowKey(row)]}
        inputMode={row.inputMode}
        autoComplete={row.autoComplete}
        maxLength={row.maxLength}
        inputFormat={row.inputFormat}
      />
    );
  };
  const businessFields = FISERV_INTERNAL_BUSINESS_FIELDS.business;
  const businessAddressFields = FISERV_INTERNAL_BUSINESS_FIELDS.businessAddress;
  const legalAddressFields = FISERV_INTERNAL_BUSINESS_FIELDS.legalAddress;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {businessFields.map((fieldKey) =>
          renderField(getRowByFieldKey(draftRows, fieldKey))
        )}
      </div>

      <div className="border-t border-[#EEF2F6] pt-4">
        <h3 className="mb-3 text-[12px] font-semibold uppercase tracking-[0.08em] text-[#7A8696]">
          Business Address
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {businessAddressFields.map((fieldKey) =>
            renderField(getRowByFieldKey(draftRows, fieldKey))
          )}
        </div>
      </div>

      <div className="border-t border-[#EEF2F6] pt-4">
        <div className="mb-3">
          {renderField(
            getRowByFieldKey(
              draftRows,
              FISERV_INTERNAL_BUSINESS_FIELDS.addressControls[0]
            )
          )}
        </div>
        <h3 className="mb-3 text-[12px] font-semibold uppercase tracking-[0.08em] text-[#7A8696]">
          Legal Address
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {legalAddressFields.map((fieldKey) =>
            renderField(getRowByFieldKey(draftRows, fieldKey), {
              readOnly: isSameAs,
              helpText: isSameAs ? "Using the business address." : undefined
            })
          )}
        </div>
      </div>
      {renderField(
        getRowByFieldKey(draftRows, FISERV_INTERNAL_BUSINESS_FIELDS.addressControls[1]),
        {
          readOnly: isSameAs,
          helpText: isSameAs ? "Using the business address." : undefined,
        }
      )}
    </div>
  );
}

function scrollFocusedFieldAboveMobileFooter(element: HTMLElement) {
  if (typeof window === "undefined") {
    return;
  }

  if (!window.matchMedia("(max-width: 1023px)").matches) {
    return;
  }

  window.setTimeout(() => {
    element.scrollIntoView({
      behavior: "smooth",
      block: "center",
      inline: "nearest"
    });
  }, 0);
}

function GhostButton({
  icon: Icon,
  children,
  full,
  disabled,
  onClick
}: {
  icon?: typeof Copy;
  children: React.ReactNode;
  full?: boolean;
  disabled?: boolean;
  onClick?: () => void | Promise<void>;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex max-w-full items-center justify-center gap-1.5 whitespace-normal rounded-[8px] border border-[#E5EAF0] bg-white px-3 py-2 text-center text-[12.5px] font-medium text-[#3B4A5C] transition-colors hover:border-[#C5CCD6] hover:bg-[#FAFBFC]",
        full && "w-full",
        disabled &&
          "cursor-not-allowed opacity-60 hover:border-[#E5EAF0] hover:bg-white"
      )}
    >
      {Icon ? <Icon className="size-3.5 shrink-0" strokeWidth={2} /> : null}
      {children}
    </button>
  );
}

function PrimaryButton({
  icon: Icon,
  iconClassName,
  children,
  full,
  disabled,
  onClick,
  type = "button"
}: {
  icon?: typeof Copy;
  iconClassName?: string;
  children: React.ReactNode;
  full?: boolean;
  disabled?: boolean;
  onClick?: () => void | Promise<void>;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex max-w-full items-center justify-center gap-1.5 whitespace-normal rounded-[8px] bg-[#0F766E] px-3.5 py-2 text-center text-[12.5px] font-medium text-white transition-colors hover:bg-[#0B5E59]",
        full && "w-full py-2.5",
        disabled && "cursor-not-allowed opacity-60 hover:bg-[#0F766E]"
      )}
    >
      {Icon ? (
        <Icon className={cn("size-3.5 shrink-0", iconClassName)} strokeWidth={2} />
      ) : null}
      {children}
    </button>
  );
}

function Timeline({ items }: { items: ApplicationDetailActivity[] }) {
  return (
    <ol className="relative">
      {items.map((item, index) => (
        <li key={item.id} className="relative flex gap-3 pb-3.5 last:pb-0">
          {index < items.length - 1 ? (
            <span
              className="absolute left-[6.5px] top-3.5 h-full w-px bg-[#E5EAF0]"
              aria-hidden
            />
          ) : null}
          <span className="relative mt-0.5 shrink-0">
            {item.done ? (
              <CheckCircle2
                className="size-3.5 text-[#0F766E]"
                strokeWidth={2.2}
              />
            ) : (
              <Circle className="size-3.5 text-[#CBD3DD]" strokeWidth={2} />
            )}
          </span>
          <div className="min-w-0">
            <p
              className={cn(
                "text-[12.5px] leading-tight",
                item.done ? "font-medium text-[#172033]" : "text-[#94A3B8]"
              )}
            >
              {item.opportunityHref ? <Link href={item.opportunityHref} className="hover:underline focus-visible:outline-[#0F766E]">{item.label}</Link> : item.label}
            </p>
            <p className="mt-0.5 text-[11px] text-[#94A3B8]">{item.time}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function AppHeader({
  application
}: {
  application: ApplicationDetailWorkspaceData;
}) {
  const router = useRouter();
  const [headerStatus, setHeaderStatus] = useState<ApplicationStatus>(
    application.status
  );
  const [headerStatusChangedAt, setHeaderStatusChangedAt] = useState<
    Date | string | null
  >(application.statusChangedAt);
  const [headerMerchantPath, setHeaderMerchantPath] = useState(
    application.merchantPath
  );
  const [modalOpen, setModalOpen] = useState(false);
  const [revealModalOpen, setRevealModalOpen] = useState(false);
  const [canOfferSensitiveDataReveal, setCanOfferSensitiveDataReveal] =
    useState(application.canOfferSensitiveDataReveal);
  const [promotionError, setPromotionError] = useState<string | null>(null);
  const [promotionFieldErrors, setPromotionFieldErrors] =
    useState<ApplicationPromotionFieldErrors>({});
  const [isPromoting, startPromotionTransition] = useTransition();
  const archivedDisabledReason = application.archivedAt
    ? "Archived Applications are preserved for historical inspection. Active work controls are unavailable."
    : null;
  const promotionEligibility = getApplicationPromotionEligibility({
    isAdmin: application.canPromoteApplications,
    status: headerStatus,
    merchantId: headerMerchantPath,
    hasLegalName: application.promotionHasLegalName
  });
  const promoteStartDisabledReason =
    promotionEligibility.state === "disabled"
      ? promotionEligibility.disabledReason
      : null;
  const promoteConfirmDisabledReason = promoteStartDisabledReason ?? archivedDisabledReason;

  useEffect(() => {
    setHeaderStatus(application.status);
    setHeaderStatusChangedAt(application.statusChangedAt);
    setHeaderMerchantPath(application.merchantPath);
    setCanOfferSensitiveDataReveal(application.canOfferSensitiveDataReveal);
    setPromotionError(null);
    setPromotionFieldErrors({});
  }, [
    application.id,
    application.canOfferSensitiveDataReveal,
    application.merchantPath,
    application.status,
    application.statusChangedAt
  ]);

  const closeModal = () => {
    if (isPromoting) {
      return;
    }

    setPromotionError(null);
    setPromotionFieldErrors({});
    setModalOpen(false);
  };
  const confirmPromotion = (economicsInput: ApplicationPromotionEconomicsInput) => {
    if (promoteConfirmDisabledReason) {
      return;
    }

    startPromotionTransition(async () => {
      const result = await promoteApplicationToMerchantAction({
        applicationId: application.id,
        ...economicsInput
      });

      if (result.errorCode) {
        setPromotionError(result.error);
        setPromotionFieldErrors(result.fieldErrors);
        return;
      }

      setPromotionError(null);
      setPromotionFieldErrors({});
      setModalOpen(false);
      if (result.merchantPath) {
        router.push(result.merchantPath);
      }
    });
  };
  const PackageIcon = application.isFiserv ? FullStandardApplicationIcon : FileText;

  return (
    <>
      <div className="border-b border-[#EEF2F6] bg-white">
        <div className="mx-auto max-w-[1100px] px-4 pb-5 pt-5 md:px-6">
          <PageBackLink href="/applications" label="Applications" />
          <div className="mt-3">
            {/* Keep document entry: Level 2's native unload guard protects history navigation. */}
            <a
              href={`/applications/${application.id}/details`}
              className="inline-flex text-[13px] font-semibold text-[#0F766E] hover:underline"
            >
              Review details →
            </a>
          </div>

          <div className="mt-3 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="flex min-w-0 items-start gap-3.5">
              <span className="mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-[#EAF6F4]">
                <PackageIcon className="size-5 text-[#0F766E]" strokeWidth={1.8} />
              </span>
              <div className="min-w-0">
                <h1
                  style={serif}
                  className="text-pretty break-words text-[24px] font-medium leading-[1.15] tracking-[-0.01em] text-[#172033] [overflow-wrap:anywhere]"
                >
                  {application.displayName}
                </h1>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#7A8696]">
                  <span className="inline-flex min-w-0 items-center gap-1">
                    <PackageIcon
                      className="size-3.5 text-[#94A3B8]"
                      strokeWidth={1.8}
                    />
                    <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                      {application.packageName}
                    </span>
                  </span>
                  <Dot className="size-3 text-[#CBD3DD]" />
                  <span className="break-words [overflow-wrap:anywhere]">
                    {application.sourceLabel}
                  </span>
                  <Dot className="size-3 text-[#CBD3DD]" />
                  <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                    Owner · {application.ownerName}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex min-w-0 flex-wrap items-center gap-2 md:justify-end">
              {canOfferSensitiveDataReveal ? (
                <button
                  type="button"
                  onClick={() => setRevealModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#CDE5E1] bg-white px-3 py-2 text-[12.5px] font-medium text-[#0F766E] transition-colors hover:bg-[#EAF6F4]"
                >
                  <ShieldCheck className="size-3.5" strokeWidth={2} />
                  Reveal sensitive data
                </button>
              ) : null}
              {headerMerchantPath ? (
                <Link
                  href={headerMerchantPath}
                  className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#CDE5E1] bg-[#EAF6F4] px-3 py-1.5 text-[12.5px] font-medium text-[#0F766E] transition-colors hover:bg-[#DCEFEB]"
                >
                  <Store className="size-3.5" strokeWidth={2} />
                  Open merchant
                  <ArrowUpRight className="size-3.5" strokeWidth={2} />
                </Link>
              ) : promotionEligibility.state === "available" ? (
                <button
                  type="button"
                  disabled={Boolean(promoteStartDisabledReason)}
                  title={promoteStartDisabledReason ?? undefined}
                  onClick={() => {
                    setPromotionError(null);
                    setPromotionFieldErrors({});
                    setModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#E5EAF0] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#3B4A5C] transition-colors hover:border-[#C5CCD6] hover:bg-[#FAFBFC] disabled:pointer-events-none disabled:opacity-50"
                >
                  <Store className="size-3.5 text-[#0F766E]" strokeWidth={2} />
                  Promote to merchant
                </button>
              ) : null}
              <ApplicationStatusControl
                applicationId={application.id}
                value={headerStatus}
                statusChangedAt={headerStatusChangedAt}
                align="right"
                disabled={Boolean(application.archivedAt)}
                disabledReason={archivedDisabledReason ?? undefined}
                onChanged={(nextStatus, nextStatusChangedAt) => {
                  setHeaderStatus(nextStatus);
                  setHeaderStatusChangedAt(nextStatusChangedAt);
                  setPromotionError(null);
                }}
              />
            </div>
          </div>
        </div>
      </div>
      <PromoteToMerchantModal
        open={modalOpen}
        details={application.promoteDetails}
        pending={isPromoting}
        error={promotionError}
        fieldErrors={promotionFieldErrors}
        disabledReason={promoteConfirmDisabledReason}
        onInputChange={() => {
          setPromotionError(null);
          setPromotionFieldErrors({});
        }}
        onConfirm={confirmPromotion}
        onClose={closeModal}
      />
      <SensitiveDataRevealModal
        open={revealModalOpen}
        applicationId={application.id}
        onClose={() => setRevealModalOpen(false)}
        onNoRevealableValues={() => setCanOfferSensitiveDataReveal(false)}
      />
    </>
  );
}

function ArchivedApplicationBanner() {
  return (
    <section
      aria-labelledby="archived-application-heading"
      className="border-b border-[#FDE68A] bg-[#FFFBEB]"
    >
      <div className="mx-auto flex max-w-[1100px] items-start gap-3 px-4 py-3.5 md:px-6">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-[#FEF3C7]">
          <Archive className="size-4 text-[#B45309]" strokeWidth={2} />
        </span>
        <div className="min-w-0">
          <h2
            id="archived-application-heading"
            className="text-[13px] font-semibold text-[#92400E]"
          >
            Application archived
          </h2>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-[#7A5A19]">
            Removed from active work. History, documents, notes, and signed evidence are preserved.
          </p>
        </div>
      </div>
    </section>
  );
}

function DesktopTabs({
  active,
  setActive,
  application,
  id
}: {
  active: SectionId;
  setActive: (id: SectionId) => void;
  application: ApplicationDetailWorkspaceData;
  id: string;
}) {
  const sections = getVisibleSections(application);
  const [focused, setFocused] = useState(active);
  useEffect(() => setFocused(active), [active]);

  return (
    <div className="border-b border-[#EEF2F6]">
      <div
        role="tablist"
        aria-label="Application sections"
        className="flex items-center gap-0.5 overflow-x-auto"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocused(active);
        }}
        onKeyDown={(event) => {
          const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
          const index = tabs.indexOf(event.target as HTMLButtonElement);
          let next: number;
          if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
          else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
          else if (event.key === "Home") next = 0;
          else if (event.key === "End") next = tabs.length - 1;
          else return;
          event.preventDefault();
          tabs[next]?.focus();
        }}
      >
        {sections.map((section) => {
          const isActive = section.id === active;

          return (
            <button
              key={section.id}
              type="button"
              role="tab"
              id={`${id}-tab-${section.id}`}
              aria-selected={isActive}
              aria-controls={`${id}-panel`}
              tabIndex={focused === section.id ? 0 : -1}
              onFocus={() => setFocused(section.id)}
              onClick={() => setActive(section.id)}
              className={cn(
                "relative whitespace-nowrap px-3 py-2.5 text-[13px] font-medium transition-colors",
                isActive
                  ? "text-[#0F766E]"
                  : "text-[#7A8696] hover:text-[#3B4A5C]"
              )}
            >
              {section.label}
              {isActive ? (
                <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-[#0F766E]" />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function LinkStatusStepper({
  application,
  status
}: {
  application: ApplicationDetailWorkspaceData;
  status: string;
}) {
  const isSubmitted = application.view === "submitted";
  const hasLink =
    isSubmitted ||
    isCopyableCompletionLink(application.completionLinkLabel.trim());
  const hasSessionActivity =
    Boolean(application.linkOpenedAtLabel) || isSubmitted;
  const isInProgress = status === "In progress" || isSubmitted;
  const steps = [
    { label: "Link available", done: hasLink },
    {
      label: "Opened",
      done: hasSessionActivity,
    },
    { label: "In progress", done: isInProgress },
    { label: "Submitted", done: isSubmitted }
  ];
  const visibleSteps = steps;
  const current = visibleSteps.reduce(
    (lastDoneIndex, step, index) => (step.done ? index : lastDoneIndex),
    0
  );

  return (
    <div className="flex items-center">
      {visibleSteps.map((step, index) => {
        const isCurrent = index === current;

        return (
          <div key={step.label} className="flex flex-1 items-center last:flex-none">
            <div className="flex flex-col items-center gap-1">
              <span
                className={cn(
                  "flex size-4 items-center justify-center rounded-full border",
                  step.done
                    ? "border-[#0F766E] bg-[#0F766E]"
                    : "border-[#D5DCE5] bg-white",
                  isCurrent && "ring-2 ring-[#0F766E]/25"
                )}
              >
                {step.done ? (
                  <Check className="size-2.5 text-white" strokeWidth={3} />
                ) : null}
              </span>
              <span
                className={cn(
                  "whitespace-nowrap text-[10px]",
                  step.done ? "font-medium text-[#3B4A5C]" : "text-[#A6B0BC]"
                )}
              >
                {step.label}
              </span>
            </div>
            {index < visibleSteps.length - 1 ? (
              <span
                className={cn(
                  "mx-1 mb-4 h-px flex-1",
                  step.done && visibleSteps[index + 1]?.done
                    ? "bg-[#0F766E]"
                    : "bg-[#E2E8F0]"
                )}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function CompletionCard({
  application,
  status,
  preparingLink = false,
  onCompletionLinkConfirmed,
}: {
  application: ApplicationDetailWorkspaceData;
  status: string;
  preparingLink?: boolean;
  onCompletionLinkConfirmed?: (url: string) => void;
}) {
  const router = useRouter();
  const linkTone = statusTone(status);
  const [generatedContinuationLink, setGeneratedContinuationLink] = useState("");
  const completionLink =
    generatedContinuationLink || application.completionLinkLabel.trim();
  const copyable = isCopyableCompletionLink(completionLink);
  const [copyStatus, setCopyStatus] = useState<LocalFeedback>(null);
  const [copyPending, setCopyPending] = useState(false);
  const isArchived = Boolean(application.archivedAt);
  const completionLinkUnavailable = application.completionLinkUnavailable;
  const usesFullStandardEnsure = application.hasApplicationDetailCompletionLink;

  async function retryCompletionLink() {
    if (isArchived || !application.canEnsureFullStandardCompletionLink) {
      return;
    }

    setCopyPending(true);
    setCopyStatus(null);

    try {
      const result = await ensureFullStandardCompletionLinkAction({
        applicationId: application.id,
      });
      if (result.url) {
        onCompletionLinkConfirmed?.(result.url);
      }
    } catch {
      // The durable server projection below remains authoritative. A retry can
      // safely discover a link whose response was lost.
    } finally {
      router.refresh();
      setCopyPending(false);
    }
  }

  async function copyCompletionLink() {
    if (isArchived || completionLinkUnavailable) {
      setCopyStatus({
        message: "Archived Applications are preserved for history. Completion links are unavailable.",
        tone: "amber"
      });
      return;
    }

    if (!copyable && !usesFullStandardEnsure) {
      setCopyStatus({
        message: "Completion link is not available yet.",
        tone: "amber"
      });
      return;
    }

    try {
      setCopyPending(true);
      const linkToCopy = usesFullStandardEnsure
        ? (await ensureFullStandardCompletionLinkAction({ applicationId: application.id })).url
        : completionLink;

      if (!linkToCopy) {
        setCopyStatus({
          message: "Merchant completion link is not available for this application.",
          tone: "amber"
        });
        return;
      }

      setGeneratedContinuationLink(linkToCopy);
      try {
        await navigator.clipboard.writeText(linkToCopy);
      } catch {
        setCopyStatus({
          message:
            "Link created, but your browser blocked copying. Try Copy link again or copy the URL above.",
          tone: "amber"
        });
        return;
      }
      captureWorkflowEvent("workflow_completion_link_copied", {
        workflow_area: "internal_application",
        route: "/applications/[id]",
        application_id: application.id,
        package_key: application.packageName,
        link_type: "packet_completion",
        response_status: "success",
        source_type: application.sourceLabel,
      });
      setCopyStatus({
        message: "Completion link copied.",
        tone: "teal"
      });
    } catch {
      setCopyStatus({
        message: "Clipboard access was blocked. Copy the URL from the field.",
        tone: "amber"
      });
    } finally {
      if (usesFullStandardEnsure) {
        router.refresh();
      }
      setCopyPending(false);
    }
  }

  return (
    <Card>
      <CardHead
        icon={LinkIcon}
        title={application.completionLinkTitle}
        right={
          <Pill tone={linkTone}>
            <StatusDot tone={linkTone} />
            {status}
          </Pill>
        }
      />
      <div className="px-5 py-4">
        <div className="pb-1">
          <LinkStatusStepper application={application} status={status} />
        </div>

        {preparingLink ? (
          <div className="mt-3 flex items-center gap-2.5 text-[#536170]">
            <Loader2 className="size-4 shrink-0 animate-spin text-[#0F766E]" strokeWidth={2.2} />
            <p className="text-[12.5px] font-medium">Preparing merchant link…</p>
          </div>
        ) : application.canEnsureFullStandardCompletionLink ? (
          <div className="mt-3">
            <p className="text-[12px] leading-relaxed text-[#536170]">
              Setup is saved. The merchant link hasn&apos;t been prepared yet.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2">
              <PrimaryButton
                icon={copyPending ? Loader2 : LinkIcon}
                iconClassName={copyPending ? "animate-spin" : undefined}
                disabled={isArchived || copyPending}
                onClick={retryCompletionLink}
              >
                {copyPending ? "Preparing merchant link…" : "Try again"}
              </PrimaryButton>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-3 flex items-center gap-3 rounded-[8px] border border-[#E5EAF0] bg-[#FAFBFC] px-3 py-2">
              <span className="min-w-0 flex-1 select-all break-all font-mono text-[12px] text-[#536170]">
                {completionLink}
              </span>
              <div className="ml-auto flex shrink-0 items-center gap-2.5">
                <button
                  type="button"
                  className="text-[#536170] hover:text-[#172033]"
                  aria-label="Preview packet"
                >
                  <Eye className="size-3.5" strokeWidth={2} />
                </button>
                <button
                  type="button"
                  disabled={isArchived || completionLinkUnavailable || copyPending}
                  onClick={copyCompletionLink}
                  className="text-[#0F766E] hover:text-[#0B5E59] disabled:cursor-not-allowed disabled:text-[#B4BECC]"
                  aria-label="Copy link"
                >
                  <Copy className="size-3.5" strokeWidth={2} />
                </button>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2">
              <PrimaryButton icon={Copy} disabled={isArchived || completionLinkUnavailable || copyPending} onClick={copyCompletionLink}>
                {copyPending ? "Copying" : "Copy link"}
              </PrimaryButton>
            </div>
          </>
        )}
        <p className="mt-3 text-[12px] leading-relaxed text-[#7A8696]">
          {application.completionLinkHelp}
        </p>
        {copyStatus ? (
          <div
            className={cn(
              "mt-3 flex items-start gap-2 rounded-[8px] px-3 py-2.5 text-[11.5px] leading-relaxed",
              PILL[copyStatus.tone]
            )}
          >
            <StatusDot tone={copyStatus.tone} />
            <span>{copyStatus.message}</span>
          </div>
        ) : null}

        <div className="mt-4 space-y-0.5 border-t border-[#EEF2F6] pt-3">
          <FieldRow label="Recipient">
            <span className="inline-flex items-center gap-1.5">
              <Mail className="size-3.5 text-[#94A3B8]" strokeWidth={1.8} />
              {application.recipientEmail}
            </span>
          </FieldRow>
          <FieldRow label="Signer">{application.recipientName}</FieldRow>
          {application.linkOpenedAtLabel ? (
            <FieldRow
              label={
                "Opened"
              }
            >
              {application.linkOpenedAtLabel}
            </FieldRow>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

function DocStatusPill({ status }: { status: DocStatus }) {
  if (status === "received") {
    return (
      <Pill tone="green">
        <Check className="size-3" strokeWidth={3} />
        Received
      </Pill>
    );
  }

  if (status === "optional") {
    return (
      <Pill tone="neutral">
        <Clock className="size-3" strokeWidth={2} />
        Optional
      </Pill>
    );
  }

  if (status === "supporting") {
    return (
      <Pill tone="neutral">
        <FileText className="size-3" strokeWidth={2} />
        Supporting
      </Pill>
    );
  }

  return null;
}

function DocRow({ doc }: { doc: ApplicationDetailDocument }) {
  return (
    <div className="flex flex-col gap-2 py-3 sm:py-2.5">
      <div className="flex min-w-0 items-start gap-3">
        <span className="hidden size-8 shrink-0 items-center justify-center rounded-[8px] bg-[#F4F6F9] sm:flex">
          <FileText className="size-4 text-[#7A8696]" strokeWidth={1.8} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start gap-2">
            <p className="min-w-0 flex-1 break-words text-[12.5px] font-medium text-[#172033] [overflow-wrap:anywhere] sm:truncate">
              {doc.name}
            </p>
            <DocStatusPill status={doc.status} />
          </div>
          <p className="break-words text-[11px] text-[#94A3B8] [overflow-wrap:anywhere] sm:truncate">
            {doc.note}
          </p>
        </div>
      </div>
    </div>
  );
}

function SubmittedProgressCard({
  application,
  status
}: {
  application: ApplicationDetailWorkspaceData;
  status: string;
}) {
  return (
    <Card>
      <CardHead icon={LinkIcon} title="Lifecycle Stage" />
      <div className="px-5 py-4">
        <div className="pb-1">
          <LinkStatusStepper application={application} status={status} />
        </div>
        <div className="mt-3 space-y-0.5 border-t border-[#EEF2F6] pt-3">
          <FieldRow label="Lifecycle Stage">Submitted</FieldRow>
          <FieldRow label="Submitted">{application.submittedLabel}</FieldRow>
          {application.linkOpenedAtLabel ? (
            <FieldRow label="Opened">{application.linkOpenedAtLabel}</FieldRow>
          ) : null}
          <FieldRow label="Source">{application.sourceLabel}</FieldRow>
        </div>
      </div>
    </Card>
  );
}

function DocumentsCard({
  documents,
  requestedDocumentCount,
  receivedRequestedDocumentCount,
  onManage
}: {
  documents: ApplicationDetailDocument[];
  requestedDocumentCount: number;
  receivedRequestedDocumentCount: number;
  onManage?: () => void;
}) {
  return (
    <Card>
      <CardHead
        icon={FileText}
        title="Documents"
        right={
          onManage ? (
            <button
              type="button"
              onClick={onManage}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0F766E] hover:text-[#0B5E59]"
            >
              Manage in Documents workspace →
            </button>
          ) : null
        }
      />
      <div className="px-5 py-3">
        <p className="pb-1 text-[11.5px] font-medium text-[#7A8696]">
          {receivedRequestedDocumentCount} of {requestedDocumentCount} received
        </p>
        <div className="divide-y divide-[#F1F4F7]">
          {documents.map((document) => (
            <DocRow
              key={document.name}
              doc={document}
            />
          ))}
        </div>
      </div>
    </Card>
  );
}

function NotesCard({ applicationId, draft, notes, onNoteCreated }: {
  applicationId: string;
  draft: ReturnType<typeof useNoteDraft>;
  notes: ApplicationDetailNote[];
  onNoteCreated: (note: ApplicationDetailNote) => void;
}) {
  const [composing, setComposing] = useState(false);
  const [mentionables, setMentionables] = useState<Mentionable[]>();
  useEffect(() => {
    let active = true;
    getNoteContextAction({ kind: "application", id: applicationId }).then(context => { if (active) setMentionables(context?.people); }).catch(() => { if (active) setMentionables(undefined); });
    return () => { active = false; };
  }, [applicationId, composing]);
  const [expanded, setExpanded] = useState(false);
  const { body, pending } = draft;
  const feedback = draft.feedback ? { tone: "amber" as const, message: draft.feedback.message } : null;
  const trimmedBody = body.trim();
  const visibleNotes = expanded ? notes : notes.slice(0, 5);
  const hasOlderNotes = notes.length > 5;
  async function saveNote() {
    await draft.save(async (input) => {
      const result = await createApplicationNoteAction({ applicationId, ...input });
      return result.note
        ? { ok: true as const, note: result.note, editable: true }
        : { ok: false as const, error: result.errorCode ?? "unconfirmed", message: result.error ?? "Note could not be saved." };
    }, (note) => {
      onNoteCreated(note);
      setComposing(false);
      setExpanded(true);
    });
  }
  function cancelNote() { if (draft.cancel()) setComposing(false); }

  return (
    <Card>
      <CardHead
        icon={PenLine}
        title="Notes"
        right={
          <button
            type="button"
            onClick={() => {
              setComposing(true);
            }}
            className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0F766E] hover:text-[#0B5E59]"
          >
            <Plus className="size-3.5" strokeWidth={2.2} />
            Add note
          </button>
        }
      />
      <div className="px-5 py-3">
        {composing ? (
          <div className="mb-3 rounded-[8px] border border-[#E5EAF0] bg-[#FAFBFC] p-3">
            <label className="sr-only" htmlFor="application-note-body">
              Application note
            </label>
            <MentionInput body={body} mentions={draft.mentions} people={mentionables}
              onChange={draft.change} readOnly={pending || !draft.ready || !!draft.request}
              autoFocus onSave={() => { if (!pending && draft.ready && draft.feedback?.error !== "denied") void saveNote(); }}
              onCancel={cancelNote} />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-[#94A3B8]">
                {trimmedBody.length.toLocaleString()} / 2,000 characters
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={cancelNote}
                  disabled={pending || !draft.ready || !!draft.request}
                  className="inline-flex h-8 items-center rounded-[8px] border border-[#E5EAF0] bg-white px-3 text-[12px] font-medium text-[#536170] hover:bg-[#F8FAFB] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveNote}
                  disabled={!trimmedBody || pending || !draft.ready || draft.feedback?.error === "denied"}
                  className="inline-flex h-8 items-center rounded-[8px] bg-[#0F766E] px-3 text-[12px] font-semibold text-white hover:bg-[#0B5E59] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {pending ? "Adding..." : draft.request ? "Check save" : "Add note"}
                </button>
              </div>
            </div>
          </div>
        ) : null}
        {feedback ? (
          <div className="mb-3">
            <InlineFeedback feedback={feedback} />
          </div>
        ) : null}
        {notes.length > 0 ? (
          <div className="divide-y divide-[#F1F4F7]">
            {visibleNotes.map((note) => (
              <div key={note.id} className="flex gap-3 py-3">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#F1F4F7] text-[10.5px] font-semibold uppercase text-[#536170]">
                  {note.who
                    .split(" ")
                    .filter(Boolean)
                    .map((part) => part[0])
                    .join("")
                    .slice(0, 2) || "IN"}
                </span>
                <div className="min-w-0">
                  <p className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-[#3B4A5C]">
                    <MentionText body={note.body} mentions={note.mentions} />
                  </p>
                  <p className="mt-1 text-[11px] text-[#94A3B8]">
                    {note.who} · {note.when}
                    {note.opportunityId ? " · Opportunity" : ""}
                  </p>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-[8px] border border-dashed border-[#E5EAF0] px-3 py-3 text-[12px] text-[#94A3B8]">
            No internal notes yet.
          </div>
        )}
        {hasOlderNotes ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-[#94A3B8]">
              {expanded
                ? `Showing all ${notes.length} notes`
                : `Showing 5 of ${notes.length} notes`}
            </p>
            <button
              type="button"
              onClick={() => setExpanded((current) => !current)}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0F766E] hover:text-[#0B5E59]"
            >
              {expanded ? "Show fewer notes" : "Show older notes"}
              <ChevronDown
                className={cn("size-3.5 transition-transform", expanded ? "rotate-180" : "")}
                strokeWidth={2}
              />
            </button>
          </div>
        ) : null}
        <p className="mt-1 text-[11px] text-[#94A3B8]">
          Internal notes are visible to users with access to this Application.
        </p>
      </div>
    </Card>
  );
}

function ActivityCard({
  activity
}: {
  activity: ApplicationDetailActivity[];
}) {
  return (
    <Card>
      <CardHead
        icon={Clock}
        title="Activity"
      />
      <div className="px-5 py-5">
        <Timeline items={activity} />
      </div>
    </Card>
  );
}

function EmptyState({
  icon: Icon,
  title,
  body,
  action
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[10px] border border-dashed border-[#DCE3EA] bg-[#FAFBFC] px-6 py-9 text-center">
      <span className="mb-3 flex size-10 items-center justify-center rounded-full bg-[#EEF2F6]">
        <Icon className="size-5 text-[#94A3B8]" strokeWidth={1.8} />
      </span>
      <p className="text-[13px] font-semibold text-[#172033]">{title}</p>
      <p className="mt-1 max-w-xs text-[12px] leading-relaxed text-[#7A8696]">
        {body}
      </p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

type FullStandardSetupForm = {
  legalBusinessName: string;
  primaryOwnerFirstName: string;
  primaryOwnerLastName: string;
  primaryOwnerEmail: string;
};

type FullStandardSetupField = keyof FullStandardSetupForm;
type FullStandardSetupErrors = Partial<Record<FullStandardSetupField, string>>;

type FullStandardLocalFlowState =
  | { state: "preparing" }
  | { state: "link_unavailable" }
  | { state: "link_available"; url: string };

function validateFullStandardSetup(
  form: FullStandardSetupForm,
): FullStandardSetupErrors {
  const errors: FullStandardSetupErrors = {};

  if (!form.legalBusinessName.trim()) {
    errors.legalBusinessName = "Legal business name is required.";
  }
  if (!form.primaryOwnerFirstName.trim()) {
    errors.primaryOwnerFirstName = "First name is required.";
  }
  if (!form.primaryOwnerLastName.trim()) {
    errors.primaryOwnerLastName = "Last name is required.";
  }
  if (!form.primaryOwnerEmail.trim()) {
    errors.primaryOwnerEmail = "Primary owner email is required.";
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.primaryOwnerEmail.trim())) {
    errors.primaryOwnerEmail = "Enter a valid email address.";
  }

  return errors;
}

function FullStandardSetupTextField({
  label,
  value,
  onChange,
  placeholder,
  error,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
  type?: string;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  const fieldClass = cn(
    "w-full rounded-[8px] border bg-white px-3 py-2 text-[13px] outline-none transition-colors focus:ring-2",
    error
      ? "border-[#E4A0A0] focus:border-[#B42318] focus:ring-[#B42318]/15"
      : "border-[#E5EAF0] focus:border-[#0F766E] focus:ring-[#0F766E]/15",
  );

  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[12px] font-medium text-[#536170]">
        {label} <span className="text-[#B42318]">*</span>
      </span>
      {mounted ? (
        <input
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          data-1p-ignore
          data-lpignore="true"
          data-form-type="other"
          className={cn(fieldClass, "text-[#172033] placeholder:text-[#B6BECB]")}
        />
      ) : (
        <div
          className={cn(fieldClass, value ? "text-[#172033]" : "text-[#B6BECB]")}
          aria-hidden
        >
          {value || placeholder || "\u00A0"}
        </div>
      )}
      {error ? (
        <span className="inline-flex items-center gap-1 text-[11.5px] text-[#B42318]">
          <AlertCircle className="size-3" strokeWidth={2} />
          {error}
        </span>
      ) : null}
    </label>
  );
}

export function FullStandardSetupCard({
  applicationId,
  initialForm,
  onSetupConfirmed,
  onLinkPreparationFinished,
}: {
  applicationId: string;
  initialForm: FullStandardSetupForm;
  onSetupConfirmed: () => void;
  onLinkPreparationFinished: (
    outcome: Exclude<FullStandardSetupFlowResult, { state: "setup_not_confirmed" }>,
  ) => void;
}) {
  const router = useRouter();
  const initialFormKey = JSON.stringify(initialForm);
  const [form, setForm] = useState(initialForm);
  const [errors, setErrors] = useState<FullStandardSetupErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    setForm(JSON.parse(initialFormKey) as FullStandardSetupForm);
  }, [initialFormKey]);

  function handleChange(field: FullStandardSetupField, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) =>
      current[field] ? { ...current, [field]: undefined } : current,
    );
    if (saveError) {
      setSaveError(false);
    }
  }

  async function handleSave() {
    const nextErrors = validateFullStandardSetup(form);
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) {
      return;
    }

    setSaving(true);
    setSaveError(false);
    let outcome;
    try {
      outcome = await runFullStandardSetupFlow(
        { applicationId, ...form },
        {
          saveSetup: saveFullStandardPacketSetup,
          onSetupConfirmed: () => {
            setSaving(false);
            onSetupConfirmed();
          },
          prepareLink: () => ensureFullStandardCompletionLinkAction({ applicationId }),
        },
      );
    } catch {
      setSaving(false);
      setSaveError(true);
      router.refresh();
      return;
    }

    if (outcome.state === "setup_not_confirmed") {
      setSaving(false);
      if (Object.keys(outcome.setup.fieldErrors).length > 0) {
        setErrors(outcome.setup.fieldErrors);
        return;
      }
      setSaveError(true);
      return;
    }

    onLinkPreparationFinished(outcome);
    router.refresh();
  }

  return (
    <Card>
      <div className="border-b border-[#EEF2F6] px-5 py-4">
        <div className="flex items-start gap-3">
          <ClipboardList className="mt-0.5 size-5 shrink-0 text-[#0F766E]" strokeWidth={1.9} />
          <div className="min-w-0">
            <h2 style={serif} className="text-[18px] font-medium leading-tight text-[#172033]">
              Complete packet setup
            </h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[#536170]">
              Add the merchant details, then save the setup to copy the completion link below.
            </p>
          </div>
        </div>
      </div>
      <div className="px-5 py-4">
        <div className="grid grid-cols-1 gap-4">
          <FullStandardSetupTextField
            label="Legal Business Name"
            value={form.legalBusinessName}
            onChange={(value) => handleChange("legalBusinessName", value)}
            placeholder="Desert Bloom Café LLC"
            error={errors.legalBusinessName}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FullStandardSetupTextField
              label="Primary owner first name"
              value={form.primaryOwnerFirstName}
              onChange={(value) => handleChange("primaryOwnerFirstName", value)}
              placeholder="Mara"
              error={errors.primaryOwnerFirstName}
            />
            <FullStandardSetupTextField
              label="Primary owner last name"
              value={form.primaryOwnerLastName}
              onChange={(value) => handleChange("primaryOwnerLastName", value)}
              placeholder="Ellis"
              error={errors.primaryOwnerLastName}
            />
          </div>
          <FullStandardSetupTextField
            label="Primary owner email"
            value={form.primaryOwnerEmail}
            onChange={(value) => handleChange("primaryOwnerEmail", value)}
            placeholder="mara@desertbloom.example"
            error={errors.primaryOwnerEmail}
            type="email"
          />
        </div>

        {saveError ? (
          <div className="mt-4 flex items-start gap-2.5 rounded-[8px] bg-[#FDECEC] px-3.5 py-3">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#B42318]" strokeWidth={2} />
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium text-[#B42318]">We couldn&apos;t save the packet setup.</p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-[#9A3535]">
                Nothing you entered was lost. Check your connection and try again.
              </p>
            </div>
          </div>
        ) : null}

        <div className="mt-4 flex border-t border-[#EEF2F6] pt-4 sm:justify-end">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className={cn(
              "inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] px-5 py-2.5 text-[13px] font-medium transition-colors sm:w-auto",
              saving
                ? "cursor-not-allowed border border-[#E5EAF0] bg-[#F1F4F7] text-[#A6B0BC]"
                : "bg-[#0F766E] text-white hover:bg-[#0B5E59]",
            )}
          >
            {saving ? (
              <Loader2 className="size-3.5 animate-spin" strokeWidth={2.2} />
            ) : (
              <ArrowRight className="size-3.5" strokeWidth={2} />
            )}
            {saving ? "Saving…" : saveError ? "Try again" : "Save setup"}
          </button>
        </div>
      </div>
    </Card>
  );
}

function getOperationalDetailsInput(
  details: ApplicationOperationalDetails
): ApplicationOperationalDetailsInput {
  return {
    middeskUrl: details.middeskUrl ?? "",
    hubspotUrl: details.hubspotUrl ?? "",
    processor: details.processor ?? "",
    gateway: details.gateway ?? ""
  };
}

function OperationalDetailsValue({
  label,
  value,
  linkLabel
}: {
  label: string;
  value: string | null;
  linkLabel?: string;
}) {
  const safeUrl = linkLabel ? getSafeApplicationOperationalUrl(value) : null;

  return (
    <div className="min-w-0 rounded-[8px] border border-[#EEF2F6] bg-[#FBFCFD] px-3 py-2.5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#94A3B8]">
        {label}
      </p>
      {safeUrl && linkLabel ? (
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-flex min-w-0 items-center gap-1 break-words text-[12.5px] font-medium text-[#0F766E] [overflow-wrap:anywhere] hover:text-[#0B5E59]"
        >
          {linkLabel}
          <ExternalLink className="size-3 shrink-0" strokeWidth={2} />
        </a>
      ) : (
        <p
          className={cn(
            "mt-1 break-words text-[12.5px] [overflow-wrap:anywhere]",
            value ? "font-medium text-[#172033]" : "text-[#A6B0BC]"
          )}
        >
          {value || "Not added"}
        </p>
      )}
    </div>
  );
}

function OperationalDetailsInput({
  field,
  label,
  value,
  error,
  hint,
  disabled,
  onChange
}: {
  field: ApplicationOperationalDetailsField;
  label: string;
  value: string;
  error?: string;
  hint: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[12px] font-medium text-[#536170]">{label}</span>
      <input
        value={value}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${field}-operational-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          "h-[36px] w-full rounded-[8px] border bg-white px-3 text-[13px] text-[#172033] placeholder:text-[#94A3B8] transition-colors focus:outline-none focus:ring-2",
          error
            ? "border-[#D92D20] focus:border-[#D92D20] focus:ring-[#D92D20]/15"
            : "border-[#E5EAF0] focus:border-[#0F766E] focus:ring-[#0F766E]/20",
          disabled && "cursor-not-allowed bg-[#F5F7FA] opacity-70"
        )}
      />
      {error ? (
        <span
          id={`${field}-operational-error`}
          className="text-[11.5px] text-[#B42318]"
        >
          {error}
        </span>
      ) : (
        <span className="text-[11px] text-[#94A3B8]">{hint}</span>
      )}
    </label>
  );
}

export function OperationalDetailsEditor({
  application
}: {
  application: ApplicationDetailWorkspaceData;
}) {
  const router = useRouter();
  const [savedDetails, setSavedDetails] = useState(application.operationalDetails);
  const [draft, setDraft] = useState(() =>
    getOperationalDetailsInput(application.operationalDetails)
  );
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<ApplicationOperationalDetailsField, string>>
  >({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, startSaving] = useTransition();

  function updateDraft(
    field: ApplicationOperationalDetailsField,
    value: string
  ) {
    setDraft((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => {
      if (!current[field]) {
        return current;
      }

      const next = { ...current };
      delete next[field];
      return next;
    });
    setSaveError(null);
  }

  function cancelEditing() {
    setDraft(getOperationalDetailsInput(savedDetails));
    setFieldErrors({});
    setSaveError(null);
    setEditing(false);
  }

  function saveDetails() {
    setFieldErrors({});
    setSaveError(null);
    startSaving(async () => {
      try {
        const result = await saveApplicationOperationalDetailsAction({
          applicationId: application.id,
          input: draft
        });

        if (!result.ok) {
          if (result.error === "validation") {
            setFieldErrors(result.fieldErrors);
          } else {
            setSaveError(
              "These operational details could not be saved. Refresh and try again."
            );
          }
          return;
        }

        setSavedDetails(result.details);
        setDraft(getOperationalDetailsInput(result.details));
        setEditing(false);
        router.refresh();
      } catch {
        setSaveError(
          "These operational details could not be saved. Refresh and try again."
        );
      }
    });
  }

  return (
    <section
      aria-labelledby="operational-details-heading"
      className="border-b border-[#EEF2F6] pb-5"
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="operational-details-heading"
            className="text-[13px] font-semibold text-[#172033]"
          >
            Operational details
          </h2>
          <p className="mt-0.5 text-[11.5px] text-[#7A8696]">
            Internal Application references for operational follow-up.
          </p>
        </div>
        {!editing && application.canEditOperationalDetails ? (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#0F766E] hover:text-[#0B5E59]"
          >
            <PenLine className="size-3.5" strokeWidth={1.9} />
            Edit
          </button>
        ) : null}
      </div>

      {editing ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            saveDetails();
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <OperationalDetailsInput
              field="middeskUrl"
              label="Middesk URL"
              value={draft.middeskUrl}
              error={fieldErrors.middeskUrl}
              hint={`Absolute HTTP(S) URL, up to ${APPLICATION_OPERATIONAL_URL_MAX_LENGTH} characters.`}
              disabled={saving}
              onChange={(value) => updateDraft("middeskUrl", value)}
            />
            <OperationalDetailsInput
              field="hubspotUrl"
              label="HubSpot URL"
              value={draft.hubspotUrl}
              error={fieldErrors.hubspotUrl}
              hint={`Absolute HTTP(S) URL, up to ${APPLICATION_OPERATIONAL_URL_MAX_LENGTH} characters.`}
              disabled={saving}
              onChange={(value) => updateDraft("hubspotUrl", value)}
            />
            <OperationalDetailsInput
              field="processor"
              label="Processor"
              value={draft.processor}
              error={fieldErrors.processor}
              hint={`Optional text, up to ${APPLICATION_OPERATIONAL_TEXT_MAX_LENGTH} characters.`}
              disabled={saving}
              onChange={(value) => updateDraft("processor", value)}
            />
            <OperationalDetailsInput
              field="gateway"
              label="Gateway"
              value={draft.gateway}
              error={fieldErrors.gateway}
              hint={`Optional text, up to ${APPLICATION_OPERATIONAL_TEXT_MAX_LENGTH} characters.`}
              disabled={saving}
              onChange={(value) => updateDraft("gateway", value)}
            />
          </div>

          {saveError ? (
            <p className="mt-3 text-[11.5px] text-[#B42318]" role="alert">
              {saveError}
            </p>
          ) : null}

          <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-[#EEF2F6] pt-3">
            <GhostButton disabled={saving} onClick={cancelEditing}>
              Cancel
            </GhostButton>
            <PrimaryButton type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </PrimaryButton>
          </div>
        </form>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <OperationalDetailsValue
            label="Middesk"
            value={savedDetails.middeskUrl}
            linkLabel="Open Middesk"
          />
          <OperationalDetailsValue
            label="HubSpot"
            value={savedDetails.hubspotUrl}
            linkLabel="Open HubSpot"
          />
          <OperationalDetailsValue label="Processor" value={savedDetails.processor} />
          <OperationalDetailsValue label="Gateway" value={savedDetails.gateway} />
        </div>
      )}
    </section>
  );
}

function PrefillNote() {
  return (
    <div className="mb-3 flex items-center gap-2 rounded-[8px] bg-[#FBFCFD] px-3 py-2 text-[11.5px] text-[#7A8696]">
      <PenLine className="size-3.5 shrink-0 text-[#94A3B8]" strokeWidth={1.8} />
      Prefilled values. The merchant can change these in the completion link.
    </div>
  );
}

function MerchantCompletedBankNote() {
  return (
    <div className="mb-3 flex items-center gap-2 rounded-[8px] bg-[#F1F4F7] px-3 py-2 text-[11.5px] text-[#536170]">
      <ShieldCheck
        className="size-3.5 shrink-0 text-[#0F766E]"
        strokeWidth={1.9}
      />
      Collected securely from the merchant. Masked bank summaries appear here
      after save.
    </div>
  );
}

function OwnerIdentityMerchantCompletedGroup({
  rows,
  className
}: {
  rows: ApplicationDetailDataRow[];
  className?: string;
}) {
  if (rows.length === 0) {
    return null;
  }

  return (
    <section
      className={cn("border-t border-[#EEF2F6] pt-4", className)}
      aria-labelledby="sensitive-identity-fields-heading"
    >
      <div className="mb-3">
        <h3
          id="sensitive-identity-fields-heading"
          className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#7A8696]"
        >
          Sensitive identity fields
        </h3>
        <div className="mt-2 flex items-start gap-2 rounded-[8px] bg-[#FBFCFD] px-3 py-2 text-[11.5px] leading-relaxed text-[#7A8696]">
          <ShieldCheck
            className="mt-0.5 size-3.5 shrink-0 text-[#0F766E]"
            strokeWidth={1.9}
          />
          <span>
            Collected securely from the merchant. Safe summaries appear here
            after save.
          </span>
        </div>
      </div>
      <div className="divide-y divide-[#F1F4F7]">
        {rows.map((row) => (
          <DataRow
            key={getRowKey(row)}
            label={row.label}
            value={row.displayValue ?? row.value}
            empty={row.empty}
            mono={row.mono}
          />
        ))}
      </div>
    </section>
  );
}

export function DetailSection({
  id,
  application,
  editing,
  draftRows,
  saving,
  ownerIdentityDraft,
  ownerIdentityFieldErrors,
  sectionFieldErrors,
  onDraftRowsChange,
  onOwnerIdentityDraftChange,
  onSave,
  onCancel
}: {
  id: ApplicationDetailSectionDataId;
  application: ApplicationDetailWorkspaceData;
  editing: boolean;
  draftRows: ApplicationDetailDataRow[];
  saving: boolean;
  ownerIdentityDraft: OwnerIdentityDraft;
  ownerIdentityFieldErrors: Partial<Record<OwnerIdentityFieldKey, string>>;
  sectionFieldErrors: Record<string, string>;
  onDraftRowsChange: (rows: ApplicationDetailDataRow[]) => void;
  onOwnerIdentityDraftChange: (
    fieldKey: OwnerIdentityFieldKey,
    value: string
  ) => void;
  onSave: () => void | Promise<void>;
  onCancel: () => void;
}) {
  const rows = application.detailSections[id];
  const editableRows = getEditableRows(id, draftRows);
  const ownerIdentityReplacementFields =
    getOwnerIdentityReplacementFields(application);
  const ownerIdentityReplacementFieldKeys = new Set(
    ownerIdentityReplacementFields.map((field) => field.fieldKey)
  );
  const showOwnerIdentityReplacement =
    id === "owners" && ownerIdentityReplacementFields.length > 0;
  const ownerIdentityDraftRows = showOwnerIdentityReplacement
    ? draftRows.filter((row) => {
        const fieldKey = getOwnerIdentityFieldKeyFromRow(row);

        return Boolean(
          fieldKey && ownerIdentityReplacementFieldKeys.has(fieldKey)
        );
      })
    : [];
  const standardOwnerIdentityInsertIndex =
    application.isStandardPreApplication && id === "owners"
      ? editableRows.findIndex((row) => row.label === "Ownership pct")
      : -1;
  const editableGridRows =
    showOwnerIdentityReplacement && standardOwnerIdentityInsertIndex >= 0
      ? [
          ...editableRows.slice(0, standardOwnerIdentityInsertIndex + 1),
          ...ownerIdentityDraftRows,
          ...editableRows.slice(standardOwnerIdentityInsertIndex + 1),
        ]
      : showOwnerIdentityReplacement
        ? [...editableRows, ...ownerIdentityDraftRows]
        : editableRows;
  const isFiservBusinessSameAs =
    application.isFiserv &&
    id === "business" &&
    getSameAsBusinessAddressRowValue(draftRows);
  const useFiservBusinessEditLayout =
    application.isFiserv && id === "business";
  const handledBusinessKeys = new Set<string>(
    useFiservBusinessEditLayout
      ? Object.values(FISERV_INTERNAL_BUSINESS_FIELDS).flat()
      : []
  );
  const isFallbackRow = (row: ApplicationDetailDataRow) =>
    !row.editOnly &&
    shouldShowFiservCurrentProcessorRow(row, draftRows) &&
    !isOwnerIdentityRow(row) &&
    !handledBusinessKeys.has(row.fieldKey ?? "") &&
    !isEditableSectionRow(id, row);
  const sectionRows = editing ? draftRows : rows;
  const fiservOwnerIdentityRows =
    application.isFiserv && id === "owners"
      ? sectionRows.filter(isOwnerIdentityRow)
      : [];
  const showPrefillNote =
    application.canEditApplicationAnswers && application.view === "draft" && !(application.isFiserv && id === "bank");
  const showMerchantCompletedBankNote =
    application.isFiserv && id === "bank" && !application.bankDetails.provided;

  return (
    <div className="px-5 py-4">
      {showPrefillNote ? <PrefillNote /> : null}
      {showMerchantCompletedBankNote ? <MerchantCompletedBankNote /> : null}
      {editing ? (
        <>
          {useFiservBusinessEditLayout ? (
            <FiservBusinessEditableFields
              draftRows={draftRows}
              isSameAs={isFiservBusinessSameAs}
              fieldErrors={sectionFieldErrors}
              onDraftRowsChange={onDraftRowsChange}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {editableGridRows.map((row) => {
                const ownerIdentityFieldKey =
                  getOwnerIdentityFieldKeyFromRow(row);
                const ownerIdentityFieldConfig = ownerIdentityFieldKey
                  ? getOwnerIdentityFieldConfig(ownerIdentityFieldKey)
                  : null;

                if (ownerIdentityFieldKey && ownerIdentityFieldConfig) {
                  return (
                    <EditableField
                      key={getRowKey(row)}
                      label={row.label}
                      value={ownerIdentityDraft[ownerIdentityFieldKey]}
                      onChange={(value) =>
                        onOwnerIdentityDraftChange(
                          ownerIdentityFieldKey,
                          value
                        )
                      }
                      placeholder={ownerIdentityFieldConfig.placeholder}
                      type={ownerIdentityFieldConfig.type}
                      mono={ownerIdentityFieldConfig.mono}
                      inputMode={
                        ownerIdentityFieldKey === "ssn"
                          ? "numeric"
                          : undefined
                      }
                      autoComplete={
                        ownerIdentityFieldKey === "ssn" ? "off" : undefined
                      }
                      maxLength={
                        ownerIdentityFieldKey === "ssn" ? 9 : undefined
                      }
                      error={ownerIdentityFieldErrors[ownerIdentityFieldKey]}
                    />
                  );
                }

                if (row.fieldKey === "business_industry") {
                  return (
                    <div key={getRowKey(row)} className="sm:col-span-2">
                      <MccIndustryCombobox
                        label={row.label}
                        value={row.value ?? ""}
                        onChange={(value) =>
                          onDraftRowsChange(
                            updateRowValue(draftRows, row, value)
                          )
                        }
                        placeholder="Search industry or MCC"
                        variant="compact"
                        disabled={
                          row.readOnly ||
                          (isFiservBusinessSameAs &&
                            isFiservLegalAddressRow(row))
                        }
                        helpText={row.helpText}
                        error={sectionFieldErrors[getRowKey(row)]}
                      />
                    </div>
                  );
                }

                return (
                  <EditableField
                    key={getRowKey(row)}
                    name={row.fieldKey}
                    label={row.label}
                    value={row.value ?? ""}
                    onChange={(value) =>
                      onDraftRowsChange(updateRowValue(draftRows, row, value))
                    }
                    placeholder={row.placeholder ?? row.empty ?? row.label}
                    type={row.type}
                    mono={row.mono}
                    options={row.options}
                    optionLabels={row.optionLabels}
                    inputKind={row.inputKind}
                    readOnly={
                      row.readOnly ||
                      (isFiservBusinessSameAs && isFiservLegalAddressRow(row))
                    }
                    helpText={
                      isFiservBusinessSameAs && isFiservLegalAddressRow(row)
                        ? "Using the business address."
                        : row.helpText
                    }
                    error={sectionFieldErrors[getRowKey(row)]}
                    inputMode={row.inputMode}
                    autoComplete={row.autoComplete}
                    maxLength={row.maxLength}
                    inputFormat={row.inputFormat}
                  />
                );
              })}
            </div>
          )}
          {fiservOwnerIdentityRows.length > 0 ? (
            <OwnerIdentityMerchantCompletedGroup
              rows={fiservOwnerIdentityRows}
              className="mt-4"
            />
          ) : null}
          {draftRows.some(isFallbackRow) ? (
            <div className="mt-4 divide-y divide-[#F1F4F7] border-t border-[#EEF2F6] pt-2">
              {draftRows
                .filter(isFallbackRow)
                .map((row) => (
                  <DataRow
                    key={getRowKey(row)}
                    label={row.label}
                    value={row.displayValue ?? row.value}
                    empty={row.empty}
                    mono={row.mono}
                    helpText={row.helpText}
                  />
                ))}
            </div>
          ) : null}
          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[#EEF2F6] pt-3 sm:flex sm:flex-wrap sm:items-center">
            <PrimaryButton onClick={onSave} disabled={saving}>
              {saving ? "Saving..." : "Save"}
            </PrimaryButton>
            <GhostButton onClick={onCancel}>Cancel</GhostButton>
          </div>
        </>
      ) : (
        <>
          <div className="divide-y divide-[#F1F4F7]">
            {rows
              .filter(
                (row) =>
                  !row.editOnly &&
                  shouldShowFiservCurrentProcessorRow(row, rows) &&
                  !(
                    application.isFiserv &&
                    id === "owners" &&
                    isOwnerIdentityRow(row)
                  )
              )
              .map((row) => (
                <DataRow
                  key={getRowKey(row)}
                  label={row.label}
                  value={row.displayValue ?? row.value}
                  empty={row.empty}
                  mono={row.mono}
                  helpText={row.helpText}
                />
              ))}
          </div>
          {fiservOwnerIdentityRows.length > 0 ? (
            <OwnerIdentityMerchantCompletedGroup
              rows={fiservOwnerIdentityRows}
              className="mt-2"
            />
          ) : null}
        </>
      )}
    </div>
  );
}

function BankBody({
  application,
  editing,
  draft,
  onStartEdit,
  onDraftChange,
  onSave,
  onCancel
}: {
  application: ApplicationDetailWorkspaceData;
  editing: boolean;
  draft: BankDraft;
  onStartEdit: () => void;
  onDraftChange: (draft: BankDraft) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  if (editing) {
    return (
      <div className="px-5 py-4">
        <div className="mb-4 flex items-start gap-2 rounded-[8px] bg-[#EAF6F4] px-3 py-2.5 text-[11.5px] leading-relaxed text-[#0F766E]">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.9} />
          <span>
            Replace from scratch for this page session only. Raw routing and
            account values stay in local draft state while editing and are not
            shown after Save.
          </span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <EditableField
            label="Account holder"
            value={draft.accountHolder}
            onChange={(value) => onDraftChange({ ...draft, accountHolder: value })}
            placeholder="Legal Business Name"
          />
          <EditableField
            label="Bank name"
            value={draft.bankName}
            onChange={(value) => onDraftChange({ ...draft, bankName: value })}
            placeholder="Bank name"
          />
          <EditableField
            label="Account type"
            value={draft.accountType}
            onChange={(value) => onDraftChange({ ...draft, accountType: value })}
            placeholder="Business checking"
          />
          <EditableField
            label="Routing number"
            value={draft.routingNumber}
            onChange={(value) => onDraftChange({ ...draft, routingNumber: value })}
            placeholder="9 digits"
            mono
          />
          <EditableField
            label="Account number"
            value={draft.accountNumber}
            onChange={(value) => onDraftChange({ ...draft, accountNumber: value })}
            placeholder="Account number"
            mono
          />
          <EditableField
            label="Voided check label/status"
            value={draft.voidedCheck}
            onChange={(value) => onDraftChange({ ...draft, voidedCheck: value })}
            placeholder="Replacement staged locally"
          />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[#EEF2F6] pt-3 sm:flex sm:flex-wrap sm:items-center">
          <PrimaryButton onClick={onSave}>Save</PrimaryButton>
          <GhostButton onClick={onCancel}>Cancel</GhostButton>
        </div>
      </div>
    );
  }

  if (application.view === "draft" || !application.bankDetails.provided) {
    return (
      <div className="px-5 py-5">
        <EmptyState
          icon={ShieldCheck}
          title="Bank details not provided yet"
          body="The merchant enters banking information in the completion link. A masked summary appears here once submitted — raw values are never shown."
          action={
            <GhostButton icon={PenLine} onClick={onStartEdit}>
              Replace locally
            </GhostButton>
          }
        />
      </div>
    );
  }

  return (
    <div className="px-5 py-4">
      <div className="mb-3 flex items-center gap-2 rounded-[8px] bg-[#F1F4F7] px-3 py-2 text-[11.5px] text-[#536170]">
        <ShieldCheck
          className="size-3.5 shrink-0 text-[#0F766E]"
          strokeWidth={1.9}
        />
        Masked summary only — full account values are encrypted and never
        displayed.
      </div>
      <div className="divide-y divide-[#F1F4F7]">
        {application.bankDetails.rows.map((row) => (
          <DataRow
            key={getRowKey(row)}
            label={row.label}
            value={row.value}
            empty={row.empty}
            mono={row.mono}
            helpText={row.helpText}
          />
        ))}
      </div>
    </div>
  );
}

function hasAnyRowValue(rows: ApplicationDetailDataRow[]) {
  return rows.some((row) => Boolean(row.value));
}

function getPricingPlaceholder(unit: FiservPricingUnit) {
  return unit === "currency" ? "0.00" : "0";
}

function PricingInput({
  label,
  value,
  placeholder,
  unit,
  disabled,
  onChange
}: {
  label: string;
  value: string;
  placeholder: string;
  unit: FiservPricingUnit;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const prefix = unit === "currency" ? "$" : null;
  const suffix = unit === "percent" ? "%" : null;

  return (
    <label className="flex scroll-mb-28 flex-col gap-1.5 lg:scroll-mb-0">
      <span className="text-[12px] font-medium text-[#536170]">
        {label}
      </span>
      <span className="sr-only">
        {unit === "currency" ? "Amount in dollars" : "Percentage"}
      </span>
      <span className="relative block">
        {prefix ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-[#94A3B8]"
          >
            {prefix}
          </span>
        ) : null}
        <input
          type="text"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          onFocus={(event) =>
            scrollFocusedFieldAboveMobileFooter(event.currentTarget)
          }
          placeholder={placeholder}
          className={cn(
            "h-[36px] w-full scroll-mb-28 rounded-[8px] border border-[#E5EAF0] bg-white px-3 text-[13px] text-[#172033] placeholder:text-[#94A3B8] transition-colors focus:border-[#0F766E] focus:outline-none focus:ring-2 focus:ring-[#0F766E]/20 lg:scroll-mb-0",
            prefix && "pl-7",
            suffix && "pr-8",
            disabled && "cursor-not-allowed bg-[#F5F7FA] opacity-70"
          )}
        />
        {suffix ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-[#94A3B8]"
          >
            {suffix}
          </span>
        ) : null}
      </span>
    </label>
  );
}

function FiservPricingEditor({
  application
}: {
  application: ApplicationDetailWorkspaceData;
}) {
  const router = useRouter();
  const snapshot = application.pricingSnapshot;
  const [saving, setSaving] = useState(false);
  const [pricingSource, setPricingSource] = useState(() => ({data: snapshot?.pricingData ?? null, authority: application.signingWriteAuthority}));
  const [feedback, setFeedback] = useState<LocalFeedback>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [hasSavedSnapshot, setHasSavedSnapshot] = useState(() =>
    Boolean(snapshot?.pricingMode)
  );
  const [savedDraft, setSavedDraft] = useState(() =>
    getFiservPricingDraftFromData(snapshot?.pricingData)
  );
  const [pricing, setPricing] = useState<FiservPricingMode>(
    () => savedDraft.pricing
  );
  const [pricingValues, setPricingValues] = useState(() => savedDraft.values);
  const pricingContract = savedDraft.pricingContract;
  const pricingRevision = savedDraft.pricingRevision;
  const modelDrafts = useRef<Partial<Record<FiservPricingMode, FiservPricingDraft>>>({});
  const advancedPricingFields = getFiservAdvancedPricingFields(pricingContract);
  const isMissingSnapshot = !hasSavedSnapshot;
  const dirty =
    getFiservPricingDraftSignature({
      pricing,
      pricingContract,
      pricingRevision,
      values: pricingValues
    }) !== getFiservPricingDraftSignature(savedDraft);

  useEffect(() => {
    const nextDraft = getFiservPricingDraftFromData(snapshot?.pricingData);
    setPricingSource({data: snapshot?.pricingData ?? null, authority: application.signingWriteAuthority});
    setHasSavedSnapshot(Boolean(snapshot?.pricingMode));
    modelDrafts.current = {};
    setSavedDraft(nextDraft);
    setPricing(nextDraft.pricing);
    setPricingValues(nextDraft.values);
    setFeedback(null);
  }, [snapshot, application.signingWriteAuthority]);

  function selectPricingMode(pricingMode: FiservPricingMode) {
    setPricing(pricingMode);
    const next = switchFiservPricingDraft({ pricing: pricing, pricingContract: pricingContract, pricingRevision, values: pricingValues }, pricingMode, modelDrafts.current);
    modelDrafts.current = next.modelDrafts;
    setPricingValues(next.draft.values);
  }

  function setPricingFieldValue(fieldKey: string, value: string) {
    setPricingValues((currentValues) => ({
      ...currentValues,
      [fieldKey]: value
    }));
  }

  function resetPricing() {
    modelDrafts.current = {};
    setPricing(savedDraft.pricing);
    setPricingValues(savedDraft.values);
    setFeedback({ tone: "teal", message: "Pricing changes reset." });
  }

  async function savePricing() {
    const pricingPayload = getFiservPricingPayload(
      pricing,
      pricingValues,
      pricingContract,
      pricingRevision,
    );

    setSaving(true);
    setFeedback(null);

    try {
      const result = await updateApplicationFiservPricing({
        applicationId: application.id,
        expectedPricingData: pricingSource.data,
        expectedSigningAuthority: pricingSource.authority,
        pricing: pricingPayload
      });

      if (result.error) {
        setFeedback({ tone: "amber", message: result.error });
        return;
      }

      modelDrafts.current = {};
      setSavedDraft({
        pricing,
        pricingContract,
        pricingRevision,
        values: pricingValues
      });
      setHasSavedSnapshot(true);
      captureWorkflowEvent("workflow_pricing_saved", {
        workflow_area: "internal_application",
        route: "/applications/[id]",
        application_id: application.id,
        changed_field_count: getChangedFiservPricingFieldCount(
          pricing,
          pricingContract,
          pricingValues,
          savedDraft.values,
          pricingRevision,
        ),
        package_key: application.packageName,
        pricing_mode: pricing,
        response_status: "success",
        source_type: application.sourceLabel,
        status: application.status,
      });
      setFeedback({ tone: "teal", message: "Fiserv pricing saved." });
      router.refresh();
    } catch {
      setFeedback({
        tone: "amber",
        message: "Fiserv pricing could not be saved."
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-[9px] bg-[#FAFBFC] px-3.5 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
              Pricing mode
            </p>
            <p className="mt-1 text-[13px] font-semibold text-[#172033]">
              {getFiservPricingLabel(pricing)}
            </p>
          </div>
          <Pill tone={isMissingSnapshot ? "amber" : "teal"}>
            {isMissingSnapshot ? "No snapshot" : "Snapshot"}
          </Pill>
        </div>
        {snapshot?.updatedLabel ? (
          <p className="mt-1 text-[11px] text-[#94A3B8]">
            Last saved {snapshot.updatedLabel}
          </p>
        ) : null}
      </div>

      {isMissingSnapshot ? (
        <EmptyState
          icon={CreditCard}
          title="No Fiserv pricing snapshot yet"
          body="Initialize this Application with IC Plus defaults, then edit the internal pricing snapshot here."
        />
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {getFiservPricingModes(pricingRevision).map((pricingMode) => {
          const isSelected = pricing === pricingMode.key;

          return (
            <button
              key={pricingMode.key}
              type="button"
              onClick={() => selectPricingMode(pricingMode.key)}
              disabled={saving}
              className={cn(
                "rounded-[10px] border px-3 py-3 text-left transition-colors",
                isSelected
                  ? "border-[#0F766E] bg-[#EAF6F4] text-[#172033] shadow-[0_0_0_2px_rgba(15,118,110,0.08)]"
                  : "border-[#E5EAF0] bg-white text-[#536170] hover:border-[#C5CCD6] hover:bg-[#FAFBFC]",
                saving && "cursor-not-allowed opacity-70"
              )}
            >
              <span className="block text-[13px] font-semibold">
                {pricingMode.label}
              </span>
              <span className="mt-0.5 block text-[11.5px] text-[#94A3B8]">
                {pricingMode.meta}
              </span>
            </button>
          );
        })}
      </div>

      <div>
        <p className="mb-2 text-[12px] font-semibold text-[#172033]">
          Core Pricing
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {getFiservCorePricingFields(pricing, pricingRevision).map((field) => (
            <PricingInput
              key={`${pricing}-${field.key}`}
              label={getFiservPricingFieldLabel(field)}
              value={pricingValues[field.key] ?? ""}
              placeholder={getPricingPlaceholder(field.unit)}
              unit={field.unit}
              disabled={saving}
              onChange={(value) => setPricingFieldValue(field.key, value)}
            />
          ))}
        </div>
      </div>

      <div className="rounded-[9px] border border-[#E5EAF0] bg-[#FAFBFC]">
        <button
          type="button"
          onClick={() => setAdvancedOpen(!advancedOpen)}
          aria-expanded={advancedOpen}
          disabled={saving}
          className="flex w-full items-center gap-2.5 px-4 py-3 text-left disabled:cursor-not-allowed disabled:opacity-70"
        >
          <ChevronRight
            className={cn(
              "size-4 shrink-0 text-[#94A3B8] transition-transform",
              advancedOpen && "rotate-90"
            )}
            strokeWidth={2}
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="text-[12.5px] font-medium text-[#172033]">
              Advanced Pricing
            </span>
            <span className="mt-0.5 text-[11px] text-[#94A3B8]">
              Fine-tune {advancedPricingFields.length} shared fees and
              rates.
            </span>
          </span>
        </button>

        {advancedOpen ? (
          <div className="border-t border-[#EEF2F6] px-4 pb-4 pt-3">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {advancedPricingFields.map((field) => (
                <PricingInput
                  key={field.key}
                  label={getFiservPricingFieldLabel(field)}
                  value={pricingValues[field.key] ?? ""}
                  placeholder={getPricingPlaceholder(field.unit)}
                  unit={field.unit}
                  disabled={saving}
                  onChange={(value) => setPricingFieldValue(field.key, value)}
                />
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {feedback ? <InlineFeedback feedback={feedback} /> : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF2F6] pt-3">
        <p className="text-[11.5px] leading-relaxed text-[#94A3B8]">
          Saves update only this Application pricing snapshot.
        </p>
        <div className="flex flex-wrap gap-2">
          <GhostButton disabled={saving} onClick={resetPricing}>
            Reset
          </GhostButton>
          <PrimaryButton
            disabled={saving || (!dirty && !isMissingSnapshot)}
            onClick={savePricing}
          >
            {saving
              ? "Saving..."
              : isMissingSnapshot
                ? "Initialize pricing"
                : "Save pricing"}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

function SignedInputsLockedNotice() {
  return (
    <div className="flex items-start gap-2.5 rounded-[9px] border border-[#D8EAE7] bg-[#F2FDFC] px-3.5 py-3">
      <ShieldCheck
        className="mt-0.5 size-4 shrink-0 text-[#0F766E]"
        strokeWidth={1.9}
      />
      <div className="min-w-0">
        <p className="text-[12.5px] font-semibold text-[#0A4E4B]">
          Signed inputs are read-only
        </p>
        <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#0F766E]">
          Signed Application inputs cannot be edited in place. Corrections
          require a replacement Application.
        </p>
      </div>
    </div>
  );
}

function PricingBody({
  application
}: {
  application: ApplicationDetailWorkspaceData;
}) {
  if (application.isFiserv && application.signedInputsLocked) {
    return (
      <div className="space-y-4 px-5 py-4">
        <SignedInputsLockedNotice />
        <div className="rounded-[9px] bg-[#FAFBFC] px-3.5 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
            Accepted pricing
          </p>
          <p className="mt-1 text-[13px] font-semibold text-[#172033]">
            {application.pricingSummary}
          </p>
        </div>
        {application.pricingRows.length > 0 ? (
          <div className="divide-y divide-[#F1F4F7]">
            {application.pricingRows.map((row) => (
              <DataRow key={row.label} label={row.label} value={row.value} />
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  if (application.isFiserv) {
    return (
      <div className="px-5 py-4">
        <FiservPricingEditor application={application} />
      </div>
    );
  }

  return (
    <div className="px-5 py-4">
      <div className="mb-3 rounded-[9px] bg-[#FAFBFC] px-3.5 py-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
          Pricing summary
        </p>
        <p className="mt-1 text-[13px] font-semibold text-[#172033]">
          {application.pricingSummary}
        </p>
        <p className="mt-1 text-[11.5px] leading-relaxed text-[#7A8696]">
          Pricing shown here is the intake snapshot for internal review. This
          page does not manage processor pricing changes.
        </p>
      </div>
      {application.pricingRows.length > 0 ? (
        <div className="divide-y divide-[#F1F4F7]">
          {application.pricingRows.map((row) => (
            <DataRow key={row.label} label={row.label} value={row.value} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={CreditCard}
          title="No pricing details provided"
          body="This application does not have detailed pricing rows yet."
        />
      )}
    </div>
  );
}

function SectionBody({
  id,
  application,
  editingSection,
  draftRows,
  savingSection,
  ownerIdentityDraft,
  ownerIdentityFieldErrors,
  sectionFieldErrors,
  onDraftRowsChange,
  onOwnerIdentityDraftChange,
  onSaveSection,
  onCancelSection,
  bankEditing,
  bankDraft,
  onStartBankEdit,
  onBankDraftChange,
  onSaveBank,
  onCancelBank,
}: {
  id: SectionId;
  application: ApplicationDetailWorkspaceData;
  editingSection: ApplicationDetailSectionDataId | null;
  draftRows: ApplicationDetailDataRow[];
  savingSection: boolean;
  ownerIdentityDraft: OwnerIdentityDraft;
  ownerIdentityFieldErrors: Partial<Record<OwnerIdentityFieldKey, string>>;
  sectionFieldErrors: Record<string, string>;
  onDraftRowsChange: (rows: ApplicationDetailDataRow[]) => void;
  onOwnerIdentityDraftChange: (
    fieldKey: OwnerIdentityFieldKey,
    value: string
  ) => void;
  onSaveSection: () => void | Promise<void>;
  onCancelSection: () => void;
  bankEditing: boolean;
  bankDraft: BankDraft;
  onStartBankEdit: () => void;
  onBankDraftChange: (draft: BankDraft) => void;
  onSaveBank: () => void;
  onCancelBank: () => void;
}) {
  switch (id) {
    case "business":
    case "owners":
    case "processing":
    case "bank":
      if (id === "bank" && application.detailSections.bank.length === 0) {
        return (
          <BankBody
            application={application}
            editing={bankEditing}
            draft={bankDraft}
            onStartEdit={onStartBankEdit}
            onDraftChange={onBankDraftChange}
            onSave={onSaveBank}
            onCancel={onCancelBank}
          />
        );
      }

      return (
        <DetailSection
          id={id as ApplicationDetailSectionDataId}
          application={application}
          editing={editingSection === id}
          draftRows={draftRows}
          saving={savingSection}
          ownerIdentityDraft={ownerIdentityDraft}
          ownerIdentityFieldErrors={ownerIdentityFieldErrors}
          sectionFieldErrors={sectionFieldErrors}
          onDraftRowsChange={onDraftRowsChange}
          onOwnerIdentityDraftChange={onOwnerIdentityDraftChange}
          onSave={onSaveSection}
          onCancel={onCancelSection}
        />
      );
    case "pricing":
      return <PricingBody application={application} />;
    case "equipment":
      return <Link className="text-[#0F766E]" href={`/applications/${application.id}/details`}>Open Application details to review Equipment</Link>;
    default:
      return null;
  }
}

function OverviewColumn({
  noteDraft,
  application,
  status,
  fullStandardSetupPreparing,
  onFullStandardSetupConfirmed,
  onFullStandardLinkPreparationFinished,
  onCompletionLinkConfirmed,
  onManageDocuments,
  onNoteCreated
}: {
  noteDraft: ReturnType<typeof useNoteDraft>;
  application: ApplicationDetailWorkspaceData;
  status: string;
  fullStandardSetupPreparing: boolean;
  onFullStandardSetupConfirmed: () => void;
  onFullStandardLinkPreparationFinished: (
    outcome: Exclude<FullStandardSetupFlowResult, { state: "setup_not_confirmed" }>,
  ) => void;
  onCompletionLinkConfirmed: (url: string) => void;
  onManageDocuments?: () => void;
  onNoteCreated: (note: ApplicationDetailNote) => void;
}) {
  if (application.view === "draft") {
    return (
      <div className="space-y-4">
        {application.fullStandardSetup ? (
          <FullStandardSetupCard
            applicationId={application.id}
            initialForm={application.fullStandardSetup.form}
            onSetupConfirmed={onFullStandardSetupConfirmed}
            onLinkPreparationFinished={onFullStandardLinkPreparationFinished}
          />
        ) : null}
        <CompletionCard
          application={application}
          status={status}
          preparingLink={fullStandardSetupPreparing}
          onCompletionLinkConfirmed={onCompletionLinkConfirmed}
        />
        <DocumentsCard
          documents={application.documents}
          requestedDocumentCount={application.requestedDocumentCount}
          receivedRequestedDocumentCount={application.receivedRequestedDocumentCount}
          onManage={onManageDocuments}
        />
        <NotesCard
          applicationId={application.id}
          draft={noteDraft}
          notes={application.notes}
          onNoteCreated={onNoteCreated}
        />
        <ActivityCard activity={application.activity} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <SubmittedProgressCard application={application} status={status} />
      <DocumentsCard
        documents={application.documents}
        requestedDocumentCount={application.requestedDocumentCount}
        receivedRequestedDocumentCount={application.receivedRequestedDocumentCount}
        onManage={onManageDocuments}
      />
      <NotesCard
        applicationId={application.id}
        draft={noteDraft}
        notes={application.notes}
        onNoteCreated={onNoteCreated}
      />
      <ActivityCard activity={application.activity} />
    </div>
  );
}

function getSignedAgreementMetadata(
  artifacts: ApplicationDetailFiservFinalArtifacts,
) {
  return [
    artifacts.artifactVersion === null ? null : `v${artifacts.artifactVersion}`,
    artifacts.finalizedLabel,
  ]
    .filter(Boolean)
    .join(" · ");
}

function ApplicationSignedAgreementRailSection({
  applicationId,
  artifacts,
}: {
  applicationId: string;
  artifacts: ApplicationDetailFiservFinalArtifacts | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const canRetry =
    artifacts?.state === "failed" && !artifacts.isSyntheticFixture;

  if (!artifacts) {
    return null;
  }

  const handleFinalize = () => {
    startTransition(async () => {
      try {
        const response = await fetch(
          `/applications/${encodeURIComponent(applicationId)}/fiserv-artifacts/finalize`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json"
            },
            body: JSON.stringify({})
          }
        );
        const result = (await response.json().catch(() => null)) as {
          ok?: boolean;
          status?: "preparing" | "finalized";
        } | null;

        if (!response.ok || !result?.ok) {
          router.refresh();
          return;
        }

        if (result.status === "preparing") {
          router.refresh();
          return;
        }

        router.refresh();
      } catch {
        router.refresh();
      }
    });
  };

  return (
    <ApplicationDetailSignedAgreementCard
      state={artifacts.state}
      signedApplicationHref={artifacts.signedPdfDownloadUrl}
      signatureCertificateHref={artifacts.certificateDownloadUrl}
      metadata={getSignedAgreementMetadata(artifacts)}
      isSyntheticFixture={artifacts.isSyntheticFixture}
      canRetry={canRetry}
      retryPending={pending}
      onRetry={handleFinalize}
    />
  );
}

function AssignmentCard({
  application
}: {
  application: ApplicationDetailWorkspaceData;
}) {
  const responsibilityEditable = application.archivedAt === null;

  return (
    <Card>
      <CardHead title="Assignment" />
      <div className="px-5 py-3">
        <div className="space-y-0.5">
          <AssignmentRow label="Assignee">
            <ApplicationAssigneeControl
              applicationId={application.id}
              assignee={application.assignee}
              options={application.eligibleAssignees}
              editable={
                responsibilityEditable &&
                application.responsibilityCapabilities.canReassignAssignee
              }
            />
          </AssignmentRow>
          <AssignmentRow label="Waiting On">
            <ApplicationWaitingOnControl
              applicationId={application.id}
              value={application.waitingOn}
              editable={
                responsibilityEditable &&
                application.responsibilityCapabilities.canUpdateWaitingOn
              }
            />
          </AssignmentRow>
        </div>
      </div>
    </Card>
  );
}

function AssignmentRow({
  label,
  children
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <span className="shrink-0 text-[12px] text-[#7A8696]">{label}</span>
      <div className="min-w-0 sm:flex sm:justify-end">{children}</div>
    </div>
  );
}

function PricingCard({
  application
}: {
  application: ApplicationDetailWorkspaceData;
}) {
  const router = useRouter();
  const [adding, startAdding] = useTransition();
  const [signatureError, setSignatureError] = useState<string | null>(null);
  return (
    <Card>
      <CardHead
        icon={CreditCard}
        title="Pricing"
      />
      <div className="px-5 py-3">
        <div className="space-y-0.5">
          <FieldRow label="Pricing">{application.pricingSummary}</FieldRow>
          <FieldRow label="Signature">{application.signatureLabel}
            {application.canAddSignature && <button type="button" className="ml-3 text-sm underline disabled:opacity-50" disabled={adding} onClick={() => startAdding(async () => {
              const result = await addApplicationSignatureAction(application.id);
              setSignatureError(result.error);
              if (!result.error) router.refresh();
            })}>{adding ? "Adding…" : "Add signature"}</button>}
          </FieldRow>
          {signatureError && <p role="alert" className="text-sm text-red-600">{signatureError}</p>}
          <FieldRow label="Package">{application.packageName}</FieldRow>
          {application.showPricingTab ? (
            <FieldRow label="Details">See Pricing tab</FieldRow>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

export function SourceCard({
  application
}: {
  application: ApplicationDetailWorkspaceData;
}) {
  const hasAttribution =
    application.sourceUtmRows.length > 0 ||
    application.sourceReferrer ||
    application.sourceLandingPage ||
    application.sourceEmbedOriginLabel;

  return (
    <Card>
      <CardHead icon={Tag} title="Source & attribution" />
      <div className="px-5 py-3">
        <div className="space-y-0.5">
          {application.opportunityPath && <FieldRow label="Originating Opportunity"><Link href={application.opportunityPath} className="text-[#0F766E]">Open Opportunity</Link></FieldRow>}
          {application.sourceDetail && application.sourceDetailLabel ? (
            <FieldRow label={application.sourceDetailLabel}>
              {application.sourceDetail}
            </FieldRow>
          ) : null}
          {application.sourcePersonRows.map((row) => (
            <FieldRow key={`${row.label}:${row.value}`} label={row.label}>
              <span className="inline-flex items-center gap-1.5">
                {row.icon === "mail" ? (
                  <Mail
                    className="size-3.5 text-[#94A3B8]"
                    strokeWidth={1.8}
                  />
                ) : null}
                {row.value}
              </span>
            </FieldRow>
          ))}
          {hasAttribution ? (
            <div className="mt-2 border-t border-[#EEF2F6] pt-2.5">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#94A3B8]">
                Attribution
              </p>
              {application.sourceUtmRows.length > 0 ? (
                <div className="flex flex-col gap-1 py-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                  <span className="text-[12px] text-[#7A8696] sm:shrink-0">
                    UTM
                  </span>
                  <div className="grid min-w-0 gap-1 sm:max-w-[13rem]">
                    {application.sourceUtmRows.map((row) => (
                      <div
                        key={row.key}
                        className="grid min-w-0 grid-cols-[minmax(0,7rem)_minmax(0,1fr)] items-baseline gap-2 rounded-[6px] bg-[#FAFBFC] px-2 py-1 text-[11.5px]"
                      >
                        <span className="truncate font-mono text-[#7A8696]">
                          {row.key}
                        </span>
                        <span className="min-w-0 break-words text-left font-medium text-[#172033] sm:text-right">
                          {row.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
              {application.sourceReferrer ? (
                <CopyableAttributionRow
                  label="Referrer"
                  item={application.sourceReferrer}
                />
              ) : null}
              {application.sourceLandingPage ? (
                <CopyableAttributionRow
                  label="Landing URL"
                  item={application.sourceLandingPage}
                />
              ) : null}
              {application.sourceEmbedOriginLabel ? (
                <FieldRow label="Embed origin">
                  {application.sourceEmbedOriginLabel}
                </FieldRow>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

export function RecordCard({
  application
}: {
  application: ApplicationDetailWorkspaceData;
}) {
  return (
    <Card>
      <CardHead title="Record" />
      <div className="px-5 py-3">
        <div className="space-y-0.5">
          <FieldRow label="Processor target">{application.processorLabel}</FieldRow>
          <FieldRow label="Merchant relationship">
            {application.merchantPath ? <Link href={application.merchantPath} className="text-[#0F766E]">Open linked Merchant</Link> : application.merchantStatus ? "No linked Merchant" : "—"}
          </FieldRow>
          <FieldRow label="Organization">{application.organizationName}</FieldRow>
          <FieldRow label="Submitted" muted>
            {application.submittedLabel}
          </FieldRow>
          {application.supportReferences.length > 0 ? (
            <div className="mt-2 border-t border-[#EEF2F6] pt-2.5">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#94A3B8]">
                Support references
              </p>
              <div className="space-y-0.5">
                {application.supportReferences.map((reference) => (
                  <SupportReferenceRow
                    key={`${reference.label}:${reference.value}`}
                    reference={reference}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

function Rail({
  application
}: {
  application: ApplicationDetailWorkspaceData;
}) {
  return (
    <div className="space-y-4">
      <AssignmentCard application={application} />
      <ApplicationSignedAgreementRailSection
        applicationId={application.id}
        artifacts={application.fiservFinalArtifacts}
      />
      <PricingCard application={application} />
      <SourceCard application={application} />
      <RecordCard application={application} />
    </div>
  );
}

function SectionCard({
  noteDraft,
  active,
  application,
  status,
  fullStandardSetupPreparing,
  onFullStandardSetupConfirmed,
  onFullStandardLinkPreparationFinished,
  onCompletionLinkConfirmed,
  editingSection,
  draftRows,
  savingSection,
  ownerIdentityDraft,
  ownerIdentityFieldErrors,
  sectionFieldErrors,
  onStartSectionEdit,
  onDraftRowsChange,
  onOwnerIdentityDraftChange,
  onSaveSection,
  onCancelSection,
  bankEditing,
  bankDraft,
  onStartBankEdit,
  onBankDraftChange,
  onSaveBank,
  onCancelBank,
  onManageDocuments,
  onNoteCreated
}: {
  noteDraft: ReturnType<typeof useNoteDraft>;
  active: SectionId;
  application: ApplicationDetailWorkspaceData;
  status: string;
  fullStandardSetupPreparing: boolean;
  onFullStandardSetupConfirmed: () => void;
  onFullStandardLinkPreparationFinished: (
    outcome: Exclude<FullStandardSetupFlowResult, { state: "setup_not_confirmed" }>,
  ) => void;
  onCompletionLinkConfirmed: (url: string) => void;
  editingSection: ApplicationDetailSectionDataId | null;
  draftRows: ApplicationDetailDataRow[];
  savingSection: boolean;
  ownerIdentityDraft: OwnerIdentityDraft;
  ownerIdentityFieldErrors: Partial<Record<OwnerIdentityFieldKey, string>>;
  sectionFieldErrors: Record<string, string>;
  onStartSectionEdit: (id: ApplicationDetailSectionDataId) => void;
  onDraftRowsChange: (rows: ApplicationDetailDataRow[]) => void;
  onOwnerIdentityDraftChange: (
    fieldKey: OwnerIdentityFieldKey,
    value: string
  ) => void;
  onSaveSection: () => void | Promise<void>;
  onCancelSection: () => void;
  bankEditing: boolean;
  bankDraft: BankDraft;
  onStartBankEdit: () => void;
  onBankDraftChange: (draft: BankDraft) => void;
  onSaveBank: () => void;
  onCancelBank: () => void;
  onManageDocuments: () => void;
  onNoteCreated: (note: ApplicationDetailNote) => void;
}) {
  const activeSection = getVisibleSections(application).find(
    (section) => section.id === active
  );
  const hasEditableBankRows = application.detailSections.bank.length > 0;
  const editableActive =
    application.canEditApplicationAnswers && (active === "business" ||
    active === "owners" ||
    active === "processing" ||
    (active === "bank" && hasEditableBankRows && !application.isFiserv));
  const signedMaterialSection =
    application.signedInputsLocked &&
    (active === "business" || active === "owners" || active === "processing");
  const cardAction = editableActive ? (
    editingSection === active || application.archivedAt || signedMaterialSection ? null : (
      <button
        type="button"
        onClick={() => onStartSectionEdit(active as ApplicationDetailSectionDataId)}
        className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0F766E] hover:text-[#0B5E59]"
      >
        <PenLine className="size-3.5" strokeWidth={2} />
        Edit
      </button>
    )
  ) : application.canEditApplicationAnswers && active === "bank" &&
    application.showBankTab &&
    !application.isFiserv &&
    !application.archivedAt &&
    !bankEditing ? (
    <button
      type="button"
      onClick={onStartBankEdit}
      className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0F766E] hover:text-[#0B5E59]"
    >
      <PenLine className="size-3.5" strokeWidth={2} />
      {application.bankDetails.provided ? "Replace" : "Edit"}
    </button>
  ) : null;
  const cardTitle = activeSection?.label ?? "";

  if (active === "overview") {
    return (
      <OverviewColumn
        noteDraft={noteDraft}
        application={application}
        status={status}
        fullStandardSetupPreparing={fullStandardSetupPreparing}
        onFullStandardSetupConfirmed={onFullStandardSetupConfirmed}
        onFullStandardLinkPreparationFinished={onFullStandardLinkPreparationFinished}
        onCompletionLinkConfirmed={onCompletionLinkConfirmed}
        onManageDocuments={onManageDocuments}
        onNoteCreated={onNoteCreated}
      />
    );
  }

  return (
    <Card>
      <CardHead
        icon={activeSection?.icon}
        title={cardTitle}
        right={cardAction}
      />
      {signedMaterialSection ? (
        <div className="px-5 pt-4">
          <SignedInputsLockedNotice />
        </div>
      ) : null}
      <SectionBody
        id={active}
        application={application}
        editingSection={signedMaterialSection ? null : editingSection}
        draftRows={draftRows}
        savingSection={savingSection}
        ownerIdentityDraft={ownerIdentityDraft}
        ownerIdentityFieldErrors={ownerIdentityFieldErrors}
        sectionFieldErrors={sectionFieldErrors}
        onDraftRowsChange={onDraftRowsChange}
        onOwnerIdentityDraftChange={onOwnerIdentityDraftChange}
        onSaveSection={onSaveSection}
        onCancelSection={onCancelSection}
        bankEditing={bankEditing}
        bankDraft={bankDraft}
        onStartBankEdit={onStartBankEdit}
        onBankDraftChange={onBankDraftChange}
        onSaveBank={onSaveBank}
        onCancelBank={onCancelBank}
      />
    </Card>
  );
}

export function ApplicationDetailWorkspace({
  application
}: {
  application: ApplicationDetailWorkspaceData;
}) {
  const {
    containerRef,
    hasMeasuredWorkspaceWidth,
    isViewportNarrow,
    isWorkspaceNarrow,
    workspaceRect
  } = useWorkspaceNarrow();
  const router = useRouter();
  const [active, setActive] = useState<SectionId>("overview");
  const [localDetailSections, setLocalDetailSections] = useState(
    () => application.detailSections
  );
  const [localBankDetails, setLocalBankDetails] = useState(
    () => application.bankDetails
  );
  const noteDraft = useNoteDraft(application.noteScope);
  const [confirmedNotes, confirmNote] = useConfirmedNotes(application.noteScope, application.notes);
  const localNotes = useMemo(() => [...confirmedNotes].sort((a, b) =>
    Date.parse(b.createdAt ?? b.when) - Date.parse(a.createdAt ?? a.when) || b.id.localeCompare(a.id)), [confirmedNotes]);
  const [editingSection, setEditingSection] =
    useState<ApplicationDetailSectionDataId | null>(null);
  const [expectedSigningAuthority, setExpectedSigningAuthority] = useState<string | undefined>();
  const [expectedSubmissionId, setExpectedSubmissionId] = useState<string | null>(null);
  const [expectedAnswers, setExpectedAnswers] = useState<Record<string, unknown> | undefined>();
  const [draftRows, setDraftRows] = useState<ApplicationDetailDataRow[]>([]);
  const [ownerIdentityDraft, setOwnerIdentityDraft] =
    useState<OwnerIdentityDraft>(EMPTY_OWNER_IDENTITY_DRAFT);
  const [ownerIdentityFieldErrors, setOwnerIdentityFieldErrors] = useState<
    Partial<Record<OwnerIdentityFieldKey, string>>
  >({});
  const [sectionFieldErrors, setSectionFieldErrors] = useState<
    Record<string, string>
  >({});
  const [sectionSavePending, setSectionSavePending] = useState(false);
  const [bankEditing, setBankEditing] = useState(false);
  const [bankDraft, setBankDraft] = useState<BankDraft>(EMPTY_BANK_DRAFT);
  const [localFeedback, setLocalFeedback] = useState<LocalFeedback>(null);
  const [mobileFooterFeedback, setMobileFooterFeedback] =
    useState<LocalFeedback>(null);
  const [mobileCopyPending, setMobileCopyPending] = useState(false);
  const fullStandardServerProjectionKey = `${application.progressStatusLabel}:${application.canEnsureFullStandardCompletionLink}:${application.completionLinkLabel}:${Boolean(application.fullStandardSetup)}`;
  const [localFullStandardFlow, setLocalFullStandardFlow] = useState<{
    serverProjectionKey: string;
    flow: FullStandardLocalFlowState;
  } | null>(null);
  const activeFullStandardFlow =
    localFullStandardFlow?.serverProjectionKey === fullStandardServerProjectionKey
      ? localFullStandardFlow.flow
      : null;
  const localApplication = useMemo(
    () => {
      const projectedApplication: ApplicationDetailWorkspaceData =
        activeFullStandardFlow
          ? {
              ...application,
              fullStandardSetup: null,
              progressStatusLabel:
                activeFullStandardFlow.state === "link_available"
                  ? "Link available"
                  : "Ready",
              completionLinkLabel:
                activeFullStandardFlow.state === "link_available"
                  ? activeFullStandardFlow.url
                  : application.completionLinkLabel,
              completionLinkUnavailable: false,
              canEnsureFullStandardCompletionLink:
                activeFullStandardFlow.state === "link_unavailable",
              hasApplicationDetailCompletionLink:
                activeFullStandardFlow.state === "link_available",
            }
          : application;

      return {
        ...projectedApplication,
        detailSections: localDetailSections,
        bankDetails: localBankDetails,
        notes: localNotes,
      };
    },
    [
      activeFullStandardFlow,
      application,
      localBankDetails,
      localDetailSections,
      localNotes
    ]
  );

  function setLocalFullStandardFlowState(flow: FullStandardLocalFlowState) {
    setLocalFullStandardFlow({
      serverProjectionKey: fullStandardServerProjectionKey,
      flow,
    });
  }
  const visibleSections = useMemo(
    () => getVisibleSections(localApplication),
    [localApplication]
  );
  const pageContext = useMemo(() => {
    const allDocuments = [
      ...localApplication.documents,
      ...localApplication.supportingDocuments
    ];
    const cappedDocuments = capAssistantPageContextItems(
      allDocuments,
      ASSISTANT_DOCUMENT_REQUEST_LIMIT
    );
    const completionLink = localApplication.completionLinkLabel.trim();
    const copyableCompletionLink = isCopyableCompletionLink(completionLink)
      ? completionLink
      : null;
    const activeActionDisabledReason = localApplication.archivedAt
      ? "Archived Applications are preserved for historical inspection. Active work controls are unavailable."
      : null;
    const ownerLabel = getAssistantSafeDisplayLabel(
      localApplication.ownerName,
      "Owner assigned"
    );
    const assigneeLabel = getAssistantSafeDisplayLabel(
      localApplication.assignee.name,
      "Assignee assigned"
    );
    const applicationLabel = getAssistantSafeDisplayLabel(
      localApplication.displayName,
      "Current application"
    );
    const responsibilityEditable = localApplication.archivedAt === null;
    const canReassignAssignee =
      responsibilityEditable &&
      localApplication.responsibilityCapabilities.canReassignAssignee;
    const canUpdateWaitingOn =
      responsibilityEditable &&
      localApplication.responsibilityCapabilities.canUpdateWaitingOn;
    const hasMiddeskUrl = Boolean(localApplication.operationalDetails.middeskUrl);
    const hasHubspotUrl = Boolean(localApplication.operationalDetails.hubspotUrl);

    return createAssistantPageContextSnapshot({
      route: `/applications/${localApplication.id}`,
      routePattern: "/applications/[id]",
      pageType: "application_detail",
      pageTitle: applicationLabel,
      workspace: "applications",
      activeTab:
        visibleSections.find((section) => section.id === active)?.label ?? active,
      tabs: visibleSections.map((section) => ({
        label: section.label,
        active: section.id === active
      })),
      sections: [
        {
          label: "Application status",
          summary: localApplication.statusLabel
        },
        {
          label: "Lifecycle Stage",
          summary: localApplication.progressStatusLabel
        },
        {
          label: "Assignment",
          summary: `Owner: ${ownerLabel}; Assignee: ${assigneeLabel}; Waiting On: ${getAssistantWaitingOnLabel(localApplication.waitingOn)}`
        },
        {
          label: "Operational details",
          summary:
            "Processor and Gateway values plus Middesk and HubSpot presence are available in safe context. Provider URLs are withheld."
        },
        {
          label: "Documents",
          summary: `${localApplication.receivedRequestedDocumentCount} of ${localApplication.requestedDocumentCount} requested documents received`
        },
        ...(localApplication.showPricingTab
          ? [
              {
                label: "Pricing",
                summary: localApplication.pricingSummary
              }
            ]
          : []),
        {
          label: "Visible copy controls",
          summary:
            "Copy Landing URL, Copy Public session, and Copy Online Form controls are visible. Exact URL values are not exposed to Assistant context."
        }
      ],
      currentRecord: {
        type: "application",
        id: localApplication.id,
        title: applicationLabel,
        status: localApplication.statusLabel,
        lifecycle: localApplication.progressStatusLabel,
        package: localApplication.packageName,
        source: localApplication.sourceLabel,
        product: "Payment Processing",
        merchant: localApplication.merchantId
          ? applicationLabel
          : "No linked Merchant yet",
        href: `/applications/${localApplication.id}`,
        fields: [
          { label: "Owner", value: ownerLabel },
          { label: "Assignee", value: assigneeLabel },
          {
            label: "Waiting On",
            value: getAssistantWaitingOnLabel(localApplication.waitingOn)
          },
          { label: "Product", value: "Payment Processing" },
          { label: "Processor target", value: localApplication.processorLabel },
          {
            label: "Operational Processor",
            value: localApplication.operationalDetails.processor ?? "Not added"
          },
          {
            label: "Gateway",
            value: localApplication.operationalDetails.gateway ?? "Not added"
          },
          {
            label: "Middesk",
            value: hasMiddeskUrl ? "Open control visible" : "Not added"
          },
          {
            label: "HubSpot",
            value: hasHubspotUrl ? "Open control visible" : "Not added"
          },
          {
            label: "Can reassign Assignee",
            value: canReassignAssignee ? "Yes" : "No"
          },
          {
            label: "Can update Waiting On",
            value: canUpdateWaitingOn ? "Yes" : "No"
          },
          {
            label: "Can edit operational details",
            value: localApplication.canEditOperationalDetails ? "Yes" : "No"
          },
          { label: "Created", value: localApplication.createdLabel },
          { label: "Updated", value: localApplication.updatedLabel }
        ]
      },
      documents: {
        counts: {
          requestedDocumentCount: localApplication.requestedDocumentCount,
          receivedRequestedDocumentCount:
            localApplication.receivedRequestedDocumentCount,
          activeDocumentFileCount: localApplication.activeDocumentFileCount
        },
        requests: cappedDocuments.items.map((document) => ({
          name: document.name,
          status: document.status,
          required: document.requirementLevel === "required",
          files: document.files
            .slice(0, ASSISTANT_FILES_PER_REQUEST_LIMIT)
            .map((file) => ({
              filename: file.safeDisplayFilename,
              status: file.uploadedByLabel
            })),
          actions: document.files
            .slice(0, ASSISTANT_FILES_PER_REQUEST_LIMIT)
            .map((file) => ({
              label: `Download ${file.safeDisplayFilename}`,
              kind: "download",
              href: file.downloadUrl
            }))
        }))
      },
      links: [
        ...(localApplication.merchantPath
          ? [
              {
                label: "Linked merchant",
                href: localApplication.merchantPath,
                kind: "internal" as const
              }
            ]
          : []),
        ...(!localApplication.archivedAt && copyableCompletionLink
          ? [
              {
                label: localApplication.completionLinkTitle,
                href: copyableCompletionLink,
                kind: "merchant_facing" as const
              }
            ]
          : [])
      ],
      actions: [
        {
          label: "Open Documents",
          kind: "open",
          href: `/documents/${localApplication.id}`
        },
        ...(!localApplication.archivedAt
          ? [
              {
                label: localApplication.completionLinkTitle,
                kind: "copy_completion_link",
                href: copyableCompletionLink ?? undefined,
                disabled:
                  !copyableCompletionLink,
                disabledReason:
                  !copyableCompletionLink
                    ? "No completion link is visible"
                    : undefined
              },
              ...(localApplication.merchantId
                ? [
                    {
                      label: "Open Merchant",
                      kind: "open",
                      href: localApplication.merchantPath ?? undefined
                    }
                  ]
                : localApplication.canPromoteApplications
                  ? [
                      {
                        label: "Promote to Merchant",
                        kind: "promote",
                        disabled: Boolean(localApplication.promoteDisabledReason),
                        disabledReason:
                          localApplication.promoteDisabledReason ?? undefined
                      }
                    ]
                  : []),
              {
                label: "Reassign Assignee",
                kind: "modify_responsibility",
                disabled: !canReassignAssignee,
                disabledReason: canReassignAssignee
                  ? undefined
                  : localApplication.archivedAt
                    ? activeActionDisabledReason ?? undefined
                    : "Only an Admin can reassign an Application"
              },
              {
                label: "Update Waiting On",
                kind: "modify_responsibility",
                disabled: !canUpdateWaitingOn,
                disabledReason: canUpdateWaitingOn
                  ? undefined
                  : localApplication.archivedAt
                    ? activeActionDisabledReason ?? undefined
                    : "Only an Admin, durable Owner, or current Assignee can update Waiting On"
              },
              {
                label: "Edit operational details",
                kind: "modify_operational_details",
                disabled: !localApplication.canEditOperationalDetails,
                disabledReason: localApplication.canEditOperationalDetails
                  ? undefined
                  : localApplication.archivedAt
                    ? activeActionDisabledReason ?? undefined
                    : "Only an Admin, durable Owner, or current Assignee can edit operational details"
              }
            ]
          : [
              {
                label: "Archived Application",
                kind: "status",
                disabled: true,
                disabledReason: activeActionDisabledReason ?? undefined
              }
            ])
      ],
      limits: {
        documentRequestsLimit: ASSISTANT_DOCUMENT_REQUEST_LIMIT,
        documentRequestsTotal: cappedDocuments.total,
        filesPerRequestLimit: ASSISTANT_FILES_PER_REQUEST_LIMIT,
        truncated:
          cappedDocuments.truncated ||
          allDocuments.some(
            (document) => document.files.length > ASSISTANT_FILES_PER_REQUEST_LIMIT
          )
      }
    });
  }, [active, localApplication, visibleSections]);

  useAssistantPageContextRegistration(pageContext);

	  useEffect(() => {
    captureWorkflowEvent("workflow_application_opened", {
      workflow_area: "internal_application",
      route: "/applications/[id]",
      application_id: application.id,
      package_key: application.packageName,
      source_type: application.sourceLabel,
      status: application.status,
    });
  }, [
    application.id,
    application.packageName,
    application.sourceLabel,
    application.status,
  ]);

  useEffect(() => {
    setLocalDetailSections(application.detailSections);
    setLocalBankDetails(application.bankDetails);
    setEditingSection(null);
    setDraftRows([]);
    setOwnerIdentityDraft(EMPTY_OWNER_IDENTITY_DRAFT);
    setOwnerIdentityFieldErrors({});
    setSectionFieldErrors({});
    setSectionSavePending(false);
    setBankEditing(false);
    setBankDraft(EMPTY_BANK_DRAFT);
    setLocalFeedback(null);
    setMobileFooterFeedback(null);
  }, [application]);

  function addLocalNote(note: ApplicationDetailNote) {
    confirmNote(note);
    router.refresh();
  }

  useEffect(() => {
    if (
      (!localApplication.showBankTab && active === "bank") ||
      (!localApplication.showPricingTab && active === "pricing") ||
      (!localApplication.isFiserv && active === "equipment")
    ) {
      setActive("overview");
    }
  }, [
    active,
    localApplication.isFiserv,
    localApplication.showBankTab,
    localApplication.showPricingTab
  ]);

  function startSectionEdit(id: ApplicationDetailSectionDataId) {
    if (localApplication.archivedAt) {
      setLocalFeedback({
        message: "Archived Applications are preserved for history. Active edits are unavailable.",
        tone: "amber"
      });
      return;
    }

    captureWorkflowEvent("workflow_application_edit_started", {
      workflow_area: "internal_application",
      route: "/applications/[id]",
      application_id: application.id,
      package_key: application.packageName,
      source_type: application.sourceLabel,
      status: application.status,
      step_key: id,
    });
    setExpectedAnswers(application.currentAnswers);
    setExpectedSubmissionId(application.acceptedSubmissionId ?? null);
    setExpectedSigningAuthority(application.signingWriteAuthority);
    setEditingSection(id);
    setDraftRows(localDetailSections[id].map((row) => ({ ...row })));
    setOwnerIdentityDraft(EMPTY_OWNER_IDENTITY_DRAFT);
    setOwnerIdentityFieldErrors({});
    setSectionFieldErrors({});
    setBankEditing(false);
    setLocalFeedback(null);
  }

  function setDraftRowsForSectionEdit(rows: ApplicationDetailDataRow[]) {
    const changedBlankRowKeys = rows
      .filter((row) => {
        const currentRow = draftRows.find(
          (candidate) => getRowKey(candidate) === getRowKey(row)
        );

        return (
          currentRow &&
          (currentRow.value ?? "") !== (row.value ?? "") &&
          !(row.value ?? "").trim()
        );
      })
      .map(getRowKey);

    setDraftRows(rows);
    if (changedBlankRowKeys.length > 0) {
      setSectionFieldErrors((currentErrors) => {
        const nextErrors = { ...currentErrors };

        for (const rowKey of changedBlankRowKeys) {
          delete nextErrors[rowKey];
        }

        return nextErrors;
      });
    }
    setLocalFeedback(null);
  }

  function setOwnerIdentityDraftValue(
    fieldKey: OwnerIdentityFieldKey,
    value: string
  ) {
    const nextValue =
      fieldKey === "ssn" ? getDigitsOnly(value).slice(0, 9) : value;

    setOwnerIdentityDraft((currentDraft) => ({
      ...currentDraft,
      [fieldKey]: nextValue
    }));
    setOwnerIdentityFieldErrors((currentErrors) => ({
      ...currentErrors,
      [fieldKey]: undefined
    }));
    setLocalFeedback(null);
  }

  async function saveSectionEdit() {
    if (!editingSection) {
      return;
    }

    if (localApplication.archivedAt) {
      setEditingSection(null);
      setDraftRows([]);
      setLocalFeedback({
        message: "Archived Applications are preserved for history. Active edits are unavailable.",
        tone: "amber"
      });
      return;
    }

    const changedFieldCount = getChangedDraftRowCount(
      localDetailSections[editingSection],
      draftRows
    );
    captureWorkflowEvent("workflow_application_save_attempted", {
      workflow_area: "internal_application",
      route: "/applications/[id]",
      application_id: application.id,
      changed_field_count: changedFieldCount,
      package_key: application.packageName,
      source_type: application.sourceLabel,
      status: application.status,
      step_key: editingSection,
    });
    const ownerIdentityReplacementFields =
      editingSection === "owners"
        ? getOwnerIdentityReplacementFields(localApplication)
        : [];
    const ownerIdentityFieldsToSave =
      ownerIdentityReplacementFields.length > 0
        ? ownerIdentityReplacementFields.map((field) => ({
            fieldKey: field.fieldKey,
            value: ownerIdentityDraft[field.fieldKey]
          })).filter(({ value }) => value.trim().length > 0)
        : [];
    const nextOwnerIdentityFieldErrors =
      ownerIdentityFieldsToSave.reduce<
        Partial<Record<OwnerIdentityFieldKey, string>>
      >((errors, field) => {
        const error = getOwnerIdentityFieldClientError(field);

        return error
          ? {
              ...errors,
              [field.fieldKey]: error
            }
          : errors;
      }, {});

    if (Object.keys(nextOwnerIdentityFieldErrors).length > 0) {
      captureWorkflowEvent("workflow_application_save_blocked", {
        workflow_area: "internal_application",
        route: "/applications/[id]",
        application_id: application.id,
        blocker_code: "validation_failed",
        package_key: application.packageName,
        response_status: "blocked",
        source_type: application.sourceLabel,
        status: application.status,
        step_key: editingSection,
      });
      setOwnerIdentityFieldErrors(nextOwnerIdentityFieldErrors);
      setLocalFeedback({
        message: "Check the owner identity replacement values.",
        tone: "amber"
      });
      return;
    }

    setSectionSavePending(true);
    const result = await updateStandardPreApplicationDraftSection({
      applicationId: application.id,
      section: editingSection,
      expectedAnswers,
      expectedSubmissionId,
      expectedSigningAuthority,
      rows: draftRows
        .filter((row) => !isOwnerIdentityRow(row))
        .map((row) => ({
          fieldKey: row.fieldKey,
          label: row.label,
          value: row.value ?? ""
        }))
    }).catch(() => ({
      error: "Unable to save draft values right now.",
      fieldErrors: {}
    }));

    if (Object.keys(result.fieldErrors).length > 0) {
      setSectionSavePending(false);
      captureWorkflowEvent("workflow_application_save_blocked", {
        workflow_area: "internal_application",
        route: "/applications/[id]",
        application_id: application.id,
        blocker_code: "validation_failed",
        package_key: application.packageName,
        response_status: "blocked",
        source_type: application.sourceLabel,
        status: application.status,
        step_key: editingSection,
      });
      setSectionFieldErrors(result.fieldErrors);
      setLocalFeedback({
        message: "Check the highlighted draft values.",
        tone: "amber"
      });
      return;
    }

    if (result.error) {
      setSectionSavePending(false);
      captureWorkflowEvent("workflow_application_save_blocked", {
        workflow_area: "internal_application",
        route: "/applications/[id]",
        application_id: application.id,
        blocker_code: "server_error",
        package_key: application.packageName,
        response_status: "blocked",
        source_type: application.sourceLabel,
        status: application.status,
        step_key: editingSection,
      });
      setLocalFeedback({ message: result.error, tone: "amber" });
      return;
    }

    if ("currentAnswers" in result && result.currentAnswers) setExpectedAnswers(result.currentAnswers);

    const ownerIdentitySummaries: Array<
      NonNullable<
        UpdateApplicationOwnerIdentityFieldResult["ownerIdentitySummary"]
      >
    > = [];

    for (const ownerIdentityField of ownerIdentityFieldsToSave) {
      const ownerIdentityResult: UpdateApplicationOwnerIdentityFieldResult =
        await updateApplicationOwnerIdentityField({
          applicationId: application.id,
          ownerIndex: 0,
          fieldKey: ownerIdentityField.fieldKey,
          value: ownerIdentityField.value
        }).catch(() => ({
          error:
            "Owner identity information could not be saved securely. Please try again.",
          fieldErrors: {},
          ownerIdentitySummary: null
        }));

      if (ownerIdentityResult.fieldErrors.value) {
        setSectionSavePending(false);
        captureWorkflowEvent("workflow_application_save_blocked", {
          workflow_area: "internal_application",
          route: "/applications/[id]",
          application_id: application.id,
          blocker_code: "validation_failed",
          package_key: application.packageName,
          response_status: "blocked",
          source_type: application.sourceLabel,
          status: application.status,
          step_key: editingSection,
        });
        setOwnerIdentityFieldErrors({
          [ownerIdentityField.fieldKey]: ownerIdentityResult.fieldErrors.value
        });
        setLocalFeedback({
          message: "Check the owner identity replacement values.",
          tone: "amber"
        });
        return;
      }

      if (ownerIdentityResult.error || !ownerIdentityResult.ownerIdentitySummary) {
        setSectionSavePending(false);
        captureWorkflowEvent("workflow_application_save_blocked", {
          workflow_area: "internal_application",
          route: "/applications/[id]",
          application_id: application.id,
          blocker_code: "server_error",
          package_key: application.packageName,
          response_status: "blocked",
          source_type: application.sourceLabel,
          status: application.status,
          step_key: editingSection,
        });
        setLocalFeedback({
          message:
            ownerIdentityResult.error ??
            "Owner identity information could not be saved securely.",
          tone: "amber"
        });
        return;
      }

      ownerIdentitySummaries.push(ownerIdentityResult.ownerIdentitySummary);
    }

    setSectionSavePending(false);
    let savedDisplayRows = getSavedSectionDisplayRows(
      editingSection,
      draftRows
    );

    ownerIdentitySummaries.forEach((summary) => {
      savedDisplayRows = updateOwnerIdentityRowWithSummary(
        savedDisplayRows,
        summary
      );
    });

    setLocalDetailSections((currentSections) => ({
      ...currentSections,
      [editingSection]: savedDisplayRows
    }));
    if (editingSection === "bank") {
      setLocalBankDetails({
        provided: hasAnyRowValue(savedDisplayRows),
        rows: savedDisplayRows
      });
    }
    captureWorkflowEvent("workflow_application_save_succeeded", {
      workflow_area: "internal_application",
      route: "/applications/[id]",
      application_id: application.id,
      changed_field_count: changedFieldCount,
      package_key: application.packageName,
      response_status: "success",
      source_type: application.sourceLabel,
      status: application.status,
      step_key: editingSection,
    });
    setEditingSection(null);
    setDraftRows([]);
    setOwnerIdentityDraft(EMPTY_OWNER_IDENTITY_DRAFT);
    setOwnerIdentityFieldErrors({});
    setSectionFieldErrors({});
    setLocalFeedback({
      message: "Draft values saved to this application.",
      tone: "teal"
    });
  }

  function cancelSectionEdit() {
    setEditingSection(null);
    setDraftRows([]);
    setOwnerIdentityDraft(EMPTY_OWNER_IDENTITY_DRAFT);
    setOwnerIdentityFieldErrors({});
    setSectionFieldErrors({});
    setSectionSavePending(false);
  }

  function startBankEdit() {
    if (localApplication.archivedAt) {
      setLocalFeedback({
        message: "Archived Applications are preserved for history. Active edits are unavailable.",
        tone: "amber"
      });
      return;
    }

    setBankEditing(true);
    setBankDraft(EMPTY_BANK_DRAFT);
    setEditingSection(null);
    setLocalFeedback(null);
  }

  function saveBankEdit() {
    if (localApplication.archivedAt) {
      setBankEditing(false);
      setLocalFeedback({
        message: "Archived Applications are preserved for history. Active edits are unavailable.",
        tone: "amber"
      });
      return;
    }

    setLocalBankDetails({
      provided: true,
      rows: getLocalBankRows(bankDraft)
    });
    setBankEditing(false);
    setBankDraft(EMPTY_BANK_DRAFT);
  }

  function cancelBankEdit() {
    setBankEditing(false);
    setBankDraft(EMPTY_BANK_DRAFT);
  }

  function setLocalMobileFooterFeedback(
    message: string,
    tone: Tone = "blue"
  ) {
    setMobileFooterFeedback({ message, tone });
  }

  const goToDocuments = () => {
    setLocalFeedback(null);
    router.push(`/documents/${localApplication.id}`);
  };

  async function handleMobileCopyCompletionLink() {
    if (localApplication.archivedAt || localApplication.completionLinkUnavailable) {
      setLocalMobileFooterFeedback(
        "Archived Applications are preserved for history. Completion links are unavailable.",
        "amber"
      );
      return;
    }

    if (localApplication.canEnsureFullStandardCompletionLink) {
      try {
        setMobileCopyPending(true);
        const result = await ensureFullStandardCompletionLinkAction({
          applicationId: localApplication.id,
        });

        if (!result.url) {
          setLocalMobileFooterFeedback(
            "Setup is saved. The merchant link hasn't been prepared yet.",
            "blue",
          );
        } else {
          setLocalFullStandardFlowState({
            state: "link_available",
            url: result.url,
          });
        }
      } catch {
        setLocalMobileFooterFeedback(
          "Setup is saved. The merchant link hasn't been prepared yet.",
          "blue",
        );
      } finally {
        router.refresh();
        setMobileCopyPending(false);
      }
      return;
    }

    const completionLink = localApplication.completionLinkLabel.trim();
    const usesFullStandardEnsure =
      localApplication.hasApplicationDetailCompletionLink;

    if (
      isCopyableCompletionLink(completionLink) ||
      usesFullStandardEnsure
    ) {
      try {
        setMobileCopyPending(true);
        const linkToCopy = usesFullStandardEnsure
          ? (
              await ensureFullStandardCompletionLinkAction({
                applicationId: localApplication.id,
              })
            ).url
          : completionLink;

        if (!linkToCopy) {
          setLocalMobileFooterFeedback(
            "Merchant completion link is not available for this application.",
            "amber"
          );
          return;
        }

        try {
          await navigator.clipboard.writeText(linkToCopy);
        } catch {
          setLocalMobileFooterFeedback(
            "Link created, but your browser blocked copying. Try Copy link again or copy the URL above.",
            "amber"
          );
          return;
        }
        captureWorkflowEvent("workflow_completion_link_copied", {
          workflow_area: "internal_application",
          route: "/applications/[id]",
          application_id: localApplication.id,
          package_key: localApplication.packageName,
          link_type: "packet_completion",
          response_status: "success",
          source_type: localApplication.sourceLabel,
        });
        setLocalMobileFooterFeedback(
          "Completion link copied locally for this page session.",
          "teal"
        );
        return;
      } catch {
        setLocalMobileFooterFeedback(
          "Copy is available visually here, but clipboard access was blocked.",
          "amber"
        );
        return;
      } finally {
        if (usesFullStandardEnsure) {
          router.refresh();
        }
        setMobileCopyPending(false);
      }
    }

    setLocalMobileFooterFeedback("Completion link is not available yet.", "amber");
  }


  const isWorkspaceOnlyNarrow =
    hasMeasuredWorkspaceWidth && isWorkspaceNarrow && !isViewportNarrow;
  const workspaceFooterStyle =
    isWorkspaceOnlyNarrow && workspaceRect
      ? { left: workspaceRect.left, width: workspaceRect.width }
      : undefined;
  const sectionTabsId = useId();
  const workspaceFooterFeedbackStyle =
    isWorkspaceOnlyNarrow && workspaceRect
      ? {
          left: workspaceRect.left + 16,
          width: Math.max(workspaceRect.width - 32, 0)
        }
      : undefined;
  const mobileLinkPending =
    mobileCopyPending || activeFullStandardFlow?.state === "preparing";

  return (
    <main ref={containerRef} className="min-h-full bg-[#FCFCFD] text-[#172033]">
      <AppHeader
        application={application}
      />
      {localApplication.archivedAt ? <ArchivedApplicationBanner /> : null}

      {!hasMeasuredWorkspaceWidth || !isWorkspaceNarrow ? (
        <div className={cn(!hasMeasuredWorkspaceWidth && "hidden lg:block")}>
          <div className="mx-auto max-w-[1100px] px-6 pb-16 pt-5">
            <DesktopTabs
              id={sectionTabsId}
              active={active}
              setActive={setActive}
              application={localApplication}
            />
            <div className="grid grid-cols-[1fr_320px] gap-6 pt-5">
              <div
                role="tabpanel"
                id={`${sectionTabsId}-panel`}
                aria-labelledby={`${sectionTabsId}-tab-${active}`}
                tabIndex={0}
                className="min-w-0"
              >
                <SectionCard
                  noteDraft={noteDraft}
                  active={active}
                  application={localApplication}
                  status={localApplication.progressStatusLabel}
                  fullStandardSetupPreparing={activeFullStandardFlow?.state === "preparing"}
                  onFullStandardSetupConfirmed={() =>
                    setLocalFullStandardFlowState({ state: "preparing" })
                  }
                  onFullStandardLinkPreparationFinished={setLocalFullStandardFlowState}
                  onCompletionLinkConfirmed={(url) =>
                    setLocalFullStandardFlowState({ state: "link_available", url })
                  }
                  editingSection={editingSection}
                  draftRows={draftRows}
                  savingSection={sectionSavePending}
                  ownerIdentityDraft={ownerIdentityDraft}
                  ownerIdentityFieldErrors={ownerIdentityFieldErrors}
                  sectionFieldErrors={sectionFieldErrors}
                  onStartSectionEdit={startSectionEdit}
                  onDraftRowsChange={setDraftRowsForSectionEdit}
                  onOwnerIdentityDraftChange={setOwnerIdentityDraftValue}
                  onSaveSection={saveSectionEdit}
                  onCancelSection={cancelSectionEdit}
                  bankEditing={bankEditing}
                  bankDraft={bankDraft}
                  onStartBankEdit={startBankEdit}
                  onBankDraftChange={setBankDraft}
                  onSaveBank={saveBankEdit}
                  onCancelBank={cancelBankEdit}
                  onManageDocuments={goToDocuments}
                  onNoteCreated={addLocalNote}
                />
                {localFeedback ? (
                  <div
                    className={cn(
                      "mt-3 flex items-start gap-2 rounded-[8px] px-3 py-2.5 text-[11.5px] leading-relaxed",
                      PILL[localFeedback.tone]
                    )}
                  >
                    <StatusDot tone={localFeedback.tone} />
                    <span>{localFeedback.message}</span>
                  </div>
                ) : null}
              </div>
              <aside>
                <Rail application={localApplication} />
              </aside>
            </div>
          </div>
        </div>
      ) : null}

      {!hasMeasuredWorkspaceWidth || isWorkspaceNarrow ? (
        <div className={cn(!hasMeasuredWorkspaceWidth && "lg:hidden")}>
        <div className="px-4 pb-28 pt-4">
          <div className="sticky top-0 z-[4] -mx-4 mb-4 border-b border-[#EEF2F6] bg-[#FCFCFD]/95 px-4 py-2 backdrop-blur">
            <label className="sr-only" htmlFor="section-jump">
              Jump to section
            </label>
            <div className="relative">
              <select
                id="section-jump"
                value={active}
                onChange={(event) => setActive(event.target.value as SectionId)}
                className="w-full appearance-none rounded-[9px] border border-[#DCE3EA] bg-white py-2.5 pl-3.5 pr-9 text-[13px] font-medium text-[#172033]"
              >
                {visibleSections.map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-[#94A3B8]"
                strokeWidth={2}
              />
            </div>
          </div>

          <div className="space-y-4">
            <SectionCard
                  noteDraft={noteDraft}
                active={active}
                application={localApplication}
                status={localApplication.progressStatusLabel}
              fullStandardSetupPreparing={activeFullStandardFlow?.state === "preparing"}
              onFullStandardSetupConfirmed={() =>
                setLocalFullStandardFlowState({ state: "preparing" })
              }
              onFullStandardLinkPreparationFinished={setLocalFullStandardFlowState}
              onCompletionLinkConfirmed={(url) =>
                setLocalFullStandardFlowState({ state: "link_available", url })
              }
              editingSection={editingSection}
              draftRows={draftRows}
              savingSection={sectionSavePending}
              ownerIdentityDraft={ownerIdentityDraft}
              ownerIdentityFieldErrors={ownerIdentityFieldErrors}
              sectionFieldErrors={sectionFieldErrors}
              onStartSectionEdit={startSectionEdit}
              onDraftRowsChange={setDraftRowsForSectionEdit}
              onOwnerIdentityDraftChange={setOwnerIdentityDraftValue}
              onSaveSection={saveSectionEdit}
              onCancelSection={cancelSectionEdit}
              bankEditing={bankEditing}
              bankDraft={bankDraft}
              onStartBankEdit={startBankEdit}
              onBankDraftChange={setBankDraft}
              onSaveBank={saveBankEdit}
              onCancelBank={cancelBankEdit}
              onManageDocuments={goToDocuments}
              onNoteCreated={addLocalNote}
            />
            {localFeedback ? (
              <div
                className={cn(
                  "flex items-start gap-2 rounded-[8px] px-3 py-2.5 text-[11.5px] leading-relaxed",
                  PILL[localFeedback.tone]
                )}
              >
                <StatusDot tone={localFeedback.tone} />
                <span>{localFeedback.message}</span>
              </div>
            ) : null}
            {active === "overview" ? <Rail application={localApplication} /> : null}
          </div>
        </div>

        {mobileFooterFeedback ? (
          <div
            className={cn(
              "fixed bottom-[72px] z-30 flex items-start gap-2 rounded-[8px] px-3 py-2.5 text-[11.5px] leading-relaxed shadow-[0_8px_28px_-12px_rgba(16,24,40,0.28)]",
              !isWorkspaceOnlyNarrow && "inset-x-4",
              PILL[mobileFooterFeedback.tone]
            )}
            style={workspaceFooterFeedbackStyle}
          >
            <StatusDot tone={mobileFooterFeedback.tone} />
            <span>{mobileFooterFeedback.message}</span>
          </div>
        ) : null}

        <div
          className={cn(
            "fixed bottom-0 z-30 grid items-center gap-2 border-t border-[#E8EDF2] bg-white px-4 py-3",
            !isWorkspaceOnlyNarrow && "inset-x-0"
          )}
          style={workspaceFooterStyle}
        >
          {localApplication.view === "draft" ? (
            <PrimaryButton
              icon={mobileLinkPending
                ? Loader2
                : localApplication.canEnsureFullStandardCompletionLink
                  ? LinkIcon
                  : Copy}
              iconClassName={mobileLinkPending ? "animate-spin" : undefined}
              full
              disabled={Boolean(localApplication.archivedAt) || localApplication.completionLinkUnavailable || mobileLinkPending}
              onClick={handleMobileCopyCompletionLink}
            >
              {mobileLinkPending
                ? localApplication.canEnsureFullStandardCompletionLink ||
                  activeFullStandardFlow?.state === "preparing"
                  ? "Preparing merchant link…"
                  : "Copying"
                : localApplication.canEnsureFullStandardCompletionLink
                ? "Try again"
                : "Copy completion link"}
            </PrimaryButton>
          ) : (
            <Link href={`/applications/${application.id}/details`} className="text-[#0F766E]">Review details</Link>
          )}
        </div>
      </div>
      ) : null}
    </main>
  );
}
