import "server-only";

import { and, asc, desc, eq, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { getDb } from "@/db/client";
import {
  applicationOperationalDetails,
  applicationPacketSetups,
  applicationPricing,
  applications,
  documentRequestRows,
  individualPacketCompletionLinks,
  merchants,
  publicSubmissionContinuationLinks,
  publicSubmissionDocuments,
  publicSubmissionSessions,
  users
} from "@/db/schema";
import { getApplicationResponsibilityCapabilities } from "@/modules/applications/responsibility";
import {
  formatApplicationStatus,
  getApplicationStatusDate,
  isApplicationStatus,
  type ApplicationStatus
} from "@/modules/applications/status";
import {
  getRuntimePackageDisplayName,
  isRuntimePacketPackageKey,
  type RuntimePacketPackageKey
} from "@/modules/package-policy";
import {
  getSafeRouteLink,
  type AssistantActionLink
} from "@/modules/assistant/route-links";
import {
  getAssistantMerchantPublicPricingVisibility,
  type AssistantMerchantPublicPricingVisibility,
  type AssistantMerchantPublicPricingVisibilityState
} from "@/modules/assistant/pricing-visibility";
import {
  getApplicationVisibilityWhere,
  type AppContext
} from "@/lib/visibility";

export const assistantApplicationLifecycleStageCodes = [
  "link_available",
  "opened",
  "in_progress",
  "progress_saved",
  "submitted",
  "not_available"
] as const;

export type AssistantApplicationLifecycleStageCode =
  (typeof assistantApplicationLifecycleStageCodes)[number];

export type AssistantApplicationLifecycleStage = {
  code: AssistantApplicationLifecycleStageCode;
  label: string;
  source:
    | "individual_packet"
    | "reusable_online_form"
    | "none"
    | "unknown";
};

export type AssistantApplicationPricingState =
  | "configured"
  | "missing"
  | "not_required"
  | "unknown";

export type AssistantApplicationDocumentSummary = {
  requestedCount: number;
  receivedCount: number;
  missingCount: number;
  missing: Array<{
    id: string;
    label: string;
    requirementLevel: "requested" | "required";
  }>;
};

export type AssistantApplicationSearchResult = {
  id: string;
  displayName: string;
  status: string;
  statusLabel: string;
  statusSince: string | null;
  lifecycleStage: AssistantApplicationLifecycleStage;
  packageKey: string | null;
  packageLabel: string;
  productType: string | null;
  processorTarget: string | null;
  responsibility: {
    owner: {
      displayLabel: string;
      isCurrentUser: boolean;
    };
    assignee: {
      displayLabel: string;
      isCurrentUser: boolean;
    };
    waitingOn: {
      value: "payline" | "merchant" | null;
      label: "Two of Swords" | "Merchant" | "None";
    };
    permissions: {
      canReassignAssignee: boolean;
      canUpdateWaitingOn: boolean;
      canEditOperationalDetails: boolean;
    };
  };
  createdAt: string | null;
  updatedAt: string | null;
  lastActivityAt: string | null;
  submittedAt: string | null;
  requestedDocumentCount: number;
  missingDocumentCount: number;
  pricingState: AssistantApplicationPricingState;
  pricingMerchantPublicVisibilityState: AssistantMerchantPublicPricingVisibilityState;
  attentionReasons: string[];
  action: AssistantActionLink | null;
};

export type AssistantApplicationSummary = AssistantApplicationSearchResult & {
  applicationStatus: {
    value: string;
    label: string;
    since: string | null;
  };
  documents: AssistantApplicationDocumentSummary;
  pricing: {
    state: AssistantApplicationPricingState;
    label: string;
    explanation: string;
    merchantPublicVisibility: AssistantMerchantPublicPricingVisibility;
  };
  operationalDetails: {
    processor: string | null;
    gateway: string | null;
    hasMiddeskUrl: boolean;
    hasHubspotUrl: boolean;
  };
};

export type SearchAssistantApplicationsInput = {
  query?: string | null;
  statuses?: ApplicationStatus[] | null;
  packageKeys?: RuntimePacketPackageKey[] | null;
  processorTargets?: string[] | null;
  lifecycleStages?: AssistantApplicationLifecycleStageCode[] | null;
  needsAttention?: boolean | null;
  createdOnOrAfter?: string | null;
  updatedOnOrAfter?: string | null;
  submittedOnOrAfter?: string | null;
  limit?: number | null;
};

type ApplicationBaseRow = {
  id: string;
  status: string;
  statusChangedAt: Date | string | null;
  productType: string | null;
  processorTarget: string | null;
  ownerUserId: string | null;
  ownerUserName: string | null;
  assigneeUserId: string | null;
  assigneeUserName: string | null;
  waitingOn: "payline" | "merchant" | null;
  operationalProcessor: string | null;
  operationalGateway: string | null;
  hasMiddeskUrl: boolean;
  hasHubspotUrl: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
  merchantDisplayName?: string | null;
  merchantLegalName: string | null;
  merchantDbaName: string | null;
  packageKey: string | null;
  pricingMode: string | null;
};

type PublicSubmissionSafeState = {
  id: string;
  sourceType: string;
  status: string;
  createdAt: Date | string;
  updatedAt: Date | string;
  submittedAt: Date | string | null;
} | null;

type CompletionLinkSafeState = {
  status: string;
  revokedAt: Date | string | null;
  lastOpenedAt: Date | string | null;
  createdAt: Date | string;
} | null;

const DEFAULT_SEARCH_LIMIT = 5;
const MAX_SEARCH_LIMIT = 8;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const uuidSearchPattern =
  /[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i;
const applicationOwnerUsers = alias(users, "assistant_application_owner_users");
const applicationAssigneeUsers = alias(
  users,
  "assistant_application_assignee_users"
);

function toIso(value: Date | string | null | undefined) {
  if (!value) {
    return null;
  }

  const date = value instanceof Date ? value : new Date(value);

  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function getDateTime(value: Date | string | null | undefined) {
  const iso = toIso(value);

  return iso ? new Date(iso).getTime() : 0;
}

function maxIso(...values: Array<Date | string | null | undefined>) {
  const latest = values
    .map((value) => ({ value, time: getDateTime(value) }))
    .sort((a, b) => b.time - a.time)[0];

  return latest && latest.time > 0 ? toIso(latest.value) : null;
}

function parseStartDate(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return null;
  }

  const date = new Date(`${value.trim()}T00:00:00.000Z`);

  return Number.isNaN(date.getTime()) ? null : date;
}

function isOnOrAfter(
  value: Date | string | null | undefined,
  threshold: Date | null
) {
  if (!threshold) {
    return true;
  }

  return getDateTime(value) >= threshold.getTime();
}

function clampLimit(limit: number | null | undefined) {
  return Number.isInteger(limit)
    ? Math.max(1, Math.min(limit ?? DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT))
    : DEFAULT_SEARCH_LIMIT;
}

function getDisplayName(application: ApplicationBaseRow) {
  return (
    application.merchantDisplayName?.trim() ||
    application.merchantDbaName?.trim() ||
    application.merchantLegalName?.trim() ||
    "Unnamed application"
  );
}

function getSafePersonDisplayLabel(
  value: string | null,
  fallback: "Owner assigned" | "Assignee assigned" | "Unassigned"
) {
  const trimmed = value?.trim();

  return trimmed && !trimmed.includes("@") ? trimmed : fallback;
}

function getWaitingOnSummary(value: ApplicationBaseRow["waitingOn"]) {
  if (value === "payline") {
    return { value, label: "Two of Swords" as const };
  }

  if (value === "merchant") {
    return { value, label: "Merchant" as const };
  }

  return { value: null, label: "None" as const };
}

function getPackageLabel(packageKey: string | null | undefined) {
  return getRuntimePackageDisplayName(packageKey, "Unknown package");
}

function getPricingState(application: ApplicationBaseRow) {
  if (application.pricingMode) {
    return "configured" satisfies AssistantApplicationPricingState;
  }

  if (application.packageKey === "fiserv") {
    return "missing" satisfies AssistantApplicationPricingState;
  }

  if (
    application.packageKey &&
    isRuntimePacketPackageKey(application.packageKey)
  ) {
    return "not_required" satisfies AssistantApplicationPricingState;
  }

  return "unknown" satisfies AssistantApplicationPricingState;
}

function getPricingSummary({
  state,
  merchantPublicVisibility
}: {
  state: AssistantApplicationPricingState;
  merchantPublicVisibility: AssistantMerchantPublicPricingVisibility;
}) {
  switch (state) {
    case "configured":
      return {
        state,
        label: "Pricing is configured.",
        explanation:
          "Pricing setup is present internally. The assistant does not expose raw pricing values in chat.",
        merchantPublicVisibility
      };
    case "missing":
      return {
        state,
        label: "Pricing is missing.",
        explanation: "Fiserv applications require internal pricing setup before submit.",
        merchantPublicVisibility
      };
    case "not_required":
      return {
        state,
        label: "No required pricing setup is saved.",
        explanation:
          "This package does not have a required pricing blocker in the assistant's current read-only checks.",
        merchantPublicVisibility
      };
    case "unknown":
      return {
        state,
        label: "Pricing requirement is unknown.",
        explanation:
          "The assistant could not determine the package pricing requirement from safe application fields.",
        merchantPublicVisibility
      };
  }
}

function makeLifecycleStage(
  code: AssistantApplicationLifecycleStageCode,
  source: AssistantApplicationLifecycleStage["source"]
): AssistantApplicationLifecycleStage {
  const labels: Record<AssistantApplicationLifecycleStageCode, string> = {
    link_available: "Link available",
    opened: "Opened",
    in_progress: "In progress",
    progress_saved: "Progress saved",
    submitted: "Submitted",
    not_available: "Not available"
  };

  return {
    code,
    label: labels[code],
    source
  };
}

function getLifecycleStage({
  application,
  publicSubmission,
  completionLink,
  continuationLinkLastOpenedAt
}: {
  application: ApplicationBaseRow;
  publicSubmission: PublicSubmissionSafeState;
  completionLink: CompletionLinkSafeState;
  continuationLinkLastOpenedAt: Date | string | null;
}) {
  const isSubmitted =
    application.status === "submitted" ||
    publicSubmission?.status === "submitted" ||
    Boolean(publicSubmission?.submittedAt);

  if (publicSubmission?.sourceType === "evergreen_online_form") {
    if (isSubmitted) {
      return makeLifecycleStage("submitted", "reusable_online_form");
    }

    if (
      publicSubmission.status === "email_captured" ||
      publicSubmission.status === "in_progress"
    ) {
      return makeLifecycleStage("progress_saved", "reusable_online_form");
    }

    return makeLifecycleStage("link_available", "reusable_online_form");
  }

  const hasIndividualPacket =
    publicSubmission?.sourceType === "individual_packet" || Boolean(completionLink);

  if (!hasIndividualPacket) {
    return makeLifecycleStage("not_available", "none");
  }

  if (isSubmitted) {
    return makeLifecycleStage("submitted", "individual_packet");
  }

  if (
    publicSubmission?.sourceType === "individual_packet" &&
    (publicSubmission.status === "email_captured" ||
      publicSubmission.status === "in_progress")
  ) {
    return makeLifecycleStage("in_progress", "individual_packet");
  }

  if (
    publicSubmission?.status === "opened" ||
    completionLink?.lastOpenedAt ||
    continuationLinkLastOpenedAt
  ) {
    return makeLifecycleStage("opened", "individual_packet");
  }

  if (completionLink && !completionLink.revokedAt) {
    return makeLifecycleStage("link_available", "individual_packet");
  }

  return makeLifecycleStage("not_available", "individual_packet");
}

function getAttentionReasons({
  application,
  documents,
  lifecycleStage,
  pricingState
}: {
  application: ApplicationBaseRow;
  documents: AssistantApplicationDocumentSummary;
  lifecycleStage: AssistantApplicationLifecycleStage;
  pricingState: AssistantApplicationPricingState;
}) {
  const reasons: string[] = [];

  if (documents.missingCount > 0) {
    reasons.push(
      `${documents.missingCount} requested document${
        documents.missingCount === 1 ? " is" : "s are"
      } missing.`
    );
  }

  if (pricingState === "missing") {
    reasons.push("Pricing is missing.");
  }

  if (application.status === "needs_information") {
    reasons.push("Application needs information.");
  } else if (application.status === "pending") {
    reasons.push("Application is pending.");
  } else if (application.status === "declined") {
    reasons.push("Application is declined.");
  }

  if (
    lifecycleStage.code === "opened" ||
    lifecycleStage.code === "in_progress" ||
    lifecycleStage.code === "progress_saved"
  ) {
    reasons.push("Merchant completion is not submitted.");
  }

  return reasons;
}

async function getVisibleApplicationBaseRows({
  appContext,
  applicationId
}: {
  appContext: AppContext;
  applicationId?: string | null;
}) {
  const db = getDb();
  const visibilityWhere = getApplicationVisibilityWhere(appContext);
  const rows = await db
    .select({
      id: applications.id,
      status: applications.status,
      statusChangedAt: applications.statusChangedAt,
      productType: applications.productType,
      processorTarget: applications.processorTarget,
      ownerUserId: applications.ownerUserId,
      ownerUserName: applicationOwnerUsers.name,
      assigneeUserId: applications.assigneeUserId,
      assigneeUserName: applicationAssigneeUsers.name,
      waitingOn: applications.waitingOn,
      operationalProcessor: applicationOperationalDetails.processor,
      operationalGateway: applicationOperationalDetails.gateway,
      hasMiddeskUrl:
        sql<boolean>`${applicationOperationalDetails.middeskUrl} is not null`,
      hasHubspotUrl:
        sql<boolean>`${applicationOperationalDetails.hubspotUrl} is not null`,
      createdAt: applications.createdAt,
      updatedAt: applications.updatedAt,
      merchantDisplayName: merchants.displayName,
      merchantLegalName: merchants.legalName,
      merchantDbaName: merchants.dbaName,
      packageKey: applicationPacketSetups.packetPackage,
      pricingMode: applicationPricing.pricingMode
    })
    .from(applications)
    .leftJoin(merchants, eq(applications.merchantId, merchants.id))
    .leftJoin(applicationOwnerUsers, eq(applications.ownerUserId, applicationOwnerUsers.id))
    .leftJoin(
      applicationAssigneeUsers,
      eq(applications.assigneeUserId, applicationAssigneeUsers.id)
    )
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
    .leftJoin(
      applicationPacketSetups,
      and(
        eq(applicationPacketSetups.applicationId, applications.id),
        eq(applicationPacketSetups.organizationId, applications.organizationId)
      )
    )
    .leftJoin(
      applicationPricing,
      and(
        eq(applicationPricing.applicationId, applications.id),
        eq(applicationPricing.organizationId, applications.organizationId)
      )
    )
    .where(
      applicationId
        ? and(eq(applications.id, applicationId), visibilityWhere)
        : visibilityWhere
    )
    .orderBy(desc(applications.updatedAt), desc(applications.createdAt));

  return rows;
}

async function getPrimaryPublicSubmissionSafeState({
  appContext,
  applicationId
}: {
  appContext: AppContext;
  applicationId: string;
}): Promise<PublicSubmissionSafeState> {
  const db = getDb();
  const [row] = await db
    .select({
      id: publicSubmissionSessions.id,
      sourceType: publicSubmissionSessions.sourceType,
      status: publicSubmissionSessions.status,
      createdAt: publicSubmissionSessions.createdAt,
      updatedAt: publicSubmissionSessions.updatedAt,
      submittedAt: publicSubmissionSessions.submittedAt
    })
    .from(publicSubmissionSessions)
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
        eq(publicSubmissionSessions.organizationId, appContext.organization.id),
        or(
          eq(publicSubmissionSessions.convertedApplicationId, applicationId),
          eq(individualPacketCompletionLinks.applicationId, applicationId)
        )
      )
    )
    .orderBy(
      sql`case when ${publicSubmissionSessions.convertedApplicationId} = ${applicationId} then 0 else 1 end`,
      sql`case when ${publicSubmissionSessions.status} = 'submitted' then 0 else 1 end`,
      desc(publicSubmissionSessions.createdAt)
    )
    .limit(1);

  return row ?? null;
}

async function getCompletionLinkSafeState({
  appContext,
  applicationId
}: {
  appContext: AppContext;
  applicationId: string;
}): Promise<CompletionLinkSafeState> {
  const db = getDb();
  const [row] = await db
    .select({
      status: individualPacketCompletionLinks.status,
      revokedAt: individualPacketCompletionLinks.revokedAt,
      lastOpenedAt: individualPacketCompletionLinks.lastOpenedAt,
      createdAt: individualPacketCompletionLinks.createdAt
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
    .orderBy(desc(individualPacketCompletionLinks.createdAt))
    .limit(1);

  return row ?? null;
}

async function getContinuationLastOpenedAt({
  appContext,
  applicationId
}: {
  appContext: AppContext;
  applicationId: string;
}) {
  const db = getDb();
  const [row] = await db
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

  return row?.lastOpenedAt ?? null;
}

async function getDocumentSummary({
  appContext,
  applicationId,
  publicSubmissionId
}: {
  appContext: AppContext;
  applicationId: string;
  publicSubmissionId: string | null;
}): Promise<AssistantApplicationDocumentSummary> {
  const db = getDb();
  const scopeType = publicSubmissionId
    ? "public_submission_session"
    : "application";
  const scopeId = publicSubmissionId ?? applicationId;
  const rows = await db
    .select({
      id: documentRequestRows.id,
      label: documentRequestRows.label,
      requirementLevel: documentRequestRows.requirementLevel,
      uploadedCount: sql<number>`(
        select count(*)::int
        from ${publicSubmissionDocuments}
        where ${publicSubmissionDocuments.documentRequestRowId} = ${documentRequestRows.id}
          and ${publicSubmissionDocuments.organizationId} = ${documentRequestRows.organizationId}
          and ${publicSubmissionDocuments.status} = 'uploaded'
          and ${publicSubmissionDocuments.deletedAt} is null
      )`
    })
    .from(documentRequestRows)
    .where(
      and(
        eq(documentRequestRows.organizationId, appContext.organization.id),
        eq(documentRequestRows.scopeType, scopeType),
        eq(documentRequestRows.scopeId, scopeId),
        eq(documentRequestRows.status, "active"),
        ne(documentRequestRows.source, "supporting_other")
      )
    )
    .orderBy(asc(documentRequestRows.displayOrder), asc(documentRequestRows.label));

  const requestedRows = rows.filter(
    (row) =>
      row.requirementLevel === "requested" || row.requirementLevel === "required"
  );
  const missingRows = requestedRows.filter((row) => Number(row.uploadedCount) === 0);

  return {
    requestedCount: requestedRows.length,
    receivedCount: requestedRows.length - missingRows.length,
    missingCount: missingRows.length,
    missing: missingRows.slice(0, 5).map((row) => ({
      id: row.id,
      label: row.label,
      requirementLevel: row.requirementLevel
    }))
  };
}

async function toAssistantApplicationSummary({
  appContext,
  application
}: {
  appContext: AppContext;
  application: ApplicationBaseRow;
}): Promise<AssistantApplicationSummary> {
  const [publicSubmission, completionLink, continuationLinkLastOpenedAt] =
    await Promise.all([
      getPrimaryPublicSubmissionSafeState({
        appContext,
        applicationId: application.id
      }),
      getCompletionLinkSafeState({ appContext, applicationId: application.id }),
      getContinuationLastOpenedAt({ appContext, applicationId: application.id })
    ]);
  const lifecycleStage = getLifecycleStage({
    application,
    publicSubmission,
    completionLink,
    continuationLinkLastOpenedAt
  });
  const documents = await getDocumentSummary({
    appContext,
    applicationId: application.id,
    publicSubmissionId: publicSubmission?.id ?? null
  });
  const pricingState = getPricingState(application);
  const merchantPublicPricingVisibility =
    getAssistantMerchantPublicPricingVisibility({
      packageKey: application.packageKey,
      pricingState
    });
  const statusSince = toIso(
    getApplicationStatusDate({
      status: application.status,
      statusChangedAt: application.statusChangedAt,
      submittedAt: publicSubmission?.submittedAt,
      publicSubmissionCreatedAt: publicSubmission?.createdAt,
      createdAt: application.createdAt,
      updatedAt: application.updatedAt
    })
  );
  const submittedAt = toIso(publicSubmission?.submittedAt);
  const lastActivityAt = maxIso(
    application.updatedAt,
    publicSubmission?.updatedAt,
    publicSubmission?.submittedAt,
    completionLink?.lastOpenedAt,
    continuationLinkLastOpenedAt
  );
  const action = getSafeRouteLink({ kind: "application", id: application.id });
  const attentionReasons = getAttentionReasons({
    application,
    documents,
    lifecycleStage,
    pricingState
  });
  const responsibilityCapabilities =
    getApplicationResponsibilityCapabilities({
      actor: {
        userId: appContext.user.id,
        role: appContext.membership.role
      },
      application
    });

  return {
    id: application.id,
    displayName: getDisplayName(application),
    status: application.status,
    statusLabel: formatApplicationStatus(application.status),
    statusSince,
    lifecycleStage,
    packageKey: application.packageKey,
    packageLabel: getPackageLabel(application.packageKey),
    productType: application.productType,
    processorTarget: application.processorTarget,
    responsibility: {
      owner: {
        displayLabel: getSafePersonDisplayLabel(
          application.ownerUserName,
          application.ownerUserId ? "Owner assigned" : "Unassigned"
        ),
        isCurrentUser: application.ownerUserId === appContext.user.id
      },
      assignee: {
        displayLabel: getSafePersonDisplayLabel(
          application.assigneeUserName,
          application.assigneeUserId ? "Assignee assigned" : "Unassigned"
        ),
        isCurrentUser: application.assigneeUserId === appContext.user.id
      },
      waitingOn: getWaitingOnSummary(application.waitingOn),
      permissions: {
        ...responsibilityCapabilities,
        canEditOperationalDetails:
          responsibilityCapabilities.canUpdateWaitingOn
      }
    },
    operationalDetails: {
      processor: application.operationalProcessor,
      gateway: application.operationalGateway,
      hasMiddeskUrl: application.hasMiddeskUrl,
      hasHubspotUrl: application.hasHubspotUrl
    },
    createdAt: toIso(application.createdAt),
    updatedAt: toIso(application.updatedAt),
    lastActivityAt,
    submittedAt,
    requestedDocumentCount: documents.requestedCount,
    missingDocumentCount: documents.missingCount,
    pricingState,
    pricingMerchantPublicVisibilityState: merchantPublicPricingVisibility.state,
    attentionReasons,
    action,
    applicationStatus: {
      value: application.status,
      label: formatApplicationStatus(application.status),
      since: statusSince
    },
    documents,
    pricing: getPricingSummary({
      state: pricingState,
      merchantPublicVisibility: merchantPublicPricingVisibility
    })
  };
}

function normalizeSearchText(value: string | null | undefined) {
  return value?.trim().slice(0, 100) || null;
}

function toAssistantApplicationSearchResult(
  application: AssistantApplicationSummary
): AssistantApplicationSearchResult {
  const {
    applicationStatus: _applicationStatus,
    documents: _documents,
    operationalDetails: _operationalDetails,
    pricing: _pricing,
    ...searchResult
  } = application;
  void _applicationStatus;
  void _documents;
  void _operationalDetails;
  void _pricing;

  return searchResult;
}

function normalizeProcessorTargets(value: string[] | null | undefined) {
  return (value ?? [])
    .map((target) => target.trim().slice(0, 50))
    .filter(Boolean)
    .slice(0, 4);
}

function normalizeStatuses(value: ApplicationStatus[] | null | undefined) {
  return (value ?? []).filter(isApplicationStatus);
}

function normalizePackageKeys(value: RuntimePacketPackageKey[] | null | undefined) {
  return (value ?? []).filter(isRuntimePacketPackageKey);
}

function normalizeLifecycleStages(
  value: AssistantApplicationLifecycleStageCode[] | null | undefined
) {
  const allowed = new Set<string>(assistantApplicationLifecycleStageCodes);

  return (value ?? []).filter((stage) => allowed.has(stage));
}

export async function listAssistantApplications({
  appContext
}: {
  appContext: AppContext;
}) {
  const applications = await getVisibleApplicationBaseRows({ appContext });

  return Promise.all(
    applications.map((application) =>
      toAssistantApplicationSummary({ appContext, application })
    )
  );
}

export async function getAssistantApplicationSummary({
  appContext,
  applicationId
}: {
  appContext: AppContext;
  applicationId: string | null;
}) {
  if (!applicationId || !uuidPattern.test(applicationId)) {
    return null;
  }

  const applications = await getVisibleApplicationBaseRows({
    appContext,
    applicationId
  });
  const application = applications.find((row) => row.id === applicationId);

  if (!application) {
    return null;
  }

  return toAssistantApplicationSummary({ appContext, application });
}

export async function searchAssistantApplications({
  appContext,
  input
}: {
  appContext: AppContext;
  input: SearchAssistantApplicationsInput;
}) {
  const query = normalizeSearchText(input.query);
  const statuses = normalizeStatuses(input.statuses);
  const packageKeys = normalizePackageKeys(input.packageKeys);
  const processorTargets = normalizeProcessorTargets(input.processorTargets);
  const lifecycleStages = normalizeLifecycleStages(input.lifecycleStages);
  const createdOnOrAfter = parseStartDate(input.createdOnOrAfter);
  const updatedOnOrAfter = parseStartDate(input.updatedOnOrAfter);
  const submittedOnOrAfter = parseStartDate(input.submittedOnOrAfter);
  const limit = clampLimit(input.limit);
  const exactIdQuery = query?.match(uuidSearchPattern)?.[0] ?? null;
  const normalizedQuery = query?.toLowerCase() ?? null;
  const baseRows = await getVisibleApplicationBaseRows({ appContext });
  const prefilteredRows = baseRows.filter((application) => {
    if (exactIdQuery && application.id !== exactIdQuery) {
      return false;
    }

    if (statuses.length > 0 && !statuses.includes(application.status as ApplicationStatus)) {
      return false;
    }

    if (
      packageKeys.length > 0 &&
      !packageKeys.includes(application.packageKey as RuntimePacketPackageKey)
    ) {
      return false;
    }

    if (
      processorTargets.length > 0 &&
      (!application.processorTarget ||
        !processorTargets.includes(application.processorTarget))
    ) {
      return false;
    }

    if (!isOnOrAfter(application.createdAt, createdOnOrAfter)) {
      return false;
    }

    if (!isOnOrAfter(application.updatedAt, updatedOnOrAfter)) {
      return false;
    }

    return true;
  });
  const summaries = await Promise.all(
    prefilteredRows.map((application) =>
      toAssistantApplicationSummary({ appContext, application })
    )
  );
  const filtered = summaries
    .filter((application) => {
      if (normalizedQuery && !exactIdQuery) {
        return application.displayName.toLowerCase().includes(normalizedQuery);
      }

      return true;
    })
    .filter((application) =>
      lifecycleStages.length > 0
        ? lifecycleStages.includes(application.lifecycleStage.code)
        : true
    )
    .filter((application) =>
      input.needsAttention === true
        ? application.attentionReasons.length > 0
        : input.needsAttention === false
          ? application.attentionReasons.length === 0
          : true
    )
    .filter((application) =>
      isOnOrAfter(application.submittedAt, submittedOnOrAfter)
    )
    .sort(
      (a, b) =>
        getDateTime(b.lastActivityAt) - getDateTime(a.lastActivityAt) ||
        getDateTime(b.updatedAt) - getDateTime(a.updatedAt)
    );
  const results = filtered
    .slice(0, limit)
    .map(toAssistantApplicationSearchResult);

  return {
    totalMatched: filtered.length,
    returnedCount: results.length,
    limit,
    filtersApplied: {
      query,
      statuses,
      packageKeys,
      processorTargets,
      lifecycleStages,
      needsAttention: input.needsAttention ?? null,
      createdOnOrAfter: input.createdOnOrAfter ?? null,
      updatedOnOrAfter: input.updatedOnOrAfter ?? null,
      submittedOnOrAfter: input.submittedOnOrAfter ?? null
    },
    results
  };
}
