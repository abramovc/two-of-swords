import "server-only";

import { and, eq, inArray, or } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  applicationPacketSetups,
  applicationPricing,
  applicationRecipients,
  applications,
  individualPacketCompletionLinks,
  publicSubmissionBankAccounts,
  publicSubmissionOwnerIdentityRecords,
  publicSubmissionSessions,
  type IndividualPacketSetupSnapshot,
} from "@/db/schema";
import { isAdmin, type AppContext } from "@/lib/visibility";
import { getApplicationResponsibilityDefaults } from "@/modules/applications/responsibility";
import { getFiservDraftData, sanitizeFiservDraftSensitiveData } from "@/modules/applications/fiserv-draft";
import { getSafeFiservProtectedPrerequisiteStatus, loadFiservProtectedDraftPrerequisites, type FiservProtectedPrerequisiteSafeStatus } from "@/modules/applications/fiserv-pdf-generation/protected-prerequisites";
import { BASE_FISERV_PDF_FIXTURE_VALUES } from "@/modules/applications/fiserv-pdf-fixtures/base-fixture.server";
import {
  getFiservPricingPayload,
  getInitialFiservPricingValues,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import { upsertPublicSubmissionBankAccount } from "@/modules/online-forms/bank-account-records";
import { upsertPublicSubmissionOwnerIdentityField } from "@/modules/online-forms/owner-identity-records";
import { encryptSensitiveJsonPayload } from "@/modules/online-forms/sensitive-data";
import {
  generatePublicCompletionLinkToken,
  generatePublicSessionToken,
  getPublicSessionTokenExpiry,
  hashPublicCompletionLinkToken,
  hashPublicSessionToken,
} from "@/modules/online-forms/session-tokens";
import { getPublicCompletionPath } from "@/modules/online-forms/public-paths";

export const FISERV_PROTECTED_VALUE_FIXTURE_EXTERNAL_REFERENCE =
  "qa-fixture:10N-481:fiserv-protected-values";

const FIXTURE_ENV_FLAG = "FISERV_PROTECTED_VALUE_FIXTURE_ENABLED";
const FIXTURE_EMAIL = "qa-10n-481-fiserv-protected-values@example.test";
const FIXTURE_FIRST_NAME = "Avery";
const FIXTURE_LAST_NAME = "Fixture";
const FIXTURE_BANK_NAME = "QA Bank";
const FIXTURE_ACCOUNT_TYPE = "checking";
const FIXTURE_BANK_ACCOUNT_HOLDER = "Avery Fixture";
const FIXTURE_ROUTING_NUMBER = "021000021";
const FIXTURE_ACCOUNT_NUMBER = "000123456789";
const FIXTURE_DATE_OF_BIRTH = "1985-06-15";
const FIXTURE_SSN = "900123456";

type FixtureEnvironmentStatus = {
  runtime: "non_production" | "production";
  fixtureFlag: "enabled" | "disabled";
  neonDevelopment: "confirmed" | "unconfirmed";
  sensitiveConfig: "present" | "missing";
};

type ProtectedValueFixtureOwnershipPreflight = {
  applicationId: string | null;
  publicSubmissionId: string | null;
  completionLinkId: string | null;
};

const FIXTURE_BANK_ACCOUNT_PURPOSE = "deposits_and_withdrawals";
const FIXTURE_OWNER_INDEX = 0;
const FIXTURE_OWNER_IDENTITY_FIELDS = ["date_of_birth", "ssn"] as const;

export type FiservProtectedValueFixtureStatus = {
  environment: FixtureEnvironmentStatus;
  fixture: {
    applicationId: string | null;
    publicSubmissionSessionId: string | null;
    applicationPath: string | null;
    externalReference: string;
    exists: boolean;
  };
  protectedPrerequisites: FiservProtectedPrerequisiteSafeStatus | null;
  draftReady: boolean;
  setupAllowed: boolean;
  message: string;
};

export type FiservProtectedValueFixtureSetupResult = {
  ok: boolean;
  status: FiservProtectedValueFixtureStatus;
  message: string;
  created: boolean;
  refreshed: boolean;
};

function getFixtureEnvironmentStatus(): FixtureEnvironmentStatus {
  const databaseUrl = process.env.DATABASE_URL ?? "";
  const runtime =
    process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production"
      ? "production"
      : "non_production";

  return {
    runtime,
    fixtureFlag:
      process.env[FIXTURE_ENV_FLAG] === "1"
        ? "enabled"
        : "disabled",
    neonDevelopment:
      runtime === "non_production" && databaseUrl.includes(".neon.tech")
        ? "confirmed"
        : "unconfirmed",
    sensitiveConfig: (process.env.FORM_SENSITIVE_DATA_KEY ?? process.env.PUBLIC_FORM_SENSITIVE_DATA_KEY)
      ? "present"
      : "missing",
  };
}

function getEnvironmentBlocker(environment: FixtureEnvironmentStatus) {
  if (environment.runtime === "production") {
    return "Fixture setup is disabled in production.";
  }
  if (environment.fixtureFlag !== "enabled") {
    return "Set FISERV_PROTECTED_VALUE_FIXTURE_ENABLED=1 to enable fixture setup.";
  }
  if (environment.neonDevelopment !== "confirmed") {
    return "Fixture setup requires a confirmed non-production Neon database.";
  }
  if (environment.sensitiveConfig !== "present") {
    return "Fixture setup requires protected-value encryption configuration.";
  }
  return null;
}

function getFixtureDraftData() {
  return sanitizeFiservDraftSensitiveData(
    getFiservDraftData({
      business: {
        legalName: BASE_FISERV_PDF_FIXTURE_VALUES["business.legalName"],
        dba: BASE_FISERV_PDF_FIXTURE_VALUES["business.dbaName"],
        taxId: BASE_FISERV_PDF_FIXTURE_VALUES["business.taxId"],
        businessStartDate: BASE_FISERV_PDF_FIXTURE_VALUES["business.startDate"],
        industry: BASE_FISERV_PDF_FIXTURE_VALUES["business.industry"],
        businessAddress: {
          street: BASE_FISERV_PDF_FIXTURE_VALUES["business.address.street"],
          city: BASE_FISERV_PDF_FIXTURE_VALUES["business.address.city"],
          state: BASE_FISERV_PDF_FIXTURE_VALUES["business.address.state"],
          zip: BASE_FISERV_PDF_FIXTURE_VALUES["business.address.zip"],
        },
        legalAddressSameAsBusiness: true,
        legalAddress: {
          street: BASE_FISERV_PDF_FIXTURE_VALUES["business.legalAddress.street"],
          city: BASE_FISERV_PDF_FIXTURE_VALUES["business.legalAddress.city"],
          state: BASE_FISERV_PDF_FIXTURE_VALUES["business.legalAddress.state"],
          zip: BASE_FISERV_PDF_FIXTURE_VALUES["business.legalAddress.zip"],
        },
        email: BASE_FISERV_PDF_FIXTURE_VALUES["business.email"],
        phone: BASE_FISERV_PDF_FIXTURE_VALUES["business.phone"],
        website: BASE_FISERV_PDF_FIXTURE_VALUES["business.website"],
        companyStructure: BASE_FISERV_PDF_FIXTURE_VALUES["business.companyStructure"],
        stateFiled: BASE_FISERV_PDF_FIXTURE_VALUES["business.stateFiled"],
        productsServicesSold:
          BASE_FISERV_PDF_FIXTURE_VALUES["business.productsServicesDescription"],
      },
      owners: [
        {
          firstName: FIXTURE_FIRST_NAME,
          lastName: FIXTURE_LAST_NAME,
          email: FIXTURE_EMAIL,
          phone: BASE_FISERV_PDF_FIXTURE_VALUES["owner[].phone"],
          homeAddress: {
            street: BASE_FISERV_PDF_FIXTURE_VALUES["owner[].homeAddress.street"],
            city: BASE_FISERV_PDF_FIXTURE_VALUES["owner[].homeAddress.city"],
            state: BASE_FISERV_PDF_FIXTURE_VALUES["owner[].homeAddress.state"],
            zip: BASE_FISERV_PDF_FIXTURE_VALUES["owner[].homeAddress.zip"],
          },
          title: BASE_FISERV_PDF_FIXTURE_VALUES["owner[].title"],
          ownershipPct: "100",
          role: "signer",
        },
      ],
      ownersMeta: {
        hasAdditionalOwners25Pct: "no",
      },
      processing: {
        saleTransactionMethod: {
          cardPresentSwipedInPerson: "60",
          keyed: "10",
          mailTelephoneOrder: "10",
          internetEcommerce: "20",
        },
        grossMonthlySalesVolume: String(
          BASE_FISERV_PDF_FIXTURE_VALUES["processing.grossMonthlySalesVolume"],
        ),
        highestTicketAmount: String(
          BASE_FISERV_PDF_FIXTURE_VALUES["processing.highestTicketAmount"],
        ),
        averageTransactionToDeliveryTimeframe: "same_day",
        refundPolicyType: "full_refund",
      },
      banking: {
        bankName: "",
        accountType: "",
        routingNumber: "",
        accountNumber: "",
      },
    }),
  );
}

function getFixturePricingData() {
  return getFiservPricingPayload(
    "ic_plus",
    getInitialFiservPricingValues("ic_plus"),
  );
}

function getFixtureSetupSnapshot(appContext: AppContext): IndividualPacketSetupSnapshot {
  return {
    sourceType: "individual_packet",
    sourceLabel: "Full Standard Application packet",
    productType: "payment_processing",
    packetPackage: "fiserv",
    processorTarget: "fiserv",
    signatureRequired: null,
    assignedAgent: {
      name: appContext.user.name,
      email: appContext.user.email,
    },
    recipientSigner: {
      firstName: FIXTURE_FIRST_NAME,
      lastName: FIXTURE_LAST_NAME,
      email: FIXTURE_EMAIL,
    },
    pricing: getFixturePricingData(),
    sourceMetadata: {
      createdFrom: "applications_new",
      mode: "individual_packet",
    },
  };
}

function assertFixtureSensitiveConfigAvailable() {
  encryptSensitiveJsonPayload({
    fixture: "10N-481",
    purpose: "configuration-check",
  });
}

async function getFixtureRows(appContext: AppContext) {
  const db = getDb();
  const [application] = await db
    .select({
      id: applications.id,
      organizationId: applications.organizationId,
      externalReference: applications.externalReference,
    })
    .from(applications)
    .where(
      and(
        eq(applications.organizationId, appContext.organization.id),
        eq(
          applications.externalReference,
          FISERV_PROTECTED_VALUE_FIXTURE_EXTERNAL_REFERENCE,
        ),
      ),
    );

  if (!application) {
    return {
      application: null,
      publicSubmission: null,
    };
  }

  const [publicSubmission] = await db
    .select({
      id: publicSubmissionSessions.id,
      organizationId: publicSubmissionSessions.organizationId,
      convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
      individualPacketCompletionLinkId:
        publicSubmissionSessions.individualPacketCompletionLinkId,
    })
    .from(publicSubmissionSessions)
    .where(
      and(
        eq(publicSubmissionSessions.organizationId, appContext.organization.id),
        eq(publicSubmissionSessions.convertedApplicationId, application.id),
      ),
    );

  return {
    application,
    publicSubmission: publicSubmission ?? null,
  };
}

async function validateProtectedValueFixtureOwnership(
  appContext: AppContext,
): Promise<ProtectedValueFixtureOwnershipPreflight> {
  const db = getDb();
  const applicationCandidates = await db
    .select({
      id: applications.id,
      organizationId: applications.organizationId,
      externalReference: applications.externalReference,
    })
    .from(applications)
    .where(
      and(
        eq(applications.organizationId, appContext.organization.id),
        eq(
          applications.externalReference,
          FISERV_PROTECTED_VALUE_FIXTURE_EXTERNAL_REFERENCE,
        ),
      ),
    );

  if (applicationCandidates.length > 1) {
    throw new Error("Fixture ownership relationship is ambiguous.");
  }

  const application = applicationCandidates[0] ?? null;

  if (!application) {
    return {
      applicationId: null,
      publicSubmissionId: null,
      completionLinkId: null,
    };
  }

  if (
    application.organizationId !== appContext.organization.id ||
    application.externalReference !==
      FISERV_PROTECTED_VALUE_FIXTURE_EXTERNAL_REFERENCE
  ) {
    throw new Error("Fixture ownership relationship is ambiguous.");
  }

  const [packetSetup] = await db
    .select({
      organizationId: applicationPacketSetups.organizationId,
      applicationId: applicationPacketSetups.applicationId,
    })
    .from(applicationPacketSetups)
    .where(eq(applicationPacketSetups.applicationId, application.id));

  if (
    packetSetup &&
    (packetSetup.organizationId !== appContext.organization.id ||
      packetSetup.applicationId !== application.id)
  ) {
    throw new Error("Fixture ownership relationship is ambiguous.");
  }

  const recipients = await db
    .select({
      organizationId: applicationRecipients.organizationId,
      applicationId: applicationRecipients.applicationId,
      sortOrder: applicationRecipients.sortOrder,
    })
    .from(applicationRecipients)
    .where(eq(applicationRecipients.applicationId, application.id));

  for (const recipient of recipients) {
    if (
      recipient.organizationId !== appContext.organization.id ||
      recipient.applicationId !== application.id
    ) {
      throw new Error("Fixture ownership relationship is ambiguous.");
    }
  }

  const [pricing] = await db
    .select({
      organizationId: applicationPricing.organizationId,
      applicationId: applicationPricing.applicationId,
    })
    .from(applicationPricing)
    .where(eq(applicationPricing.applicationId, application.id));

  if (
    pricing &&
    (pricing.organizationId !== appContext.organization.id ||
      pricing.applicationId !== application.id)
  ) {
    throw new Error("Fixture ownership relationship is ambiguous.");
  }

  const completionLinks = await db
    .select({
      id: individualPacketCompletionLinks.id,
      organizationId: individualPacketCompletionLinks.organizationId,
      applicationId: individualPacketCompletionLinks.applicationId,
    })
    .from(individualPacketCompletionLinks)
    .where(eq(individualPacketCompletionLinks.applicationId, application.id));

  for (const link of completionLinks) {
    if (
      link.organizationId !== appContext.organization.id ||
      link.applicationId !== application.id
    ) {
      throw new Error("Fixture ownership relationship is ambiguous.");
    }
  }

  if (completionLinks.length > 1) {
    throw new Error("Fixture ownership relationship is ambiguous.");
  }

  const completionLinkIds = completionLinks.map((link) => link.id);
  const publicSubmissionConditions = [
    eq(publicSubmissionSessions.convertedApplicationId, application.id),
  ];

  if (completionLinkIds.length > 0) {
    publicSubmissionConditions.push(
      inArray(
        publicSubmissionSessions.individualPacketCompletionLinkId,
        completionLinkIds,
      ),
    );
  }

  const publicSubmissions = await db
    .select({
      id: publicSubmissionSessions.id,
      organizationId: publicSubmissionSessions.organizationId,
      convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
      individualPacketCompletionLinkId:
        publicSubmissionSessions.individualPacketCompletionLinkId,
    })
    .from(publicSubmissionSessions)
    .where(or(...publicSubmissionConditions));

  const uniquePublicSubmissionIds = new Set(
    publicSubmissions.map((submission) => submission.id),
  );

  if (uniquePublicSubmissionIds.size > 1) {
    throw new Error("Fixture ownership relationship is ambiguous.");
  }

  const publicSubmission = publicSubmissions[0] ?? null;

  if (
    publicSubmission &&
    (publicSubmission.organizationId !== appContext.organization.id ||
      (publicSubmission.convertedApplicationId !== null &&
        publicSubmission.convertedApplicationId !== application.id))
  ) {
    throw new Error("Fixture ownership relationship is ambiguous.");
  }

  if (publicSubmission?.individualPacketCompletionLinkId) {
    const [link] = await db
      .select({
        id: individualPacketCompletionLinks.id,
        organizationId: individualPacketCompletionLinks.organizationId,
        applicationId: individualPacketCompletionLinks.applicationId,
      })
      .from(individualPacketCompletionLinks)
      .where(
        eq(
          individualPacketCompletionLinks.id,
          publicSubmission.individualPacketCompletionLinkId,
        ),
      );

    if (
      !link ||
      link.organizationId !== appContext.organization.id ||
      link.applicationId !== application.id
    ) {
      throw new Error("Fixture ownership relationship is ambiguous.");
    }
  }

  const completionLinkId =
    publicSubmission?.individualPacketCompletionLinkId ??
    (completionLinks.length === 1 ? completionLinks[0].id : null);

  if (publicSubmission) {
    const bankRows = await db
      .select({
        id: publicSubmissionBankAccounts.id,
        organizationId: publicSubmissionBankAccounts.organizationId,
        publicSubmissionSessionId:
          publicSubmissionBankAccounts.publicSubmissionSessionId,
        purpose: publicSubmissionBankAccounts.purpose,
      })
      .from(publicSubmissionBankAccounts)
      .where(
        eq(publicSubmissionBankAccounts.publicSubmissionSessionId, publicSubmission.id),
      );

    if (bankRows.length > 1) {
      throw new Error("Fixture ownership relationship is ambiguous.");
    }

    for (const row of bankRows) {
      if (
        row.organizationId !== appContext.organization.id ||
        row.publicSubmissionSessionId !== publicSubmission.id ||
        row.purpose !== FIXTURE_BANK_ACCOUNT_PURPOSE
      ) {
        throw new Error("Fixture ownership relationship is ambiguous.");
      }
    }

    const ownerIdentityRows = await db
      .select({
        id: publicSubmissionOwnerIdentityRecords.id,
        organizationId: publicSubmissionOwnerIdentityRecords.organizationId,
        publicSubmissionSessionId:
          publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId,
        ownerIndex: publicSubmissionOwnerIdentityRecords.ownerIndex,
        fieldKey: publicSubmissionOwnerIdentityRecords.fieldKey,
      })
      .from(publicSubmissionOwnerIdentityRecords)
      .where(
        eq(
          publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId,
          publicSubmission.id,
        ),
      );

    const seenOwnerIdentityFields = new Set<string>();

    for (const row of ownerIdentityRows) {
      if (
        row.organizationId !== appContext.organization.id ||
        row.publicSubmissionSessionId !== publicSubmission.id ||
        row.ownerIndex !== FIXTURE_OWNER_INDEX ||
        !FIXTURE_OWNER_IDENTITY_FIELDS.includes(
          row.fieldKey as (typeof FIXTURE_OWNER_IDENTITY_FIELDS)[number],
        ) ||
        seenOwnerIdentityFields.has(row.fieldKey)
      ) {
        throw new Error("Fixture ownership relationship is ambiguous.");
      }

      seenOwnerIdentityFields.add(row.fieldKey);
    }
  }

  return {
    applicationId: application.id,
    publicSubmissionId: publicSubmission?.id ?? null,
    completionLinkId,
  };
}

async function getProtectedStatus({
  organizationId,
  publicSubmissionSessionId,
}: {
  organizationId: string;
  publicSubmissionSessionId: string | null;
}) {
  if (!publicSubmissionSessionId) {
    return null;
  }

  return getSafeFiservProtectedPrerequisiteStatus(
    await loadFiservProtectedDraftPrerequisites({
      organizationId,
      publicSubmissionSessionId,
    }),
  );
}

export async function getFiservProtectedValueFixtureStatus(
  appContext: AppContext,
): Promise<FiservProtectedValueFixtureStatus> {
  const environment = getFixtureEnvironmentStatus();
  const rows = await getFixtureRows(appContext);
  const protectedPrerequisites = await getProtectedStatus({
    organizationId: appContext.organization.id,
    publicSubmissionSessionId: rows.publicSubmission?.id ?? null,
  });
  const environmentBlocker = getEnvironmentBlocker(environment);
  const adminBlocker = isAdmin(appContext)
    ? null
    : "Fixture setup requires admin access.";

  return {
    environment,
    fixture: {
      applicationId: rows.application?.id ?? null,
      publicSubmissionSessionId: rows.publicSubmission?.id ?? null,
      applicationPath: rows.application ? `/applications/${rows.application.id}` : null,
      externalReference: FISERV_PROTECTED_VALUE_FIXTURE_EXTERNAL_REFERENCE,
      exists: Boolean(rows.application),
    },
    protectedPrerequisites,
    draftReady: Boolean(protectedPrerequisites?.ready),
    setupAllowed: environmentBlocker === null && adminBlocker === null,
    message:
      environmentBlocker ??
      adminBlocker ??
      (rows.application
        ? "Fixture exists. Refreshing will replace only fixture-owned protected records."
        : "Fixture is ready to be created."),
  };
}

async function ensureFixtureFoundation(appContext: AppContext) {
  const db = getDb();
  const now = new Date();
  const draftData = getFixtureDraftData();
  const pricing = getFixturePricingData();
  const setupSnapshot = getFixtureSetupSnapshot(appContext);
  const ownership = await validateProtectedValueFixtureOwnership(appContext);
  let applicationId = ownership.applicationId;
  let created = false;

  if (!applicationId) {
    const [application] = await db
      .insert(applications)
      .values({
        organizationId: appContext.organization.id,
        merchantId: null,
        createdByUserId: appContext.user.id,
        ...getApplicationResponsibilityDefaults(appContext.user.id),
        productType: "payment_processing",
        processorTarget: "fiserv",
        status: "submitted",
        statusChangedAt: now,
        externalReference: FISERV_PROTECTED_VALUE_FIXTURE_EXTERNAL_REFERENCE,
        draftData,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: applications.id });
    applicationId = application.id;
    created = true;
  } else {
    await db
      .update(applications)
      .set({
        productType: "payment_processing",
        processorTarget: "fiserv",
        status: "submitted",
        draftData,
        updatedAt: now,
      })
      .where(
        and(
          eq(applications.id, applicationId),
          eq(applications.organizationId, appContext.organization.id),
          eq(
            applications.externalReference,
            FISERV_PROTECTED_VALUE_FIXTURE_EXTERNAL_REFERENCE,
          ),
        ),
      );
  }

  await db
    .insert(applicationPacketSetups)
    .values({
      organizationId: appContext.organization.id,
      applicationId,
      packetPackage: "fiserv",
      signatureRequired: null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [applicationPacketSetups.applicationId],
      set: {
        packetPackage: "fiserv",
        signatureRequired: null,
        updatedAt: now,
      },
    });

  await db
    .insert(applicationRecipients)
    .values({
      organizationId: appContext.organization.id,
      applicationId,
      firstName: FIXTURE_FIRST_NAME,
      lastName: FIXTURE_LAST_NAME,
      email: FIXTURE_EMAIL,
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [applicationRecipients.applicationId, applicationRecipients.sortOrder],
      set: {
        firstName: FIXTURE_FIRST_NAME,
        lastName: FIXTURE_LAST_NAME,
        email: FIXTURE_EMAIL,
        updatedAt: now,
      },
    });

  await db
    .insert(applicationPricing)
    .values({
      organizationId: appContext.organization.id,
      applicationId,
      ...pricing,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [applicationPricing.applicationId],
      set: {
        pricingMode: pricing.pricingMode,
        selectedPricingTemplateKey: pricing.selectedPricingTemplateKey,
        pricingData: pricing.pricingData,
        modifiedFromTemplate: pricing.modifiedFromTemplate,
        updatedAt: now,
      },
    });

  let publicSubmissionId = ownership.publicSubmissionId;
  let completionLinkId = ownership.completionLinkId;

  if (!completionLinkId) {
    const rawLinkToken = generatePublicCompletionLinkToken();
    const [link] = await db
      .insert(individualPacketCompletionLinks)
      .values({
        organizationId: appContext.organization.id,
        createdByUserId: appContext.user.id,
        assignedAgentUserId: appContext.user.id,
        applicationId,
        tokenHash: hashPublicCompletionLinkToken(rawLinkToken),
        publicPath: getPublicCompletionPath(`packet/${rawLinkToken}`),
        status: "active",
        tokenExpiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
        setupSnapshot,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: individualPacketCompletionLinks.id });
    completionLinkId = link.id;
  } else {
    await db
      .update(individualPacketCompletionLinks)
      .set({
        applicationId,
        assignedAgentUserId: appContext.user.id,
        status: "active",
        setupSnapshot,
        updatedAt: now,
      })
      .where(
        and(
          eq(individualPacketCompletionLinks.id, completionLinkId),
          eq(individualPacketCompletionLinks.organizationId, appContext.organization.id),
          eq(individualPacketCompletionLinks.applicationId, applicationId),
        ),
      );
  }

  if (!publicSubmissionId) {
    const rawSessionToken = generatePublicSessionToken();
    const [session] = await db
      .insert(publicSubmissionSessions)
      .values({
        organizationId: appContext.organization.id,
        onlineApplicationFormId: null,
        individualPacketCompletionLinkId: completionLinkId,
        sourceType: "individual_packet",
        status: "submitted",
        sessionTokenHash: hashPublicSessionToken(rawSessionToken),
        tokenExpiresAt: getPublicSessionTokenExpiry(now),
        email: FIXTURE_EMAIL,
        firstName: FIXTURE_FIRST_NAME,
        lastName: FIXTURE_LAST_NAME,
        utmParams: {
          fixture: "10N-481",
        },
        formVersionSnapshot: null,
        formSnapshot: {
          sourceType: "individual_packet",
          sourceLabel: "Full Standard Application packet",
          productType: "payment_processing",
          packetPackage: "fiserv",
          processorTarget: "fiserv",
          signatureRequired: null,
          assignedAgent: setupSnapshot.assignedAgent,
          fixture: {
            issue: "10N-481",
            marker: FISERV_PROTECTED_VALUE_FIXTURE_EXTERNAL_REFERENCE,
          },
          pricing,
        },
        autosaveData: draftData,
        convertedApplicationId: applicationId,
        submittedAt: now,
        lastSeenAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: publicSubmissionSessions.id });
    publicSubmissionId = session.id;
  } else {
    await db
      .update(publicSubmissionSessions)
      .set({
        individualPacketCompletionLinkId: completionLinkId,
        sourceType: "individual_packet",
        status: "submitted",
        email: FIXTURE_EMAIL,
        firstName: FIXTURE_FIRST_NAME,
        lastName: FIXTURE_LAST_NAME,
        utmParams: {
          fixture: "10N-481",
        },
        formSnapshot: {
          sourceType: "individual_packet",
          sourceLabel: "Full Standard Application packet",
          productType: "payment_processing",
          packetPackage: "fiserv",
          processorTarget: "fiserv",
          signatureRequired: null,
          assignedAgent: setupSnapshot.assignedAgent,
          fixture: {
            issue: "10N-481",
            marker: FISERV_PROTECTED_VALUE_FIXTURE_EXTERNAL_REFERENCE,
          },
          pricing,
        },
        autosaveData: draftData,
        convertedApplicationId: applicationId,
        submittedAt: now,
        lastSeenAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(publicSubmissionSessions.id, publicSubmissionId),
          eq(publicSubmissionSessions.organizationId, appContext.organization.id),
          eq(publicSubmissionSessions.convertedApplicationId, applicationId),
        ),
      );
  }

  return {
    applicationId,
    publicSubmissionId,
    created,
  };
}

export async function setupFiservProtectedValueFixture(
  appContext: AppContext,
): Promise<FiservProtectedValueFixtureSetupResult> {
  if (!isAdmin(appContext)) {
    return {
      ok: false,
      status: await getFiservProtectedValueFixtureStatus(appContext),
      message: "Fixture setup requires admin access.",
      created: false,
      refreshed: false,
    };
  }

  const environment = getFixtureEnvironmentStatus();
  const environmentBlocker = getEnvironmentBlocker(environment);

  if (environmentBlocker) {
    return {
      ok: false,
      status: await getFiservProtectedValueFixtureStatus(appContext),
      message: environmentBlocker,
      created: false,
      refreshed: false,
    };
  }

  try {
    assertFixtureSensitiveConfigAvailable();
  } catch {
    return {
      ok: false,
      status: await getFiservProtectedValueFixtureStatus(appContext),
      message: "Fixture setup requires protected-value encryption configuration.",
      created: false,
      refreshed: false,
    };
  }

  let foundation: Awaited<ReturnType<typeof ensureFixtureFoundation>>;

  try {
    foundation = await ensureFixtureFoundation(appContext);
  } catch {
    return {
      ok: false,
      status: await getFiservProtectedValueFixtureStatus(appContext),
      message: "Fixture setup refused because fixture ownership could not be verified.",
      created: false,
      refreshed: false,
    };
  }

  await upsertPublicSubmissionBankAccount({
    organizationId: appContext.organization.id,
    publicSubmissionSessionId: foundation.publicSubmissionId,
    accountHolderName: FIXTURE_BANK_ACCOUNT_HOLDER,
    bankName: FIXTURE_BANK_NAME,
    accountType: FIXTURE_ACCOUNT_TYPE,
    routingNumber: FIXTURE_ROUTING_NUMBER,
    accountNumber: FIXTURE_ACCOUNT_NUMBER,
  });

  await upsertPublicSubmissionOwnerIdentityField({
    organizationId: appContext.organization.id,
    publicSubmissionSessionId: foundation.publicSubmissionId,
    ownerIndex: 0,
    fieldKey: "date_of_birth",
    value: FIXTURE_DATE_OF_BIRTH,
    updatedByUserId: appContext.user.id,
  });

  await upsertPublicSubmissionOwnerIdentityField({
    organizationId: appContext.organization.id,
    publicSubmissionSessionId: foundation.publicSubmissionId,
    ownerIndex: 0,
    fieldKey: "ssn",
    value: FIXTURE_SSN,
    updatedByUserId: appContext.user.id,
  });

  return {
    ok: true,
    status: await getFiservProtectedValueFixtureStatus(appContext),
    message: foundation.created
      ? "Synthetic protected-value QA fixture created."
      : "Synthetic protected-value QA fixture refreshed.",
    created: foundation.created,
    refreshed: !foundation.created,
  };
}
