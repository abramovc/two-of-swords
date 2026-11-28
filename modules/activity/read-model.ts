import { countryName } from "@/modules/online-forms/country";
import { applicationCountryObservations } from "@/db/schema";
import { opportunityActivitySource } from "@/modules/applications/opportunity-activity-source";
import { readOpportunityActivity } from "@/modules/opportunities/activity-read";
import { applicationPromotionSource } from "@/modules/applications/promotion-activity-source";
import "server-only";

import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { getDb } from "@/db/client";
import {
  applicationNotes,
  applications,
  documentRequestRounds,
  merchants,
  operationalEmailNotifications,
  organizationMemberships,
  publicSubmissionSessions,
  users
} from "@/db/schema";
import {
  getApplicationDirectVisibilityWhere,
  type AppContext
} from "@/lib/visibility";

export const WORKSPACE_ACTIVITY_ROW_LIMIT = 500;
export const WORKSPACE_ACTIVITY_SOURCE_LIMIT = 500;

export type WorkspaceActivitySourceType =
  | "opportunity_created"
  | "opportunity_enrichment_settled"
  | "application_created"
  | "application_promoted"
  | "application_submitted"
  | "note_added"
  | "document_request_activated"
  | "requested_documents_submitted"
  | "notification_failed"
  | "user_invited"
  | "user_joined";

export type WorkspaceActivityRow = {
  id: string;
  occurredAt: string;
  actorKind: "internal" | "merchant" | "payline" | "machine" | "unknown";
  actorDisplay: string;
  activityLabel: string;
  recordKey: string | null;
  recordLabel: string;
  destination: string | null;
  opportunityHref?: string;
  sourceType: WorkspaceActivitySourceType;
  result: "success" | "failure" | null;
};

export type WorkspaceActivityFeed = {
  asOf: string;
  isTruncated: boolean;
  rows: WorkspaceActivityRow[];
};

type SafeRecordFields = {
  applicationId: string;
  applicationExternalReference: string | null;
  applicationDraftDba: string | null;
  applicationDraftLegalName: string | null;
  publicSubmissionDba: string | null;
  publicSubmissionLegalName: string | null;
  merchantId: string | null;
  merchantDbaName: string | null;
  merchantDisplayName?: string | null;
  merchantLegalName: string | null;
};

type ActivitySourceRows = WorkspaceActivityRow[][];

const applicationCreatorMemberships = alias(
  organizationMemberships,
  "activity_application_creator_memberships"
);
const applicationCreators = alias(users, "activity_application_creators");
const noteCreatorMemberships = alias(
  organizationMemberships,
  "activity_note_creator_memberships"
);
const noteCreators = alias(users, "activity_note_creators");
const requestCreatorMemberships = alias(
  organizationMemberships,
  "activity_request_creator_memberships"
);
const requestCreators = alias(users, "activity_request_creators");
const applicationLabelSessions = alias(
  publicSubmissionSessions,
  "activity_application_label_sessions"
);

const applicationDraftDba = sql<string | null>`nullif(btrim(coalesce(
  ${applications.draftData} -> 'business' ->> 'dba',
  ${applications.draftData} -> 'business' ->> 'dbaName'
)), '')`;
const applicationDraftLegalName = sql<string | null>`nullif(btrim(
  ${applications.draftData} -> 'business' ->> 'legalName'
), '')`;
const publicSubmissionDba = sql<string | null>`nullif(btrim(coalesce(
  ${applicationLabelSessions.autosaveData} -> 'business' ->> 'dba',
  ${applicationLabelSessions.autosaveData} -> 'business' ->> 'dbaName'
)), '')`;
const publicSubmissionLegalName = sql<string | null>`nullif(btrim(
  ${applicationLabelSessions.autosaveData} -> 'business' ->> 'legalName'
), '')`;
const sourceSubmissionDba = sql<string | null>`nullif(btrim(coalesce(
  ${publicSubmissionSessions.autosaveData} -> 'business' ->> 'dba',
  ${publicSubmissionSessions.autosaveData} -> 'business' ->> 'dbaName'
)), '')`;
const sourceSubmissionLegalName = sql<string | null>`nullif(btrim(
  ${publicSubmissionSessions.autosaveData} -> 'business' ->> 'legalName'
), '')`;

const safeRecordSelection = {
  applicationId: applications.id,
  applicationExternalReference: applications.externalReference,
  applicationDraftDba,
  applicationDraftLegalName,
  publicSubmissionDba,
  publicSubmissionLegalName,
  merchantId: applications.merchantId,
  merchantDbaName: merchants.dbaName,
  merchantDisplayName: merchants.displayName,
  merchantLegalName: merchants.legalName
};

const safeSubmissionRecordSelection = {
  applicationId: applications.id,
  applicationExternalReference: applications.externalReference,
  applicationDraftDba,
  applicationDraftLegalName,
  publicSubmissionDba: sourceSubmissionDba,
  publicSubmissionLegalName: sourceSubmissionLegalName,
  merchantId: applications.merchantId,
  merchantDbaName: merchants.dbaName,
  merchantDisplayName: merchants.displayName,
  merchantLegalName: merchants.legalName
};

function nonBlank(value: string | null | undefined) {
  const normalized = value?.trim();
  return normalized || null;
}

export function resolveActivityRecordLabel(record: SafeRecordFields) {
  const externalReference = nonBlank(record.applicationExternalReference);
  const safeExternalReference =
    externalReference &&
    !externalReference.toLowerCase().startsWith("public-session:") &&
    !externalReference.toLowerCase().startsWith("application-start:")
      ? externalReference
      : null;

  return (
    nonBlank(record.merchantDisplayName) ||
    nonBlank(record.merchantDbaName) ||
    nonBlank(record.merchantLegalName) ||
    nonBlank(record.applicationDraftDba) ||
    nonBlank(record.applicationDraftLegalName) ||
    nonBlank(record.publicSubmissionDba) ||
    nonBlank(record.publicSubmissionLegalName) ||
    safeExternalReference ||
    "Application"
  );
}

function getRecordKey(record: SafeRecordFields) {
  return record.merchantId
    ? `merchant:${record.merchantId}`
    : `application:${record.applicationId}`;
}

function getInternalActor({
  actorName,
  actorUserId
}: {
  actorName: string | null;
  actorUserId: string | null;
}): Pick<WorkspaceActivityRow, "actorDisplay" | "actorKind"> {
  if (!actorUserId) {
    return { actorDisplay: "Unknown", actorKind: "unknown" };
  }

  return {
    actorDisplay: nonBlank(actorName) || "Internal user",
    actorKind: "internal"
  };
}

function createActivityRow({
  sourceId,
  occurredAt,
  actor,
  activityLabel,
  record,
  sourceType,
  result
}: {
  sourceId: string;
  occurredAt: Date;
  actor: Pick<WorkspaceActivityRow, "actorDisplay" | "actorKind">;
  activityLabel: string;
  record: SafeRecordFields;
  sourceType: WorkspaceActivitySourceType;
  result: WorkspaceActivityRow["result"];
}): WorkspaceActivityRow {
  return {
    id: `${sourceType}:${sourceId}`,
    occurredAt: occurredAt.toISOString(),
    ...actor,
    activityLabel,
    recordKey: getRecordKey(record),
    recordLabel: resolveActivityRecordLabel(record),
    destination: `/applications/${record.applicationId}`,
    sourceType,
    result
  };
}

export function mergeWorkspaceActivitySources(
  sources: ActivitySourceRows,
  {
    rowLimit = WORKSPACE_ACTIVITY_ROW_LIMIT,
    sourceLimit = WORKSPACE_ACTIVITY_SOURCE_LIMIT
  }: { rowLimit?: number; sourceLimit?: number } = {}
) {
  const sourceTruncated = sources.some((rows) => rows.length > sourceLimit);
  const candidates = sources.flatMap((rows) => rows.slice(0, sourceLimit));
  const sorted = candidates.sort((left, right) => {
    const byTime = right.occurredAt.localeCompare(left.occurredAt);

    if (byTime !== 0) {
      return byTime;
    }

    const bySource = left.sourceType.localeCompare(right.sourceType);

    return bySource !== 0 ? bySource : left.id.localeCompare(right.id);
  });

  return {
    isTruncated: sourceTruncated || sorted.length > rowLimit,
    rows: sorted.slice(0, rowLimit)
  };
}

async function listApplicationCreatedActivity(appContext: AppContext) {
  const rows = await getDb()
    .select({
      ...safeRecordSelection,
      ...opportunityActivitySource({ organizationId: appContext.organization.id, userId: appContext.user.id }),
      sourceId: applications.id,
      occurredAt: applications.createdAt,
      actorUserId: applications.createdByUserId,
      createdByCallerId: applications.createdByCallerId,
      actorName: applicationCreators.name,
      publicCreation: sql<boolean>`${applications.draftData} -> 'applicationEntry' ->> 'kind' = 'online_form'`
    })
    .from(applications)
    .leftJoin(
      merchants,
      and(
        eq(merchants.id, applications.merchantId),
        eq(merchants.organizationId, applications.organizationId)
      )
    )
    .leftJoin(
      applicationLabelSessions,
      and(
        eq(applicationLabelSessions.convertedApplicationId, applications.id),
        eq(
          applicationLabelSessions.organizationId,
          applications.organizationId
        )
      )
    )
    .leftJoin(
      applicationCreatorMemberships,
      and(
        eq(
          applicationCreatorMemberships.organizationId,
          applications.organizationId
        ),
        eq(
          applicationCreatorMemberships.userId,
          applications.createdByUserId
        )
      )
    )
    .leftJoin(
      applicationCreators,
      eq(applicationCreators.id, applicationCreatorMemberships.userId)
    )
    .where(getApplicationDirectVisibilityWhere(appContext))
    .orderBy(desc(applications.createdAt), desc(applications.id))
    .limit(WORKSPACE_ACTIVITY_SOURCE_LIMIT + 1);

  return rows.map((row) =>
    ({
      ...createActivityRow({
        sourceId: row.sourceId,
        occurredAt: row.occurredAt,
        actor: row.createdByCallerId ? { actorDisplay: "Partner API", actorKind: "machine" } : row.publicCreation && !row.fromOpportunity ? { actorDisplay: "Two of Swords", actorKind: "payline" } : getInternalActor(row),
        activityLabel: row.fromOpportunity ? "Application created from Opportunity" : "Application created",
        record: row,
        sourceType: "application_created",
        result: null
      }),
      ...(row.activityOpportunityId ? { opportunityHref: `/opportunities/${row.activityOpportunityId}` } : {}),
    })
  );
}

async function listApplicationSubmittedActivity(appContext: AppContext) {
  const rows = await getDb()
    .select({
      ...safeSubmissionRecordSelection,
      sourceId: publicSubmissionSessions.id,
      submissionCountry: sql<string | null>`(select ${applicationCountryObservations.country}
        from ${applicationCountryObservations}
        where ${applicationCountryObservations.organizationId} = ${publicSubmissionSessions.organizationId}
          and ${applicationCountryObservations.applicationId} = ${publicSubmissionSessions.convertedApplicationId}
          and ${applicationCountryObservations.publicSubmissionSessionId} = ${publicSubmissionSessions.id}
          and ${applicationCountryObservations.sourceKey} = 'submission:' || ${publicSubmissionSessions.id}::text
          and ${applicationCountryObservations.occurredAt} = ${publicSubmissionSessions.submittedAt})`,
      occurredAt: publicSubmissionSessions.submittedAt
    })
    .from(publicSubmissionSessions)
    .innerJoin(
      applications,
      and(
        eq(applications.id, publicSubmissionSessions.convertedApplicationId),
        eq(
          applications.organizationId,
          publicSubmissionSessions.organizationId
        )
      )
    )
    .leftJoin(
      merchants,
      and(
        eq(merchants.id, applications.merchantId),
        eq(merchants.organizationId, applications.organizationId)
      )
    )
    .where(
      and(
        eq(
          publicSubmissionSessions.organizationId,
          appContext.organization.id
        ),
        isNotNull(publicSubmissionSessions.convertedApplicationId),
        isNotNull(publicSubmissionSessions.submittedAt),
        getApplicationDirectVisibilityWhere(appContext)
      )
    )
    .orderBy(
      desc(publicSubmissionSessions.submittedAt),
      desc(publicSubmissionSessions.id)
    )
    .limit(WORKSPACE_ACTIVITY_SOURCE_LIMIT + 1);

  return rows.flatMap((row) =>
    row.occurredAt
      ? [
          createActivityRow({
            sourceId: row.sourceId,
            occurredAt: row.occurredAt,
            actor: { actorDisplay: "Merchant", actorKind: "merchant" },
            activityLabel: countryName(row.submissionCountry) ? `Application submitted · ${countryName(row.submissionCountry)}` : "Application submitted",
            record: row,
            sourceType: "application_submitted",
            result: "success"
          })
        ]
      : []
  );
}

async function listApplicationPromotedActivity(appContext: AppContext) {
  const promotion = applicationPromotionSource();
  const rows = await getDb().select({
    ...safeRecordSelection,
    sourceId: promotion.id,
    occurredAt: promotion.occurredAt,
  }).from(promotion)
    .innerJoin(applications, and(
      eq(applications.id, promotion.applicationId),
      eq(applications.organizationId, promotion.organizationId),
    ))
    .innerJoin(merchants, and(
      eq(merchants.id, promotion.merchantId),
      eq(merchants.organizationId, promotion.organizationId),
    ))
    .leftJoin(applicationLabelSessions, and(
      eq(applicationLabelSessions.convertedApplicationId, applications.id),
      eq(applicationLabelSessions.organizationId, applications.organizationId),
    ))
    .where(and(
      eq(promotion.organizationId, appContext.organization.id),
      getApplicationDirectVisibilityWhere(appContext),
    ))
    .orderBy(desc(promotion.occurredAt), desc(promotion.id))
    .limit(WORKSPACE_ACTIVITY_SOURCE_LIMIT + 1);

  return rows.map((row) => createActivityRow({
    sourceId: row.sourceId,
    occurredAt: row.occurredAt,
    actor: { actorDisplay: "Unknown", actorKind: "unknown" },
    activityLabel: "Promoted Application to Merchant",
    record: row,
    sourceType: "application_promoted",
    result: "success",
  }));
}

async function listNoteAddedActivity(appContext: AppContext) {
  const rows = await getDb()
    .select({
      ...safeRecordSelection,
      sourceId: applicationNotes.id,
      occurredAt: applicationNotes.createdAt,
      actorUserId: applicationNotes.createdByUserId,
      actorName: noteCreators.name
    })
    .from(applicationNotes)
    .innerJoin(
      applications,
      and(
        eq(applications.id, applicationNotes.applicationId),
        eq(applications.organizationId, applicationNotes.organizationId)
      )
    )
    .leftJoin(
      merchants,
      and(
        eq(merchants.id, applications.merchantId),
        eq(merchants.organizationId, applications.organizationId)
      )
    )
    .leftJoin(
      applicationLabelSessions,
      and(
        eq(applicationLabelSessions.convertedApplicationId, applications.id),
        eq(
          applicationLabelSessions.organizationId,
          applications.organizationId
        )
      )
    )
    .leftJoin(
      noteCreatorMemberships,
      and(
        eq(
          noteCreatorMemberships.organizationId,
          applicationNotes.organizationId
        ),
        eq(noteCreatorMemberships.userId, applicationNotes.createdByUserId)
      )
    )
    .leftJoin(noteCreators, eq(noteCreators.id, noteCreatorMemberships.userId))
    .where(
      and(
        eq(applicationNotes.organizationId, appContext.organization.id),
        getApplicationDirectVisibilityWhere(appContext)
      )
    )
    .orderBy(desc(applicationNotes.createdAt), desc(applicationNotes.id))
    .limit(WORKSPACE_ACTIVITY_SOURCE_LIMIT + 1);

  return rows.map((row) =>
    createActivityRow({
      sourceId: row.sourceId,
      occurredAt: row.occurredAt,
      actor: getInternalActor(row),
      activityLabel: "Added a note",
      record: row,
      sourceType: "note_added",
      result: null
    })
  );
}

async function listDocumentRequestActivatedActivity(appContext: AppContext) {
  const rows = await getDb()
    .select({
      ...safeRecordSelection,
      sourceId: documentRequestRounds.id,
      occurredAt: documentRequestRounds.activatedAt,
      actorUserId: documentRequestRounds.createdByUserId,
      actorName: requestCreators.name
    })
    .from(documentRequestRounds)
    .innerJoin(
      applications,
      and(
        eq(applications.id, documentRequestRounds.applicationId),
        eq(applications.organizationId, documentRequestRounds.organizationId)
      )
    )
    .leftJoin(
      merchants,
      and(
        eq(merchants.id, applications.merchantId),
        eq(merchants.organizationId, applications.organizationId)
      )
    )
    .leftJoin(
      applicationLabelSessions,
      and(
        eq(applicationLabelSessions.convertedApplicationId, applications.id),
        eq(
          applicationLabelSessions.organizationId,
          applications.organizationId
        )
      )
    )
    .leftJoin(
      requestCreatorMemberships,
      and(
        eq(
          requestCreatorMemberships.organizationId,
          documentRequestRounds.organizationId
        ),
        eq(
          requestCreatorMemberships.userId,
          documentRequestRounds.createdByUserId
        )
      )
    )
    .leftJoin(
      requestCreators,
      eq(requestCreators.id, requestCreatorMemberships.userId)
    )
    .where(
      and(
        eq(documentRequestRounds.organizationId, appContext.organization.id),
        isNotNull(documentRequestRounds.activatedAt),
        getApplicationDirectVisibilityWhere(appContext)
      )
    )
    .orderBy(
      desc(documentRequestRounds.activatedAt),
      desc(documentRequestRounds.id)
    )
    .limit(WORKSPACE_ACTIVITY_SOURCE_LIMIT + 1);

  return rows.flatMap((row) =>
    row.occurredAt
      ? [
          createActivityRow({
            sourceId: row.sourceId,
            occurredAt: row.occurredAt,
            actor: getInternalActor(row),
            activityLabel: "Document request activated",
            record: row,
            sourceType: "document_request_activated",
            result: null
          })
        ]
      : []
  );
}

async function listRequestedDocumentsSubmittedActivity(
  appContext: AppContext
) {
  const rows = await getDb()
    .select({
      ...safeRecordSelection,
      sourceId: documentRequestRounds.id,
      occurredAt: documentRequestRounds.submittedAt
    })
    .from(documentRequestRounds)
    .innerJoin(
      applications,
      and(
        eq(applications.id, documentRequestRounds.applicationId),
        eq(applications.organizationId, documentRequestRounds.organizationId)
      )
    )
    .leftJoin(
      merchants,
      and(
        eq(merchants.id, applications.merchantId),
        eq(merchants.organizationId, applications.organizationId)
      )
    )
    .leftJoin(
      applicationLabelSessions,
      and(
        eq(applicationLabelSessions.convertedApplicationId, applications.id),
        eq(
          applicationLabelSessions.organizationId,
          applications.organizationId
        )
      )
    )
    .where(
      and(
        eq(documentRequestRounds.organizationId, appContext.organization.id),
        isNotNull(documentRequestRounds.submittedAt),
        getApplicationDirectVisibilityWhere(appContext)
      )
    )
    .orderBy(
      desc(documentRequestRounds.submittedAt),
      desc(documentRequestRounds.id)
    )
    .limit(WORKSPACE_ACTIVITY_SOURCE_LIMIT + 1);

  return rows.flatMap((row) =>
    row.occurredAt
      ? [
          createActivityRow({
            sourceId: row.sourceId,
            occurredAt: row.occurredAt,
            actor: { actorDisplay: "Merchant", actorKind: "merchant" },
            activityLabel: "Requested documents submitted",
            record: row,
            sourceType: "requested_documents_submitted",
            result: "success"
          })
        ]
      : []
  );
}

async function listNotificationFailedActivity(appContext: AppContext) {
  const rows = await getDb()
    .select({
      ...safeRecordSelection,
      sourceId: operationalEmailNotifications.id,
      occurredAt: operationalEmailNotifications.updatedAt,
      notificationType: operationalEmailNotifications.notificationType
    })
    .from(operationalEmailNotifications)
    .innerJoin(
      applications,
      and(
        eq(applications.id, operationalEmailNotifications.applicationId),
        eq(
          applications.organizationId,
          operationalEmailNotifications.organizationId
        )
      )
    )
    .leftJoin(
      merchants,
      and(
        eq(merchants.id, applications.merchantId),
        eq(merchants.organizationId, applications.organizationId)
      )
    )
    .leftJoin(
      applicationLabelSessions,
      and(
        eq(applicationLabelSessions.convertedApplicationId, applications.id),
        eq(
          applicationLabelSessions.organizationId,
          applications.organizationId
        )
      )
    )
    .where(
      and(
        eq(
          operationalEmailNotifications.organizationId,
          appContext.organization.id
        ),
        eq(operationalEmailNotifications.status, "failed"),
        getApplicationDirectVisibilityWhere(appContext)
      )
    )
    .orderBy(
      desc(operationalEmailNotifications.updatedAt),
      desc(operationalEmailNotifications.id)
    )
    .limit(WORKSPACE_ACTIVITY_SOURCE_LIMIT + 1);

  return rows.map((row) =>
    createActivityRow({
      sourceId: row.sourceId,
      occurredAt: row.occurredAt,
      actor: { actorDisplay: "Two of Swords", actorKind: "payline" },
      activityLabel:
        row.notificationType === "document_request_completed"
          ? "Document notification delivery failed"
          : "Application notification delivery failed",
      record: row,
      sourceType: "notification_failed",
      result: "failure"
    })
  );
}

/** Membership-owned receipts only; current status is not historical evidence. */
export async function listUserMilestoneActivity(
  appContext: AppContext,
  milestone: "user_invited" | "user_joined",
): Promise<WorkspaceActivityRow[]> {
  if (appContext.membership.role !== "admin" || appContext.membership.status !== "active") return [];
  const actor = alias(users, "activity_user_actor");
  const actorMembership = alias(organizationMemberships, "activity_user_actor_membership");
  const invited = milestone === "user_invited";
  const occurredAt = invited ? organizationMemberships.invitationConfirmedAt : organizationMemberships.firstJoinedAt;
  const actorId = invited ? organizationMemberships.invitationConfirmedByUserId : organizationMemberships.userId;
  const rows = await getDb().select({
    sourceId: organizationMemberships.id,
    occurredAt,
    actorDisplay: sql<string>`coalesce(nullif(btrim(${actor.name}), ''), ${actor.email})`,
    affectedUser: sql<string>`coalesce(nullif(btrim(${users.name}), ''), ${users.email})`,
  }).from(organizationMemberships)
    .innerJoin(users, eq(users.id, organizationMemberships.userId))
    .innerJoin(actorMembership, and(
      eq(actorMembership.organizationId, organizationMemberships.organizationId),
      eq(actorMembership.userId, actorId),
    ))
    .innerJoin(actor, eq(actor.id, actorMembership.userId))
    .where(and(
      eq(organizationMemberships.organizationId, appContext.organization.id),
      isNotNull(occurredAt),
      invited ? isNotNull(organizationMemberships.invitationProviderId) : undefined,
    ))
    .orderBy(desc(occurredAt), desc(organizationMemberships.id))
    .limit(WORKSPACE_ACTIVITY_SOURCE_LIMIT + 1);
  return rows.flatMap((row) => row.occurredAt ? [{
    id: `${milestone}:${row.sourceId}`,
    occurredAt: row.occurredAt.toISOString(),
    actorKind: "internal" as const,
    actorDisplay: row.actorDisplay,
    activityLabel: `${invited ? "User invited" : "User joined Two of Swords"} · ${row.affectedUser}`,
    recordKey: null,
    recordLabel: "",
    destination: null,
    sourceType: milestone,
    result: "success" as const,
  }] : []);
}

export async function listWorkspaceActivity(
  appContext: AppContext
): Promise<WorkspaceActivityFeed> {
  const sources = await Promise.all([
    readOpportunityActivity({ organizationId: appContext.organization.id, userId: appContext.user.id }, { limit: WORKSPACE_ACTIVITY_SOURCE_LIMIT + 1 }),
    listApplicationCreatedActivity(appContext),
    listApplicationSubmittedActivity(appContext),
    listNoteAddedActivity(appContext),
    listApplicationPromotedActivity(appContext),
    listDocumentRequestActivatedActivity(appContext),
    listRequestedDocumentsSubmittedActivity(appContext),
    listNotificationFailedActivity(appContext),
    listUserMilestoneActivity(appContext, "user_invited"),
    listUserMilestoneActivity(appContext, "user_joined")
  ]);
  const merged = mergeWorkspaceActivitySources(sources);

  return {
    asOf: new Date().toISOString(),
    ...merged
  };
}
