import "server-only";
import { getFiservV3ProcessingReviewRows } from "@/modules/applications/fiserv-v3-processing-review";

import { and, eq, sql } from "drizzle-orm";
import { cookies } from "next/headers";

import { getDb } from "@/db/client";
import {
  publicSubmissionBankAccounts,
  type PublicSubmissionBankAccountMaskedSummary,
} from "@/db/schema";
import {
  getEffectiveFiservDraftData,
  type FiservDraftData,
} from "@/modules/applications/fiserv-draft";
import { fingerprint } from "@/modules/applications/fiserv-final-artifacts/crypto";
import { projectFiservMerchantReviewBusiness } from "@/modules/applications/fiserv-merchant-review-business";
import {
  getFiservCompositeFieldLabel,
  getFiservDraftPathValue,
  getFiservFieldOptionLabel,
  getFiservFieldLabel,
  getFiservPublicFields,
  type FiservMerchantSection,
} from "@/modules/applications/fiserv-v2-field-contract";
import {
  getFiservApplicationFieldContractVersion,
  usesModernFiservProcessingContract,
} from "@/modules/applications/fiserv-field-contract-version";
import { validateFiservPublicSection } from "@/modules/applications/fiserv-v2-field-validation";
import { getOwnerIdentityFieldSummaryValue } from "@/components/online-forms/public-owner-identity-summary";
import { getPublicSubmissionOwnerIdentityMaskedSummariesForSession } from "@/modules/online-forms/owner-identity-records";
import {
  getFullStandardSignedReviewFreezeEligibilityCtes,
  type FullStandardPublicApplicationEligibilityTarget,
} from "@/modules/online-forms/full-standard-public-application-eligibility";
import { resolveTrustedFullStandardSignedReviewTarget } from "@/modules/online-forms/full-standard-signed-review-target";
import { getFiservPublicPricingDisclosure } from "@/modules/pricing/fiserv-v2-pricing-contract";

import {
  getFiservPacketDocumentRows,
  hasFiservPacketDocumentAuthority,
  getFiservPacketDocumentReceipts,
} from "./fiserv-packet-documents";
import { getDocumentRequirementDisplay } from "./document-requirement-display";
import { getFiservSignedReviewManifest } from "./fiserv-signed-review-resources";
import { resolveFiservSignedCompletionAccess } from "./fiserv-completed-copy-access";
import { getPacketCompletionContextKey } from "./public-paths";
import { getPublicSessionCookieName } from "./session-tokens";
import { getStrictCurrentFiservSignedReviewSnapshot } from "./fiserv-signed-review-snapshot";
import {
  getAcceptedFiservSignedExecutionState,
  getFiservSignedExecutionReadModel,
} from "./fiserv-signed-execution";
import { resolveStrictCurrentFiservSignedExecutionSnapshot } from "./fiserv-signed-review-snapshot";

export type FiservSignedReviewDisplayRow = {
  label: string;
  value: string;
};

type EligibleReadRow = {
  applicationRevision: number;
  applicationDraftData: Record<string, unknown>;
  sessionAutosaveData: Record<string, unknown>;
  sessionEmail: string;
  recipientFirstName: string;
  recipientLastName: string;
  recipientEmail: string;
  recipientTitle: string;
  pricingData: Record<string, unknown>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBankSummary(
  value: unknown,
): value is PublicSubmissionBankAccountMaskedSummary {
  if (!isRecord(value)) return false;

  return (
    typeof value.bankName === "string" &&
    (value.accountType === "checking" || value.accountType === "savings") &&
    typeof value.accountLast4 === "string" &&
    value.accountLast4.length > 0 &&
    (value.routingLast4 === undefined ||
      typeof value.routingLast4 === "string") &&
    value.purpose === "deposits_and_withdrawals" &&
    typeof value.savedAt === "string"
  );
}

function formatAddress(address: {
  street: string;
  city: string;
  state: string;
  zip: string;
}) {
  const stateAndZip = [address.state, address.zip].filter(Boolean).join(" ");
  return [address.street, address.city, stateAndZip].filter(Boolean).join(", ");
}

function publicFieldValues(source: unknown, section: FiservMerchantSection) {
  const contractVersion = getFiservApplicationFieldContractVersion(source);
  return Object.fromEntries(
    getFiservPublicFields(section, contractVersion).flatMap((field) => {
      if (field.compositeChildren) {
        return field.compositeChildren.map((child) => {
          const value = getFiservDraftPathValue(source, child.draftPath);
          return [
            child.publicFormFieldName,
            typeof value === "boolean"
              ? String(value)
              : typeof value === "string"
                ? value
                : "",
          ];
        });
      }
      if (!field.publicFormFieldName) return [];
      const value = getFiservDraftPathValue(source, field.draftPath);
      return [
        [
          field.publicFormFieldName,
          typeof value === "boolean"
            ? String(value)
            : typeof value === "string"
              ? value
              : "",
        ],
      ];
    }),
  );
}

function hasCompleteSafeProjection({
  draft,
  hasDateOfBirth,
  hasSsn,
}: {
  draft: FiservDraftData;
  hasDateOfBirth: boolean;
  hasSsn: boolean;
}) {
  const contractVersion = getFiservApplicationFieldContractVersion(draft);
  const owner = {
    ...publicFieldValues(draft, "owner"),
    dateOfBirth: hasDateOfBirth ? "01/01/2000" : "",
    ssn: hasSsn ? "123456789" : "",
  };

  return ([
    ["business", publicFieldValues(draft, "business")],
    ["owner", owner],
    ["processing", publicFieldValues(draft, "processing")],
  ] as const).every(
    ([section, values]) =>
      Object.keys(
        validateFiservPublicSection({ section, values, contractVersion })
          .fieldErrors,
      ).length === 0,
  );
}

export function bankRows(
  bankSummary: PublicSubmissionBankAccountMaskedSummary,
): FiservSignedReviewDisplayRow[] {
  return [
    { label: "Bank name", value: bankSummary.bankName },
    {
      label: "Account",
      value: `${bankSummary.accountType === "checking" ? "Checking" : "Savings"} account ending in ${bankSummary.accountLast4}`,
    },
    {
      label: "Routing",
      value: bankSummary.routingLast4
        ? `Routing ending in ${bankSummary.routingLast4}`
        : "Saved",
    },
  ];
}

export function ownerRows({
  draft,
  firstName,
  lastName,
  email,
  title,
  dateOfBirthValue,
  ssnValue,
}: {
  draft: FiservDraftData;
  firstName: string;
  lastName: string;
  email: string;
  title: string;
  dateOfBirthValue: string;
  ssnValue: string;
}): FiservSignedReviewDisplayRow[] {
  const owner = draft.owners[0];

  return [
    { label: getFiservFieldLabel("owner_first_name"), value: firstName },
    { label: getFiservFieldLabel("owner_last_name"), value: lastName },
    { label: getFiservFieldLabel("owner_title"), value: title },
    { label: getFiservFieldLabel("owner_email"), value: email },
    { label: getFiservFieldLabel("owner_phone"), value: owner.phone },
    {
      label: getFiservFieldLabel("owner_home_address"),
      value: formatAddress(owner.homeAddress),
    },
    {
      label: getFiservFieldLabel("owner_ownership_pct"),
      value: owner.ownershipPct,
    },
    {
      label: getFiservFieldLabel("owner_date_of_birth"),
      value: dateOfBirthValue,
    },
    { label: getFiservFieldLabel("owner_ssn"), value: ssnValue },
  ].filter((row) => row.value);
}

export function processingRows(
  draft: FiservDraftData,
): FiservSignedReviewDisplayRow[] {
  if (getFiservApplicationFieldContractVersion(draft) === 3) {
    return getFiservV3ProcessingReviewRows(draft);
  }
  const processing = draft.processing;
  if (
    usesModernFiservProcessingContract(
      getFiservApplicationFieldContractVersion(draft),
    )
  ) {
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
  const mix = processing.saleTransactionMethod;

  return [
    {
      label: getFiservFieldLabel("sale_transaction_method"),
      value: [
        `${mix.cardPresentSwipedInPerson || "0"}% in-person`,
        `${mix.keyed || "0"}% keyed`,
        `${mix.mailTelephoneOrder || "0"}% MOTO`,
        `${mix.internetEcommerce || "0"}% e-commerce`,
      ].join(" / "),
    },
    {
      label: getFiservCompositeFieldLabel(
        "sale_transaction_method",
        "cardPresentSwipedInPerson",
      ),
      value: mix.cardPresentSwipedInPerson
        ? `${mix.cardPresentSwipedInPerson}%`
        : "",
    },
    {
      label: getFiservCompositeFieldLabel("sale_transaction_method", "keyed"),
      value: mix.keyed ? `${mix.keyed}%` : "",
    },
    {
      label: getFiservCompositeFieldLabel(
        "sale_transaction_method",
        "mailTelephoneOrder",
      ),
      value: mix.mailTelephoneOrder ? `${mix.mailTelephoneOrder}%` : "",
    },
    {
      label: getFiservCompositeFieldLabel(
        "sale_transaction_method",
        "internetEcommerce",
      ),
      value: mix.internetEcommerce ? `${mix.internetEcommerce}%` : "",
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

async function getEligibleReadRow(
  target: FullStandardPublicApplicationEligibilityTarget,
) {
  const db = getDb();
  const ctes = getFullStandardSignedReviewFreezeEligibilityCtes(target);
  const result = await db.execute<EligibleReadRow>(sql`
    with ${ctes}
    select
      application.signing_input_revision as "applicationRevision",
      application.draft_data as "applicationDraftData",
      public_session.autosave_data as "sessionAutosaveData",
      public_session.email as "sessionEmail",
      recipient.first_name as "recipientFirstName",
      recipient.last_name as "recipientLastName",
      recipient.email as "recipientEmail",
      recipient.signer_title as "recipientTitle",
      pricing.pricing_data as "pricingData"
    from signed_review_eligible
    inner join locked_application as application
      on application.id = signed_review_eligible.application_id
    inner join locked_public_session as public_session
      on public_session.id = signed_review_eligible.public_submission_session_id
    inner join locked_primary_recipient as recipient
      on recipient.id = signed_review_eligible.primary_signer_recipient_id
    inner join locked_pricing as pricing
      on pricing.id = signed_review_eligible.pricing_id
  `);

  return result.rows[0] ?? null;
}

async function getFiservSignedReviewReadModelWithIdentity(
  target: FullStandardPublicApplicationEligibilityTarget,
) {
  const row = await getEligibleReadRow(target);

  if (!row || !row.sessionEmail.trim() || !(await hasFiservPacketDocumentAuthority(target))) return null;

  const db = getDb();
  const [bankRow, documents, identitySummaries, packetRows] = await Promise.all([
    db
      .select({ maskedSummary: publicSubmissionBankAccounts.maskedSummary })
      .from(publicSubmissionBankAccounts)
      .where(
        and(
          eq(publicSubmissionBankAccounts.organizationId, target.organizationId),
          eq(
            publicSubmissionBankAccounts.publicSubmissionSessionId,
            target.publicSubmissionSessionId,
          ),
          eq(
            publicSubmissionBankAccounts.purpose,
            "deposits_and_withdrawals",
          ),
        ),
      )
      .limit(1),
    getFiservPacketDocumentReceipts(target, db),
    getPublicSubmissionOwnerIdentityMaskedSummariesForSession({
      organizationId: target.organizationId,
      publicSubmissionSessionId: target.publicSubmissionSessionId,
    }),
    getFiservPacketDocumentRows(target, db),
  ]);
  const bankSummary = bankRow[0]?.maskedSummary;
  const dateOfBirth = identitySummaries.find(
    (summary) =>
      summary.ownerIndex === 0 && summary.fieldKey === "date_of_birth",
  );
  const ssn = identitySummaries.find(
    (summary) => summary.ownerIndex === 0 && summary.fieldKey === "ssn",
  );
  const uploadedByRequestRow = new Map(
    documents.map((document) => [document.documentRequestRowId, document]),
  );
  const requiredDocuments = packetRows
    .filter((row) => row.requirementLevel === "required")
    .map((row) => {
      const document = uploadedByRequestRow.get(row.id);
      return {
        requirementKey: row.requestKey,
        label: getDocumentRequirementDisplay({
          packetPackage: "fiserv",
          row,
          hasFiles: Boolean(document),
        }).label,
        received: Boolean(document),
        filename: document?.safeDisplayFilename ?? null,
      };
    });
  const draft = getEffectiveFiservDraftData({
    draftData: row.applicationDraftData,
    autosaveData: row.sessionAutosaveData,
  });
  const pricing = getFiservPublicPricingDisclosure(row.pricingData);

  if (
    !isBankSummary(bankSummary) ||
    !dateOfBirth ||
    !ssn ||
    !requiredDocuments.every((document) => document.received) ||
    !pricing ||
    !hasCompleteSafeProjection({
      draft,
      hasDateOfBirth: true,
      hasSsn: true,
    })
  ) {
    return null;
  }

  const business = projectFiservMerchantReviewBusiness({
    autosaveData: draft,
  });
  const manifest = getFiservSignedReviewManifest();

  return {
    applicationRevision: row.applicationRevision,
    readModel: {
      application: {
        fieldContractVersion: getFiservApplicationFieldContractVersion(draft),
        businessRows: business.rows.map(({ canonicalFieldId, label, value }) => ({
          canonicalFieldId,
          label,
          value,
        })),
        ownerRows: ownerRows({
          draft,
          firstName: row.recipientFirstName,
          lastName: row.recipientLastName,
          email: row.recipientEmail,
          title: row.recipientTitle,
          dateOfBirthValue: getOwnerIdentityFieldSummaryValue(dateOfBirth),
          ssnValue: getOwnerIdentityFieldSummaryValue(ssn),
        }),
        processingRows: processingRows(draft),
        bankRows: bankRows(bankSummary),
        requiredDocuments,
        reviewAcknowledged: true,
      },
      pricing,
      resources: manifest.resources,
      presentationFingerprint: fingerprint({
        manifestFingerprint: manifest.fingerprint,
        applicationSigningInputRevision: row.applicationRevision,
      }),
    },
  };
}

export async function getFiservSignedReviewReadModel(
  target: FullStandardPublicApplicationEligibilityTarget,
) {
  return (
    (await getFiservSignedReviewReadModelWithIdentity(target))?.readModel ?? null
  );
}

export async function getFiservSignedReviewAcceptanceState(
  target: FullStandardPublicApplicationEligibilityTarget,
) {
  const result = await getFiservSignedReviewReadModelWithIdentity(target);

  return result
    ? {
        presentationFingerprint: result.readModel.presentationFingerprint,
        applicationRevision: result.applicationRevision,
      }
    : null;
}

export async function getFiservSignedReviewPageState(routeToken: string) {
  const cookieStore = await cookies();
  const rawSessionToken = cookieStore.get(
    getPublicSessionCookieName(getPacketCompletionContextKey(routeToken)),
  )?.value;
  const completed = await resolveFiservSignedCompletionAccess({
    routeToken,
    rawSessionToken,
  });

  if (completed) {
    return {
      kind: "submitted" as const,
      completion: completed.completion,
      signedCopyStatus: completed.signedCopyStatus,
      publicContact: completed.publicContact,
    };
  }

  const target = await resolveTrustedFullStandardSignedReviewTarget(routeToken);

  if (!target) return null;

  const accepted = await getAcceptedFiservSignedExecutionState({ target });

  if (accepted) {
    return {
      kind: "submitted" as const,
      completion: accepted.completion,
      signedCopyStatus: "preparing" as const,
      publicContact: null,
    };
  }

  const snapshot =
    await resolveStrictCurrentFiservSignedExecutionSnapshot(target);

  if (snapshot) {
    const readModel = await getFiservSignedReviewReadModel(target);
    const signing = getFiservSignedExecutionReadModel(snapshot);

    return readModel && signing
      ? {
          kind: "ready_to_sign" as const,
          snapshot: { id: snapshot.id, revision: snapshot.revision },
          readModel,
          signing,
        }
      : null;
  }

  const readModel = await getFiservSignedReviewReadModel(target);

  return readModel
    ? { kind: "review" as const, readModel }
    : null;
}

export async function canAccessFiservSignedReviewResources(routeToken: string) {
  const target = await resolveTrustedFullStandardSignedReviewTarget(routeToken);

  if (!target) return false;

  return Boolean(
    (await getStrictCurrentFiservSignedReviewSnapshot(target)) ??
      (await getFiservSignedReviewReadModel(target)),
  );
}
