import type { getApplicationSubmissionOccurrence } from "@/modules/applications/submission-occurrence";
import { PublicFormUnavailable } from "@/components/online-forms/public-form-unavailable";
import { PublicFormConfirmationStep } from "@/components/online-forms/public-form-confirmation-step";
import { PublicFormHeader } from "@/components/online-forms/public-form-header";
import type { PublicSubmissionOwnerIdentityFieldSummary } from "@/components/online-forms/public-owner-identity-summary";
import { PublicFormPacketShell } from "@/components/online-forms/public-form-packet-shell";
import { PublicFormWelcomeCard } from "@/components/online-forms/public-form-welcome-card";
import type {
  PublicSubmissionSession,
  PublicSubmissionBankAccountMaskedSummary,
} from "@/db/schema";
import type { PublicSubmissionDocumentSummary } from "@/modules/online-forms/document-storage";
import { shouldStartPublicFormAtBusiness } from "@/modules/online-forms/public-form-resume-routing";
import type { PublicFormRequestedDocument } from "@/modules/online-forms/public-requested-documents";
import {
  getPackagePolicyByRuntimeKey,
  isRuntimePacketPackageKey,
} from "@/modules/package-policy";
import {
  type FiservPublicPricingDisclosure,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import { getEffectivePublicFiservPricingDisclosure, getMerchantFiservPricingData } from "@/modules/online-forms/public-fiserv-pricing";
import type { PublicFormContact } from "@/modules/online-forms/public-contact";

export type PublicFormShellProps = {
  form: {
    slug: string;
    name: string;
    publicTitle: string | null;
    productType: string;
    packetPackage: string;
    pricingMode?: string | null;
    selectedPricingTemplateKey?: string | null;
    pricingData?: Record<string, unknown> | null;
    signatureRequired?: boolean | null;
    isApplicationDetailFullStandard?: boolean;
    applicationReference?: string | null;
    publicContact?: PublicFormContact | null;
    initialStartEmail?: string | null;
    canonicalOnlineEntry?: boolean;
  };
  currentSession: Pick<
    PublicSubmissionSession,
    | "status"
    | "email"
    | "autosaveData"
    | "submittedAt"
    | "formSnapshot"
  > & {
    acceptedSubmission?: ReturnType<typeof getApplicationSubmissionOccurrence>;
    firstName?: string | null;
    lastName?: string | null;
    applicationPricingData?: Record<string, unknown> | null;
  } | null;
  showEmailSavedMessage: boolean;
  showBusinessSavedMessage: boolean;
  showOwnersSavedMessage: boolean;
  showProcessingSavedMessage: boolean;
  showBankSavedMessage: boolean;
  bankSummary: PublicSubmissionBankAccountMaskedSummary | null;
  ownerIdentitySummaries: PublicSubmissionOwnerIdentityFieldSummary[];
  documentSummaries: PublicSubmissionDocumentSummary[];
  requestedDocumentPolicy: PublicFormRequestedDocumentPolicyProps;
  utmParamsJson: string;
  referrer: string;
  landingPageUrl: string;
  embedOrigin: string;
};

type PublicFormReviewLink = {
  linkKey: string;
  label: string;
  url: string | null;
  requiredForReview: boolean;
};

type PublicFormRequestedDocumentPolicyProps = {
  unavailable?: boolean;
  requestedDocuments: PublicFormRequestedDocument[];
  showRequestedDocuments: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getFiservPricingDisclosure({
  form,
  currentSession,
}: {
  form: PublicFormShellProps["form"];
  currentSession: PublicFormShellProps["currentSession"];
}): FiservPublicPricingDisclosure | null {
  return getEffectivePublicFiservPricingDisclosure({
    applicationPricingData: currentSession?.applicationPricingData,
    formSnapshot: currentSession?.formSnapshot,
    liveFormPricingData: form.pricingData,
    hasCurrentSession: Boolean(currentSession),
  });
}

function hasConfiguredPricing({
  form,
  fiservPricingDisclosure,
}: {
  form: PublicFormShellProps["form"];
  fiservPricingDisclosure: FiservPublicPricingDisclosure | null;
}) {
  if (form.packetPackage === "fiserv") {
    return Boolean(fiservPricingDisclosure);
  }

  const pricingData = isRecord(form.pricingData) ? form.pricingData : {};
  const hasPricingData = Object.values(pricingData).some((value) =>
    typeof value === "string" ? value.trim().length > 0 : value != null,
  );

  return Boolean(form.selectedPricingTemplateKey || hasPricingData);
}

function getReviewLinkPolicyProps(form: PublicFormShellProps["form"]) {
  const packagePolicy = isRuntimePacketPackageKey(form.packetPackage)
    ? getPackagePolicyByRuntimeKey(form.packetPackage)
    : null;
  const showReviewLinks = Boolean(packagePolicy?.visibility.showReviewLinks);
  const reviewLinks: PublicFormReviewLink[] = showReviewLinks
    ? (packagePolicy?.reviewLinks ?? []).map((link) => ({
        linkKey: link.linkKey,
        label: link.label,
        url: link.url?.trim() || null,
        requiredForReview: link.requiredForReview,
      }))
    : [];

  return { reviewLinks, showReviewLinks };
}

export function PublicFormShell({
  form,
  currentSession,
  showEmailSavedMessage,
  showBusinessSavedMessage,
  showOwnersSavedMessage,
  showProcessingSavedMessage,
  showBankSavedMessage,
  bankSummary,
  ownerIdentitySummaries,
  documentSummaries,
  requestedDocumentPolicy,
  utmParamsJson,
  referrer,
  landingPageUrl,
  embedOrigin,
}: PublicFormShellProps) {
  if (requestedDocumentPolicy.unavailable && !currentSession?.acceptedSubmission) return <PublicFormUnavailable />;

  const fiservPricingDisclosure = getFiservPricingDisclosure({
    form,
    currentSession,
  });
  const showPricing = hasConfiguredPricing({
    form,
    fiservPricingDisclosure,
  });
  const { reviewLinks, showReviewLinks } = getReviewLinkPolicyProps(form);
  const { requestedDocuments, showRequestedDocuments } =
    requestedDocumentPolicy;
  const welcomeForm = {
    canonicalOnlineEntry: form.canonicalOnlineEntry,
    slug: form.slug,
    name: form.name,
    publicTitle: form.publicTitle,
    productType: form.productType,
    packetPackage: form.packetPackage,
    signatureRequired: form.signatureRequired,
    isApplicationDetailFullStandard: form.isApplicationDetailFullStandard,
  };
  const packetForm = {
    slug: form.slug,
    productType: form.productType,
    packetPackage: form.packetPackage,
    pricingMode: form.pricingMode,
    selectedPricingTemplateKey: form.selectedPricingTemplateKey,
    pricingData: form.packetPackage === "fiserv" ? getMerchantFiservPricingData(form.pricingData) : form.pricingData,
    signatureRequired: form.signatureRequired,
    isApplicationDetailFullStandard: form.isApplicationDetailFullStandard,
    publicContact: form.publicContact,
  };
  const confirmationForm = {
    slug: form.slug,
    name: form.name,
    publicTitle: form.publicTitle,
    productType: form.productType,
    packetPackage: form.packetPackage,
    pricingMode: form.pricingMode,
    applicationReference: form.applicationReference,
    signatureRequired: form.signatureRequired,
    isApplicationDetailFullStandard: form.isApplicationDetailFullStandard,
    publicContact: form.publicContact,
  };
  const welcomeScreen = ({
    initialEmail,
    submitMode,
  }: {
    initialEmail: string | null;
    submitMode: "start" | "capture";
  }) => (
    <div className="flex min-h-screen flex-col bg-[#F4F6F8]">
      <PublicFormHeader compact publicContact={form.publicContact} />

      <main className="flex flex-1 flex-col items-center justify-start px-5 py-8 sm:py-12">
        <PublicFormWelcomeCard
          form={welcomeForm}
          initialEmail={initialEmail}
          showSavedMessage={showEmailSavedMessage}
          publicContact={form.publicContact}
          submitMode={submitMode}
          utmParamsJson={utmParamsJson}
          referrer={referrer}
          landingPageUrl={landingPageUrl}
          embedOrigin={embedOrigin}
        />
      </main>

      <footer className="border-t border-[#E6EAEF] bg-white py-5">
        <div className="mx-auto max-w-[540px] px-5 text-center">
          <p className="text-[11px] text-[#94A3B8]">
            © 2026 Two of Swords
          </p>
        </div>
      </footer>
    </div>
  );

  if (currentSession) {
    const canonicalUnsigned = form.isApplicationDetailFullStandard &&
      form.signatureRequired === false &&
      currentSession.formSnapshot.fiservApplicationFieldContractVersion === 3;
    if (canonicalUnsigned ? Boolean(currentSession.acceptedSubmission) : currentSession.status === "submitted") {
      return (
        <PublicFormConfirmationStep
          form={confirmationForm}
          acceptedSubmission={currentSession.acceptedSubmission}
          currentSession={{
            email: currentSession.email,
            autosaveData: currentSession.autosaveData,
            submittedAt: currentSession.submittedAt,
            firstName: currentSession.firstName ?? null,
            lastName: currentSession.lastName ?? null,
          }}
        />
      );
    }

    if (currentSession.status === "opened") {
      return welcomeScreen({
        initialEmail: currentSession.email,
        submitMode: "capture",
      });
    }

    const editableSession = {
      status: currentSession.status,
      email: currentSession.email,
      autosaveData: currentSession.autosaveData,
    };

    return (
      <PublicFormPacketShell
        form={packetForm}
        currentSession={editableSession}
        showBusinessSavedMessage={showBusinessSavedMessage}
        showOwnersSavedMessage={showOwnersSavedMessage}
        showProcessingSavedMessage={showProcessingSavedMessage}
        showBankSavedMessage={showBankSavedMessage}
        bankSummary={bankSummary}
        ownerIdentitySummaries={ownerIdentitySummaries}
        documentSummaries={documentSummaries}
        showPricing={showPricing}
        fiservPricingDisclosure={fiservPricingDisclosure}
        reviewLinks={reviewLinks}
        showReviewLinks={showReviewLinks}
        requestedDocuments={requestedDocuments}
        showRequestedDocuments={showRequestedDocuments}
        startAtBusiness={currentSession.autosaveData.fiservApplicationFieldContractVersion !== 3 && shouldStartPublicFormAtBusiness(currentSession.status)}
      />
    );
  }

  return welcomeScreen({
    initialEmail: form.initialStartEmail ?? null,
    submitMode: "start",
  });
}
