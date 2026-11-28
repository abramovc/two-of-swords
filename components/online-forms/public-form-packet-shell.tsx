"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { PublicFormBankStep } from "@/components/online-forms/public-form-bank-step";
import { PublicFormBusinessStep } from "@/components/online-forms/public-form-business-step";
import {
  hasRequiredPublicFormDocuments,
  PublicFormDocumentsStep,
} from "@/components/online-forms/public-form-documents-step";
import { PublicFormHeader } from "@/components/online-forms/public-form-header";
import { PublicFormHelpCopy } from "@/components/online-forms/public-form-help-copy";
import { PublicFormOwnersStep } from "@/components/online-forms/public-form-owners-step";
import type { PublicSubmissionOwnerIdentityFieldSummary } from "@/components/online-forms/public-owner-identity-summary";
import { PublicFormProcessingStep } from "@/components/online-forms/public-form-processing-step";
import { PublicFormProgress } from "@/components/online-forms/public-form-progress";
import { PublicFormReviewStep } from "@/components/online-forms/public-form-review-step";
import type {
  PublicSubmissionSession,
  PublicSubmissionBankAccountMaskedSummary,
} from "@/db/schema";
import type { PublicSubmissionDocumentSummary } from "@/modules/online-forms/document-storage";
import type { PublicFormRequestedDocument } from "@/modules/online-forms/public-requested-documents";
import {
  getFiservDraftData,
} from "@/modules/applications/fiserv-draft";
import { validateFiservPublicDraftSection } from "@/modules/applications/fiserv-v2-field-validation";
import {
  getStandardPublicFormFieldNamesByValidationGroup,
  getStandardRequiredPublicFormFieldNames,
} from "@/modules/applications/standard-pre-application-field-contract";
import { validateStandardPublicDraftSection } from "@/modules/applications/standard-pre-application-field-validation";
import { isPacketCompletionContextKey } from "@/modules/online-forms/public-paths";
import type { PublicFormContact } from "@/modules/online-forms/public-contact";
import {
  getInitialPublicFormResumeStep,
  type PublicFormResumeStep,
} from "@/modules/online-forms/public-form-resume-routing";
import { getPublicFormPacketSteps } from "@/modules/online-forms/public-form-packet-steps";
import type { FiservPublicPricingDisclosure } from "@/modules/pricing/fiserv-v2-pricing-contract";
import {
  captureWorkflowEvent,
  getPublicFormRouteTemplate,
  getSizeBucket,
} from "@/modules/workflow/client-analytics";

type PublicFormPacketShellProps = {
  form: {
    slug: string;
    productType: string;
    packetPackage: string;
    pricingMode?: string | null;
    selectedPricingTemplateKey?: string | null;
    pricingData?: Record<string, unknown> | null;
    signatureRequired?: boolean | null;
    isApplicationDetailFullStandard?: boolean;
    publicContact?: PublicFormContact | null;
  };
  currentSession: Pick<
    PublicSubmissionSession,
    "status" | "email" | "autosaveData"
  >;
  showBusinessSavedMessage: boolean;
  showOwnersSavedMessage: boolean;
  showProcessingSavedMessage: boolean;
  showBankSavedMessage: boolean;
  bankSummary: PublicSubmissionBankAccountMaskedSummary | null;
  ownerIdentitySummaries: PublicSubmissionOwnerIdentityFieldSummary[];
  documentSummaries: PublicSubmissionDocumentSummary[];
  showPricing: boolean;
  fiservPricingDisclosure: FiservPublicPricingDisclosure | null;
  reviewLinks: PublicFormReviewLink[];
  showReviewLinks: boolean;
  requestedDocuments: PublicFormRequestedDocument[];
  showRequestedDocuments: boolean;
  startAtBusiness?: boolean;
};

type PublicFormReviewLink = {
  linkKey: string;
  label: string;
  url: string | null;
  requiredForReview: boolean;
};

type PacketStepId = PublicFormResumeStep;
type IntermediateSaveStepId = Extract<
  PacketStepId,
  "business" | "owners" | "processing" | "bank"
>;

const RETURN_TO_REVIEW_AFTER_SAVE_KEY =
  "tennickels.publicForm.returnToReviewAfterSave";
const REQUIRED_BUSINESS_FIELDS = [
  "legalName",
  "entityType",
  "industry",
  "streetAddress",
  "city",
  "state",
  "zip",
  "phone",
  "email",
];
const REQUIRED_STANDARD_BUSINESS_FIELDS =
  getStandardRequiredPublicFormFieldNames("business");
const REQUIRED_OWNER_FIELDS = [
  "fullName",
  "title",
  "email",
  "phone",
  "ownershipPct",
  "country",
];
const REQUIRED_STANDARD_OWNER_FIELDS =
  getStandardRequiredPublicFormFieldNames("owner");
const REQUIRED_PROCESSING_FIELDS = [
  "monthlyVolume",
  "averageTicket",
  "highestTicket",
  "cardPresent",
  "cardNotPresent",
  "motoKeyed",
  "productsServices",
  "refundPolicy",
  "fulfillmentTiming",
  "usesTppCardholderData",
];
const REQUIRED_STANDARD_PROCESSING_FIELDS =
  getStandardRequiredPublicFormFieldNames("processing");
const AMOUNT_PROCESSING_FIELDS = [
  "monthlyVolume",
  "averageTicket",
  "highestTicket",
];
const AMOUNT_STANDARD_PROCESSING_FIELDS =
  getStandardPublicFormFieldNamesByValidationGroup("processing", "amount");
const PERCENTAGE_PROCESSING_FIELDS = [
  "cardPresent",
  "cardNotPresent",
  "motoKeyed",
];
const PAYMENT_MIX_PROCESSING_FIELDS = [
  "cardPresent",
  "cardNotPresent",
  "motoKeyed",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getStringValue(data: Record<string, unknown>, fieldName: string) {
  const value = data[fieldName];

  return typeof value === "string" ? value.trim() : "";
}

function isStandardPreApplicationPacket(packetPackage: string) {
  return packetPackage === "pre_application";
}

function isFiservPacket(packetPackage: string) {
  return packetPackage === "fiserv";
}

function getRequiredBusinessFields(packetPackage: string) {
  return isStandardPreApplicationPacket(packetPackage)
    ? REQUIRED_STANDARD_BUSINESS_FIELDS
    : REQUIRED_BUSINESS_FIELDS;
}

function getRequiredOwnerFields(packetPackage: string) {
  return isStandardPreApplicationPacket(packetPackage)
    ? REQUIRED_STANDARD_OWNER_FIELDS
    : REQUIRED_OWNER_FIELDS;
}

function hasOwnerIdentityDateOfBirth(
  ownerIdentitySummaries: PublicSubmissionOwnerIdentityFieldSummary[],
) {
  return ownerIdentitySummaries.some(
    (summary) =>
      summary.ownerIndex === 0 && summary.fieldKey === "date_of_birth",
  );
}

function getStandardOwnerDraftFieldErrors(
  autosaveData: Record<string, unknown>,
) {
  const fieldErrors = validateStandardPublicDraftSection({
    section: "owner",
    source: autosaveData,
  }).fieldErrors;

  delete fieldErrors.dateOfBirth;

  return fieldErrors;
}

function getRequiredProcessingFields(packetPackage: string) {
  return isStandardPreApplicationPacket(packetPackage)
    ? REQUIRED_STANDARD_PROCESSING_FIELDS
    : REQUIRED_PROCESSING_FIELDS;
}

function getAmountProcessingFields(packetPackage: string) {
  return isStandardPreApplicationPacket(packetPackage)
    ? AMOUNT_STANDARD_PROCESSING_FIELDS
    : AMOUNT_PROCESSING_FIELDS;
}

function hasRequiredStringValues(
  data: Record<string, unknown>,
  fieldNames: string[],
) {
  return fieldNames.every((fieldName) => getStringValue(data, fieldName));
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isNumericishAmount(value: string) {
  const normalizedValue = value.replace(/[$,\s]/g, "");

  return /^\d+(\.\d{1,2})?$/.test(normalizedValue);
}

function getReturnToReviewStorageValue(formSlug: string) {
  return `review:${formSlug}`;
}

function setReturnToReviewAfterSaveMarker(formSlug: string) {
  try {
    window.sessionStorage.setItem(
      RETURN_TO_REVIEW_AFTER_SAVE_KEY,
      getReturnToReviewStorageValue(formSlug),
    );
  } catch {
    // If sessionStorage is unavailable, the normal step routing still applies.
  }
}

function consumeReturnToReviewAfterSaveMarker(formSlug: string) {
  try {
    const expectedValue = getReturnToReviewStorageValue(formSlug);
    const currentValue = window.sessionStorage.getItem(
      RETURN_TO_REVIEW_AFTER_SAVE_KEY,
    );

    if (currentValue !== expectedValue) {
      return false;
    }

    window.sessionStorage.removeItem(RETURN_TO_REVIEW_AFTER_SAVE_KEY);
    return true;
  } catch {
    return false;
  }
}

function clearReturnToReviewAfterSaveMarker(formSlug: string) {
  try {
    if (
      window.sessionStorage.getItem(RETURN_TO_REVIEW_AFTER_SAVE_KEY) ===
      getReturnToReviewStorageValue(formSlug)
    ) {
      window.sessionStorage.removeItem(RETURN_TO_REVIEW_AFTER_SAVE_KEY);
    }
  } catch {
    // If sessionStorage is unavailable, there is no marker to clear.
  }
}

function shouldReturnToReviewAfterSavedStep({
  formSlug,
  hasSavedStepMessage,
}: {
  formSlug: string;
  hasSavedStepMessage: boolean;
}) {
  return hasSavedStepMessage
    ? consumeReturnToReviewAfterSaveMarker(formSlug)
    : false;
}

function isValidPercentage(value: string) {
  if (!/^\d{1,3}$/.test(value)) {
    return false;
  }

  const numericValue = Number(value);

  return numericValue >= 0 && numericValue <= 100;
}

function isValidOwnershipPercentage(value: string) {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(value)) {
    return false;
  }

  const numericValue = Number(value);

  return numericValue >= 0 && numericValue <= 100;
}

function hasValidPaymentMixTotal(processing: Record<string, unknown>) {
  if (
    !PAYMENT_MIX_PROCESSING_FIELDS.every((fieldName) =>
      getStringValue(processing, fieldName),
    )
  ) {
    return false;
  }

  if (
    !PAYMENT_MIX_PROCESSING_FIELDS.every((fieldName) =>
      isValidPercentage(getStringValue(processing, fieldName)),
    )
  ) {
    return false;
  }

  const total = PAYMENT_MIX_PROCESSING_FIELDS.reduce(
    (currentTotal, fieldName) =>
      currentTotal + Number(getStringValue(processing, fieldName)),
    0,
  );

  return total === 100;
}

function hasSavedBusinessInfo(
  autosaveData: Record<string, unknown>,
  packetPackage: string,
) {
  if (isFiservPacket(packetPackage)) {
    const fiservDraft = getFiservDraftData(autosaveData);
    const business = fiservDraft.business;
    const validation = validateFiservPublicDraftSection({
      source: fiservDraft,
      section: "business",
    });

    return Object.keys(validation.fieldErrors).length === 0 && isValidEmail(business.email);
  }

  if (isStandardPreApplicationPacket(packetPackage)) {
    return (
      Object.keys(
        validateStandardPublicDraftSection({
          section: "business",
          source: autosaveData,
        }).fieldErrors,
      ).length === 0
    );
  }

  if (!isRecord(autosaveData.business)) {
    return false;
  }

  const email = getStringValue(autosaveData.business, "email");

  return (
    hasRequiredStringValues(
      autosaveData.business,
      getRequiredBusinessFields(packetPackage),
    ) &&
    (!isStandardPreApplicationPacket(packetPackage)
      ? isValidEmail(email)
      : true)
  );
}

function hasSavedOwnersInfo(
  autosaveData: Record<string, unknown>,
  packetPackage: string,
  ownerIdentitySummaries: PublicSubmissionOwnerIdentityFieldSummary[] = [],
) {
  if (isFiservPacket(packetPackage)) {
    const fiservDraft = getFiservDraftData(autosaveData);
    const owner = fiservDraft.owners[0];
    const validation = validateFiservPublicDraftSection({
      source: fiservDraft,
      section: "owner",
    });
    const hasDateOfBirth = hasOwnerIdentityDateOfBirth(ownerIdentitySummaries);
    const hasSsn = ownerIdentitySummaries.some(
      (summary) => summary.ownerIndex === 0 && summary.fieldKey === "ssn",
    );

    return (
      Object.keys(validation.fieldErrors).length === 0 &&
      isValidEmail(owner.email) &&
      isValidOwnershipPercentage(owner.ownershipPct) &&
      hasDateOfBirth &&
      hasSsn
    );
  }

  if (isStandardPreApplicationPacket(packetPackage)) {
    return (
      Object.keys(getStandardOwnerDraftFieldErrors(autosaveData)).length === 0
    );
  }

  const owners = autosaveData.owners;

  if (!Array.isArray(owners) || !isRecord(owners[0])) {
    return false;
  }

  const email = getStringValue(owners[0], "email");

  return (
    hasRequiredStringValues(owners[0], getRequiredOwnerFields(packetPackage)) &&
    isValidEmail(email) &&
    isValidOwnershipPercentage(getStringValue(owners[0], "ownershipPct"))
  );
}

function hasSavedProcessingInfo(
  autosaveData: Record<string, unknown>,
  packetPackage: string,
) {
  if (isFiservPacket(packetPackage)) {
    const fiservDraft = getFiservDraftData(autosaveData);
    const validation = validateFiservPublicDraftSection({
      source: fiservDraft,
      section: "processing",
    });

    return Object.keys(validation.fieldErrors).length === 0;
  }

  if (isStandardPreApplicationPacket(packetPackage)) {
    return (
      Object.keys(
        validateStandardPublicDraftSection({
          section: "processing",
          source: autosaveData,
        }).fieldErrors,
      ).length === 0
    );
  }

  const processing = autosaveData.processing;

  if (!isRecord(processing)) {
    return false;
  }

  return (
    hasRequiredStringValues(
      processing,
      getRequiredProcessingFields(packetPackage),
    ) &&
    getAmountProcessingFields(packetPackage).every((fieldName) =>
      isNumericishAmount(getStringValue(processing, fieldName)),
    ) &&
    PERCENTAGE_PROCESSING_FIELDS.every((fieldName) =>
      isValidPercentage(getStringValue(processing, fieldName)),
    ) &&
    hasValidPaymentMixTotal(processing)
  );
}

function getReviewTargetStep({
  hasBusiness,
  hasOwners,
  hasProcessing,
  hasBank,
  requiresBank,
  hasDocumentsStep,
  documentsStepComplete,
}: {
  hasBusiness: boolean;
  hasOwners: boolean;
  hasProcessing: boolean;
  hasBank: boolean;
  requiresBank: boolean;
  hasDocumentsStep: boolean;
  documentsStepComplete: boolean;
}): PacketStepId {
  if (!hasBusiness) {
    return "business";
  }

  if (!hasOwners) {
    return "owners";
  }

  if (!hasProcessing) {
    return "processing";
  }

  if (requiresBank && !hasBank) {
    return "bank";
  }

  if (hasDocumentsStep && !documentsStepComplete) {
    return "documents";
  }

  return "review";
}

function getSavedStepTarget({
  showBusinessSavedMessage,
  showOwnersSavedMessage,
  showProcessingSavedMessage,
  showBankSavedMessage,
  hasBusiness,
  hasOwners,
  hasProcessing,
  hasBank,
  requiresBank,
  hasDocumentsStep,
  documentsStepComplete,
}: {
  showBusinessSavedMessage: boolean;
  showOwnersSavedMessage: boolean;
  showProcessingSavedMessage: boolean;
  showBankSavedMessage: boolean;
  hasBusiness: boolean;
  hasOwners: boolean;
  hasProcessing: boolean;
  hasBank: boolean;
  requiresBank: boolean;
  hasDocumentsStep: boolean;
  documentsStepComplete: boolean;
}): PacketStepId | null {
  if (showBusinessSavedMessage && hasBusiness) {
    return "owners";
  }

  if (showOwnersSavedMessage && hasOwners) {
    return "processing";
  }

  if (showProcessingSavedMessage && hasProcessing) {
    if (requiresBank && !hasBank) {
      return "bank";
    }

    return getReviewTargetStep({
      hasBusiness,
      hasOwners,
      hasProcessing,
      hasBank,
      requiresBank,
      hasDocumentsStep,
      documentsStepComplete,
    });
  }

  if (showBankSavedMessage && hasBank) {
    return getReviewTargetStep({
      hasBusiness,
      hasOwners,
      hasProcessing,
      hasBank,
      requiresBank,
      hasDocumentsStep,
      documentsStepComplete,
    });
  }

  return null;
}

function hasSavedBankInfo({
  bankSummary,
}: {
  bankSummary: PublicSubmissionBankAccountMaskedSummary | null;
}) {
  return Boolean(bankSummary);
}

function PublicFormContinuationIntro({
  email,
  onContinue,
}: {
  email: string | null;
  onContinue: () => void;
}) {
  return (
    <div className="p-5 sm:p-6">
      <div className="mb-6">
        <h2 className="mb-1 text-[18px] font-semibold tracking-[-0.01em] text-[#172033]">
          Continue your application
        </h2>
        <p className="text-[13px] leading-relaxed text-[#536170]">
          This link is connected to your saved application session.
          {email ? ` We have ${email} as the contact email.` : ""}
        </p>
      </div>

      <button
        type="button"
        onClick={onContinue}
        className="flex h-[48px] w-full items-center justify-center rounded-xl bg-[#0F766E] px-6 text-[15px] font-semibold text-white shadow-[0_2px_8px_rgba(15,118,110,0.20)] transition-colors hover:bg-[#0B5E59] sm:w-auto"
      >
        Continue application
      </button>
    </div>
  );
}

export function PublicFormPacketShell({
  form,
  currentSession,
  showBusinessSavedMessage,
  showOwnersSavedMessage,
  showProcessingSavedMessage,
  showBankSavedMessage,
  bankSummary,
  ownerIdentitySummaries,
  documentSummaries,
  showPricing,
  fiservPricingDisclosure,
  reviewLinks,
  showReviewLinks,
  requestedDocuments,
  showRequestedDocuments,
  startAtBusiness = false,
}: PublicFormPacketShellProps) {
  const requiresBank = !isStandardPreApplicationPacket(form.packetPackage);
  const [savedAutosaveData, setSavedAutosaveData] = useState(
    currentSession.autosaveData,
  );
  const [savedBankSummary, setSavedBankSummary] = useState(bankSummary);
  const [savedOwnerIdentitySummaries, setSavedOwnerIdentitySummaries] =
    useState(ownerIdentitySummaries);
  const hasBusiness = hasSavedBusinessInfo(
    savedAutosaveData,
    form.packetPackage,
  );
  const hasOwners = hasSavedOwnersInfo(
    savedAutosaveData,
    form.packetPackage,
    savedOwnerIdentitySummaries,
  );
  const hasProcessing = hasSavedProcessingInfo(
    savedAutosaveData,
    form.packetPackage,
  );
  const hasBank = hasSavedBankInfo({
    bankSummary: savedBankSummary,
  });
  const [savedDocumentSummaries, setSavedDocumentSummaries] =
    useState(documentSummaries);
  const [documentsStepVisited, setDocumentsStepVisited] = useState(false);
  const hasDocumentsStep =
    showRequestedDocuments && requestedDocuments.length > 0;
  const hasRequiredDocumentRequirements = requestedDocuments.some(
    (document) => document.required,
  );
  const hasRequiredDocuments = hasRequiredPublicFormDocuments({
    documentSummaries: savedDocumentSummaries,
    requestedDocuments,
    showRequestedDocuments,
  });
  const hasIncompleteRequiredDocuments =
    hasDocumentsStep &&
    hasRequiredDocumentRequirements &&
    !hasRequiredDocuments;
  const documentsStepComplete = hasDocumentsStep
    ? hasRequiredDocumentRequirements
      ? hasRequiredDocuments
      : documentsStepVisited
    : true;
  const stepRegionRef = useRef<HTMLDivElement>(null);
  const hasSavedStepMessage =
    showBusinessSavedMessage ||
    showOwnersSavedMessage ||
    showProcessingSavedMessage ||
    showBankSavedMessage;
  const initialReturnToReviewRef = useRef<boolean | null>(null);

  if (initialReturnToReviewRef.current === null) {
    initialReturnToReviewRef.current = shouldReturnToReviewAfterSavedStep({
      formSlug: form.slug,
      hasSavedStepMessage,
    });
  }

  const [activeStep, setActiveStep] = useState<PacketStepId>(() =>
    startAtBusiness
      ? "business"
      : initialReturnToReviewRef.current
      ? "review"
      : getInitialPublicFormResumeStep({
          hasBusiness,
          hasOwners,
          hasProcessing,
          hasBank,
          requiresBank,
          hasIncompleteRequiredDocuments,
        }),
  );
  const [showContinuationIntro, setShowContinuationIntro] = useState(false);
  const viewedStepsRef = useRef<Set<PacketStepId>>(new Set());
  const editableSession = {
    ...currentSession,
    autosaveData: savedAutosaveData,
  };
  const formType: "individual" | "reusable" = isPacketCompletionContextKey(
    form.slug,
  )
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

  useEffect(() => {
    if (formType !== "individual") {
      return;
    }

    captureWorkflowEvent("workflow_public_packet_link_opened", baseAnalyticsProperties);
  }, [baseAnalyticsProperties, formType]);

  useEffect(() => {
    setSavedAutosaveData(currentSession.autosaveData);
  }, [currentSession.autosaveData]);

  useEffect(() => {
    setSavedBankSummary(bankSummary);
  }, [bankSummary]);

  useEffect(() => {
    setSavedOwnerIdentitySummaries(ownerIdentitySummaries);
  }, [ownerIdentitySummaries]);

  useEffect(() => {
    setSavedDocumentSummaries(documentSummaries);
  }, [documentSummaries]);

  useEffect(() => {
    if (!hasSavedStepMessage) {
      return;
    }

    if (initialReturnToReviewRef.current) {
      initialReturnToReviewRef.current = false;
      return;
    }

    if (
      shouldReturnToReviewAfterSavedStep({
        formSlug: form.slug,
        hasSavedStepMessage,
      })
    ) {
      setActiveStep("review");
      return;
    }

    const savedStepTarget = getSavedStepTarget({
      showBusinessSavedMessage,
      showOwnersSavedMessage,
      showProcessingSavedMessage,
      showBankSavedMessage,
      hasBusiness,
      hasOwners,
      hasProcessing,
      hasBank,
      requiresBank,
      hasDocumentsStep,
      documentsStepComplete,
    });

    if (savedStepTarget) {
      setActiveStep(savedStepTarget);
    }
  }, [
    form.slug,
    startAtBusiness,
    hasSavedStepMessage,
    showBusinessSavedMessage,
    showOwnersSavedMessage,
    showProcessingSavedMessage,
    showBankSavedMessage,
    hasBusiness,
    hasOwners,
    hasProcessing,
    hasBank,
    requiresBank,
    hasDocumentsStep,
    documentsStepComplete,
  ]);

  useEffect(() => {
    const stepRegion = stepRegionRef.current;

    if (!stepRegion) {
      return;
    }

    const frameId = window.requestAnimationFrame(() => {
      stepRegion.focus({ preventScroll: true });
      stepRegion.scrollIntoView({ block: "start", inline: "nearest" });
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [activeStep, showContinuationIntro]);

  useEffect(() => {
    if (showContinuationIntro || viewedStepsRef.current.has(activeStep)) {
      return;
    }

    viewedStepsRef.current.add(activeStep);
    captureWorkflowEvent("workflow_public_step_viewed", {
      ...baseAnalyticsProperties,
      step_key: activeStep,
    });

    if (activeStep === "review") {
      captureWorkflowEvent("workflow_public_review_viewed", baseAnalyticsProperties);
    }
  }, [activeStep, baseAnalyticsProperties, showContinuationIntro]);

  const packetSteps = getPublicFormPacketSteps({
    activeStep,
    hasBusiness,
    hasOwners,
    hasProcessing,
    hasBank,
    requiresBank,
    hasDocumentsStep,
    documentsStepComplete,
    showPricing,
    signatureRequired: form.signatureRequired === true,
    isApplicationDetailFullStandard:
      form.isApplicationDetailFullStandard === true,
    packetPackage: form.packetPackage,
  });

  function handleIntermediateStepSaved({
    step,
    autosaveData,
    bankSummary: nextBankSummary,
    ownerIdentitySummaries: nextOwnerIdentitySummaries,
    signingWriteAuthority,
  }: {
    step: IntermediateSaveStepId;
    signingWriteAuthority?: string;
    autosaveData?: Record<string, unknown>;
    bankSummary?: PublicSubmissionBankAccountMaskedSummary;
    ownerIdentitySummaries?: PublicSubmissionOwnerIdentityFieldSummary[];
  }) {
    captureWorkflowEvent("workflow_public_step_saved", {
      ...baseAnalyticsProperties,
      response_status: "success",
      step_key: step,
    });
    const nextAutosaveData = {
      ...(autosaveData ?? savedAutosaveData),
      ...(signingWriteAuthority ? { signingWriteAuthority } : {}),
    };
    const nextSavedBankSummary = nextBankSummary ?? savedBankSummary;
    const nextSavedOwnerIdentitySummaries =
      nextOwnerIdentitySummaries ?? savedOwnerIdentitySummaries;
    const nextHasBusiness = hasSavedBusinessInfo(
      nextAutosaveData,
      form.packetPackage,
    );
    const nextHasOwners = hasSavedOwnersInfo(
      nextAutosaveData,
      form.packetPackage,
      nextSavedOwnerIdentitySummaries,
    );
    const nextHasProcessing = hasSavedProcessingInfo(
      nextAutosaveData,
      form.packetPackage,
    );
    const nextHasBank = hasSavedBankInfo({
      bankSummary: nextSavedBankSummary,
    });

    if (autosaveData || signingWriteAuthority) {
      setSavedAutosaveData(nextAutosaveData);
    }

    if (nextBankSummary) {
      setSavedBankSummary(nextBankSummary);
    }

    if (nextOwnerIdentitySummaries) {
      setSavedOwnerIdentitySummaries(nextOwnerIdentitySummaries);
    }

    if (
      shouldReturnToReviewAfterSavedStep({
        formSlug: form.slug,
        hasSavedStepMessage: true,
      })
    ) {
      setActiveStep("review");
      return;
    }

    const savedStepTarget = getSavedStepTarget({
      showBusinessSavedMessage: step === "business",
      showOwnersSavedMessage: step === "owners",
      showProcessingSavedMessage: step === "processing",
      showBankSavedMessage: step === "bank",
      hasBusiness: nextHasBusiness,
      hasOwners: nextHasOwners,
      hasProcessing: nextHasProcessing,
      hasBank: nextHasBank,
      requiresBank,
      hasDocumentsStep,
      documentsStepComplete,
    });

    if (savedStepTarget) {
      setActiveStep(savedStepTarget);
    }
  }

  function handleDocumentSaved(document: PublicSubmissionDocumentSummary) {
    captureWorkflowEvent("workflow_public_document_uploaded", {
      ...baseAnalyticsProperties,
      document_count: 1,
      document_kind: document.requirementKey ? "requested" : "supporting",
      mime_category: document.mimeCategory,
      response_status: "success",
      size_bucket: getSizeBucket(document.sizeBytes),
    });
    setSavedDocumentSummaries((currentDocuments) => {
      if (
        currentDocuments.some(
          (currentDocument) => currentDocument.id === document.id,
        )
      ) {
        return currentDocuments;
      }

      return [...currentDocuments, document];
    });
  }

  function handleContinueFromBank() {
    clearReturnToReviewAfterSaveMarker(form.slug);
    setActiveStep(
      getReviewTargetStep({
        hasBusiness,
        hasOwners,
        hasProcessing,
        hasBank,
        requiresBank,
        hasDocumentsStep,
        documentsStepComplete,
      }),
    );
  }

  function handleContinueFromDocuments() {
    clearReturnToReviewAfterSaveMarker(form.slug);
    setDocumentsStepVisited(true);
    setActiveStep(
      getReviewTargetStep({
        hasBusiness,
        hasOwners,
        hasProcessing,
        hasBank,
        requiresBank,
        hasDocumentsStep,
        documentsStepComplete: true,
      }),
    );
  }

  function handleEditFromReview(step: PacketStepId) {
    captureWorkflowEvent("workflow_public_review_change_clicked", {
      ...baseAnalyticsProperties,
      step_key: step,
    });
    setReturnToReviewAfterSaveMarker(form.slug);
    setActiveStep(step);
  }

  function handleBackFromBusiness() {
    if (isPacketCompletionContextKey(form.slug)) {
      window.history.back();
      return;
    }

    setShowContinuationIntro(true);
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F6F8] pb-[80px] lg:pb-0">
      <PublicFormHeader publicContact={form.publicContact} />

      <main className="mx-auto flex w-full max-w-[1200px] flex-1 px-4 py-6 sm:px-6 lg:py-8">
        <div className="lg:flex lg:w-full lg:gap-8">
          <aside className="hidden lg:block lg:w-[260px] lg:shrink-0">
            <div className="sticky top-[80px] space-y-4">
              <PublicFormProgress steps={packetSteps} />

              <div className="rounded-xl border border-[#E5EAF0] bg-white p-4">
                <h4 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.03em] text-[#7A8696]">
                  Need help?
                </h4>
                <p className="text-[12px] leading-relaxed text-[#536170]">
                  <PublicFormHelpCopy publicContact={form.publicContact} />
                </p>
              </div>
            </div>
          </aside>

          <div className="min-w-0 flex-1 lg:max-w-[640px]">
            <div className="mb-6 lg:hidden">
              <PublicFormProgress steps={packetSteps} />
            </div>

            <div
              ref={stepRegionRef}
              tabIndex={-1}
              className="scroll-mt-[72px] outline-none"
            >
              <div className="overflow-hidden rounded-xl border border-[#E5EAF0] bg-white">
                {showContinuationIntro ? (
                  <PublicFormContinuationIntro
                    email={currentSession.email}
                    onContinue={() => setShowContinuationIntro(false)}
                  />
                ) : activeStep === "review" ? (
                  <PublicFormReviewStep
                    form={form}
                    currentSession={editableSession}
                    bankSummary={savedBankSummary}
                    ownerIdentitySummaries={savedOwnerIdentitySummaries}
                    documentSummaries={savedDocumentSummaries}
                    showPricing={showPricing}
                    fiservPricingDisclosure={fiservPricingDisclosure}
                    reviewLinks={reviewLinks}
                    showReviewLinks={showReviewLinks}
                    requestedDocuments={requestedDocuments}
                    showRequestedDocuments={showRequestedDocuments}
                    showBankSection={requiresBank}
                    onEditBusiness={() => handleEditFromReview("business")}
                    onEditOwners={() => handleEditFromReview("owners")}
                    onEditProcessing={() => handleEditFromReview("processing")}
                    onEditBank={() => handleEditFromReview("bank")}
                    onEditDocuments={() => handleEditFromReview("documents")}
                    onBackToDocuments={() =>
                      setActiveStep(
                        hasDocumentsStep ? "documents" : "processing",
                      )
                    }
                  />
                ) : activeStep === "documents" ? (
                  <PublicFormDocumentsStep
                    formSlug={form.slug}
                    documentSummaries={savedDocumentSummaries}
                    requestedDocuments={requestedDocuments}
                    showRequestedDocuments={showRequestedDocuments}
                    onBackToBank={() =>
                      setActiveStep(requiresBank ? "bank" : "processing")
                    }
                    onContinueToReview={handleContinueFromDocuments}
                    onDocumentSaved={handleDocumentSaved}
                  />
                ) : activeStep === "bank" && requiresBank ? (
                  <PublicFormBankStep
                    formSlug={form.slug}
                    packetPackage={form.packetPackage}
                    currentSession={editableSession}
                    bankSummary={savedBankSummary}
                    showSavedMessage={showBankSavedMessage}
                    onBackToProcessing={() => setActiveStep("processing")}
                    onContinue={
                      form.signatureRequired === true
                        ? undefined
                        : handleContinueFromBank
                    }
                    onSaved={(nextBankSummary, signingWriteAuthority) =>
                      handleIntermediateStepSaved({
                        step: "bank",
                        bankSummary: nextBankSummary,
                        signingWriteAuthority,
                      })
                    }
                  />
                ) : activeStep === "processing" ? (
                  <PublicFormProcessingStep
                    formSlug={form.slug}
                    packetPackage={form.packetPackage}
                    currentSession={editableSession}
                    showSavedMessage={showProcessingSavedMessage}
                    onBackToOwners={() => setActiveStep("owners")}
                    onSaved={(nextAutosaveData) =>
                      handleIntermediateStepSaved({
                        step: "processing",
                        autosaveData: nextAutosaveData,
                      })
                    }
                  />
                ) : activeStep === "owners" ? (
                  <PublicFormOwnersStep
                    formSlug={form.slug}
                    packetPackage={form.packetPackage}
                    currentSession={editableSession}
                    ownerIdentitySummaries={savedOwnerIdentitySummaries}
                    showSavedMessage={showOwnersSavedMessage}
                    onBackToBusiness={() => setActiveStep("business")}
                    onProgressSaved={(nextAutosaveData, nextOwnerIdentitySummaries) => {
                      setSavedAutosaveData(nextAutosaveData);
                      setSavedOwnerIdentitySummaries(nextOwnerIdentitySummaries);
                    }}
                    onSaved={(nextAutosaveData, nextOwnerIdentitySummaries) =>
                      handleIntermediateStepSaved({
                        step: "owners",
                        autosaveData: nextAutosaveData,
                        ownerIdentitySummaries: nextOwnerIdentitySummaries,
                      })
                    }
                  />
                ) : (
                  <PublicFormBusinessStep
                    formSlug={form.slug}
                    packetPackage={form.packetPackage}
                    currentSession={editableSession}
                    showSavedMessage={showBusinessSavedMessage}
                    onBack={handleBackFromBusiness}
                    onSaved={(nextAutosaveData) =>
                      handleIntermediateStepSaved({
                        step: "business",
                        autosaveData: nextAutosaveData,
                      })
                    }
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
