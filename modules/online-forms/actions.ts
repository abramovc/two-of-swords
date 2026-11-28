"use server";

import { publicFormCountry } from "./country-observation";

import { updateFiservOnlineFormPricingForContext } from "./fiserv-pricing-write";
import { rejectLegacyNewWork } from "@/modules/applications/legacy-new-work";
import { acceptCanonicalSubmission } from "./canonical-submission";
import { applicationOwnsDocumentRequests } from "@/modules/applications/document-ownership";
import { startCanonicalOnlineApplication } from "./canonical-online-start";
import { OnlineStartRateLimited, ONLINE_START_RETRY_MESSAGE } from "./start-rate-limit";
import { isCanonicalOnlineEntry } from "./canonical-online-entry";
import {
  getFullStandardDraftDefaultPricing,
  getFullStandardDraftPilotPreflight,
} from "@/modules/applications/full-standard-draft-pilot";
import {
  getApplicationCurrentAnswers,
  hasApplicationCurrentAnswers,
  seedApplicationCurrentAnswerForm,
} from "@/modules/applications/fiserv-current-answers";
import { isDeepStrictEqual } from "node:util";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  and,
  eq,
  isNull,
  ne,
  sql,
} from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getDb } from "@/db/client";
import { snapshotApplicationDocumentRequestsToSession } from "./document-request-rows";
import { startIndividualPacketSession } from "./individual-packet-session";
import { getReissuedPacketSessionCredential } from "./reissued-packet-access";
import { sendApplicationSubmittedNotification } from "@/lib/email/application-submitted";
import {
  applications,
  onlineApplicationForms,
  publicSubmissionSessions,
  type IndividualPacketSetupSnapshot,
  type PublicSubmissionBankAccountMaskedSummary,
  type PublicSubmissionOwnerIdentityFieldKey,
} from "@/db/schema";
import { getCurrentAppContext } from "@/lib/app-context";
import { getOnlineFormVisibilityWhere } from "@/lib/visibility";
import {
  getActivePublicSubmissionSessionForSlug,
  getActiveIndividualPacketCompletionLinkByToken,
  getCurrentPublicSubmissionBankSummaryForSlug,
  getCurrentPublicSubmissionDocumentSummariesForSlug,
  PUBLIC_LINK_UNAVAILABLE_MESSAGE,
} from "@/modules/online-forms/queries";
import {
  getPacketCompletionTokenFromContextKey,
  getPublicCompletionPath,
  isPacketCompletionContextKey,
} from "@/modules/online-forms/public-paths";
import { getRequiredDocumentRequestKeysForPublicSubmission } from "@/modules/online-forms/document-request-rows";
import { upsertWritableFullStandardPublicSubmissionBankAccount } from "@/modules/online-forms/bank-account-records";
import {
  getPublicSubmissionOwnerIdentityMaskedSummariesForSession,
  PublicSubmissionOwnerIdentityValidationError,
  isPublicSubmissionOwnerIdentityFieldKey,
  upsertWritableFullStandardPublicSubmissionOwnerIdentityField,
  type PublicSubmissionOwnerIdentityFieldSummary,
  type PublicSubmissionOwnerIdentityInputFieldName,
} from "@/modules/online-forms/owner-identity-records";
import {
  getFullStandardPublicApplicationEligibilityTarget,
  isApplicationDetailFullStandard,
} from "@/modules/online-forms/full-standard-public-application-eligibility";
import { mutateWritableFullStandardPublicSession } from "@/modules/online-forms/full-standard-public-session-write";
import { resolveFiservPublicSessionFieldContractVersion } from "@/modules/online-forms/fiserv-public-session-lineage";
import {
  generatePublicSessionToken,
  getPublicSessionCookieName,
  getPublicSessionTokenExpiry,
  hashPublicCompletionLinkToken,
  hashPublicSessionToken,
} from "@/modules/online-forms/session-tokens";
import { sanitizeStandardPreApplicationRemovedFields } from "@/modules/applications/standard-pre-application-draft";
import { getStandardRequiredPublicFormFieldNames } from "@/modules/applications/standard-pre-application-field-contract";
import { validateStandardPublicSection } from "@/modules/applications/standard-pre-application-field-validation";
import {
  FOUR_MODEL_PRICING_REVISION,
  type FiservPricingPayload,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import type { ApplicationStatus } from "@/modules/applications/status";
import {
  FISERV_DELIVERY_TIMEFRAME_OPTIONS,
  FISERV_REFUND_POLICY_OPTIONS,
  getFiservAutosaveData,
  getFiservDraftData,
  deriveFiservSaleTransactionMethod,
  isFiservCardAcceptanceMethod,
  normalizeFiservBusinessLegalAddress,
  sanitizeFiservPublicAutosaveData,
  type FiservAutosaveData,
  type FiservBankingDraft,
  type FiservBusinessDraft,
  type FiservOwnerDraft,
  type FiservProcessingDraft,
} from "@/modules/applications/fiserv-draft";
import {
  getFiservApplicationFieldContractVersion,
  usesModernFiservProcessingContract,
  withFiservApplicationFieldContractVersion,
  type FiservApplicationFieldContractVersion,
} from "@/modules/applications/fiserv-field-contract-version";
import {
  getFiservPublicFormFieldNamesByValidationGroup,
  getFiservRequiredPublicFormFieldNames,
} from "@/modules/applications/fiserv-v2-field-contract";
import { normalizeFiservCurrentProcessor } from "@/modules/applications/fiserv-v3-field-semantics";
import {
  normalizeFiservFieldValue,
  normalizeFiservNormalFieldValue,
  validateFiservPublicSection,
} from "@/modules/applications/fiserv-v2-field-validation";
import {
  FullStandardPublicApplicationUnavailableError,
  persistFullStandardPublicApplicationCompletion,
  persistFullStandardPublicApplicationOwnerOne,
} from "@/modules/online-forms/full-standard-public-application-write";
import { isApplicationDetailFullStandardSignedReviewHandoff } from "@/modules/online-forms/full-standard-public-application";
import { handleFullStandardPublicSubmissionPreflight } from "@/modules/online-forms/full-standard-public-submission-action-core";

export type CapturePublicSubmissionSessionEmailState = {
  error: string | null;
};

export type StartPublicSubmissionSessionWithEmailState = {
  error: string | null;
};

export type SavePublicSubmissionSessionBusinessInfoState = {
  formError: string | null;
  fieldErrors: Partial<Record<BusinessFieldName, string>>;
  saved?: boolean;
  savedAt?: string;
  autosaveData?: Record<string, unknown>;
};

export type SavePublicSubmissionSessionOwnersInfoState = {
  formError: string | null;
  fieldErrors: Partial<Record<OwnersFieldName, string>>;
  saved?: boolean;
  savedAt?: string;
  autosaveData?: Record<string, unknown>;
};

export type SavePublicSubmissionSessionProcessingProfileState = {
  formError: string | null;
  fieldErrors: Partial<Record<ProcessingFieldName, string>>;
  saved?: boolean;
  savedAt?: string;
  autosaveData?: Record<string, unknown>;
};

export type SavePublicSubmissionSessionBankInfoState = {
  formError: string | null;
  fieldErrors: Partial<Record<BankFieldName, string>>;
  saved?: boolean;
  savedAt?: string;
  bankSummary?: PublicSubmissionBankAccountMaskedSummary;
  signingWriteAuthority?: string;
};

export type SavePublicSubmissionSessionOwnerIdentityFieldInput = {
  slug: string;
  ownerIndex: number;
  fieldKey: PublicSubmissionOwnerIdentityFieldKey;
  value: string;
};

export type SavePublicSubmissionSessionOwnerIdentityFieldResult = {
  formError: string | null;
  fieldErrors: Partial<
    Record<PublicSubmissionOwnerIdentityInputFieldName, string>
  >;
  saved?: boolean;
  savedAt?: string;
  ownerIdentitySummary?: PublicSubmissionOwnerIdentityFieldSummary;
  signingWriteAuthority?: string;
};

export type SubmitPublicSubmissionSessionState = {
  formError: string | null;
};

type ActivePublicSubmissionSession = NonNullable<
  Awaited<ReturnType<typeof getActivePublicSubmissionSessionForSlug>>
>;
type PublicSubmissionSessionApplicationSeed = Pick<
  ActivePublicSubmissionSession,
  | "id"
  | "organizationId"
  | "sourceType"
  | "formSnapshot"
  | "autosaveData"
  | "convertedApplicationId"
  | "sourceApplicationId"
  | "setupSnapshot"
  | "applicationDraftData"
  | "sourceAssignedAgentUserId"
  | "sourceCreatedByUserId"
>;

function runFullStandardPublicSubmissionPreflight({
  slug,
  session,
}: {
  slug: string;
  session: ActivePublicSubmissionSession;
}) {
  return handleFullStandardPublicSubmissionPreflight(
    {
      slug,
      session: {
        status: session.status,
        sourceType: session.sourceType,
        setupSnapshot:
          "setupSnapshot" in session
            ? (session.setupSnapshot as IndividualPacketSetupSnapshot)
            : null,
        sourceApplicationId: session.sourceApplicationId,
        convertedApplicationId: session.convertedApplicationId,
      },
    },
    {
      unavailableMessage: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      redirectToSubmitted: redirectToSubmittedPublicForm,
    },
  );
}

export type CreateIndividualPacketCompletionLinkState = {
  error: string | null;
  publicPath: string | null;
};

export type CreatePublishedStandardOnlineFormResult = {
  error: string | null;
  id: string | null;
  slug: string | null;
  status: "published" | null;
  publicPath: string | null;
  detailPath: string | null;
  defaultUtmParams: Record<string, string>;
};

export type UpdateFiservOnlineFormPricingResult = {
  error: string | null;
  pricingData?: Record<string, unknown>;
};

const INITIAL_CAPTURE_PUBLIC_SUBMISSION_SESSION_EMAIL_STATE = {
  error: null,
} satisfies CapturePublicSubmissionSessionEmailState;
const INITIAL_START_PUBLIC_SUBMISSION_SESSION_WITH_EMAIL_STATE = {
  error: null,
} satisfies StartPublicSubmissionSessionWithEmailState;

const INITIAL_SAVE_PUBLIC_SUBMISSION_SESSION_BUSINESS_INFO_STATE = {
  formError: null,
  fieldErrors: {},
} satisfies SavePublicSubmissionSessionBusinessInfoState;

const INITIAL_SAVE_PUBLIC_SUBMISSION_SESSION_OWNERS_INFO_STATE = {
  formError: null,
  fieldErrors: {},
} satisfies SavePublicSubmissionSessionOwnersInfoState;

const INITIAL_SAVE_PUBLIC_SUBMISSION_SESSION_PROCESSING_PROFILE_STATE = {
  formError: null,
  fieldErrors: {},
} satisfies SavePublicSubmissionSessionProcessingProfileState;

const INITIAL_SAVE_PUBLIC_SUBMISSION_SESSION_BANK_INFO_STATE = {
  formError: null,
  fieldErrors: {},
} satisfies SavePublicSubmissionSessionBankInfoState;

const INITIAL_SUBMIT_PUBLIC_SUBMISSION_SESSION_STATE = {
  formError: null,
} satisfies SubmitPublicSubmissionSessionState;
const INITIAL_CREATE_INDIVIDUAL_PACKET_COMPLETION_LINK_STATE = {
  error: null,
  publicPath: null,
} satisfies CreateIndividualPacketCompletionLinkState;

const EMAIL_CAPTURE_ERROR_MESSAGE = "Please enter a valid email address.";
const IN_PROGRESS_APPLICATION_STATUS =
  "in_progress" satisfies ApplicationStatus;

class PublicSubmissionUnavailableError extends Error {
  constructor() {
    super(PUBLIC_LINK_UNAVAILABLE_MESSAGE);
    this.name = "PublicSubmissionUnavailableError";
  }
}

function isPublicSubmissionUnavailableError(
  error: unknown,
): error is PublicSubmissionUnavailableError {
  return error instanceof PublicSubmissionUnavailableError;
}

function assertAvailableFiservPublicSessionLineage(
  session: PublicSubmissionSessionApplicationSeed,
) {
  try {
    return resolveFiservPublicSessionFieldContractVersion({
      applicationId:
        session.convertedApplicationId ?? session.sourceApplicationId,
      applicationDraftData: session.applicationDraftData,
      formSnapshot: session.formSnapshot,
      autosaveData: session.autosaveData,
      setupSnapshot: session.setupSnapshot,
    });
  } catch {
    throw new PublicSubmissionUnavailableError();
  }
}

const BUSINESS_INFO_REQUIRED_FIELD_ERROR_MESSAGE = "This field is required.";
type BusinessFieldName =
  | "legalName"
  | "dba"
  | "entityType"
  | "industry"
  | "ein"
  | "taxId"
  | "businessDescription"
  | "businessStartDate"
  | "streetAddress"
  | "city"
  | "state"
  | "zip"
  | "phone"
  | "email"
  | "website"
  | "businessAddressStreet"
  | "businessAddressCity"
  | "businessAddressState"
  | "businessAddressZip"
  | "legalAddressStreet"
  | "legalAddressCity"
  | "legalAddressState"
  | "legalAddressZip"
  | "legalAddressSameAsBusiness"
  | "billingAddressSource"
  | "businessEmail"
  | "companyStructure"
  | "stateFiled"
  | "productsServicesSold"
  | "hasAdditionalOwners25Pct"
  | "advertisingMethods"
  | "employeeCount"
  | "terminalCount";

type BusinessAutosaveData = Record<BusinessFieldName, string>;

type OwnersFieldName =
  | "firstName"
  | "lastName"
  | "fullName"
  | "title"
  | "email"
  | "phone"
  | "homeAddress"
  | "city"
  | "state"
  | "zip"
  | "ownershipPct"
  | "dateOfBirth"
  | "country"
  | "ssn"
  | "hasAdditionalOwners25Pct";

type OwnersAutosaveData = Record<OwnersFieldName, string> & {
  role: "signer";
};

type ProcessingFieldName =
  | "monthlyVolume"
  | "averageTicket"
  | "highestTicket"
  | "cardPresent"
  | "cardNotPresent"
  | "motoKeyed"
  | "productsServices"
  | "refundPolicy"
  | "fulfillmentTiming"
  | "previousProcessor"
  | "reasonForSwitch"
  | "chargebackHistory"
  | "usesTppCardholderData"
  | "cardPresentSwipedInPerson"
  | "keyed"
  | "mailTelephoneOrder"
  | "internetEcommerce"
  | "grossMonthlySalesVolume"
  | "highestTicketAmount"
  | "reasonForLeavingProcessor"
  | "hasRecurringBilling"
  | "averageTransactionToDeliveryTimeframe"
  | "requiresCustomerDeposit"
  | "depositPercentageRequired"
  | "refundPolicyType"
  | "cardAcceptanceMethod"
  | "currentlyProcessesCreditCards"
  | "currentProcessor";

type ProcessingAutosaveData = Record<
  Exclude<
    ProcessingFieldName,
    | "cardAcceptanceMethod"
    | "currentlyProcessesCreditCards"
    | "currentProcessor"
  >,
  string
>;
type ProcessingValidationData = Partial<Record<ProcessingFieldName, string>>;

const REQUIRED_BUSINESS_FIELD_NAMES = [
  "legalName",
  "entityType",
  "industry",
  "streetAddress",
  "city",
  "state",
  "zip",
  "phone",
  "email",
] satisfies BusinessFieldName[];
const REQUIRED_STANDARD_BUSINESS_FIELD_NAMES =
  getStandardRequiredPublicFormFieldNames("business") as BusinessFieldName[];
const REQUIRED_FISERV_BUSINESS_FIELD_NAMES =
  getFiservRequiredPublicFormFieldNames("business") as BusinessFieldName[];

const REQUIRED_OWNERS_FIELD_NAMES = [
  "fullName",
  "title",
  "email",
  "phone",
  "ownershipPct",
  "country",
] satisfies OwnersFieldName[];
const REQUIRED_STANDARD_OWNERS_FIELD_NAMES =
  getStandardRequiredPublicFormFieldNames("owner") as OwnersFieldName[];
const REQUIRED_FISERV_OWNER_FIELD_NAMES = getFiservRequiredPublicFormFieldNames(
  "owner",
) as OwnersFieldName[];

const REQUIRED_PROCESSING_FIELD_NAMES = [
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
] satisfies ProcessingFieldName[];
const REQUIRED_STANDARD_PROCESSING_FIELD_NAMES =
  getStandardRequiredPublicFormFieldNames(
    "processing",
  ) as ProcessingFieldName[];
const REQUIRED_FISERV_PROCESSING_FIELD_NAMES =
  getFiservRequiredPublicFormFieldNames("processing") as ProcessingFieldName[];

const AMOUNT_PROCESSING_FIELD_NAMES = [
  "monthlyVolume",
  "averageTicket",
  "highestTicket",
] satisfies ProcessingFieldName[];
const FISERV_AMOUNT_PROCESSING_FIELD_NAMES =
  getFiservPublicFormFieldNamesByValidationGroup(
    "processing",
    "amount",
  ) as ProcessingFieldName[];

const PERCENTAGE_PROCESSING_FIELD_NAMES = [
  "cardPresent",
  "cardNotPresent",
  "motoKeyed",
] satisfies ProcessingFieldName[];
const FISERV_PERCENTAGE_PROCESSING_FIELD_NAMES =
  getFiservPublicFormFieldNamesByValidationGroup(
    "processing",
    "paymentMix",
  ) as ProcessingFieldName[];
const PAYMENT_MIX_PROCESSING_FIELD_NAMES = [
  "cardPresent",
  "cardNotPresent",
  "motoKeyed",
] satisfies ProcessingFieldName[];
const FISERV_PAYMENT_MIX_PROCESSING_FIELD_NAMES =
  getFiservPublicFormFieldNamesByValidationGroup(
    "processing",
    "paymentMix",
  ) as ProcessingFieldName[];

type BankFieldName =
  | "accountHolderName"
  | "bankName"
  | "accountType"
  | "routingNumber"
  | "accountNumber"
  | "confirmAccountNumber";

type BankAccountType = "checking" | "savings";

type BankFormData = Record<BankFieldName, string>;

const REVIEW_ACKNOWLEDGEMENT_ERROR_MESSAGE =
  "Confirm you have reviewed the available legal/review resources and application details before submitting.";
const ALLOWED_ONLINE_FORM_PACKET_PACKAGES = new Set([
  "pre_application",
  "cardconnect",
  "fiserv",
  "high_risk",
]);

function redirectToSubmittedPublicForm(slug: string): never {
  redirect(`${getPublicCompletionPath(slug)}?session=submitted`);
}

function redirectToPublicCompletionPath(
  slug: string,
  sessionState: string,
): never {
  redirect(`${getPublicCompletionPath(slug)}?session=${sessionState}`);
}

function isSubmittedPublicSubmissionSession(session: { status: string }) {
  return session.status === "submitted";
}

function getRequiredFormText(formData: FormData, fieldName: string) {
  const value = formData.get(fieldName);

  if (typeof value !== "string") {
    throw new Error(`${fieldName} is required.`);
  }

  const trimmedValue = value.trim();

  if (!trimmedValue) {
    throw new Error(`${fieldName} is required.`);
  }

  return trimmedValue;
}

function getOptionalFormText(formData: FormData, fieldName: string) {
  const value = formData.get(fieldName);

  if (typeof value !== "string") {
    return null;
  }

  const trimmedValue = value.trim();

  return trimmedValue || null;
}

function getSanitizedUtmDefaults(
  value: Record<string, string> | null | undefined,
) {
  return Object.entries(value ?? {}).reduce<Record<string, string>>(
    (params, [key, paramValue]) => {
      const cleanKey = key.trim();
      const cleanValue = paramValue.trim();

      if (
        !cleanKey ||
        !cleanValue ||
        !cleanKey.toLowerCase().startsWith("utm_")
      ) {
        return params;
      }

      params[cleanKey] = cleanValue;

      return params;
    },
    {},
  );
}

function getOnlineFormPacketPackage(formData: FormData) {
  const packetPackage = getOptionalFormText(formData, "packetPackage");

  if (!packetPackage) {
    return "pre_application";
  }

  if (!ALLOWED_ONLINE_FORM_PACKET_PACKAGES.has(packetPackage)) {
    throw new Error("Unsupported packet package.");
  }

  return packetPackage;
}

export async function createIndividualPacketCompletionLink(
  _previousState: CreateIndividualPacketCompletionLinkState = INITIAL_CREATE_INDIVIDUAL_PACKET_COMPLETION_LINK_STATE,
  formData: FormData,
): Promise<CreateIndividualPacketCompletionLinkState> {
  void _previousState;
  void formData;
  rejectLegacyNewWork();
}

export async function createOnlineApplicationFormDraft(formData: FormData) {
  void formData;
  rejectLegacyNewWork();
}

export async function createCanonicalOnlineForm(..._args: [previous: { error: string | null }, formData: FormData]): Promise<{ error: string | null }> {
  void _args; // React action-state signature; naming now happens in the detail workspace.
  const preflight = await getFullStandardDraftPilotPreflight();
  if (!preflight) return { error: "An authorized creator is required." };
  const context = await getCurrentAppContext();
  if (context.user.id !== preflight.user.id || context.organization.id !== preflight.organization.id)
    return { error: "Online form is unavailable." };
  const pricing = getFullStandardDraftDefaultPricing("fiserv_v3", FOUR_MODEL_PRICING_REVISION);
  let form: { id: string };
  try {
    [form] = await getDb().insert(onlineApplicationForms).values({
      organizationId: context.organization.id, createdByUserId: context.user.id,
      assignedAgentUserId: context.user.id, name: "", publicTitle: null,
      slug: null, packetPackage: "fiserv", processorTarget: "fiserv",
      signatureRequired: false, ...pricing, status: "draft",
    }).returning({ id: onlineApplicationForms.id });
  } catch {
    return { error: "Creation could not be confirmed. Check Online Forms before creating another draft." };
  }
  try { revalidatePath("/online-forms"); } catch { /* Creation already committed. */ }
  redirect(`/online-forms/${form.id}`);
}

export async function createPublishedStandardPreApplicationOnlineFormFromApplicationSetup({
  name,
  publicTitle,
  defaultUtmParams,
}: {
  name: string;
  publicTitle?: string;
  defaultUtmParams?: Record<string, string>;
}): Promise<CreatePublishedStandardOnlineFormResult> {
  void name;
  void publicTitle;
  void defaultUtmParams;
  rejectLegacyNewWork();
}

export async function createPublishedFiservOnlineFormFromApplicationSetup({
  name,
  publicTitle,
  defaultUtmParams,
  pricingMode,
  selectedPricingTemplateKey,
  modifiedFromTemplate = false,
  pricingData = {},
}: {
  name: string;
  publicTitle?: string;
  defaultUtmParams?: Record<string, string>;
  pricingMode?: string | null;
  selectedPricingTemplateKey?: string | null;
  modifiedFromTemplate?: boolean;
  pricingData?: Record<string, string | null>;
}): Promise<CreatePublishedStandardOnlineFormResult> {
  void name;
  void publicTitle;
  void defaultUtmParams;
  void pricingMode;
  void selectedPricingTemplateKey;
  void modifiedFromTemplate;
  void pricingData;
  rejectLegacyNewWork();
}

export async function createOnlineApplicationFormDraftFromApplicationSetup(formData: FormData) {
  void formData;
  rejectLegacyNewWork();
}

export async function updateOnlineApplicationFormMetadata(formData: FormData) {
  const appContext = await getCurrentAppContext();
  const onlineFormId = getRequiredFormText(formData, "onlineFormId");
  const name = getRequiredFormText(formData, "name");
  const publicTitle = getOptionalFormText(formData, "publicTitle") ?? name;
  const internalDescription = getOptionalFormText(
    formData,
    "internalDescription",
  );
  const packetPackage = getOnlineFormPacketPackage(formData);
  const now = new Date();
  const db = getDb();

  const [onlineForm] = await db
    .update(onlineApplicationForms)
    .set({
      name,
      publicTitle,
      internalDescription,
      packetPackage,
      updatedAt: now,
    })
    .where(
      and(
        eq(onlineApplicationForms.id, onlineFormId),
        getOnlineFormVisibilityWhere(appContext),
        // Canonical sources cannot be edited into a legacy Start contract.
        sql`(${onlineApplicationForms.pricingData} ->> 'pricingContract' is distinct from 'fiserv_v3' or ${onlineApplicationForms.packetPackage} = ${packetPackage})`,
      ),
    )
    .returning({
      id: onlineApplicationForms.id,
    });

  if (!onlineForm) {
    throw new Error("Online form could not be found.");
  }

  revalidatePath("/online-forms");
}

export async function updateOnlineApplicationFormUtmDefaults(
  formData: FormData,
) {
  const appContext = await getCurrentAppContext();
  const onlineFormId = getRequiredFormText(formData, "onlineFormId");
  const defaultUtmParams = getOptionalFormText(formData, "defaultUtmParams");
  let parsedUtmParams: unknown = {};

  try {
    parsedUtmParams = defaultUtmParams ? JSON.parse(defaultUtmParams) : {};
  } catch {
    return {
      error: "UTM defaults must be valid JSON.",
      defaultUtmParams: {},
    };
  }

  if (
    typeof parsedUtmParams !== "object" ||
    parsedUtmParams === null ||
    Array.isArray(parsedUtmParams)
  ) {
    return {
      error: "UTM defaults must be a key/value object.",
      defaultUtmParams: {},
    };
  }

  const cleanUtmParams = getSanitizedUtmDefaults(
    Object.entries(parsedUtmParams).reduce<Record<string, string>>(
      (params, [key, value]) => {
        if (typeof value === "string") {
          params[key] = value;
        }

        return params;
      },
      {},
    ),
  );
  const now = new Date();
  const db = getDb();
  const [onlineForm] = await db
    .update(onlineApplicationForms)
    .set({
      defaultUtmParams: cleanUtmParams,
      updatedAt: now,
    })
    .where(
      and(
        eq(onlineApplicationForms.id, onlineFormId),
        getOnlineFormVisibilityWhere(appContext),
      ),
    )
    .returning({
      id: onlineApplicationForms.id,
      slug: onlineApplicationForms.slug,
    });

  if (!onlineForm) {
    return {
      error: "Online form could not be found.",
      defaultUtmParams: {},
    };
  }

  revalidatePath("/online-forms");
  revalidatePath(`/online-forms/${onlineForm.id}`);
  if (onlineForm.slug) revalidatePath(`/forms/${onlineForm.slug}`);

  return {
    error: null,
    defaultUtmParams: cleanUtmParams,
  };
}

export async function updateFiservOnlineFormPricing({
  onlineFormId,
  pricing,
  expectedPricingData,
}: {
  onlineFormId: string;
  pricing: FiservPricingPayload;
  expectedPricingData?: Record<string, unknown> | null;
}): Promise<UpdateFiservOnlineFormPricingResult> {
  const appContext = await getCurrentAppContext();
  const result = await updateFiservOnlineFormPricingForContext(getDb(), {
    onlineFormId,
    organizationId: appContext.organization.id,
    actorUserId: appContext.user.id,
    pricing,
    expectedPricingData,
  });
  if (result.error || !("id" in result)) return { error: result.error };
  revalidatePath("/online-forms");
  revalidatePath(`/online-forms/${result.id}`);
  if (result.slug) revalidatePath(`/forms/${result.slug}`);
  return { error: null, pricingData: result.pricingData };
}

export async function publishOnlineApplicationForm(formData: FormData) {
  const appContext = await getCurrentAppContext();
  const onlineFormId = getRequiredFormText(formData, "onlineFormId");
  const db = getDb();
  const [onlineForm] = await db
    .select({
      id: onlineApplicationForms.id,
      name: onlineApplicationForms.name,
      slug: onlineApplicationForms.slug,
      publicTitle: onlineApplicationForms.publicTitle,
      publishedAt: onlineApplicationForms.publishedAt,
    })
    .from(onlineApplicationForms)
    .where(
      and(
        eq(onlineApplicationForms.id, onlineFormId),
        getOnlineFormVisibilityWhere(appContext),
      ),
    );

  if (
    !onlineForm ||
    !onlineForm.name.trim() ||
    !onlineForm.publicTitle?.trim() ||
    !onlineForm.slug?.trim()
  ) {
    throw new Error("Online form must have a name, public title, and slug.");
  }

  const now = new Date();

  const [saved] = await db
    .update(onlineApplicationForms)
    .set({
      status: "published",
      publishedAt: onlineForm.publishedAt ?? now,
      updatedAt: now,
    })
    .where(
      and(
        eq(onlineApplicationForms.id, onlineForm.id),
        eq(onlineApplicationForms.organizationId, appContext.organization.id),
        isNull(onlineApplicationForms.archivedAt),
        ne(onlineApplicationForms.status, "archived"),
      ),
    ).returning({ id: onlineApplicationForms.id });
  if (!saved) throw new Error("Archived Online Forms cannot be published or unpublished.");

  revalidatePath("/online-forms");
  revalidatePath(`/online-forms/${onlineForm.id}`);
  if (onlineForm.slug) revalidatePath(`/forms/${onlineForm.slug}`);
}

export async function unpublishOnlineApplicationForm(formData: FormData) {
  const appContext = await getCurrentAppContext();
  const onlineFormId = getRequiredFormText(formData, "onlineFormId");
  const db = getDb();
  const [onlineForm] = await db
    .select({
      id: onlineApplicationForms.id,
      slug: onlineApplicationForms.slug,
    })
    .from(onlineApplicationForms)
    .where(
      and(
        eq(onlineApplicationForms.id, onlineFormId),
        getOnlineFormVisibilityWhere(appContext),
      ),
    );

  if (!onlineForm) {
    throw new Error("Online form could not be found.");
  }

  const [saved] = await db
    .update(onlineApplicationForms)
    .set({
      status: "draft",
      publishedAt: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(onlineApplicationForms.id, onlineForm.id),
        eq(onlineApplicationForms.organizationId, appContext.organization.id),
        isNull(onlineApplicationForms.archivedAt),
        ne(onlineApplicationForms.status, "archived"),
      ),
    ).returning({ id: onlineApplicationForms.id });
  if (!saved) throw new Error("Archived Online Forms cannot be published or unpublished.");

  revalidatePath("/online-forms");
  revalidatePath(`/online-forms/${onlineForm.id}`);
  if (onlineForm.slug) revalidatePath(`/forms/${onlineForm.slug}`);
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getAutosaveString(data: Record<string, unknown>, fieldName: string) {
  const value = data[fieldName];

  return typeof value === "string" ? value.trim() : "";
}

function getBusinessAutosaveData(value: unknown): BusinessAutosaveData | null {
  if (!isRecord(value)) {
    return null;
  }

  return {
    legalName: getAutosaveString(value, "legalName"),
    dba: getAutosaveString(value, "dba"),
    entityType: getAutosaveString(value, "entityType"),
    industry: getAutosaveString(value, "industry"),
    ein: getAutosaveString(value, "ein"),
    taxId: getAutosaveString(value, "taxId"),
    businessDescription: getAutosaveString(value, "businessDescription"),
    businessStartDate: getAutosaveString(value, "businessStartDate"),
    streetAddress: getAutosaveString(value, "streetAddress"),
    city: getAutosaveString(value, "city"),
    state: getAutosaveString(value, "state"),
    zip: getAutosaveString(value, "zip"),
    phone: getAutosaveString(value, "phone"),
    email: getAutosaveString(value, "email"),
    website: getAutosaveString(value, "website"),
    businessAddressStreet: getAutosaveString(value, "businessAddressStreet"),
    businessAddressCity: getAutosaveString(value, "businessAddressCity"),
    businessAddressState: getAutosaveString(value, "businessAddressState"),
    businessAddressZip: getAutosaveString(value, "businessAddressZip"),
    legalAddressStreet: getAutosaveString(value, "legalAddressStreet"),
    legalAddressCity: getAutosaveString(value, "legalAddressCity"),
    legalAddressState: getAutosaveString(value, "legalAddressState"),
    legalAddressZip: getAutosaveString(value, "legalAddressZip"),
    legalAddressSameAsBusiness: getAutosaveString(
      value,
      "legalAddressSameAsBusiness",
    ),
    billingAddressSource: getAutosaveString(value, "billingAddressSource"),
    businessEmail: getAutosaveString(value, "businessEmail"),
    companyStructure: getAutosaveString(value, "companyStructure"),
    stateFiled: getAutosaveString(value, "stateFiled"),
    productsServicesSold: getAutosaveString(value, "productsServicesSold"),
    hasAdditionalOwners25Pct: getAutosaveString(
      value,
      "hasAdditionalOwners25Pct",
    ),
    advertisingMethods: getAutosaveString(value, "advertisingMethods"),
    employeeCount: getAutosaveString(value, "employeeCount"),
    terminalCount: getAutosaveString(value, "terminalCount"),
  };
}

function getOwnersAutosaveData(value: unknown): OwnersAutosaveData | null {
  if (!isRecord(value)) {
    return null;
  }

  return {
    firstName: getAutosaveString(value, "firstName"),
    lastName: getAutosaveString(value, "lastName"),
    fullName: getAutosaveString(value, "fullName"),
    title: getAutosaveString(value, "title"),
    email: getAutosaveString(value, "email"),
    phone: getAutosaveString(value, "phone"),
    homeAddress: getAutosaveString(value, "homeAddress"),
    city: getAutosaveString(value, "city"),
    state: getAutosaveString(value, "state"),
    zip: getAutosaveString(value, "zip"),
    ownershipPct: getAutosaveString(value, "ownershipPct"),
    dateOfBirth: getAutosaveString(value, "dateOfBirth"),
    country: getAutosaveString(value, "country"),
    ssn: getAutosaveString(value, "ssn"),
    hasAdditionalOwners25Pct: getAutosaveString(
      value,
      "hasAdditionalOwners25Pct",
    ),
    role: "signer",
  };
}

function getProcessingAutosaveData(
  value: unknown,
): ProcessingAutosaveData | null {
  if (!isRecord(value)) {
    return null;
  }

  return {
    monthlyVolume: getAutosaveString(value, "monthlyVolume"),
    averageTicket: getAutosaveString(value, "averageTicket"),
    highestTicket: getAutosaveString(value, "highestTicket"),
    cardPresent: getAutosaveString(value, "cardPresent"),
    cardNotPresent: getAutosaveString(value, "cardNotPresent"),
    motoKeyed: getAutosaveString(value, "motoKeyed"),
    productsServices: getAutosaveString(value, "productsServices"),
    refundPolicy: getAutosaveString(value, "refundPolicy"),
    fulfillmentTiming: getAutosaveString(value, "fulfillmentTiming"),
    previousProcessor: getAutosaveString(value, "previousProcessor"),
    reasonForSwitch: getAutosaveString(value, "reasonForSwitch"),
    chargebackHistory: getAutosaveString(value, "chargebackHistory"),
    usesTppCardholderData: getAutosaveString(value, "usesTppCardholderData"),
    cardPresentSwipedInPerson: getAutosaveString(
      value,
      "cardPresentSwipedInPerson",
    ),
    keyed: getAutosaveString(value, "keyed"),
    mailTelephoneOrder: getAutosaveString(value, "mailTelephoneOrder"),
    internetEcommerce: getAutosaveString(value, "internetEcommerce"),
    grossMonthlySalesVolume: getAutosaveString(
      value,
      "grossMonthlySalesVolume",
    ),
    highestTicketAmount: getAutosaveString(value, "highestTicketAmount"),
    reasonForLeavingProcessor: getAutosaveString(
      value,
      "reasonForLeavingProcessor",
    ),
    hasRecurringBilling: getAutosaveString(value, "hasRecurringBilling"),
    averageTransactionToDeliveryTimeframe: getAutosaveString(
      value,
      "averageTransactionToDeliveryTimeframe",
    ),
    requiresCustomerDeposit: getAutosaveString(
      value,
      "requiresCustomerDeposit",
    ),
    depositPercentageRequired: getAutosaveString(
      value,
      "depositPercentageRequired",
    ),
    refundPolicyType: getAutosaveString(value, "refundPolicyType"),
  };
}

function hasSavedBusinessInfo(
  autosaveData: Record<string, unknown>,
  packetPackage: string,
) {
  if (isFiservPacket(packetPackage)) {
    const fiservDraft = getFiservDraftData(autosaveData);
    const contractVersion =
      getFiservApplicationFieldContractVersion(autosaveData);
    const businessData = getFiservBusinessDataForErrors({
      businessData: fiservDraft.business,
      hasAdditionalOwners25Pct: fiservDraft.ownersMeta.hasAdditionalOwners25Pct,
    });

    return (
      Object.keys(
        getBusinessFieldErrors(
          businessData,
          packetPackage,
          contractVersion,
        ),
      )
        .length === 0
    );
  }

  const businessData = getBusinessAutosaveData(autosaveData.business);

  return Boolean(
    businessData &&
    Object.keys(getBusinessFieldErrors(businessData, packetPackage)).length ===
      0,
  );
}

function hasSavedOwnersInfo(
  autosaveData: Record<string, unknown>,
  packetPackage: string,
  ownerIdentitySummaries: PublicSubmissionOwnerIdentityFieldSummary[] = [],
) {
  if (isFiservPacket(packetPackage)) {
    const fiservDraft = getFiservDraftData(autosaveData);
    const contractVersion =
      getFiservApplicationFieldContractVersion(autosaveData);
    const ownerData = getFiservOwnerDataForErrors({
      ownerData: fiservDraft.owners[0],
      hasAdditionalOwners25Pct: fiservDraft.ownersMeta.hasAdditionalOwners25Pct,
    });
    const hasDateOfBirth = ownerIdentitySummaries.some(
      (summary) =>
        summary.ownerIndex === 0 && summary.fieldKey === "date_of_birth",
    );
    const hasSsn = ownerIdentitySummaries.some(
      (summary) => summary.ownerIndex === 0 && summary.fieldKey === "ssn",
    );

    return (
      Object.keys(
        getOwnersFieldErrors(ownerData, packetPackage, contractVersion),
      ).length === 0 &&
      hasDateOfBirth &&
      hasSsn
    );
  }

  const owners = autosaveData.owners;
  const ownerData =
    Array.isArray(owners) && owners.length > 0
      ? getOwnersAutosaveData(owners[0])
      : null;
  if (isStandardPreApplicationPacket(packetPackage)) {
    return Boolean(
      ownerData &&
        Object.keys(getOwnersFieldErrors(ownerData, packetPackage)).length ===
          0,
    );
  }

  return Boolean(
    ownerData &&
    Object.keys(getOwnersFieldErrors(ownerData, packetPackage)).length === 0,
  );
}

function hasSavedProcessingInfo(
  autosaveData: Record<string, unknown>,
  packetPackage: string,
) {
  if (isFiservPacket(packetPackage)) {
    const contractVersion =
      getFiservApplicationFieldContractVersion(autosaveData);
    const processingData = getFiservProcessingDataForErrors(
      getFiservDraftData(autosaveData).processing,
    );

    return (
      Object.keys(
        getProcessingFieldErrors(
          processingData,
          packetPackage,
          contractVersion,
        ),
      ).length === 0
    );
  }

  const processingData = getProcessingAutosaveData(autosaveData.processing);

  return Boolean(
    processingData &&
    Object.keys(getProcessingFieldErrors(processingData, packetPackage))
      .length === 0,
  );
}

function getBusinessFieldValue(
  formData: FormData,
  fieldName: BusinessFieldName,
) {
  const value = formData.get(fieldName);

  if (typeof value !== "string") {
    return "";
  }

  return value.trim();
}

function isStandardPreApplicationPacket(packetPackage: string) {
  return packetPackage === "pre_application";
}

function isFiservPacket(packetPackage: string) {
  return packetPackage === "fiserv";
}

function getPublicSubmissionSessionPacketPackage(
  session: ActivePublicSubmissionSession,
) {
  const formSnapshot = isRecord(session.formSnapshot)
    ? session.formSnapshot
    : {};

  return getPublicSubmissionPacketPackage(formSnapshot);
}

function getRequiredBusinessFieldNames(packetPackage: string) {
  if (isStandardPreApplicationPacket(packetPackage)) {
    return REQUIRED_STANDARD_BUSINESS_FIELD_NAMES;
  }

  if (isFiservPacket(packetPackage)) {
    return REQUIRED_FISERV_BUSINESS_FIELD_NAMES;
  }

  return REQUIRED_BUSINESS_FIELD_NAMES;
}

function getFiservBusinessAutosaveData(
  formData: FormData,
  contractVersion: FiservApplicationFieldContractVersion,
): FiservBusinessDraft {
  const legalAddressSameAsBusiness =
    formData.get("legalAddressSameAsBusiness") === "true";
  const billingAddressSourceValue = getBusinessFieldValue(
    formData,
    "billingAddressSource",
  );

  return normalizeFiservBusinessLegalAddress({
    legalName: getBusinessFieldValue(formData, "legalName"),
    dba: getBusinessFieldValue(formData, "dba"),
    taxId: normalizeFiservNormalFieldValue({
      fieldId: "business_tax_id",
      value: getBusinessFieldValue(formData, "taxId"),
      contractVersion,
    }),
    businessStartDate: normalizeFiservNormalFieldValue({
      fieldId: "business_start_date",
      value: getBusinessFieldValue(formData, "businessStartDate"),
      contractVersion,
    }),
    industry: getBusinessFieldValue(formData, "industry"),
    businessAddress: {
      street: getBusinessFieldValue(formData, "businessAddressStreet"),
      city: getBusinessFieldValue(formData, "businessAddressCity"),
      state: normalizeFiservNormalFieldValue({
        fieldId: "business_state",
        value: getBusinessFieldValue(formData, "businessAddressState"),
        contractVersion,
      }),
      zip: getBusinessFieldValue(formData, "businessAddressZip"),
    },
    legalAddressSameAsBusiness,
    legalAddress: {
      street: getBusinessFieldValue(formData, "legalAddressStreet"),
      city: getBusinessFieldValue(formData, "legalAddressCity"),
      state: normalizeFiservNormalFieldValue({
        fieldId: "legal_state",
        value: getBusinessFieldValue(formData, "legalAddressState"),
        contractVersion,
      }),
      zip: getBusinessFieldValue(formData, "legalAddressZip"),
    },
    billingAddressSource:
      contractVersion === 3 &&
      !legalAddressSameAsBusiness &&
      (billingAddressSourceValue === "business" ||
        billingAddressSourceValue === "legal")
        ? billingAddressSourceValue
        : undefined,
    email: getBusinessFieldValue(formData, "businessEmail"),
    website: getBusinessFieldValue(formData, "website"),
    companyStructure: getBusinessFieldValue(formData, "companyStructure"),
    stateFiled: normalizeFiservNormalFieldValue({
      fieldId: "state_filed",
      value: getBusinessFieldValue(formData, "stateFiled"),
      contractVersion,
    }),
    productsServicesSold: getBusinessFieldValue(
      formData,
      "productsServicesSold",
    ),
    phone: getBusinessFieldValue(formData, "phone"),
    advertisingMethods: getBusinessFieldValue(formData, "advertisingMethods"),
    employeeCount: getBusinessFieldValue(formData, "employeeCount"),
    terminalCount: getBusinessFieldValue(formData, "terminalCount"),
  });
}

function getFiservBusinessDataForErrors({
  businessData,
  hasAdditionalOwners25Pct,
}: {
  businessData: FiservBusinessDraft;
  hasAdditionalOwners25Pct: string;
}): BusinessAutosaveData {
  return {
    legalName: businessData.legalName,
    dba: businessData.dba,
    entityType: "",
    industry: businessData.industry,
    ein: "",
    taxId: businessData.taxId,
    businessDescription: "",
    businessStartDate: businessData.businessStartDate,
    streetAddress: "",
    city: "",
    state: "",
    zip: "",
    phone: businessData.phone,
    email: "",
    website: businessData.website,
    businessAddressStreet: businessData.businessAddress.street,
    businessAddressCity: businessData.businessAddress.city,
    businessAddressState: businessData.businessAddress.state,
    businessAddressZip: businessData.businessAddress.zip,
    legalAddressStreet: businessData.legalAddress.street,
    legalAddressCity: businessData.legalAddress.city,
    legalAddressState: businessData.legalAddress.state,
    legalAddressZip: businessData.legalAddress.zip,
    legalAddressSameAsBusiness: businessData.legalAddressSameAsBusiness
      ? "true"
      : "false",
    billingAddressSource: businessData.billingAddressSource ?? "",
    businessEmail: businessData.email,
    companyStructure: businessData.companyStructure,
    stateFiled: businessData.stateFiled,
    productsServicesSold: businessData.productsServicesSold,
    hasAdditionalOwners25Pct,
    advertisingMethods: businessData.advertisingMethods,
    employeeCount: businessData.employeeCount,
    terminalCount: businessData.terminalCount,
  };
}

function getBusinessFieldErrors(
  businessData: BusinessAutosaveData,
  packetPackage: string,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
  phase: "partial_save" | "completion" = "completion",
) {
  const fieldErrors: Partial<Record<BusinessFieldName, string>> = {};

  if (isStandardPreApplicationPacket(packetPackage)) {
    return validateStandardPublicSection({
      section: "business",
      values: businessData,
    }).fieldErrors as Partial<Record<BusinessFieldName, string>>;
  }

  if (isFiservPacket(packetPackage)) {
    return validateFiservPublicSection({
      section: "business",
      values: businessData,
      contractVersion,
      phase,
    }).fieldErrors as Partial<Record<BusinessFieldName, string>>;
  }

  for (const fieldName of getRequiredBusinessFieldNames(packetPackage)) {
    if (!businessData[fieldName]) {
      fieldErrors[fieldName] = BUSINESS_INFO_REQUIRED_FIELD_ERROR_MESSAGE;
    }
  }

  if (businessData.email && !isValidEmail(businessData.email)) {
    fieldErrors.email = EMAIL_CAPTURE_ERROR_MESSAGE;
  }

  if (businessData.businessEmail && !isValidEmail(businessData.businessEmail)) {
    fieldErrors.businessEmail = EMAIL_CAPTURE_ERROR_MESSAGE;
  }

  return fieldErrors;
}

function getOwnersFieldValue(formData: FormData, fieldName: OwnersFieldName) {
  const value = formData.get(fieldName);

  if (typeof value !== "string") {
    return "";
  }

  return value.trim();
}

function getOwnerFirstName(ownersData: OwnersAutosaveData) {
  if (ownersData.firstName) {
    return ownersData.firstName;
  }

  return ownersData.fullName.split(/\s+/).filter(Boolean)[0] ?? "";
}

function getOwnerLastName(ownersData: OwnersAutosaveData) {
  if (ownersData.lastName) {
    return ownersData.lastName;
  }

  const [, ...lastNameParts] = ownersData.fullName.split(/\s+/).filter(Boolean);

  return lastNameParts.join(" ");
}

function getRequiredOwnerFieldNames(packetPackage: string) {
  if (isStandardPreApplicationPacket(packetPackage)) {
    return REQUIRED_STANDARD_OWNERS_FIELD_NAMES;
  }

  if (isFiservPacket(packetPackage)) {
    return REQUIRED_FISERV_OWNER_FIELD_NAMES;
  }

  return REQUIRED_OWNERS_FIELD_NAMES;
}

function packetUsesOwnerIdentityDateOfBirth(packetPackage: string) {
  return isFiservPacket(packetPackage);
}

function packetUsesOwnerIdentityRecords(packetPackage: string) {
  return packetUsesOwnerIdentityDateOfBirth(packetPackage);
}

function sanitizeStandardPublicAutosaveData(
  packetPackage: string,
  autosaveData: Record<string, unknown>,
) {
  if (!isStandardPreApplicationPacket(packetPackage)) {
    return autosaveData;
  }

  const sanitizedData =
    sanitizeStandardPreApplicationRemovedFields(autosaveData);

  return isRecord(sanitizedData) ? sanitizedData : autosaveData;
}

function sanitizePublicAutosaveData(
  packetPackage: string,
  autosaveData: Record<string, unknown>,
) {
  if (isFiservPacket(packetPackage)) {
    return sanitizeFiservPublicAutosaveData(autosaveData);
  }

  return sanitizeStandardPublicAutosaveData(packetPackage, autosaveData);
}

function getFiservOwnerAutosaveData(
  formData: FormData,
  contractVersion: FiservApplicationFieldContractVersion,
): FiservOwnerDraft {
  return {
    firstName: getOwnersFieldValue(formData, "firstName"),
    lastName: getOwnersFieldValue(formData, "lastName"),
    email: getOwnersFieldValue(formData, "email"),
    phone: getOwnersFieldValue(formData, "phone"),
    homeAddress: {
      street: getOwnersFieldValue(formData, "homeAddress"),
      city: getOwnersFieldValue(formData, "city"),
      state: normalizeFiservNormalFieldValue({
        fieldId: "owner_home_state",
        value: getOwnersFieldValue(formData, "state"),
        contractVersion,
      }),
      zip: getOwnersFieldValue(formData, "zip"),
    },
    title: getOwnersFieldValue(formData, "title"),
    ownershipPct: normalizeFiservNormalFieldValue({
      fieldId: "owner_ownership_pct",
      value: getOwnersFieldValue(formData, "ownershipPct"),
      contractVersion,
    }),
    dateOfBirth: "",
    ssn: "",
    role: "signer",
  };
}

function getFiservOwnerDataForErrors({
  ownerData,
  hasAdditionalOwners25Pct,
}: {
  ownerData: FiservOwnerDraft;
  hasAdditionalOwners25Pct: string;
}): OwnersAutosaveData {
  return {
    firstName: ownerData.firstName,
    lastName: ownerData.lastName,
    fullName: [ownerData.firstName, ownerData.lastName]
      .filter(Boolean)
      .join(" "),
    title: ownerData.title,
    email: ownerData.email,
    phone: ownerData.phone,
    homeAddress: ownerData.homeAddress.street,
    city: ownerData.homeAddress.city,
    state: ownerData.homeAddress.state,
    zip: ownerData.homeAddress.zip,
    ownershipPct: ownerData.ownershipPct,
    dateOfBirth: ownerData.dateOfBirth,
    country: "",
    ssn: ownerData.ssn,
    hasAdditionalOwners25Pct,
    role: "signer",
  };
}

function getOwnersFieldErrors(
  ownersData: OwnersAutosaveData,
  packetPackage: string,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
  phase: "partial_save" | "completion" = "completion",
) {
  const fieldErrors: Partial<Record<OwnersFieldName, string>> = {};
  const requiredOwnerFieldNames = getRequiredOwnerFieldNames(packetPackage);

  if (isStandardPreApplicationPacket(packetPackage)) {
    const standardFieldErrors = validateStandardPublicSection({
      section: "owner",
      values: ownersData,
    }).fieldErrors as Partial<Record<OwnersFieldName, string>>;

    delete standardFieldErrors.dateOfBirth;

    return standardFieldErrors;
  }

  if (isFiservPacket(packetPackage)) {
    return validateFiservPublicSection({
      section: "owner",
      values: ownersData,
      contractVersion,
      phase,
    }).fieldErrors as Partial<Record<OwnersFieldName, string>>;
  }

  for (const fieldName of requiredOwnerFieldNames) {
    if (!ownersData[fieldName]) {
      fieldErrors[fieldName] = BUSINESS_INFO_REQUIRED_FIELD_ERROR_MESSAGE;
    }
  }

  if (isStandardPreApplicationPacket(packetPackage)) {
    if (!getOwnerFirstName(ownersData)) {
      fieldErrors.firstName = BUSINESS_INFO_REQUIRED_FIELD_ERROR_MESSAGE;
    }

    if (!getOwnerLastName(ownersData)) {
      fieldErrors.lastName = BUSINESS_INFO_REQUIRED_FIELD_ERROR_MESSAGE;
    }

    delete fieldErrors.fullName;
  }

  if (ownersData.email && !isValidEmail(ownersData.email)) {
    fieldErrors.email = EMAIL_CAPTURE_ERROR_MESSAGE;
  }

  if (
    ownersData.ownershipPct &&
    !isValidOwnershipPercentage(ownersData.ownershipPct)
  ) {
    fieldErrors.ownershipPct = "Enter an ownership percentage from 0 to 100.";
  }

  return fieldErrors;
}

function getProcessingFieldValue(
  formData: FormData,
  fieldName: ProcessingFieldName,
) {
  const value = formData.get(fieldName);

  if (typeof value !== "string") {
    return "";
  }

  return value.trim();
}

function isNumericishAmount(value: string) {
  const normalizedValue = value.replace(/[$,\s]/g, "");

  return /^\d+(\.\d{1,2})?$/.test(normalizedValue);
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

function getPaymentMixTotalError(
  processingData: ProcessingValidationData,
  packetPackage: string,
) {
  const paymentMixFieldNames = getPaymentMixProcessingFieldNames(packetPackage);
  const hasEveryPaymentMixValue = paymentMixFieldNames.every(
    (fieldName) => processingData[fieldName],
  );
  const hasOnlyValidPercentages = paymentMixFieldNames.every((fieldName) =>
    isValidPercentage(processingData[fieldName] ?? ""),
  );

  if (!hasEveryPaymentMixValue || !hasOnlyValidPercentages) {
    return null;
  }

  const total = paymentMixFieldNames.reduce(
    (currentTotal, fieldName) =>
      currentTotal + Number(processingData[fieldName]),
    0,
  );

  return total === 100 ? null : "Payment mix must total 100%.";
}

function getRequiredProcessingFieldNames(packetPackage: string) {
  if (isStandardPreApplicationPacket(packetPackage)) {
    return REQUIRED_STANDARD_PROCESSING_FIELD_NAMES;
  }

  if (isFiservPacket(packetPackage)) {
    return REQUIRED_FISERV_PROCESSING_FIELD_NAMES;
  }

  return REQUIRED_PROCESSING_FIELD_NAMES;
}

function getAmountProcessingFieldNames(packetPackage: string) {
  return isFiservPacket(packetPackage)
    ? FISERV_AMOUNT_PROCESSING_FIELD_NAMES
    : AMOUNT_PROCESSING_FIELD_NAMES;
}

function getPercentageProcessingFieldNames(packetPackage: string) {
  return isFiservPacket(packetPackage)
    ? FISERV_PERCENTAGE_PROCESSING_FIELD_NAMES
    : PERCENTAGE_PROCESSING_FIELD_NAMES;
}

function getPaymentMixProcessingFieldNames(packetPackage: string) {
  return isFiservPacket(packetPackage)
    ? FISERV_PAYMENT_MIX_PROCESSING_FIELD_NAMES
    : PAYMENT_MIX_PROCESSING_FIELD_NAMES;
}

function getFiservProcessingAutosaveData(
  formData: FormData,
  contractVersion: FiservApplicationFieldContractVersion,
): FiservProcessingDraft {
  const cardAcceptanceMethodValue = getProcessingFieldValue(
    formData,
    "cardAcceptanceMethod",
  );
  const cardAcceptanceMethod = isFiservCardAcceptanceMethod(
    cardAcceptanceMethodValue,
  )
    ? cardAcceptanceMethodValue
    : "";
  const currentlyProcessesCreditCardsValue = getProcessingFieldValue(
    formData,
    "currentlyProcessesCreditCards",
  );
  const currentlyProcessesCreditCards =
    currentlyProcessesCreditCardsValue === "true"
      ? true
      : currentlyProcessesCreditCardsValue === "false"
        ? false
        : null;

  return {
    cardAcceptanceMethod,
    saleTransactionMethod:
      usesModernFiservProcessingContract(contractVersion) &&
      cardAcceptanceMethod
        ? deriveFiservSaleTransactionMethod(cardAcceptanceMethod)
        : {
            cardPresentSwipedInPerson: normalizeFiservFieldValue({
              value: getProcessingFieldValue(
                formData,
                "cardPresentSwipedInPerson",
              ),
              normalization: "percentString",
            }),
            keyed: normalizeFiservFieldValue({
              value: getProcessingFieldValue(formData, "keyed"),
              normalization: "percentString",
            }),
            mailTelephoneOrder: normalizeFiservFieldValue({
              value: getProcessingFieldValue(formData, "mailTelephoneOrder"),
              normalization: "percentString",
            }),
            internetEcommerce: normalizeFiservFieldValue({
              value: getProcessingFieldValue(formData, "internetEcommerce"),
              normalization: "percentString",
            }),
          },
    grossMonthlySalesVolume: normalizeFiservNormalFieldValue({
      fieldId: "gross_monthly_sales_volume",
      value: getProcessingFieldValue(formData, "grossMonthlySalesVolume"),
      contractVersion,
    }),
    averageTicket:
      contractVersion === "legacy"
        ? normalizeFiservFieldValue({
            value: getProcessingFieldValue(formData, "averageTicket"),
            normalization: "currencyString",
          })
        : normalizeFiservNormalFieldValue({
            fieldId: "processing_average_ticket",
            value: getProcessingFieldValue(formData, "averageTicket"),
            contractVersion,
          }),
    highestTicketAmount: normalizeFiservNormalFieldValue({
      fieldId: "highest_ticket_amount",
      value: getProcessingFieldValue(formData, "highestTicketAmount"),
      contractVersion,
    }),
    currentlyProcessesCreditCards,
    currentProcessor: normalizeFiservCurrentProcessor(
      currentlyProcessesCreditCards,
      getProcessingFieldValue(formData, "currentProcessor"),
    ),
    averageTransactionToDeliveryTimeframe: getProcessingFieldValue(
      formData,
      "averageTransactionToDeliveryTimeframe",
    ),
    refundPolicyType: getProcessingFieldValue(formData, "refundPolicyType"),
  };
}

function getFiservProcessingDataForErrors(
  processingData: FiservProcessingDraft,
): ProcessingValidationData {
  return {
    cardAcceptanceMethod: processingData.cardAcceptanceMethod,
    cardPresentSwipedInPerson:
      processingData.saleTransactionMethod.cardPresentSwipedInPerson,
    keyed: processingData.saleTransactionMethod.keyed,
    mailTelephoneOrder: processingData.saleTransactionMethod.mailTelephoneOrder,
    internetEcommerce: processingData.saleTransactionMethod.internetEcommerce,
    grossMonthlySalesVolume: processingData.grossMonthlySalesVolume,
    averageTicket: processingData.averageTicket,
    highestTicketAmount: processingData.highestTicketAmount,
    currentlyProcessesCreditCards:
      processingData.currentlyProcessesCreditCards === null
        ? ""
        : String(processingData.currentlyProcessesCreditCards),
    currentProcessor: processingData.currentProcessor,
    averageTransactionToDeliveryTimeframe:
      processingData.averageTransactionToDeliveryTimeframe,
    refundPolicyType: processingData.refundPolicyType,
  };
}

function getProcessingFieldErrors(
  processingData: ProcessingValidationData,
  packetPackage: string,
  contractVersion: FiservApplicationFieldContractVersion = "legacy",
  phase: "partial_save" | "completion" = "completion",
) {
  const fieldErrors: Partial<Record<ProcessingFieldName, string>> = {};

  if (isStandardPreApplicationPacket(packetPackage)) {
    return validateStandardPublicSection({
      section: "processing",
      values: processingData as Record<string, string>,
    }).fieldErrors as Partial<Record<ProcessingFieldName, string>>;
  }

  if (isFiservPacket(packetPackage)) {
    return validateFiservPublicSection({
      section: "processing",
      values: processingData as Record<string, string>,
      contractVersion,
      phase,
    }).fieldErrors as Partial<Record<ProcessingFieldName, string>>;
  }

  for (const fieldName of getRequiredProcessingFieldNames(packetPackage)) {
    if (!processingData[fieldName]) {
      fieldErrors[fieldName] = BUSINESS_INFO_REQUIRED_FIELD_ERROR_MESSAGE;
    }
  }

  for (const fieldName of getAmountProcessingFieldNames(packetPackage)) {
    if (
      processingData[fieldName] &&
      !isNumericishAmount(processingData[fieldName])
    ) {
      fieldErrors[fieldName] = "Enter a numeric amount.";
    }
  }

  for (const fieldName of getPercentageProcessingFieldNames(packetPackage)) {
    if (
      processingData[fieldName] &&
      !isValidPercentage(processingData[fieldName])
    ) {
      fieldErrors[fieldName] = "Enter a percentage from 0 to 100.";
    }
  }

  if (
    isFiservPacket(packetPackage) &&
    processingData.averageTransactionToDeliveryTimeframe &&
    !FISERV_DELIVERY_TIMEFRAME_OPTIONS.includes(
      processingData.averageTransactionToDeliveryTimeframe,
    )
  ) {
    fieldErrors.averageTransactionToDeliveryTimeframe =
      "Choose a transaction-to-delivery timeframe.";
  }

  if (
    isFiservPacket(packetPackage) &&
    processingData.refundPolicyType &&
    !FISERV_REFUND_POLICY_OPTIONS.includes(processingData.refundPolicyType)
  ) {
    fieldErrors.refundPolicyType = "Choose a refund policy.";
  }

  const paymentMixTotalError = getPaymentMixTotalError(
    processingData,
    packetPackage,
  );

  if (paymentMixTotalError) {
    for (const fieldName of getPaymentMixProcessingFieldNames(packetPackage)) {
      fieldErrors[fieldName] = paymentMixTotalError;
    }
  }

  return fieldErrors;
}

function getBankFieldValue(formData: FormData, fieldName: BankFieldName) {
  const value = formData.get(fieldName);

  if (typeof value !== "string") {
    return "";
  }

  return value.trim();
}

function getDigitsOnly(value: string) {
  return value.replace(/\D/g, "");
}

function isValidAbaRoutingNumber(routingNumber: string) {
  if (!/^\d{9}$/.test(routingNumber)) {
    return false;
  }

  const digits = routingNumber.split("").map((digit) => Number(digit));
  const checksum =
    3 * (digits[0] + digits[3] + digits[6]) +
    7 * (digits[1] + digits[4] + digits[7]) +
    (digits[2] + digits[5] + digits[8]);

  return checksum % 10 === 0;
}

function normalizeBankAccountType(value: string) {
  const normalizedValue = value.trim().toLowerCase();

  return normalizedValue === "checking" || normalizedValue === "savings"
    ? normalizedValue
    : "";
}

function getBankFieldErrors(bankData: BankFormData) {
  const fieldErrors: Partial<Record<BankFieldName, string>> = {};
  const normalizedAccountType = normalizeBankAccountType(bankData.accountType);
  const routingNumber = getDigitsOnly(bankData.routingNumber);
  const accountNumber = getDigitsOnly(bankData.accountNumber);
  const confirmAccountNumber = getDigitsOnly(bankData.confirmAccountNumber);

  if (!bankData.accountHolderName) {
    fieldErrors.accountHolderName = BUSINESS_INFO_REQUIRED_FIELD_ERROR_MESSAGE;
  }

  if (!bankData.bankName) {
    fieldErrors.bankName = BUSINESS_INFO_REQUIRED_FIELD_ERROR_MESSAGE;
  }

  if (!normalizedAccountType) {
    fieldErrors.accountType = "Choose checking or savings.";
  }

  if (!routingNumber) {
    fieldErrors.routingNumber = BUSINESS_INFO_REQUIRED_FIELD_ERROR_MESSAGE;
  } else if (!isValidAbaRoutingNumber(routingNumber)) {
    fieldErrors.routingNumber = "Enter a valid 9-digit routing number.";
  }

  if (!accountNumber) {
    fieldErrors.accountNumber = BUSINESS_INFO_REQUIRED_FIELD_ERROR_MESSAGE;
  } else if (!/^\d{4,17}$/.test(accountNumber)) {
    fieldErrors.accountNumber = "Enter a 4-17 digit account number.";
  }

  if (!confirmAccountNumber) {
    fieldErrors.confirmAccountNumber =
      BUSINESS_INFO_REQUIRED_FIELD_ERROR_MESSAGE;
  } else if (accountNumber !== confirmAccountNumber) {
    fieldErrors.confirmAccountNumber = "Account numbers do not match.";
  }

  return fieldErrors;
}

function getFiservBankFieldErrors(
  bankData: FiservBankingDraft & { confirmAccountNumber: string },
  contractVersion: FiservApplicationFieldContractVersion,
) {
  const fieldErrors = validateFiservPublicSection({
    section: "bank",
    values: bankData,
    contractVersion,
  }).fieldErrors as Partial<Record<BankFieldName, string>>;
  const accountNumber = getDigitsOnly(bankData.accountNumber);
  const confirmAccountNumber = getDigitsOnly(bankData.confirmAccountNumber);

  if (!confirmAccountNumber) {
    fieldErrors.confirmAccountNumber =
      BUSINESS_INFO_REQUIRED_FIELD_ERROR_MESSAGE;
  } else if (accountNumber !== confirmAccountNumber) {
    fieldErrors.confirmAccountNumber = "Account numbers do not match.";
  }

  return fieldErrors;
}

function getPublicSubmissionCompletionError({
  email,
  autosaveData,
  bankSummary,
  ownerIdentitySummaries,
  documentSummaries,
  requiredDocumentKeys,
  packetPackage,
}: {
  email: string | null;
  autosaveData: Record<string, unknown>;
  bankSummary: PublicSubmissionBankAccountMaskedSummary | null;
  ownerIdentitySummaries: PublicSubmissionOwnerIdentityFieldSummary[];
  documentSummaries: { requirementKey: string }[];
  requiredDocumentKeys: string[];
  packetPackage: string;
}) {
  if (!email) {
    return "Enter your email before submitting.";
  }

  if (!hasSavedBusinessInfo(autosaveData, packetPackage)) {
    return "Complete business details before submitting.";
  }

  if (!hasSavedOwnersInfo(autosaveData, packetPackage, ownerIdentitySummaries)) {
    return "Complete owner information before submitting.";
  }

  if (!hasSavedProcessingInfo(autosaveData, packetPackage)) {
    return "Complete processing information before submitting.";
  }

  if (!isStandardPreApplicationPacket(packetPackage) && !bankSummary) {
    return "Save your bank account before submitting.";
  }

  const uploadedRequirementKeys = new Set(
    documentSummaries.map((document) => document.requirementKey),
  );
  const missingRequiredDocument = requiredDocumentKeys.find(
    (requirementKey) => !uploadedRequirementKeys.has(requirementKey),
  );

  if (missingRequiredDocument) {
    return "Upload the required documents before submitting.";
  }

  return null;
}

function hasReviewAcknowledgement(formData: FormData) {
  return formData.get("reviewAcknowledged") === "true";
}

function getRecordString(data: Record<string, unknown>, fieldName: string) {
  const value = data[fieldName];

  return typeof value === "string" ? value.trim() : "";
}

function getRecordBoolean(data: Record<string, unknown>, fieldName: string) {
  const value = data[fieldName];

  return typeof value === "boolean" ? value : null;
}

function getPublicSubmissionPacketPackage(
  formSnapshot: Record<string, unknown>,
) {
  const packetPackage = getRecordString(formSnapshot, "packetPackage");

  return ALLOWED_ONLINE_FORM_PACKET_PACKAGES.has(packetPackage)
    ? packetPackage
    : "pre_application";
}

function getApplicationDetailFullStandardSignedReviewPath(slug: string) {
  const token = getPacketCompletionTokenFromContextKey(slug);

  if (!token) {
    throw new PublicSubmissionUnavailableError();
  }

  return `/forms/packet/${encodeURIComponent(token)}/review`;
}

function getUrlUtmParams(formData: FormData) {
  const utmParams = getOptionalFormText(formData, "utmParams");

  if (!utmParams) {
    return {};
  }

  try {
    const parsedParams = JSON.parse(utmParams);

    if (!parsedParams || typeof parsedParams !== "object") {
      return {};
    }

    return Object.entries(parsedParams).reduce<Record<string, string>>(
      (params, [key, value]) => {
        if (typeof value === "string" && value.trim()) {
          params[key] = value.trim();
        }

        return params;
      },
      {},
    );
  } catch {
    return {};
  }
}

export async function startPublicSubmissionSessionWithEmail(
  _previousState: StartPublicSubmissionSessionWithEmailState = INITIAL_START_PUBLIC_SUBMISSION_SESSION_WITH_EMAIL_STATE,
  formData: FormData,
): Promise<StartPublicSubmissionSessionWithEmailState> {
  void _previousState;
  const slug = getRequiredFormText(formData, "slug");
  const email = getRequiredFormText(formData, "email");

  if (!isValidEmail(email)) {
    return {
      error: EMAIL_CAPTURE_ERROR_MESSAGE,
    };
  }

  // Canonical Start is explicit. Do not consult a slug cookie, email match or
  // legacy session to choose its Application. The writer rechecks the source
  // under lock and recovers a committed receipt even after unpublication.
  const [entrySource] = isPacketCompletionContextKey(slug)
    ? []
    : await getDb()
        .select({
          packetPackage: onlineApplicationForms.packetPackage,
          processorTarget: onlineApplicationForms.processorTarget,
          pricingData: onlineApplicationForms.pricingData,
        })
        .from(onlineApplicationForms)
        .where(eq(onlineApplicationForms.slug, slug));
  if (entrySource && isCanonicalOnlineEntry(entrySource)) {
    let publicPath: string | null = null;
    try {
      const result = await startCanonicalOnlineApplication({
        countryObservation: await publicFormCountry(),
        slug,
        operationId: getRequiredFormText(formData, "startOperationId"),
        email,
        utmParams: getUrlUtmParams(formData),
        referrer: getOptionalFormText(formData, "referrer"),
        landingPageUrl: getOptionalFormText(formData, "landingPageUrl"),
        embedOrigin: getOptionalFormText(formData, "embedOrigin"),
      });
      if (!result) return { error: PUBLIC_LINK_UNAVAILABLE_MESSAGE };
      publicPath = result.publicPath;
      if (result.sessionToken && result.tokenExpiresAt) {
        const cookieStore = await cookies();
        cookieStore.set({
          name: getPublicSessionCookieName(result.publicPath.slice("/forms/".length)),
          value: result.sessionToken,
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
          path: result.publicPath,
          expires: result.tokenExpiresAt,
        });
      }
    } catch (error) {
      if (error instanceof OnlineStartRateLimited) return { error: ONLINE_START_RETRY_MESSAGE };
      return { error: "Start could not be confirmed. Retry this same Start." };
    }
    redirect(publicPath);
  }

  if (isPacketCompletionContextKey(slug)) {
    const packetToken = getPacketCompletionTokenFromContextKey(slug);

    if (!packetToken) {
      return { error: PUBLIC_LINK_UNAVAILABLE_MESSAGE };
    }

    const link = await getActiveIndividualPacketCompletionLinkByToken({
      token: packetToken,
    });

    if (!link) {
      return { error: PUBLIC_LINK_UNAVAILABLE_MESSAGE };
    }

    const now = new Date();
    const replacementAccess = await getReissuedPacketSessionCredential(packetToken).catch(() => undefined);
    if (replacementAccess === undefined) return { error: PUBLIC_LINK_UNAVAILABLE_MESSAGE };
    const rawToken = replacementAccess?.token ?? generatePublicSessionToken();
    const tokenExpiresAt = replacementAccess?.expiresAt ?? getPublicSessionTokenExpiry(now);
    const sessionTokenHash = hashPublicSessionToken(rawToken);
    const urlUtmParams = getUrlUtmParams(formData);
    let outcome: Awaited<ReturnType<typeof startIndividualPacketSession>>;
    try {
      outcome = await startIndividualPacketSession({
        countryObservation: await publicFormCountry(),
        initialContact: { email, sessionTokenHash, tokenExpiresAt },
        link: {
          ...link,
          tokenHash: hashPublicCompletionLinkToken(packetToken),
        },
        initialize: async (db) => {
          const currentLink = await getActiveIndividualPacketCompletionLinkByToken({
            token: packetToken,
            database: db,
          });
          if (!currentLink) throw new FullStandardPublicApplicationUnavailableError();
          const prefillAutosaveData = { fiservApplicationFieldContractVersion: 3 };

          const [session] = await db
            .insert(publicSubmissionSessions)
            .values({
              organizationId: currentLink.organizationId,
              onlineApplicationFormId: null,
              individualPacketCompletionLinkId: currentLink.id,
              sourceType: "individual_packet",
              email,
              status: "email_captured",
              sessionTokenHash,
              tokenExpiresAt,
              referrer: getOptionalFormText(formData, "referrer"),
              landingPageUrl: getOptionalFormText(formData, "landingPageUrl"),
              embedOrigin: getOptionalFormText(formData, "embedOrigin"),
              utmParams: urlUtmParams,
              formVersionSnapshot: null,
              formSnapshot: {
                ...withFiservApplicationFieldContractVersion(
                  {},
                  getFiservApplicationFieldContractVersion(currentLink.setupSnapshot),
                ),
                sourceType: "individual_packet",
                sourceLabel: currentLink.setupSnapshot.sourceLabel,
                productType: currentLink.setupSnapshot.productType,
                packetPackage: currentLink.setupSnapshot.packetPackage,
                processorTarget: currentLink.setupSnapshot.processorTarget,
                signatureRequired: currentLink.setupSnapshot.signatureRequired,
                sourceMetadata: currentLink.setupSnapshot.sourceMetadata,
                assignedAgent: currentLink.setupSnapshot.assignedAgent,
                pricing:
                  currentLink.pricingMode || currentLink.pricingData
                    ? {
                        pricingMode:
                          currentLink.pricingMode ??
                          currentLink.setupSnapshot.pricing?.pricingMode ??
                          null,
                        selectedPricingTemplateKey:
                          currentLink.selectedPricingTemplateKey ??
                          currentLink.setupSnapshot.pricing?.selectedPricingTemplateKey ??
                          null,
                        pricingData:
                          currentLink.pricingData ??
                          currentLink.setupSnapshot.pricing?.pricingData ??
                          {},
                        modifiedFromTemplate:
                          currentLink.modifiedFromTemplate ??
                          currentLink.setupSnapshot.pricing?.modifiedFromTemplate ??
                          false,
                      }
                    : currentLink.setupSnapshot.pricing,
              },
              autosaveData: prefillAutosaveData,
              lastSeenAt: now,
              createdAt: now,
              updatedAt: now,
            })
            .returning({ id: publicSubmissionSessions.id });

          if (session) {
            // Ownership is established at Application creation, never inferred
            // from field version, route provenance or the absence of a session.
            if (
              currentLink.applicationDraftData?.documentRequestOwnershipVersion !== undefined &&
              !applicationOwnsDocumentRequests(currentLink.applicationDraftData)
            ) {
              throw new FullStandardPublicApplicationUnavailableError();
            }
            await snapshotApplicationDocumentRequestsToSession({
              database: db,
              organizationId: currentLink.organizationId,
              applicationId: currentLink.applicationId!,
              publicSubmissionSessionId: session.id,
              canonicalFiservPacket: true,
              packetPackage: currentLink.setupSnapshot.packetPackage,
            });

            if (currentLink.applicationId) {
              await db
                .update(applications)
                .set({
                  status: IN_PROGRESS_APPLICATION_STATUS,
                  statusChangedAt: now,
                  updatedAt: now,
                })
                .where(
                  and(
                    eq(applications.id, currentLink.applicationId),
                    eq(applications.organizationId, currentLink.organizationId),
                    eq(applications.status, "draft"),
                    isNull(applications.archivedAt),
                  ),
                )
                .returning({ id: applications.id });
            }
          }

          if (!session) throw new FullStandardPublicApplicationUnavailableError();
          return session;
        },
      });
    } catch (error) {
      if (error instanceof FullStandardPublicApplicationUnavailableError) {
        return { error: PUBLIC_LINK_UNAVAILABLE_MESSAGE };
      }

      throw error;
    }
    revalidatePath("/");
    revalidatePath("/dashboard/applications");
    revalidatePath(`/dashboard/applications/${link.applicationId}`);
    revalidatePath("/applications");
    revalidatePath(`/applications/${link.applicationId}`);

    if (outcome.created) {
      const cookieStore = await cookies();

      cookieStore.set({
        name: getPublicSessionCookieName(slug),
        value: rawToken,
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: getPublicCompletionPath(slug),
        expires: tokenExpiresAt,
      });
    }

    redirectToPublicCompletionPath(slug, "email-captured");
  }

  return { error: PUBLIC_LINK_UNAVAILABLE_MESSAGE };
}

export async function capturePublicSubmissionSessionEmail(
  _previousState: CapturePublicSubmissionSessionEmailState = INITIAL_CAPTURE_PUBLIC_SUBMISSION_SESSION_EMAIL_STATE,
  formData: FormData,
): Promise<CapturePublicSubmissionSessionEmailState> {
  void _previousState;
  const slug = getRequiredFormText(formData, "slug");
  const email = getRequiredFormText(formData, "email");

  if (!isValidEmail(email)) {
    return {
      error: EMAIL_CAPTURE_ERROR_MESSAGE,
    };
  }

  const currentSession = await getActivePublicSubmissionSessionForSlug(slug);

  if (!currentSession) {
    return {
      error: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
    };
  }

  if (isSubmittedPublicSubmissionSession(currentSession)) {
    redirectToSubmittedPublicForm(slug);
  }

  if (currentSession.sourceType === "individual_packet") {
    try {
      const target = getFullStandardPublicApplicationEligibilityTarget(currentSession);
      if (!target) return { error: PUBLIC_LINK_UNAVAILABLE_MESSAGE };
      const result = await mutateWritableFullStandardPublicSession({
        countryObservation: await publicFormCountry(),
        target,
        mutation: { kind: "email_touch", email },
      });
      if (!result.ok) return { error: PUBLIC_LINK_UNAVAILABLE_MESSAGE };
    } catch (error) {
      if (error instanceof FullStandardPublicApplicationUnavailableError) {
        return { error: PUBLIC_LINK_UNAVAILABLE_MESSAGE };
      }
      throw error;
    }
    redirectToPublicCompletionPath(slug, "email-captured");
  }

  return { error: PUBLIC_LINK_UNAVAILABLE_MESSAGE };
}

function hasCurrentPacketProgress(
  formData: FormData,
  session: ActivePublicSubmissionSession,
) {
  if (session.sourceType !== "individual_packet") return true;
  const expected = formData.get("expectedAutosaveData");
  if (typeof expected !== "string") return false;
  try {
    const value: unknown = JSON.parse(expected);
    if (!isRecord(value)) return false;
    if (session.autosaveData.signingWriteAuthority !== value.signingWriteAuthority) return false;
    const packetPackage = getPublicSubmissionSessionPacketPackage(session);
    // Current-answer projections can include optional undefined properties. Compare
    // their JSON representation, which is what the browser and database retain.
    return isDeepStrictEqual(
      JSON.parse(
        JSON.stringify(sanitizePublicAutosaveData(packetPackage, value)),
      ),
      JSON.parse(
        JSON.stringify(sanitizePublicAutosaveData(packetPackage, session.autosaveData)),
      ),
    );
  } catch {
    return false;
  }
}

export async function savePublicSubmissionSessionBusinessInfo(
  _previousState: SavePublicSubmissionSessionBusinessInfoState = INITIAL_SAVE_PUBLIC_SUBMISSION_SESSION_BUSINESS_INFO_STATE,
  formData: FormData,
): Promise<SavePublicSubmissionSessionBusinessInfoState> {
  void _previousState;
  const slug = getRequiredFormText(formData, "slug");
  const currentSession = await getActivePublicSubmissionSessionForSlug(slug);

  if (!currentSession) {
    return {
      formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      fieldErrors: {},
    };
  }

  if (isSubmittedPublicSubmissionSession(currentSession)) {
    redirectToSubmittedPublicForm(slug);
  }
  if (!hasCurrentPacketProgress(formData, currentSession)) {
    return {
      formError: "Progress changed or is no longer editable. Reload before saving again.",
      fieldErrors: {},
    };
  }

  if (hasApplicationCurrentAnswers(currentSession.applicationDraftData)) {
    seedApplicationCurrentAnswerForm(formData, currentSession.applicationDraftData);
  }
  const packetPackage = getPublicSubmissionSessionPacketPackage(currentSession);
  const existingAutosaveData = isRecord(currentSession.autosaveData)
    ? currentSession.autosaveData
    : {};

  let contractVersion: FiservApplicationFieldContractVersion;
  try {
    contractVersion = assertAvailableFiservPublicSessionLineage(currentSession);
  } catch {
    return {
      formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      fieldErrors: {},
    };
  }

  const businessData = getFiservBusinessAutosaveData(formData, contractVersion);
  const hasAdditionalOwners25Pct =
    getBusinessFieldValue(formData, "hasAdditionalOwners25Pct") || "No";
  const fieldErrors = getBusinessFieldErrors(
    getFiservBusinessDataForErrors({
      businessData,
      hasAdditionalOwners25Pct,
    }),
    packetPackage,
    contractVersion,
    contractVersion === 3 ? "partial_save" : "completion",
  );

  if (Object.keys(fieldErrors).length > 0) {
    return {
      formError: null,
      fieldErrors,
    };
  }

  const nextAutosaveData: FiservAutosaveData = {
    ...getFiservAutosaveData(existingAutosaveData),
    business: businessData,
    ownersMeta: { hasAdditionalOwners25Pct },
  };

  const target = getFullStandardPublicApplicationEligibilityTarget(currentSession);

  if (!target) {
    return {
      formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      fieldErrors: {},
    };
  }

  const result = await mutateWritableFullStandardPublicSession({
    countryObservation: await publicFormCountry(),
    target,
    expectedAutosaveData: currentSession.autosaveData,
    mutation: {
      kind: "progress_save",
      autosaveData: nextAutosaveData,
    },
  });

  if (!result.ok) {
    return {
      formError:
        contractVersion === 3
          ? "Progress changed or is no longer editable. Reload before saving again."
          : PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      fieldErrors: {},
    };
  }

  return {
    formError: null,
    fieldErrors: {},
    saved: true,
    savedAt: new Date(result.session.updatedAt).toISOString(),
    autosaveData: result.session.autosaveData,
  };
}

export async function savePublicSubmissionSessionOwnersInfo(
  _previousState: SavePublicSubmissionSessionOwnersInfoState = INITIAL_SAVE_PUBLIC_SUBMISSION_SESSION_OWNERS_INFO_STATE,
  formData: FormData,
): Promise<SavePublicSubmissionSessionOwnersInfoState> {
  void _previousState;
  const slug = getRequiredFormText(formData, "slug");
  const currentSession = await getActivePublicSubmissionSessionForSlug(slug);

  if (!currentSession) {
    return {
      formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      fieldErrors: {},
    };
  }

  if (isSubmittedPublicSubmissionSession(currentSession)) {
    redirectToSubmittedPublicForm(slug);
  }

  const existingAutosaveData = isRecord(currentSession.autosaveData)
    ? currentSession.autosaveData
    : {};
  if (!hasCurrentPacketProgress(formData, currentSession)) {
    return {
      formError: "Progress changed or is no longer editable. Reload before saving again.",
      fieldErrors: {},
    };
  }

  if (hasApplicationCurrentAnswers(currentSession.applicationDraftData)) {
    seedApplicationCurrentAnswerForm(formData, currentSession.applicationDraftData);
  }
  const packetPackage = getPublicSubmissionSessionPacketPackage(currentSession);
  let fiservContractVersion: FiservApplicationFieldContractVersion = "legacy";

  if (isFiservPacket(packetPackage)) {
    try {
      fiservContractVersion = assertAvailableFiservPublicSessionLineage(currentSession);
    } catch {
      return {
        formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
        fieldErrors: {},
      };
    }
  }

  if (!hasSavedBusinessInfo(existingAutosaveData, packetPackage)) {
    return {
      formError: "Complete your business information before saving owner information.",
      fieldErrors: {},
    };
  }

  const existingFiservDraft = getFiservAutosaveData(existingAutosaveData);
  const ownerData = getFiservOwnerAutosaveData(formData, fiservContractVersion);
  const fieldErrors = getOwnersFieldErrors(
    getFiservOwnerDataForErrors({
      ownerData,
      hasAdditionalOwners25Pct: existingFiservDraft.ownersMeta.hasAdditionalOwners25Pct,
    }),
    packetPackage,
    fiservContractVersion,
    fiservContractVersion === 3 ? "partial_save" : "completion",
  );

  if (Object.keys(fieldErrors).length > 0) {
    return {
      formError: null,
      fieldErrors,
    };
  }

  const nextAutosaveData: FiservAutosaveData = {
    ...existingFiservDraft,
    owners: [ownerData],
  };
  const now = new Date();

  let signingWriteAuthority: string | undefined;

  try {
    const result = await persistFullStandardPublicApplicationOwnerOne({
      countryObservation: await publicFormCountry(),
      session: currentSession,
      autosaveData: nextAutosaveData,
      now,
    });
    signingWriteAuthority = result.signingWriteAuthority;
  } catch (error) {
    if (error instanceof FullStandardPublicApplicationUnavailableError) {
      return {
        formError:
          fiservContractVersion === 3
            ? "Progress changed or is no longer editable. Reload before saving again."
            : PUBLIC_LINK_UNAVAILABLE_MESSAGE,
        fieldErrors: {},
      };
    }

    throw error;
  }

  return {
    formError: null,
    fieldErrors: {},
    saved: true,
    savedAt: now.toISOString(),
    autosaveData:
      fiservContractVersion === 3
        ? {
            ...getApplicationCurrentAnswers(nextAutosaveData, existingAutosaveData),
            signingWriteAuthority,
          }
        : nextAutosaveData,
  };
}

export async function savePublicSubmissionSessionProcessingProfile(
  _previousState: SavePublicSubmissionSessionProcessingProfileState = INITIAL_SAVE_PUBLIC_SUBMISSION_SESSION_PROCESSING_PROFILE_STATE,
  formData: FormData,
): Promise<SavePublicSubmissionSessionProcessingProfileState> {
  void _previousState;
  const slug = getRequiredFormText(formData, "slug");
  const currentSession = await getActivePublicSubmissionSessionForSlug(slug);

  if (!currentSession) {
    return {
      formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      fieldErrors: {},
    };
  }

  if (isSubmittedPublicSubmissionSession(currentSession)) {
    redirectToSubmittedPublicForm(slug);
  }

  const existingAutosaveData = isRecord(currentSession.autosaveData)
    ? currentSession.autosaveData
    : {};
  if (!hasCurrentPacketProgress(formData, currentSession)) {
    return {
      formError: "Progress changed or is no longer editable. Reload before saving again.",
      fieldErrors: {},
    };
  }

  if (hasApplicationCurrentAnswers(currentSession.applicationDraftData)) {
    seedApplicationCurrentAnswerForm(formData, currentSession.applicationDraftData);
  }
  const packetPackage = getPublicSubmissionSessionPacketPackage(currentSession);
  let fiservContractVersion: FiservApplicationFieldContractVersion = "legacy";
  if (isFiservPacket(packetPackage)) {
    try {
      fiservContractVersion = assertAvailableFiservPublicSessionLineage(currentSession);
    } catch {
      return {
        formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
        fieldErrors: {},
      };
    }
  }
  const ownerIdentitySummaries = packetUsesOwnerIdentityRecords(packetPackage)
    ? await getPublicSubmissionOwnerIdentityMaskedSummariesForSession({
        organizationId: currentSession.organizationId,
        publicSubmissionSessionId: currentSession.id,
      })
    : [];

  if (!hasSavedBusinessInfo(existingAutosaveData, packetPackage)) {
    return {
      formError: "Complete your business information before saving processing details.",
      fieldErrors: {},
    };
  }

  if (!hasSavedOwnersInfo(existingAutosaveData, packetPackage, ownerIdentitySummaries)) {
    return {
      formError: "Complete owner information before saving processing details.",
      fieldErrors: {},
    };
  }

  const processingData = getFiservProcessingAutosaveData(formData, fiservContractVersion);
  const fieldErrors = getProcessingFieldErrors(
    getFiservProcessingDataForErrors(processingData),
    packetPackage,
    fiservContractVersion,
    fiservContractVersion === 3 ? "partial_save" : "completion",
  );

  if (Object.keys(fieldErrors).length > 0) {
    return {
      formError: null,
      fieldErrors,
    };
  }

  const nextAutosaveData: FiservAutosaveData = {
    ...getFiservAutosaveData(existingAutosaveData),
    processing: processingData,
  };

  const target = getFullStandardPublicApplicationEligibilityTarget(currentSession);

  if (!target) {
    return {
      formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      fieldErrors: {},
    };
  }

  const result = await mutateWritableFullStandardPublicSession({
    countryObservation: await publicFormCountry(),
    target,
    expectedAutosaveData: currentSession.autosaveData,
    mutation: {
      kind: "progress_save",
      autosaveData: nextAutosaveData,
    },
  });

  if (!result.ok) {
    return {
      formError:
        fiservContractVersion === 3
          ? "Progress changed or is no longer editable. Reload before saving again."
          : PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      fieldErrors: {},
    };
  }

  return {
    formError: null,
    fieldErrors: {},
    saved: true,
    savedAt: new Date(result.session.updatedAt).toISOString(),
    autosaveData: result.session.autosaveData,
  };
}

export async function savePublicSubmissionSessionBankInfo(
  _previousState: SavePublicSubmissionSessionBankInfoState = INITIAL_SAVE_PUBLIC_SUBMISSION_SESSION_BANK_INFO_STATE,
  formData: FormData,
): Promise<SavePublicSubmissionSessionBankInfoState> {
  void _previousState;
  const slug = getRequiredFormText(formData, "slug");
  const currentSession = await getActivePublicSubmissionSessionForSlug(slug);

  if (!currentSession) {
    return {
      formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      fieldErrors: {},
    };
  }

  if (isSubmittedPublicSubmissionSession(currentSession)) {
    redirectToSubmittedPublicForm(slug);
  }

  const existingAutosaveData = isRecord(currentSession.autosaveData)
    ? currentSession.autosaveData
    : {};
  const packetPackage = getPublicSubmissionSessionPacketPackage(currentSession);
  let fiservContractVersion: FiservApplicationFieldContractVersion = "legacy";
  if (isFiservPacket(packetPackage)) {
    try {
      fiservContractVersion = assertAvailableFiservPublicSessionLineage(currentSession);
    } catch {
      return {
        formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
        fieldErrors: {},
      };
    }
  }
  const ownerIdentitySummaries = packetUsesOwnerIdentityRecords(packetPackage)
    ? await getPublicSubmissionOwnerIdentityMaskedSummariesForSession({
        organizationId: currentSession.organizationId,
        publicSubmissionSessionId: currentSession.id,
      })
    : [];

  if (!hasSavedBusinessInfo(existingAutosaveData, packetPackage)) {
    return {
      formError: "Complete your business information before saving bank details.",
      fieldErrors: {},
    };
  }

  if (!hasSavedOwnersInfo(existingAutosaveData, packetPackage, ownerIdentitySummaries)) {
    return {
      formError: "Complete owner information before saving bank details.",
      fieldErrors: {},
    };
  }

  if (!hasSavedProcessingInfo(existingAutosaveData, packetPackage)) {
    return {
      formError: "Complete processing information before saving bank details.",
      fieldErrors: {},
    };
  }

  const rawBankData: BankFormData = {
    accountHolderName: getBankFieldValue(formData, "accountHolderName"),
    bankName: getBankFieldValue(formData, "bankName"),
    accountType:
      getBankFieldValue(formData, "accountType") ||
      (isFiservPacket(packetPackage) ? "checking" : ""),
    routingNumber: getBankFieldValue(formData, "routingNumber"),
    accountNumber: getBankFieldValue(formData, "accountNumber"),
    confirmAccountNumber: getBankFieldValue(formData, "confirmAccountNumber"),
  };
  const fieldErrors = isFiservPacket(packetPackage)
    ? getFiservBankFieldErrors(rawBankData, fiservContractVersion)
    : getBankFieldErrors(rawBankData);

  if (Object.keys(fieldErrors).length > 0) {
    return {
      formError: null,
      fieldErrors,
    };
  }

  const accountType = normalizeBankAccountType(rawBankData.accountType) as BankAccountType;
  const routingNumber = getDigitsOnly(rawBankData.routingNumber);
  const accountNumber = getDigitsOnly(rawBankData.accountNumber);

  const target = getFullStandardPublicApplicationEligibilityTarget(currentSession);

  if (!target) {
    return {
      formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      fieldErrors: {},
    };
  }

  try {
    const result = await upsertWritableFullStandardPublicSubmissionBankAccount({
      countryObservation: await publicFormCountry(),
      target,
      organizationId: currentSession.organizationId,
      publicSubmissionSessionId: currentSession.id,
      accountHolderName: rawBankData.accountHolderName,
      bankName: rawBankData.bankName,
      accountType,
      routingNumber,
      accountNumber,
    });

    if (!result.ok) {
      return {
        formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
        fieldErrors: {},
      };
    }

    return {
      formError: null,
      fieldErrors: {},
      saved: true,
      savedAt: result.summary.savedAt,
      bankSummary: result.summary,
      signingWriteAuthority: result.signingWriteAuthority,
    };
  } catch {
    return {
      formError: "Bank details could not be saved securely. Please try again later.",
      fieldErrors: {},
    };
  }
}

export async function savePublicSubmissionSessionOwnerIdentityField(
  input: SavePublicSubmissionSessionOwnerIdentityFieldInput,
): Promise<SavePublicSubmissionSessionOwnerIdentityFieldResult> {
  if (
    !input ||
    typeof input.slug !== "string" ||
    typeof input.ownerIndex !== "number" ||
    typeof input.value !== "string"
  ) {
    return {
      formError: "Identity information could not be saved securely.",
      fieldErrors: {},
    };
  }

  if (!isPublicSubmissionOwnerIdentityFieldKey(input.fieldKey)) {
    return {
      formError: null,
      fieldErrors: {
        fieldKey: "Choose a valid identity field.",
      },
    };
  }

  const slug = input.slug.trim();

  if (!slug) {
    return {
      formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      fieldErrors: {},
    };
  }

  const currentSession = await getActivePublicSubmissionSessionForSlug(slug);

  if (!currentSession) {
    return {
      formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      fieldErrors: {},
    };
  }

  if (isSubmittedPublicSubmissionSession(currentSession)) {
    redirectToSubmittedPublicForm(slug);
  }

  const packetPackage = getPublicSubmissionSessionPacketPackage(currentSession);

  if (!isFiservPacket(packetPackage)) {
    return {
      formError: "Identity information is not collected for this application.",
      fieldErrors: {},
    };
  }

  const target = getFullStandardPublicApplicationEligibilityTarget(currentSession);

  if (!target) {
    return {
      formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      fieldErrors: {},
    };
  }

  try {
    const result = await upsertWritableFullStandardPublicSubmissionOwnerIdentityField({
      countryObservation: await publicFormCountry(),
      target,
      organizationId: currentSession.organizationId,
      publicSubmissionSessionId: currentSession.id,
      ownerIndex: input.ownerIndex,
      fieldKey: input.fieldKey,
      value: input.value,
    });

    if (!result.ok) {
      return {
        formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
        fieldErrors: {},
      };
    }

    return {
      formError: null,
      fieldErrors: {},
      saved: true,
      savedAt: result.summary.savedAt,
      ownerIdentitySummary: result.summary,
      signingWriteAuthority: result.signingWriteAuthority,
    };
  } catch (error) {
    if (error instanceof PublicSubmissionOwnerIdentityValidationError) {
      return {
        formError: null,
        fieldErrors: error.fieldErrors,
      };
    }

    return {
      formError: "Identity information could not be saved securely. Please try again later.",
      fieldErrors: {},
    };
  }
}

export async function submitPublicSubmissionSession(
  _previousState: SubmitPublicSubmissionSessionState = INITIAL_SUBMIT_PUBLIC_SUBMISSION_SESSION_STATE,
  formData: FormData,
): Promise<SubmitPublicSubmissionSessionState> {
  void _previousState;
  const slug = getRequiredFormText(formData, "slug");
  const currentSession = await getActivePublicSubmissionSessionForSlug(slug);

  if (!currentSession) {
    return {
      formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
    };
  }

  if (
    hasApplicationCurrentAnswers(currentSession.applicationDraftData) &&
    isApplicationDetailFullStandard(currentSession) &&
    isRecord(currentSession.setupSnapshot) &&
    currentSession.setupSnapshot.signatureRequired === false
  ) {
    const target = getFullStandardPublicApplicationEligibilityTarget(currentSession);
    const token = getPacketCompletionTokenFromContextKey(slug);
    if (!target || !token) return { formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE };
    try {
      const result = await acceptCanonicalSubmission({
        countryObservation: await publicFormCountry(),
        target,
        completionTokenHash: hashPublicCompletionLinkToken(token),
        reviewedAnswers: hasCurrentPacketProgress(formData, currentSession)
          ? currentSession.autosaveData
          : null,
        acknowledged: hasReviewAcknowledgement(formData),
      });
      if ("error" in result) return { formError: result.error ?? PUBLIC_LINK_UNAVAILABLE_MESSAGE };
      // Both first acceptance and replay can recover an absent notification marker.
      await sendApplicationSubmittedNotification({
        applicationId: result.occurrence.applicationId,
        organizationId: currentSession.organizationId,
        source: "public_submit",
        submittedAt: result.occurrence.submittedAt,
      });
      revalidatePath("/applications");
      revalidatePath(`/applications/${result.occurrence.applicationId}`);
      revalidatePath("/dashboard/applications");
      revalidatePath(`/dashboard/applications/${result.occurrence.applicationId}`);
    } catch (error) {
      if (error instanceof FullStandardPublicApplicationUnavailableError)
        return { formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE };
      throw error;
    }
    redirectToSubmittedPublicForm(slug);
  }

  const fullStandardPreflight = runFullStandardPublicSubmissionPreflight({
    slug,
    session: currentSession,
  });

  if (fullStandardPreflight.handled) {
    return fullStandardPreflight.state;
  }

  if (fullStandardPreflight.signatureRequired !== true)
    return { formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE };
  if (!hasCurrentPacketProgress(formData, currentSession))
    return {
      formError:
        "Application details changed. Reload and review the current values before continuing.",
    };
  if (!hasReviewAcknowledgement(formData))
    return { formError: REVIEW_ACKNOWLEDGEMENT_ERROR_MESSAGE };
  const existingAutosaveData = currentSession.autosaveData;
  const packetPackage = getPublicSubmissionSessionPacketPackage(currentSession);
  const bankSummary = await getCurrentPublicSubmissionBankSummaryForSlug(slug);
  const ownerIdentitySummaries = packetUsesOwnerIdentityRecords(packetPackage)
    ? await getPublicSubmissionOwnerIdentityMaskedSummariesForSession({
        organizationId: currentSession.organizationId,
        publicSubmissionSessionId: currentSession.id,
      })
    : [];
  const documentSummaries = await getCurrentPublicSubmissionDocumentSummariesForSlug(slug);
  const requiredDocumentKeys =
    await getRequiredDocumentRequestKeysForPublicSubmission(currentSession);
  const completionError = getPublicSubmissionCompletionError({
    email: currentSession.email,
    autosaveData: existingAutosaveData,
    bankSummary,
    ownerIdentitySummaries,
    documentSummaries,
    requiredDocumentKeys,
    packetPackage,
  });

  if (completionError) {
    return {
      formError: completionError,
    };
  }

  const now = new Date();

  const sanitizedExistingAutosaveData = sanitizePublicAutosaveData(
    packetPackage,
    existingAutosaveData,
  );

  let completionResult: Awaited<ReturnType<typeof persistFullStandardPublicApplicationCompletion>>;

  try {
    completionResult = await persistFullStandardPublicApplicationCompletion({
      countryObservation: await publicFormCountry(),
      database: getDb(),
      session: currentSession,
      autosaveData: sanitizedExistingAutosaveData,
      now,
    });
  } catch (error) {
    if (
      error instanceof FullStandardPublicApplicationUnavailableError ||
      isPublicSubmissionUnavailableError(error)
    ) {
      return {
        formError: PUBLIC_LINK_UNAVAILABLE_MESSAGE,
      };
    }

    throw error;
  }

  const { applicationId } = completionResult;

  revalidatePath("/");
  revalidatePath("/dashboard/applications");
  revalidatePath(`/dashboard/applications/${applicationId}`);

  redirect(getApplicationDetailFullStandardSignedReviewPath(slug));
}

export async function getIndividualFiservSignedReviewHandoffState(slug: string) {
  const currentSession = await getActivePublicSubmissionSessionForSlug(slug);
  const formSnapshot =
    currentSession && isRecord(currentSession.formSnapshot)
      ? currentSession.formSnapshot
      : {};

  if (
    !currentSession ||
    !isApplicationDetailFullStandardSignedReviewHandoff({
      sourceType: currentSession.sourceType,
      setupSnapshot:
        "setupSnapshot" in currentSession
          ? (currentSession.setupSnapshot as IndividualPacketSetupSnapshot)
          : null,
      signatureRequired: getRecordBoolean(formSnapshot, "signatureRequired"),
      sessionStatus: currentSession.status,
      applicationStatus:
        "applicationStatus" in currentSession &&
        typeof currentSession.applicationStatus === "string"
          ? currentSession.applicationStatus
          : null,
    })
  ) {
    return { ready: false, reason: "unavailable" as const };
  }

  const autosaveData = isRecord(currentSession.autosaveData)
    ? currentSession.autosaveData
    : {};
  const bankSummary = await getCurrentPublicSubmissionBankSummaryForSlug(slug);
  const ownerIdentitySummaries =
    await getPublicSubmissionOwnerIdentityMaskedSummariesForSession({
      organizationId: currentSession.organizationId,
      publicSubmissionSessionId: currentSession.id,
    });
  const documentSummaries =
    await getCurrentPublicSubmissionDocumentSummariesForSlug(slug);
  const requiredDocumentKeys =
    await getRequiredDocumentRequestKeysForPublicSubmission(currentSession);
  const completionError = getPublicSubmissionCompletionError({
    email: currentSession.email,
    autosaveData,
    bankSummary,
    ownerIdentitySummaries,
    documentSummaries,
    requiredDocumentKeys,
    packetPackage: "fiserv",
  });
  const review = isRecord(autosaveData.review) ? autosaveData.review : {};

  if (completionError || review.acknowledged !== true) {
    return { ready: false, reason: "incomplete" as const };
  }

  return { ready: true as const, reason: null };
}
