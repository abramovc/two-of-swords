import { getAcceptedFiservExecutionExistsSql } from "@/modules/applications/fiserv-accepted-execution-authority";
import { acquiredApplicationSql } from "@/modules/applications/signature-acquisition-contract";
import { signingWriteAuthoritySql } from "@/modules/applications/signing-write-authority";
import { getApplicationCurrentAnswers } from "@/modules/applications/fiserv-current-answers";
import "server-only";
import { getApplicationSubmissionOccurrence } from "@/modules/applications/submission-occurrence";
import { cookies } from "next/headers";
import {
  getFiservPacketDocumentReceipts,
  usesFiservPacketDocumentScope,
} from "./fiserv-packet-documents";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { getDb } from "@/db/client";
import { individualPacketAuthorityPredicate } from "./individual-packet-lineage";
import type { DocumentRequestDatabase } from "./document-request-rows";
import {
  applications,
  applicationPricing,
  individualPacketCompletionLinks,
  onlineApplicationForms,
  publicSubmissionBankAccounts,
  publicSubmissionDocuments,
  publicSubmissionSessions,
  users,
  type PublicSubmissionBankAccountMaskedSummary,
} from "@/db/schema";
import { toPublicSubmissionDocumentSummary } from "@/modules/online-forms/document-storage";
import { getEffectiveDocumentRequestPolicyPropsForPublicSubmission } from "@/modules/online-forms/document-request-rows";
import {
  getPublicSubmissionOwnerIdentityMaskedSummariesForSession,
  type PublicSubmissionOwnerIdentityFieldSummary,
} from "@/modules/online-forms/owner-identity-records";
import {
  getPublicSessionCookieName,
  hashPublicCompletionLinkToken,
  hashPublicSessionToken,
} from "@/modules/online-forms/session-tokens";
import {
  getPacketCompletionTokenFromContextKey,
  isPacketCompletionContextKey,
} from "@/modules/online-forms/public-paths";
import {
  getPublicFormContact,
  type PublicFormContact,
} from "@/modules/online-forms/public-contact";
import {
  getOnlineFormVisibilityWhere,
  type AppContext,
} from "@/lib/visibility";
import { isCanonicalPacketCompletion } from "./canonical-completion";
import { isCanonicalOnlineEntry } from "./canonical-online-entry";

export const PUBLIC_LINK_UNAVAILABLE_MESSAGE =
  "This link is no longer available. Contact the person who sent it for help.";

export async function getPublicSubmissionApplicationPricingData({
  organizationId,
  applicationId,
}: {
  organizationId: string;
  applicationId: string | null | undefined;
}) {
  if (!applicationId) {
    return null;
  }

  const [pricing] = await getDb()
    .select({
      pricingData: applicationPricing.pricingData,
    })
    .from(applicationPricing)
    .where(
      and(
        eq(applicationPricing.organizationId, organizationId),
        eq(applicationPricing.applicationId, applicationId),
      ),
    );

  return pricing?.pricingData ?? null;
}

async function getFirstPublicContactForUserIds(
  userIds: Array<string | null | undefined>,
): Promise<PublicFormContact | null> {
  const orderedUserIds = Array.from(
    new Set(userIds.filter((userId): userId is string => Boolean(userId))),
  );

  if (orderedUserIds.length === 0) {
    return null;
  }

  const rows = await getDb()
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
    })
    .from(users)
    .where(inArray(users.id, orderedUserIds));
  const rowsById = new Map(rows.map((row) => [row.id, row]));

  for (const userId of orderedUserIds) {
    const row = rowsById.get(userId);
    const publicContact = getPublicFormContact({
      name: row?.name,
      email: row?.email,
    });

    if (publicContact) {
      return publicContact;
    }
  }

  return null;
}

// Reporting only: canonical sessions retain source provenance without making
// the reusable source their access or lifecycle owner.
const sessionOriginatesFromOnlineForm = sql`(
  ${publicSubmissionSessions.organizationId} = ${onlineApplicationForms.organizationId}
  and (${publicSubmissionSessions.onlineApplicationFormId} = ${onlineApplicationForms.id}
    or (${publicSubmissionSessions.sourceType} = 'individual_packet'
      and ${publicSubmissionSessions.formSnapshot} -> 'applicationAccessContractVersion' = '1'::jsonb
      and ${publicSubmissionSessions.formSnapshot} -> 'applicationEntry' ->> 'formId' = ${onlineApplicationForms.id}::text))
)`;

export async function listOnlineApplicationFormsForOrganization(
  appContext: AppContext,
) {
  const db = getDb();

  return db
    .select({
      id: onlineApplicationForms.id,
      name: onlineApplicationForms.name,
      slug: onlineApplicationForms.slug,
      publicTitle: onlineApplicationForms.publicTitle,
      internalDescription: onlineApplicationForms.internalDescription,
      defaultUtmParams: onlineApplicationForms.defaultUtmParams,
      productType: onlineApplicationForms.productType,
      packetPackage: onlineApplicationForms.packetPackage,
      status: onlineApplicationForms.status,
      isCanonical: sql<boolean>`(${onlineApplicationForms.packetPackage} = 'fiserv' and ${onlineApplicationForms.processorTarget} = 'fiserv' and ${onlineApplicationForms.pricingData}->>'pricingContract' = 'fiserv_v3') is true`,
      publishedAt: onlineApplicationForms.publishedAt,
      archivedAt: onlineApplicationForms.archivedAt,
      updatedAt: onlineApplicationForms.updatedAt,
      assignedAgentUserName: users.name,
      assignedAgentUserEmail: users.email,
      submissionsInProgressCount: sql<number>`(
        select count(*)::int
        from ${publicSubmissionSessions}
        where ${sessionOriginatesFromOnlineForm}
          and ${publicSubmissionSessions.status} in ('opened', 'email_captured', 'in_progress')
      )`,
      submissionsSubmittedCount: sql<number>`(
        select count(*)::int
        from ${publicSubmissionSessions}
        where ${sessionOriginatesFromOnlineForm}
          and ${publicSubmissionSessions.status} = 'submitted'
      )`,
      submissionsConvertedCount: sql<number>`(
        select count(*)::int
        from ${publicSubmissionSessions}
        where ${sessionOriginatesFromOnlineForm}
          and ${publicSubmissionSessions.status} = 'converted'
      )`,
      lastSubmissionAt: sql<Date | null>`(
        select max(${publicSubmissionSessions.updatedAt})
        from ${publicSubmissionSessions}
        where ${sessionOriginatesFromOnlineForm}
      )`,
    })
    .from(onlineApplicationForms)
    .innerJoin(users, eq(onlineApplicationForms.assignedAgentUserId, users.id))
    .where(getOnlineFormVisibilityWhere(appContext))
    .orderBy(desc(onlineApplicationForms.updatedAt));
}

export type OnlineApplicationFormManagementRow = Awaited<
  ReturnType<typeof listOnlineApplicationFormsForOrganization>
>[number];

export async function getOnlineApplicationFormForOrganization({
  appContext,
  onlineFormId,
}: {
  appContext: AppContext;
  onlineFormId: string;
}) {
  const db = getDb();

  const [form] = await db
    .select({
      id: onlineApplicationForms.id,
      organizationId: onlineApplicationForms.organizationId,
      createdByUserId: onlineApplicationForms.createdByUserId,
      assignedAgentUserId: onlineApplicationForms.assignedAgentUserId,
      name: onlineApplicationForms.name,
      slug: onlineApplicationForms.slug,
      publicTitle: onlineApplicationForms.publicTitle,
      internalDescription: onlineApplicationForms.internalDescription,
      productType: onlineApplicationForms.productType,
      packetPackage: onlineApplicationForms.packetPackage,
      processorTarget: onlineApplicationForms.processorTarget,
      signatureRequired: onlineApplicationForms.signatureRequired,
      pricingMode: onlineApplicationForms.pricingMode,
      selectedPricingTemplateKey:
        onlineApplicationForms.selectedPricingTemplateKey,
      pricingData: onlineApplicationForms.pricingData,
      modifiedFromTemplate: onlineApplicationForms.modifiedFromTemplate,
      defaultUtmParams: onlineApplicationForms.defaultUtmParams,
      status: onlineApplicationForms.status,
      version: onlineApplicationForms.version,
      publishedAt: onlineApplicationForms.publishedAt,
      archivedAt: onlineApplicationForms.archivedAt,
      createdAt: onlineApplicationForms.createdAt,
      updatedAt: onlineApplicationForms.updatedAt,
      namingRevision: sql<string>`extract(epoch from ${onlineApplicationForms.updatedAt})::text`,
      assignedAgentUserName: users.name,
      assignedAgentUserEmail: users.email,
      submissionsInProgressCount: sql<number>`(
        select count(*)::int
        from ${publicSubmissionSessions}
        where ${sessionOriginatesFromOnlineForm}
          and ${publicSubmissionSessions.status} in ('opened', 'email_captured', 'in_progress')
      )`,
      submissionsSubmittedCount: sql<number>`(
        select count(*)::int
        from ${publicSubmissionSessions}
        where ${sessionOriginatesFromOnlineForm}
          and ${publicSubmissionSessions.status} = 'submitted'
      )`,
      submissionsConvertedCount: sql<number>`(
        select count(*)::int
        from ${publicSubmissionSessions}
        where ${sessionOriginatesFromOnlineForm}
          and ${publicSubmissionSessions.status} = 'converted'
      )`,
      lastSubmissionAt: sql<Date | null>`(
        select max(${publicSubmissionSessions.updatedAt})
        from ${publicSubmissionSessions}
        where ${sessionOriginatesFromOnlineForm}
      )`,
    })
    .from(onlineApplicationForms)
    .innerJoin(users, eq(onlineApplicationForms.assignedAgentUserId, users.id))
    .where(
      and(
        eq(onlineApplicationForms.id, onlineFormId),
        getOnlineFormVisibilityWhere(appContext),
      ),
    );

  return form ?? null;
}

export type OnlineApplicationFormDetail = NonNullable<
  Awaited<ReturnType<typeof getOnlineApplicationFormForOrganization>>
>;

export async function getPublishedOnlineApplicationFormBySlug(slug: string) {
  const db = getDb();

  const [form] = await db
    .select({
      id: onlineApplicationForms.id,
      organizationId: onlineApplicationForms.organizationId,
      createdByUserId: onlineApplicationForms.createdByUserId,
      assignedAgentUserId: onlineApplicationForms.assignedAgentUserId,
      slug: onlineApplicationForms.slug,
      name: onlineApplicationForms.name,
      publicTitle: onlineApplicationForms.publicTitle,
      productType: onlineApplicationForms.productType,
      packetPackage: onlineApplicationForms.packetPackage,
      processorTarget: onlineApplicationForms.processorTarget,
      signatureRequired: onlineApplicationForms.signatureRequired,
      pricingMode: onlineApplicationForms.pricingMode,
      selectedPricingTemplateKey: onlineApplicationForms.selectedPricingTemplateKey,
      pricingData: onlineApplicationForms.pricingData,
      modifiedFromTemplate: onlineApplicationForms.modifiedFromTemplate,
      defaultUtmParams: onlineApplicationForms.defaultUtmParams,
      version: onlineApplicationForms.version,
      publicContactName: users.name,
      publicContactEmail: users.email,
    })
    .from(onlineApplicationForms)
    .leftJoin(users, eq(onlineApplicationForms.assignedAgentUserId, users.id))
    .where(
      and(
        eq(onlineApplicationForms.slug, slug),
        eq(onlineApplicationForms.status, "published"),
        isNull(onlineApplicationForms.archivedAt),
      ),
    );

  if (!form?.slug || !isCanonicalOnlineEntry(form)) {
    return null;
  }

  const { publicContactName, publicContactEmail, ...publicForm } = form;

  return {
    ...publicForm,
    slug: form.slug,
    publicContact: getPublicFormContact({
      name: publicContactName,
      email: publicContactEmail,
    }),
  };
}

export async function getActiveIndividualPacketCompletionLinkByToken({
  token,
  markOpened = false,
  database = getDb(),
}: {
  token: string;
  markOpened?: boolean;
  database?: DocumentRequestDatabase;
}) {
  const db = database;
  const tokenHash = hashPublicCompletionLinkToken(token);
  const now = new Date();

  const [link] = await db
    .select({
      id: individualPacketCompletionLinks.id,
      organizationId: individualPacketCompletionLinks.organizationId,
      createdByUserId: individualPacketCompletionLinks.createdByUserId,
      assignedAgentUserId: individualPacketCompletionLinks.assignedAgentUserId,
      applicationId: individualPacketCompletionLinks.applicationId,
      publicPath: individualPacketCompletionLinks.publicPath,
      status: individualPacketCompletionLinks.status,
      tokenExpiresAt: individualPacketCompletionLinks.tokenExpiresAt,
      revokedAt: individualPacketCompletionLinks.revokedAt,
      setupSnapshot: individualPacketCompletionLinks.setupSnapshot,
      signatureAcquired: acquiredApplicationSql(sql`applications.id`),
      applicationCreatedByUserId: applications.createdByUserId,
      applicationExternalReference: applications.externalReference,
      applicationDraftData: applications.draftData,
      applicationArchivedAt: applications.archivedAt,
      pricingMode: applicationPricing.pricingMode,
      selectedPricingTemplateKey: applicationPricing.selectedPricingTemplateKey,
      pricingData: applicationPricing.pricingData,
      modifiedFromTemplate: applicationPricing.modifiedFromTemplate,
    })
    .from(individualPacketCompletionLinks)
    .leftJoin(applications, eq(individualPacketCompletionLinks.applicationId, applications.id))
    .leftJoin(
      applicationPricing,
      and(
        eq(individualPacketCompletionLinks.applicationId, applicationPricing.applicationId),
        eq(individualPacketCompletionLinks.organizationId, applicationPricing.organizationId),
      ),
    )
    .where(
      and(
        eq(individualPacketCompletionLinks.tokenHash, tokenHash),
        sql`${applicationPricing.pricingData} ->> 'pricingContract' = 'fiserv_v3'`,
        eq(applications.organizationId, individualPacketCompletionLinks.organizationId),
        sql`(select count(*) from public_submission_sessions candidate
        left join individual_packet_completion_links candidate_link
          on candidate_link.id = candidate.individual_packet_completion_link_id
        where candidate.converted_application_id = ${applications.id}
          or candidate_link.application_id = ${applications.id}) <= 1`,
      ),
    );

  if (
    !link ||
    !isCanonicalPacketCompletion(link) ||
    link.status !== "active" ||
    link.revokedAt ||
    (link.tokenExpiresAt && link.tokenExpiresAt <= now)
  ) {
    return null;
  }

  if (link.applicationArchivedAt) {
    return null;
  }

  if (markOpened) {
    await db
      .update(individualPacketCompletionLinks)
      .set({
        lastOpenedAt: now,
        updatedAt: now,
      })
      .where(eq(individualPacketCompletionLinks.id, link.id));
  }

  return {
    ...link,
    setupSnapshot: link.signatureAcquired
      ? { ...link.setupSnapshot, signatureRequired: true }
      : link.setupSnapshot,
    publicContact: await getFirstPublicContactForUserIds([
      link.assignedAgentUserId,
      link.applicationCreatedByUserId,
      link.createdByUserId,
    ]),
  };
}

export async function getSubmittedPacketSessionForApplication({
  organizationId,
  individualPacketCompletionLinkId,
  applicationId,
  excludeSessionId,
}: {
  organizationId: string;
  individualPacketCompletionLinkId?: string | null;
  applicationId?: string | null;
  excludeSessionId?: string | null;
}) {
  const sourcePredicates = [];

  if (individualPacketCompletionLinkId) {
    sourcePredicates.push(
      eq(
        publicSubmissionSessions.individualPacketCompletionLinkId,
        individualPacketCompletionLinkId,
      ),
    );
  }

  if (applicationId) {
    sourcePredicates.push(
      eq(publicSubmissionSessions.convertedApplicationId, applicationId),
    );
  }

  if (sourcePredicates.length === 0) {
    return null;
  }

  const sourcePredicate =
    sourcePredicates.length === 1
      ? sourcePredicates[0]
      : or(...sourcePredicates);

  if (!sourcePredicate) {
    return null;
  }

  const [session] = await getDb()
    .select({
      id: publicSubmissionSessions.id,
      organizationId: publicSubmissionSessions.organizationId,
      status: publicSubmissionSessions.status,
      email: publicSubmissionSessions.email,
      firstName: publicSubmissionSessions.firstName,
      lastName: publicSubmissionSessions.lastName,
      autosaveData: publicSubmissionSessions.autosaveData,
      formSnapshot: publicSubmissionSessions.formSnapshot,
      individualPacketCompletionLinkId:
        publicSubmissionSessions.individualPacketCompletionLinkId,
      convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
      submittedAt: publicSubmissionSessions.submittedAt,
    })
    .from(publicSubmissionSessions)
    .where(
      and(
        eq(publicSubmissionSessions.organizationId, organizationId),
        eq(publicSubmissionSessions.sourceType, "individual_packet"),
        isNull(publicSubmissionSessions.revokedAt),
        or(
          eq(publicSubmissionSessions.status, "submitted"),
          sql`${publicSubmissionSessions.submittedAt} is not null`,
        ),
        sourcePredicate,
        excludeSessionId
          ? ne(publicSubmissionSessions.id, excludeSessionId)
          : undefined,
      ),
    )
    .orderBy(
      desc(publicSubmissionSessions.submittedAt),
      desc(publicSubmissionSessions.updatedAt),
    );

  if (!session) {
    return null;
  }

  return {
    id: session.id,
    status: session.status,
    email: session.email,
    firstName: session.firstName,
    lastName: session.lastName,
    autosaveData: session.autosaveData,
    formSnapshot: session.formSnapshot,
    submittedAt: session.submittedAt,
    applicationPricingData: await getPublicSubmissionApplicationPricingData({
      organizationId: session.organizationId,
      applicationId: session.convertedApplicationId ?? applicationId,
    }),
  };
}

export async function getCurrentPublicSubmissionSessionForSlug(slug: string) {
  const session = await getActivePublicSubmissionSessionForSlug(slug);
  if (!session) return null;
  const applicationPricingData = await getPublicSubmissionApplicationPricingData({
    organizationId: session.organizationId,
    applicationId: session.convertedApplicationId ?? session.sourceApplicationId,
  });
  return {
    id: session.id,
    acceptedSubmission: session.acceptedSubmission,
    status: session.status,
    email: session.email,
    firstName: session.firstName,
    lastName: session.lastName,
    autosaveData: session.autosaveData,
    submittedAt: session.submittedAt,
    formSnapshot: session.formSnapshot,
    applicationPricingData,
  };
}

export async function getActivePublicSubmissionSessionForSlug(slug: string) {
  if (!isPacketCompletionContextKey(slug)) return null;
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(getPublicSessionCookieName(slug))?.value;

  const db = getDb();
  const sessionTokenHash = rawToken ? hashPublicSessionToken(rawToken) : null;
  const now = new Date();

  if (isPacketCompletionContextKey(slug)) {
    const packetToken = getPacketCompletionTokenFromContextKey(slug);

    if (!packetToken) {
      return null;
    }

    const packetTokenHash = hashPublicCompletionLinkToken(packetToken);
    const [session] = await db
      .select({
        id: publicSubmissionSessions.id,
        organizationId: publicSubmissionSessions.organizationId,
        sourceType: publicSubmissionSessions.sourceType,
        status: publicSubmissionSessions.status,
        email: publicSubmissionSessions.email,
        firstName: publicSubmissionSessions.firstName,
        lastName: publicSubmissionSessions.lastName,
        formSnapshot: publicSubmissionSessions.formSnapshot,
        autosaveData: publicSubmissionSessions.autosaveData,
        individualPacketCompletionLinkId: publicSubmissionSessions.individualPacketCompletionLinkId,
        convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
        sourceApplicationId: individualPacketCompletionLinks.applicationId,
        applicationStatus: applications.status,
        submittedAt: publicSubmissionSessions.submittedAt,
        sourceAssignedAgentUserId: individualPacketCompletionLinks.assignedAgentUserId,
        sourceCreatedByUserId: individualPacketCompletionLinks.createdByUserId,
        setupSnapshot: individualPacketCompletionLinks.setupSnapshot,
        applicationDraftData: applications.draftData,
        signatureAcquired: acquiredApplicationSql(sql`applications.id`),
        signingWriteAuthority: signingWriteAuthoritySql(sql`applications.id`),
        signatureAccepted: getAcceptedFiservExecutionExistsSql({
          applicationId: sql`applications.id`,
          organizationId: sql`applications.organization_id`,
        }),
        applicationArchivedAt: applications.archivedAt,
      })
      .from(publicSubmissionSessions)
      .innerJoin(
        individualPacketCompletionLinks,
        eq(
          publicSubmissionSessions.individualPacketCompletionLinkId,
          individualPacketCompletionLinks.id,
        ),
      )
      .leftJoin(applications, eq(individualPacketCompletionLinks.applicationId, applications.id))
      .where(
        and(
          eq(individualPacketCompletionLinks.tokenHash, packetTokenHash),
          sql`exists (select 1 from application_pricing pricing where pricing.application_id = ${applications.id}
            and pricing.organization_id = ${applications.organizationId}
            and pricing.pricing_data ->> 'pricingContract' = 'fiserv_v3')`,
          eq(publicSubmissionSessions.sourceType, "individual_packet"),
          isNull(publicSubmissionSessions.onlineApplicationFormId),
          eq(
            publicSubmissionSessions.organizationId,
            individualPacketCompletionLinks.organizationId,
          ),
          eq(applications.organizationId, individualPacketCompletionLinks.organizationId),
          individualPacketAuthorityPredicate(applications.id, publicSubmissionSessions.id),
          or(
            and(
              inArray(publicSubmissionSessions.status, ["opened", "email_captured", "in_progress"]),
              isNull(publicSubmissionSessions.submittedAt),
              isNull(publicSubmissionSessions.convertedApplicationId),
              or(
                ne(applications.status, "submitted"),
                sql`(${applications.draftData} -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
                and ${individualPacketCompletionLinks.setupSnapshot} -> 'signatureRequired' = 'false'::jsonb)`,
              ),
            ),
            and(
              sql`${applications.draftData} -> 'fiservApplicationFieldContractVersion' = '3'::jsonb`,
              sql`(${individualPacketCompletionLinks.setupSnapshot} -> 'signatureRequired' = 'false'::jsonb or ${acquiredApplicationSql(sql`applications.id`)})`,
              eq(publicSubmissionSessions.convertedApplicationId, applications.id),
              sql`${publicSubmissionSessions.submittedAt} is not null`,
            ),
            sessionTokenHash
              ? and(
                  inArray(publicSubmissionSessions.status, ["submitted", "converted"]),
                  or(
                    isNull(publicSubmissionSessions.convertedApplicationId),
                    eq(publicSubmissionSessions.convertedApplicationId, applications.id),
                  ),
                  eq(publicSubmissionSessions.sessionTokenHash, sessionTokenHash),
                )
              : sql`false`,
          ),
          isNull(publicSubmissionSessions.revokedAt),
          isNull(individualPacketCompletionLinks.revokedAt),
          eq(individualPacketCompletionLinks.status, "active"),
          or(
            isNull(individualPacketCompletionLinks.tokenExpiresAt),
            gt(individualPacketCompletionLinks.tokenExpiresAt, now),
          ),
          or(
            isNull(publicSubmissionSessions.tokenExpiresAt),
            gt(publicSubmissionSessions.tokenExpiresAt, now),
          ),
        ),
      );

    if (session?.applicationArchivedAt) {
      return null;
    }

    if (session && isCanonicalPacketCompletion(session)) {
      const acceptedSubmission =
        session.setupSnapshot.signatureRequired === false
          ? getApplicationSubmissionOccurrence(session.sourceApplicationId!, session)
          : null;
      const outstanding = session.signatureAcquired && !session.signatureAccepted;
      const currentData = outstanding
        ? getApplicationCurrentAnswers(session.applicationDraftData, {
            review: session.autosaveData.signedReview,
          })
        : acceptedSubmission
          ? session.autosaveData
          : getApplicationCurrentAnswers(session.applicationDraftData, session.autosaveData);
      return {
        ...session,
        acceptedSubmission,
        status: outstanding && session.status === "submitted" ? "in_progress" : session.status,
        setupSnapshot: session.signatureAcquired
          ? { ...session.setupSnapshot, signatureRequired: true }
          : session.setupSnapshot,
        formSnapshot: session.signatureAcquired
          ? { ...session.formSnapshot, signatureRequired: true }
          : session.formSnapshot,
        autosaveData: {
          ...currentData,
          signingWriteAuthority: session.signingWriteAuthority,
        } as Record<string, unknown>,
      };
    }

    return null;
  }
  return null;
}

function isBankMaskedSummary(
  value: unknown,
): value is PublicSubmissionBankAccountMaskedSummary {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const summary = value as Record<string, unknown>;

  return (
    typeof summary.bankName === "string" &&
    (summary.accountType === "checking" || summary.accountType === "savings") &&
    typeof summary.accountLast4 === "string" &&
    summary.accountLast4.length > 0 &&
    (summary.routingLast4 === undefined ||
      typeof summary.routingLast4 === "string") &&
    summary.purpose === "deposits_and_withdrawals" &&
    typeof summary.savedAt === "string"
  );
}

export async function getCurrentPublicSubmissionBankSummaryForSlug(slug: string) {
  const currentSession = await getActivePublicSubmissionSessionForSlug(slug);

  if (!currentSession) {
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
        eq(publicSubmissionBankAccounts.publicSubmissionSessionId, currentSession.id),
        eq(publicSubmissionBankAccounts.purpose, "deposits_and_withdrawals"),
      ),
    );

  if (!bankAccount || !isBankMaskedSummary(bankAccount.maskedSummary)) {
    return null;
  }

  return bankAccount.maskedSummary;
}

export async function getCurrentPublicSubmissionOwnerIdentitySummariesForSlug(
  slug: string,
): Promise<PublicSubmissionOwnerIdentityFieldSummary[]> {
  const currentSession = await getActivePublicSubmissionSessionForSlug(slug);

  if (!currentSession) {
    return [];
  }

  return getPublicSubmissionOwnerIdentityMaskedSummariesForSession({
    organizationId: currentSession.organizationId,
    publicSubmissionSessionId: currentSession.id,
  });
}

export async function getCurrentPublicSubmissionDocumentSummariesForSlug(slug: string) {
  const currentSession = await getActivePublicSubmissionSessionForSlug(slug);

  if (!currentSession) {
    return [];
  }

  if (usesFiservPacketDocumentScope(currentSession)) {
    const receipts = await getFiservPacketDocumentReceipts({
      organizationId: currentSession.organizationId,
      publicSubmissionSessionId: currentSession.id,
      applicationId: currentSession.sourceApplicationId,
    });
    return receipts.map(toPublicSubmissionDocumentSummary);
  }

  const db = getDb();
  const documents = await db
    .select({
      id: publicSubmissionDocuments.id,
      requirementKey: publicSubmissionDocuments.requirementKey,
      documentType: publicSubmissionDocuments.documentType,
      safeDisplayFilename: publicSubmissionDocuments.safeDisplayFilename,
      mimeType: publicSubmissionDocuments.mimeType,
      sizeBytes: publicSubmissionDocuments.sizeBytes,
      status: publicSubmissionDocuments.status,
      uploadedAt: publicSubmissionDocuments.uploadedAt,
    })
    .from(publicSubmissionDocuments)
    .where(
      and(
        eq(publicSubmissionDocuments.publicSubmissionSessionId, currentSession.id),
        eq(publicSubmissionDocuments.status, "uploaded"),
        isNull(publicSubmissionDocuments.deletedAt),
      ),
    )
    .orderBy(
      asc(publicSubmissionDocuments.uploadedAt),
      asc(publicSubmissionDocuments.documentType),
    );

  return documents.map(toPublicSubmissionDocumentSummary);
}

export async function getCurrentPublicSubmissionRequestedDocumentPolicyPropsForSlug({
  slug,
  fallbackPacketPackage,
}: {
  slug: string;
  fallbackPacketPackage: string;
}) {
  const currentSession = await getActivePublicSubmissionSessionForSlug(slug);

  return getEffectiveDocumentRequestPolicyPropsForPublicSubmission(
    currentSession,
    fallbackPacketPackage,
  );
}
