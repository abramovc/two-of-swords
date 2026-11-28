import "server-only";
import {
  and,
  eq,
  sql,
} from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  applicationPacketSetups,
  applicationPricing,
  applicationRecipients,
  applications,
  applicationSigningCeremonies,
  applicationSigningInputSnapshots,
  individualPacketCompletionLinks,
  organizationMemberships,
  publicSubmissionSessions,
  users,
} from "@/db/schema";
import {
  assertActiveApplicationForMutation,
  type AppContext,
} from "@/lib/visibility";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import {
  getFullStandardCompletionLinkReadiness,
  hasValidPersistedFiservPricing,
  type FullStandardCompletionLinkReadiness,
} from "@/modules/applications/full-standard-completion-link-readiness";
import {
  ensureFullStandardCompletionLink,
  type EnsureFullStandardCompletionLinkInput,
} from "@/modules/applications/full-standard-completion-link-write";
import { getApplicationDetailCompletionLinkState } from "@/modules/applications/full-standard-completion-link-usability";
import { getPublicCompletionPath } from "@/modules/online-forms/public-paths";
import {
  generatePublicCompletionLinkToken,
  hashPublicCompletionLinkToken,
} from "@/modules/online-forms/session-tokens";

const unavailableError = "Merchant completion link is not available for this application.";
const COMPLETION_LINK_TTL_DAYS = 30;
const TOKEN_INSERT_ATTEMPTS = 3;

export type EnsureFullStandardCompletionLinkResult = {
  error: string | null;
  publicPath: string | null;
};

export type FullStandardCompletionLinkSource = {
  createdByCallerId?: string | null;
  archivedAt: Date | null;
  status: string;
  merchantId: string | null;
  draftData: Record<string, unknown>;
  packetSetupId: string | null;
  packetPackage: string | null;
  signatureRequired: boolean | null;
  primarySignerRecipientId: string | null;
  signerIsOwner: boolean | null;
  configuredOwnerCount: number | null;
  ownerOneInitializedAt: Date | null;
  primarySigner: {
    firstName: string;
    lastName: string;
    email: string;
  } | null;
  primarySignerScopeInvalid: boolean;
  pricing: {
    pricingMode: string | null;
    selectedPricingTemplateKey: string | null;
    pricingData: Record<string, unknown>;
    modifiedFromTemplate: boolean;
  } | null;
  owner: {
    name: string | null;
    email: string | null;
    membershipActive: boolean;
  } | null;
  hasPublicSubmissionSession: boolean;
  hasSigningCeremony: boolean;
  hasSigningInputSnapshot: boolean;
  completionLink: {
    status: string;
    revokedAt: Date | null;
    tokenExpiresAt: Date | null;
    publicPath: string | null;
    setupSnapshot: typeof individualPacketCompletionLinks.$inferSelect.setupSnapshot;
  } | null;
};

type EnsureFullStandardCompletionLinkDependencies = {
  getCurrentAppContext: () => Promise<AppContext>;
  assertActiveApplicationForMutation: typeof assertActiveApplicationForMutation;
  getSource: (input: {
    applicationId: string;
    organizationId: string;
  }) => Promise<FullStandardCompletionLinkSource | null>;
  ensureLink: (
    input: EnsureFullStandardCompletionLinkInput,
  ) => ReturnType<typeof ensureFullStandardCompletionLink>;
};

function addDays(date: Date, days: number) {
  const nextDate = new Date(date);
  nextDate.setDate(nextDate.getDate() + days);
  return nextDate;
}

function isTokenHashConflict(error: unknown) {
  const candidates = [
    error,
    typeof error === "object" && error !== null && "cause" in error
      ? (error as { cause?: unknown }).cause
      : null,
  ];

  return candidates.some(
    (candidate) =>
      typeof candidate === "object" &&
      candidate !== null &&
      "code" in candidate &&
      (candidate as { code?: string }).code === "23505",
  );
}

export async function getFullStandardCompletionLinkSource({
  applicationId,
  organizationId,
}: {
  applicationId: string;
  organizationId: string;
}): Promise<FullStandardCompletionLinkSource | null> {
  const db = getDb();
  const [row] = await db
    .select({
      createdByCallerId: applications.createdByCallerId,
      archivedAt: applications.archivedAt,
      status: applications.status,
      merchantId: applications.merchantId,
      draftData: applications.draftData,
      packetSetupId: applicationPacketSetups.id,
      packetPackage: applicationPacketSetups.packetPackage,
      signatureRequired: applicationPacketSetups.signatureRequired,
      primarySignerRecipientId: applicationPacketSetups.primarySignerRecipientId,
      signerIsOwner: applicationPacketSetups.signerIsOwner,
      configuredOwnerCount: applicationPacketSetups.configuredOwnerCount,
      ownerOneInitializedAt: applicationPacketSetups.ownerOneInitializedAt,
      primarySignerId: applicationRecipients.id,
      hasUnboundRecipients: sql<boolean>`exists (select 1 from application_recipients recipient
        where recipient.application_id = ${applications.id})`,
      primarySignerFirstName: applicationRecipients.firstName,
      primarySignerLastName: applicationRecipients.lastName,
      primarySignerEmail: applicationRecipients.email,
      ownerName: users.name,
      ownerEmail: users.email,
      ownerMembershipStatus: organizationMemberships.status,
      pricingMode: applicationPricing.pricingMode,
      selectedPricingTemplateKey: applicationPricing.selectedPricingTemplateKey,
      pricingData: applicationPricing.pricingData,
      modifiedFromTemplate: applicationPricing.modifiedFromTemplate,
      hasPublicSubmissionSession: sql<boolean>`exists (
        select 1
        from ${publicSubmissionSessions} as public_session
        left join ${individualPacketCompletionLinks} as session_link
          on session_link.id = public_session.individual_packet_completion_link_id
         and session_link.organization_id = public_session.organization_id
        where public_session.organization_id = ${applications.organizationId}
          and (
            public_session.converted_application_id = ${applications.id}
            or session_link.application_id = ${applications.id}
          )
      )`,
      hasSigningCeremony: sql<boolean>`exists (
        select 1 from ${applicationSigningCeremonies}
        where ${applicationSigningCeremonies.applicationId} = ${applications.id}
          and ${applicationSigningCeremonies.organizationId} = ${applications.organizationId}
      )`,
      hasSigningInputSnapshot: sql<boolean>`exists (
        select 1 from ${applicationSigningInputSnapshots}
        where ${applicationSigningInputSnapshots.applicationId} = ${applications.id}
          and ${applicationSigningInputSnapshots.organizationId} = ${applications.organizationId}
      )`,
    })
    .from(applications)
    .leftJoin(
      applicationPacketSetups,
      and(
        eq(applicationPacketSetups.applicationId, applications.id),
        eq(applicationPacketSetups.organizationId, applications.organizationId),
      ),
    )
    .leftJoin(
      applicationRecipients,
      and(
        eq(applicationRecipients.id, applicationPacketSetups.primarySignerRecipientId),
        eq(applicationRecipients.applicationId, applications.id),
        eq(applicationRecipients.organizationId, applications.organizationId),
      ),
    )
    .leftJoin(users, eq(users.id, applications.ownerUserId))
    .leftJoin(
      organizationMemberships,
      and(
        eq(organizationMemberships.organizationId, applications.organizationId),
        eq(organizationMemberships.userId, applications.ownerUserId),
      ),
    )
    .leftJoin(
      applicationPricing,
      and(
        eq(applicationPricing.applicationId, applications.id),
        eq(applicationPricing.organizationId, applications.organizationId),
      ),
    )
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.organizationId, organizationId),
      ),
    );

  if (!row) {
    return null;
  }

  const [completionLink] = await db
    .select({
      status: individualPacketCompletionLinks.status,
      revokedAt: individualPacketCompletionLinks.revokedAt,
      tokenExpiresAt: individualPacketCompletionLinks.tokenExpiresAt,
      publicPath: individualPacketCompletionLinks.publicPath,
      setupSnapshot: individualPacketCompletionLinks.setupSnapshot,
    })
    .from(individualPacketCompletionLinks)
    .where(
      and(
        eq(individualPacketCompletionLinks.applicationId, applicationId),
        eq(individualPacketCompletionLinks.organizationId, organizationId),
      ),
    )
    .orderBy(sql`${individualPacketCompletionLinks.createdAt} desc`)
    .limit(1);

  const primarySigner = row.primarySignerId
    ? row.primarySignerFirstName !== null &&
      row.primarySignerLastName !== null &&
      row.primarySignerEmail !== null
      ? {
          firstName: row.primarySignerFirstName,
          lastName: row.primarySignerLastName,
          email: row.primarySignerEmail,
        }
      : null
    : null;

  return {
    createdByCallerId: row.createdByCallerId,
    archivedAt: row.archivedAt,
    status: row.status,
    merchantId: row.merchantId,
    draftData: row.draftData,
    packetSetupId: row.packetSetupId,
    packetPackage: row.packetPackage,
    signatureRequired: row.signatureRequired,
    primarySignerRecipientId: row.primarySignerRecipientId,
    signerIsOwner: row.signerIsOwner,
    configuredOwnerCount: row.configuredOwnerCount,
    ownerOneInitializedAt: row.ownerOneInitializedAt,
    primarySigner,
    primarySignerScopeInvalid: Boolean(
      (row.primarySignerRecipientId && !row.primarySignerId) ||
      (!row.primarySignerRecipientId && (row.hasUnboundRecipients || row.ownerOneInitializedAt)),
    ),
    pricing: row.pricingData
      ? {
          pricingMode: row.pricingMode,
          selectedPricingTemplateKey: row.selectedPricingTemplateKey,
          pricingData: row.pricingData,
          modifiedFromTemplate: row.modifiedFromTemplate ?? false,
        }
      : null,
    owner:
      row.ownerName !== null || row.ownerEmail !== null || row.ownerMembershipStatus !== null
        ? {
            name: row.ownerName,
            email: row.ownerEmail,
            membershipActive: row.ownerMembershipStatus === "active",
          }
        : null,
    hasPublicSubmissionSession: row.hasPublicSubmissionSession,
    hasSigningCeremony: row.hasSigningCeremony,
    hasSigningInputSnapshot: row.hasSigningInputSnapshot,
    completionLink: completionLink ?? null,
  };
}

export function getFullStandardCompletionLinkReadinessForSource(
  source: FullStandardCompletionLinkSource,
): FullStandardCompletionLinkReadiness {
  const legalBusinessName = getFiservDraftData(source.draftData).business.legalName;
  const pricing = source.pricing;

  return getFullStandardCompletionLinkReadiness({
    createdByCallerId: source.createdByCallerId,
    draftData: source.draftData,
    setup: {
      hasPacketSetup: source.packetSetupId !== null,
      packetPackage: source.packetPackage,
      signatureRequired: source.signatureRequired,
      primarySignerRecipientId: source.primarySignerRecipientId,
      primarySigner: source.primarySigner,
      primarySignerScopeInvalid: source.primarySignerScopeInvalid,
      signerIsOwner: source.signerIsOwner,
      configuredOwnerCount: source.configuredOwnerCount,
      ownerOneInitializedAt: source.ownerOneInitializedAt,
    },
    legalBusinessName,
    pricing,
    archivedAt: source.archivedAt,
    status: source.status,
    merchantId: source.merchantId,
    hasPublicSubmissionSession: source.hasPublicSubmissionSession,
    hasSigningCeremony: source.hasSigningCeremony,
    hasSigningInputSnapshot: source.hasSigningInputSnapshot,
    owner: source.owner,
  });
}

/** Shared action core used by the authenticated server action and integration coverage. */
export async function ensureFullStandardCompletionLinkActionCore(
  { applicationId }: { applicationId: string },
  dependencies: Partial<EnsureFullStandardCompletionLinkDependencies> = {},
): Promise<EnsureFullStandardCompletionLinkResult> {
  const readCurrentAppContext = dependencies.getCurrentAppContext;
  const assertActive =
    dependencies.assertActiveApplicationForMutation ?? assertActiveApplicationForMutation;
  const getSource = dependencies.getSource ?? getFullStandardCompletionLinkSource;
  const ensureLink =
    dependencies.ensureLink ??
    ((input: EnsureFullStandardCompletionLinkInput) =>
      ensureFullStandardCompletionLink(getDb(), input));

  if (!readCurrentAppContext) {
    return { error: unavailableError, publicPath: null };
  }

  const appContext = await readCurrentAppContext();
  const activeApplication = await assertActive({ appContext, applicationId });

  if (!activeApplication.ok) {
    return { error: unavailableError, publicPath: null };
  }

  const source = await getSource({
    applicationId,
    organizationId: appContext.organization.id,
  });

  if (
    !source || source.draftData.fiservApplicationFieldContractVersion !== 3 ||
    (source.draftData.documentRequestOwnershipVersion !== undefined &&
      source.draftData.documentRequestOwnershipVersion !== 1)
  ) {
    return { error: unavailableError, publicPath: null };
  }

  const readiness = getFullStandardCompletionLinkReadinessForSource(source);
  // Reuse is access recovery, not a second readiness assessment or issuance.
  // The writer revalidates the exact persisted grant under the Application lock.
  const canReuseExistingLinkAfterPublicOpen =
    getApplicationDetailCompletionLinkState(source.completionLink) === "usable";

  if (!readiness.ready && !canReuseExistingLinkAfterPublicOpen) {
    return { error: unavailableError, publicPath: null };
  }

  if (!source.pricing || !hasValidPersistedFiservPricing(source.pricing, source.draftData, true)) {
    return { error: unavailableError, publicPath: null };
  }

  for (let attempt = 0; attempt < TOKEN_INSERT_ATTEMPTS; attempt += 1) {
    const rawToken = generatePublicCompletionLinkToken();
    const now = new Date();

    try {
      const ensured = await ensureLink({
        applicationId,
        organizationId: appContext.organization.id,
        actorUserId: appContext.user.id,
        actorIsAdmin: appContext.membership.role === "admin",
        tokenHash: hashPublicCompletionLinkToken(rawToken),
        publicPath: getPublicCompletionPath(`packet/${rawToken}`),
        tokenExpiresAt: addDays(now, COMPLETION_LINK_TTL_DAYS),
        pricingData: source.pricing.pricingData,
        now,
      });

      return ensured.ok
        ? { error: null, publicPath: ensured.publicPath }
        : { error: unavailableError, publicPath: null };
    } catch (error) {
      if (!isTokenHashConflict(error) || attempt === TOKEN_INSERT_ATTEMPTS - 1) {
        return { error: unavailableError, publicPath: null };
      }
    }
  }

  return { error: unavailableError, publicPath: null };
}
