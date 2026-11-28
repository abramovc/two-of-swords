import { applicationCountryObservations } from "@/db/schema";
import { mentionSelection } from "@/modules/notes/mention-sql";
import { opportunityActivitySource } from "./opportunity-activity-source";
import { applicationPromotionSource } from "./promotion-activity-source";
import { signingWriteAuthoritySql } from "./signing-write-authority";
import { getAcceptedFiservExecutionExistsSql } from "./fiserv-accepted-execution-authority";
import "server-only";
import { applicationNoteSource } from "./note-source";
import { getApplicationSubmissionOccurrence } from "./submission-occurrence";
import {
  individualPacketAuthorityPredicate,
  isIndividualPacketLineageValid,
} from "@/modules/online-forms/individual-packet-lineage";
import {
  and,
  asc,
  desc,
  eq,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "@/db/client";
import {
  applicationNotes,
  applicationOperationalDetails,
  applicationPacketSetups,
  applicationPricing,
  applicationRecipients,
  applicationResponsibilityHistory,
  applications,
  documentRequestRows,
  individualPacketCompletionLinks,
  merchants,
  onlineApplicationForms,
  publicSubmissionDocuments,
  publicSubmissionContinuationLinks,
  publicSubmissionSessions,
  users,
} from "@/db/schema";
import {
  getApplicationDirectVisibilityWhere,
  getApplicationVisibilityWhere,
  type AppContext,
} from "@/lib/visibility";
import { resolveApplicationQueueMerchantEmail } from "@/modules/applications/application-queue-email";

export { getFullStandardSetupReadModel } from "@/modules/applications/full-standard-setup-read-model";

const applicationOwnerUsers = alias(users, "application_owner_users");
const applicationAssigneeUsers = alias(users, "application_assignee_users");

export async function listApplicationsForOrganization(appContext: AppContext) {
  const db = getDb();
  const latestLinkedPublicSessionActivityAt = sql<Date | null>`(
    select max(
      greatest(
        ${publicSubmissionSessions.updatedAt},
        coalesce(
          ${publicSubmissionSessions.submittedAt},
          ${publicSubmissionSessions.updatedAt}
        )
      )
    )
    from ${publicSubmissionSessions}
    left join ${individualPacketCompletionLinks}
      on ${publicSubmissionSessions.individualPacketCompletionLinkId} = ${individualPacketCompletionLinks.id}
      and ${individualPacketCompletionLinks.organizationId} = ${publicSubmissionSessions.organizationId}
    where ${publicSubmissionSessions.organizationId} = ${applications.organizationId}
      and (
        ${publicSubmissionSessions.convertedApplicationId} = ${applications.id}
        or ${individualPacketCompletionLinks.applicationId} = ${applications.id}
      )
  )`;
  const lastActivityAt = sql<Date>`greatest(
    ${applications.updatedAt},
    coalesce(${latestLinkedPublicSessionActivityAt}, ${applications.updatedAt})
  )`.mapWith(applications.updatedAt);

  const rows = await db
    .select({
      id: applications.id,
      fromOpportunity: opportunityActivitySource({
        organizationId: appContext.organization.id, userId: appContext.user.id
      }).fromOpportunity,
      merchantId: applications.merchantId,
      status: applications.status,
      statusChangedAt: applications.statusChangedAt,
      archivedAt: applications.archivedAt,
      archivedByUserId: applications.archivedByUserId,
      productType: applications.productType,
      processorTarget: applications.processorTarget,
      draftData: applications.draftData,
      createdAt: applications.createdAt,
      updatedAt: applications.updatedAt,
      lastActivityAt,
      merchantDisplayName: merchants.displayName,
      merchantLegalName: merchants.legalName,
      merchantDbaName: merchants.dbaName,
      createdByUserId: applications.createdByUserId,
      createdByCallerId: applications.createdByCallerId,
      createdByUserName: users.name,
      createdByUserEmail: users.email,
      ownerUserId: applications.ownerUserId,
      ownerUserName: applicationOwnerUsers.name,
      ownerUserEmail: applicationOwnerUsers.email,
      assigneeUserId: applications.assigneeUserId,
      assigneeUserName: applicationAssigneeUsers.name,
      assigneeUserEmail: applicationAssigneeUsers.email,
      waitingOn: applications.waitingOn,
      packetPackage: applicationPacketSetups.packetPackage,
      signatureAccepted: getAcceptedFiservExecutionExistsSql({
        applicationId: sql`applications.id`,
        organizationId: sql`applications.organization_id`,
      }),
      signatureRequired: applicationPacketSetups.signatureRequired,
      publicSubmissionSourceType: publicSubmissionSessions.sourceType,
      publicSubmissionStatus: publicSubmissionSessions.status,
      publicSubmissionCreatedAt: publicSubmissionSessions.createdAt,
      publicSubmissionSubmittedAt: publicSubmissionSessions.submittedAt,
      publicSubmissionRevokedAt: publicSubmissionSessions.revokedAt,
      publicSubmissionTokenExpiresAt: publicSubmissionSessions.tokenExpiresAt,
      publicSubmissionFormSnapshot: publicSubmissionSessions.formSnapshot,
      publicSubmissionAutosaveData: publicSubmissionSessions.autosaveData,
      publicSubmissionOnlineFormStatus: onlineApplicationForms.status,
      uploadedDocumentCount: sql<number>`(
        select count(*)::int
        from ${documentRequestRows}
        where ${documentRequestRows.organizationId} = ${applications.organizationId}
          and ${documentRequestRows.status} = 'active'
          and ${documentRequestRows.requirementLevel} in ('requested', 'required')
          and ${documentRequestRows.source} <> 'supporting_other'
          and (
            (
              ${publicSubmissionSessions.id} is not null
              and ${documentRequestRows.scopeType} = 'public_submission_session'
              and ${documentRequestRows.scopeId} = ${publicSubmissionSessions.id}
            )
            or (
              ${publicSubmissionSessions.id} is null
              and ${documentRequestRows.scopeType} = 'application'
              and ${documentRequestRows.scopeId} = ${applications.id}
            )
          )
          and exists (
            select 1
            from ${publicSubmissionDocuments}
            where ${publicSubmissionDocuments.documentRequestRowId} = ${documentRequestRows.id}
              and ${publicSubmissionDocuments.organizationId} = ${applications.organizationId}
              and ${publicSubmissionDocuments.status} = 'uploaded'
              and ${publicSubmissionDocuments.deletedAt} is null
          )
      )`,
      requestedDocumentCount: sql<number>`(
        select count(*)::int
        from ${documentRequestRows}
        where ${documentRequestRows.organizationId} = ${applications.organizationId}
          and ${documentRequestRows.status} = 'active'
          and ${documentRequestRows.requirementLevel} in ('requested', 'required')
          and ${documentRequestRows.source} <> 'supporting_other'
          and (
            (
              ${publicSubmissionSessions.id} is not null
              and ${documentRequestRows.scopeType} = 'public_submission_session'
              and ${documentRequestRows.scopeId} = ${publicSubmissionSessions.id}
            )
            or (
              ${publicSubmissionSessions.id} is null
              and ${documentRequestRows.scopeType} = 'application'
              and ${documentRequestRows.scopeId} = ${applications.id}
            )
          )
      )`,
      hasIndividualPacketCompletionLink: sql<boolean>`exists (
        select 1
        from ${individualPacketCompletionLinks}
        where ${individualPacketCompletionLinks.applicationId} = ${applications.id}
          and ${individualPacketCompletionLinks.organizationId} = ${applications.organizationId}
      )`,
      individualPacketCompletionPublicPath: sql<string | null>`(
        select ${individualPacketCompletionLinks.publicPath}
        from ${individualPacketCompletionLinks}
        where ${individualPacketCompletionLinks.applicationId} = ${applications.id}
          and ${individualPacketCompletionLinks.organizationId} = ${applications.organizationId}
          and ${individualPacketCompletionLinks.setupSnapshot} -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
          and ${individualPacketCompletionLinks.setupSnapshot} ->> 'processorTarget' = 'fiserv'
        order by ${individualPacketCompletionLinks.createdAt} desc
        limit 1
      )`,
      individualPacketCompletionStatus: sql<string | null>`(
        select ${individualPacketCompletionLinks.status}
        from ${individualPacketCompletionLinks}
        where ${individualPacketCompletionLinks.applicationId} = ${applications.id}
          and ${individualPacketCompletionLinks.organizationId} = ${applications.organizationId}
        order by ${individualPacketCompletionLinks.createdAt} desc
        limit 1
      )`,
      individualPacketCompletionTokenExpiresAt: sql<Date | null>`(
        select ${individualPacketCompletionLinks.tokenExpiresAt}
        from ${individualPacketCompletionLinks}
        where ${individualPacketCompletionLinks.applicationId} = ${applications.id}
          and ${individualPacketCompletionLinks.organizationId} = ${applications.organizationId}
        order by ${individualPacketCompletionLinks.createdAt} desc
        limit 1
      )`,
      individualPacketCompletionRevokedAt: sql<Date | null>`(
        select ${individualPacketCompletionLinks.revokedAt}
        from ${individualPacketCompletionLinks}
        where ${individualPacketCompletionLinks.applicationId} = ${applications.id}
          and ${individualPacketCompletionLinks.organizationId} = ${applications.organizationId}
        order by ${individualPacketCompletionLinks.createdAt} desc
        limit 1
      )`,
    })
    .from(applications)
    .leftJoin(merchants, eq(applications.merchantId, merchants.id))
    .leftJoin(users, eq(applications.createdByUserId, users.id))
    .leftJoin(applicationOwnerUsers, eq(applications.ownerUserId, applicationOwnerUsers.id))
    .leftJoin(
      applicationAssigneeUsers,
      eq(applications.assigneeUserId, applicationAssigneeUsers.id),
    )
    .leftJoin(
      applicationPacketSetups,
      and(
        eq(applicationPacketSetups.applicationId, applications.id),
        eq(applicationPacketSetups.organizationId, applications.organizationId),
      ),
    )
    .leftJoin(
      publicSubmissionSessions,
      and(
        eq(publicSubmissionSessions.convertedApplicationId, applications.id),
        eq(publicSubmissionSessions.organizationId, applications.organizationId),
      ),
    )
    .leftJoin(
      onlineApplicationForms,
      eq(publicSubmissionSessions.onlineApplicationFormId, onlineApplicationForms.id),
    )
    .where(getApplicationVisibilityWhere(appContext))
    .orderBy(
      desc(lastActivityAt),
      desc(applications.updatedAt),
      desc(applications.createdAt),
      desc(applications.id),
    );

  return rows.map((row) => ({
    ...row,
    ...resolveApplicationQueueMerchantEmail({
      packetPackage: row.packetPackage,
      draftData: row.draftData,
      publicSubmissionAutosaveData: row.publicSubmissionAutosaveData,
    }),
  }));
}

export async function getApplicationForOrganization({
  applicationId,
  appContext
}: {
  applicationId: string;
  appContext: AppContext;
}) {
  const db = getDb();
  const promotion = applicationPromotionSource();

  const [application] = await db
    .select({
      id: applications.id,
      ...opportunityActivitySource({ organizationId: appContext.organization.id, userId: appContext.user.id }),
      status: applications.status,
      statusChangedAt: applications.statusChangedAt,
      archivedAt: applications.archivedAt,
      archivedByUserId: applications.archivedByUserId,
      productType: applications.productType,
      processorTarget: applications.processorTarget,
      middeskUrl: applicationOperationalDetails.middeskUrl,
      hubspotUrl: applicationOperationalDetails.hubspotUrl,
      processor: applicationOperationalDetails.processor,
      gateway: applicationOperationalDetails.gateway,
      externalReference: applications.externalReference,
      draftData: applications.draftData,
      signingWriteAuthority: signingWriteAuthoritySql(sql`applications.id`),
      createdAt: applications.createdAt,
      updatedAt: applications.updatedAt,
      createdByUserId: applications.createdByUserId,
      createdByCallerId: applications.createdByCallerId,
      createdByUserEmail: users.email,
      createdByUserName: users.name,
      ownerUserId: applications.ownerUserId,
      ownerUserEmail: applicationOwnerUsers.email,
      ownerUserName: applicationOwnerUsers.name,
      assigneeUserId: applications.assigneeUserId,
      assigneeUserEmail: applicationAssigneeUsers.email,
      assigneeUserName: applicationAssigneeUsers.name,
      waitingOn: applications.waitingOn,
      promotion: { id: promotion.id, occurredAt: promotion.occurredAt },
      merchantId: applications.merchantId,
      merchantDisplayName: merchants.displayName,
      merchantLegalName: merchants.legalName,
      merchantDbaName: merchants.dbaName,
      merchantBusinessPhone: merchants.businessPhone,
      merchantBusinessEmail: merchants.businessEmail,
      merchantWebsite: merchants.website
    })
    .from(applications)
    .leftJoin(
      applicationOperationalDetails,
      and(
        eq(applicationOperationalDetails.applicationId, applications.id),
        eq(
          applicationOperationalDetails.organizationId,
          applications.organizationId
        )
      )
    )
    .leftJoin(promotion, and(
      eq(promotion.applicationId, applications.id),
      eq(promotion.organizationId, applications.organizationId),
    ))
    .leftJoin(merchants, eq(applications.merchantId, merchants.id))
    .leftJoin(users, eq(applications.createdByUserId, users.id))
    .leftJoin(applicationOwnerUsers, eq(applications.ownerUserId, applicationOwnerUsers.id))
    .leftJoin(
      applicationAssigneeUsers,
      eq(applications.assigneeUserId, applicationAssigneeUsers.id)
    )
    .where(
      and(
        eq(applications.id, applicationId),
        getApplicationDirectVisibilityWhere(appContext)
      )
    );

  if (!application) {
    return null;
  }

  const [packetSetup] = await db
    .select({
      id: applicationPacketSetups.id,
      packetPackage: applicationPacketSetups.packetPackage,
      signatureRequired: applicationPacketSetups.signatureRequired,
      signatureAddedAt: applicationPacketSetups.signatureAddedAt,
      signatureAddedByUserId: applicationPacketSetups.signatureAddedByUserId,
      signatureAddedByName: sql<string | null>`(select name from users where id = ${applicationPacketSetups.signatureAddedByUserId})`,
      createdAt: applicationPacketSetups.createdAt,
      updatedAt: applicationPacketSetups.updatedAt
    })
    .from(applicationPacketSetups)
    .where(
      and(
        eq(applicationPacketSetups.applicationId, applicationId),
        eq(
          applicationPacketSetups.organizationId,
          appContext.organization.id
        )
      )
    );

  const [pricing] = await db
    .select({
      id: applicationPricing.id,
      pricingMode: applicationPricing.pricingMode,
      selectedPricingTemplateKey: applicationPricing.selectedPricingTemplateKey,
      pricingData: applicationPricing.pricingData,
      modifiedFromTemplate: applicationPricing.modifiedFromTemplate,
      createdAt: applicationPricing.createdAt,
      updatedAt: applicationPricing.updatedAt
    })
    .from(applicationPricing)
    .where(
      and(
        eq(applicationPricing.applicationId, applicationId),
        eq(applicationPricing.organizationId, appContext.organization.id)
      )
    );

  const recipients = await db
    .select({
      id: applicationRecipients.id,
      firstName: applicationRecipients.firstName,
      lastName: applicationRecipients.lastName,
      email: applicationRecipients.email,
      sortOrder: applicationRecipients.sortOrder
    })
    .from(applicationRecipients)
    .where(
      and(
        eq(applicationRecipients.applicationId, applicationId),
        eq(applicationRecipients.organizationId, appContext.organization.id)
      )
    )
    .orderBy(asc(applicationRecipients.sortOrder));

  const notes = await db
    .select({
      id: applicationNotes.id,
      opportunityId: applicationNotes.opportunityId,
      createdByUserId: applicationNotes.createdByUserId,
      body: applicationNotes.body,
      mentions: mentionSelection(applicationNotes.id),
      createdAt: applicationNotes.createdAt,
      createdByUserName: users.name,
      createdByUserEmail: users.email
    })
    .from(applicationNotes)
    .innerJoin(applications, and(eq(applications.organizationId, applicationNotes.organizationId), applicationNoteSource))
    .leftJoin(users, eq(applicationNotes.createdByUserId, users.id))
    .where(
      and(
        eq(applications.id, applicationId),
        getApplicationDirectVisibilityWhere(appContext)
      )
    )
    .orderBy(desc(applicationNotes.createdAt), desc(applicationNotes.id));

  const responsibilityHistory = await db
    .select({
      id: applicationResponsibilityHistory.id,
      responsibilityType: applicationResponsibilityHistory.responsibilityType,
      actorUserId: applicationResponsibilityHistory.actorUserId,
      actorName: users.name,
      occurredAt: applicationResponsibilityHistory.occurredAt,
    })
    .from(applicationResponsibilityHistory)
    .leftJoin(users, eq(applicationResponsibilityHistory.actorUserId, users.id))
    .where(
      and(
        eq(applicationResponsibilityHistory.applicationId, applicationId),
        eq(applicationResponsibilityHistory.organizationId, appContext.organization.id),
        or(
          eq(applicationResponsibilityHistory.responsibilityType, "assignee"),
          eq(applicationResponsibilityHistory.responsibilityType, "waiting_on"),
        ),
      ),
    );

  const publicSubmissions = await db
    .select({
      id: publicSubmissionSessions.id,
      linkApplicationId: individualPacketCompletionLinks.applicationId,
      linkOrganizationId: individualPacketCompletionLinks.organizationId,
      hasUniqueLineage: individualPacketAuthorityPredicate(
        applicationId,
        publicSubmissionSessions.id,
      ),
      convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
      onlineApplicationFormId: publicSubmissionSessions.onlineApplicationFormId,
      individualPacketCompletionLinkId:
        publicSubmissionSessions.individualPacketCompletionLinkId,
      sourceType: publicSubmissionSessions.sourceType,
      status: publicSubmissionSessions.status,
      createdAt: publicSubmissionSessions.createdAt,
      email: publicSubmissionSessions.email,
      firstName: publicSubmissionSessions.firstName,
      lastName: publicSubmissionSessions.lastName,
      submittedAt: publicSubmissionSessions.submittedAt,
      utmParams: publicSubmissionSessions.utmParams,
      referrer: publicSubmissionSessions.referrer,
      landingPageUrl: publicSubmissionSessions.landingPageUrl,
      embedOrigin: publicSubmissionSessions.embedOrigin,
      formSnapshot: publicSubmissionSessions.formSnapshot,
      autosaveData: publicSubmissionSessions.autosaveData,
      onlineApplicationFormName: onlineApplicationForms.name,
      onlineApplicationFormPublicTitle: onlineApplicationForms.publicTitle,
      onlineApplicationFormSlug: onlineApplicationForms.slug
    })
    .from(publicSubmissionSessions)
    .leftJoin(
      onlineApplicationForms,
      and(
        eq(publicSubmissionSessions.onlineApplicationFormId, onlineApplicationForms.id),
        eq(onlineApplicationForms.organizationId, publicSubmissionSessions.organizationId)
      )
    )
    .leftJoin(
      individualPacketCompletionLinks,
      and(
        eq(
          publicSubmissionSessions.individualPacketCompletionLinkId,
          individualPacketCompletionLinks.id
        ),
        eq(
          individualPacketCompletionLinks.organizationId,
          publicSubmissionSessions.organizationId
        )
      )
    )
    .where(
      and(
        or(
          eq(publicSubmissionSessions.convertedApplicationId, applicationId),
          eq(individualPacketCompletionLinks.applicationId, applicationId)
        ),
        eq(publicSubmissionSessions.organizationId, appContext.organization.id)
      )
    )
    .orderBy(
      sql`case when ${publicSubmissionSessions.convertedApplicationId} = ${applicationId} then 0 else 1 end`,
      sql`case when ${publicSubmissionSessions.status} = 'submitted' then 0 else 1 end`,
      desc(publicSubmissionSessions.createdAt)
    );

  // Packet history requires one consistent owner, not merely one visible row.
  const packetLineage = publicSubmissions.some((session) =>
    session.sourceType === "individual_packet"
      || session.individualPacketCompletionLinkId !== null);
  const candidate = publicSubmissions[0];
  const publicSubmission = !candidate || candidate.hasUniqueLineage !== true
    ? undefined
    : packetLineage
      ? (isIndividualPacketLineageValid(
          candidate, applicationId, appContext.organization.id,
        )
        ? candidate : undefined)
      : candidate;

  const [completionLink] = await db
    .select({
      id: individualPacketCompletionLinks.id,
      publicPath: individualPacketCompletionLinks.publicPath,
      status: individualPacketCompletionLinks.status,
      tokenExpiresAt: individualPacketCompletionLinks.tokenExpiresAt,
      revokedAt: individualPacketCompletionLinks.revokedAt,
      lastOpenedAt: individualPacketCompletionLinks.lastOpenedAt,
      setupSnapshot: individualPacketCompletionLinks.setupSnapshot,
    })
    .from(individualPacketCompletionLinks)
    .where(
      and(
        eq(individualPacketCompletionLinks.applicationId, applicationId),
        eq(
          individualPacketCompletionLinks.organizationId,
          appContext.organization.id
        )
      )
    )
    .orderBy(desc(individualPacketCompletionLinks.createdAt));

  const [continuationLinkOpen] = await db
    .select({
      lastOpenedAt: sql<Date | null>`max(${publicSubmissionContinuationLinks.lastOpenedAt})`
    })
    .from(publicSubmissionContinuationLinks)
    .where(
      and(
        eq(publicSubmissionContinuationLinks.applicationId, applicationId),
        eq(
          publicSubmissionContinuationLinks.organizationId,
          appContext.organization.id
        )
      )
    );

  const countryObservations = await db.select({
    id: applicationCountryObservations.id,
    action: applicationCountryObservations.action,
    country: applicationCountryObservations.country,
    occurredAt: applicationCountryObservations.occurredAt,
    intervalEnd: applicationCountryObservations.intervalEnd,
    provenance: applicationCountryObservations.provenance,
    publicSubmissionSessionId: applicationCountryObservations.publicSubmissionSessionId,
  }).from(applicationCountryObservations).where(and(
    eq(applicationCountryObservations.applicationId, applicationId),
    eq(applicationCountryObservations.organizationId, appContext.organization.id),
  ));

  return {
    ...application,
    countryObservations,
    packetSetup: packetSetup ?? null,
    pricing: pricing ?? null,
    recipients,
    notes,
    responsibilityHistory,
    // The unique converted_application_id index makes this exact binding
    // deterministic, independently of current access selection or ordering.
    acceptedSubmission:
      application.draftData.fiservApplicationFieldContractVersion === 3 &&
      packetSetup?.packetPackage === "fiserv"
        ? getApplicationSubmissionOccurrence(applicationId,
            publicSubmissions.find((session) =>
              session.convertedApplicationId === applicationId && session.submittedAt))
        : null,
    publicSubmission: publicSubmission ?? null,
    completionLink: completionLink ?? null,
    continuationLinkLastOpenedAt: continuationLinkOpen?.lastOpenedAt ?? null
  };
}
