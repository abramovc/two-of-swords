import "server-only";

import { formatOperationalTimestamp } from "@/lib/datetime";
import { createElement } from "react";
import { and, desc, eq, or, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  applications,
  documentRequestRounds,
  individualPacketCompletionLinks,
  merchants,
  operationalEmailNotifications,
  publicSubmissionSessions,
  users
} from "@/db/schema";
import { getOperationalEmailConfig } from "@/lib/email/config";
import {
  buildOperationalEmailContent,
  normalizeSourceLabel,
  sendOperationalEmail,
  validateOperationalEmailViewModel,
  type OperationalEmailViewModel
} from "@/lib/email/operational";
import { PanelOperationalEmail } from "@/lib/email/templates/panel-operational-email";
import { renderOperationalEmailText } from "@/lib/email/templates/text";
import {
  OPERATIONAL_EMAIL_TIME_ZONE_LABEL
} from "@/lib/email/timezone";

const DOCUMENT_REQUEST_COMPLETED_NOTIFICATION_TYPE =
  "document_request_completed";

type SendDocumentRequestCompletedNotificationInput = {
  applicationId: string;
  documentRequestRoundId: string;
  organizationId: string;
};

export type SendDocumentRequestCompletedNotificationResult =
  | { status: "sent"; markerId: string; providerMessageId: string | null }
  | {
      status: "skipped";
      markerId?: string;
      reason:
        | "duplicate"
        | "invalid_input"
        | "invalid_view_model"
        | "missing_config"
        | "not_found"
        | "send_skipped";
    }
  | {
      status: "failed";
      markerId?: string;
      reason: "marker_unavailable" | "send_failed";
    };

function optionalText(value: string | null | undefined) {
  const normalized =
    typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";

  return normalized || null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function getRecordString(record: Record<string, unknown>, key: string) {
  const value = record[key];

  return typeof value === "string" ? optionalText(value) : null;
}

function getRecord(record: Record<string, unknown>, key: string) {
  const value = record[key];

  return isRecord(value) ? value : {};
}

function firstNonBlank(values: Array<string | null | undefined>) {
  return values.map(optionalText).find(Boolean) ?? null;
}

function buildMerchantName({
  draftData,
  merchantDisplayName,
  merchantDbaName,
  merchantLegalName,
  publicSubmissionAutosaveData,
  publicSubmissionEmail
}: {
  draftData: Record<string, unknown>;
  merchantDisplayName?: string | null;
  merchantDbaName: string | null;
  merchantLegalName: string | null;
  publicSubmissionAutosaveData: Record<string, unknown>;
  publicSubmissionEmail: string | null;
}) {
  const business = getRecord(draftData, "business");
  const publicBusiness = getRecord(publicSubmissionAutosaveData, "business");

  return firstNonBlank([
    merchantDisplayName,
    merchantDbaName,
    merchantLegalName,
    getRecordString(business, "dbaName"),
    getRecordString(business, "dba"),
    getRecordString(business, "businessName"),
    getRecordString(business, "legalName"),
    getRecordString(publicBusiness, "dbaName"),
    getRecordString(publicBusiness, "dba"),
    getRecordString(publicBusiness, "businessName"),
    getRecordString(publicBusiness, "legalName"),
    getRecordString(business, "email"),
    getRecordString(publicBusiness, "email"),
    publicSubmissionEmail
  ]);
}

function formatCompletedAt(value: Date) {
  if (Number.isNaN(value.getTime())) {
    return null;
  }

  return formatOperationalTimestamp(value, {
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    month: "short",
    year: "numeric"
  });
}

function getEmailAddressKey(value: string) {
  const trimmed = value.trim();
  const angleAddress = trimmed.match(/<([^>]+)>/);

  return (angleAddress?.[1] ?? trimmed).toLowerCase();
}

function getSafeCc({
  assigneeEmail,
  defaultTo
}: {
  assigneeEmail: string | null;
  defaultTo: string[];
}) {
  if (!assigneeEmail) {
    return undefined;
  }

  const assigneeKey = getEmailAddressKey(assigneeEmail);
  const defaultToKeys = new Set(defaultTo.map(getEmailAddressKey));

  return defaultToKeys.has(assigneeKey) ? undefined : assigneeEmail;
}

function logDocumentRequestCompletedNotificationSkipped({
  applicationId,
  documentRequestRoundId,
  reason
}: {
  applicationId: string;
  documentRequestRoundId: string;
  reason: string;
}) {
  console.warn("Document request completed operational email skipped", {
    applicationId,
    documentRequestRoundId,
    notificationType: DOCUMENT_REQUEST_COMPLETED_NOTIFICATION_TYPE,
    reason
  });
}

function logDocumentRequestCompletedNotificationFailed({
  applicationId,
  documentRequestRoundId,
  reason
}: {
  applicationId: string;
  documentRequestRoundId: string;
  reason: string;
}) {
  console.error("Document request completed operational email failed", {
    applicationId,
    documentRequestRoundId,
    notificationType: DOCUMENT_REQUEST_COMPLETED_NOTIFICATION_TYPE,
    reason
  });
}

async function claimNotificationMarker({
  applicationId,
  documentRequestRoundId,
  organizationId
}: {
  applicationId: string;
  documentRequestRoundId: string;
  organizationId: string;
}) {
  const now = new Date();
  const [marker] = await getDb()
    .insert(operationalEmailNotifications)
    .values({
      applicationId,
      createdAt: now,
      documentRequestRoundId,
      lastReason: null,
      notificationType: DOCUMENT_REQUEST_COMPLETED_NOTIFICATION_TYPE,
      organizationId,
      status: "pending",
      updatedAt: now
    })
    .onConflictDoNothing({
      target: [
        operationalEmailNotifications.documentRequestRoundId,
        operationalEmailNotifications.notificationType
      ],
      where: sql`${operationalEmailNotifications.notificationType} = ${DOCUMENT_REQUEST_COMPLETED_NOTIFICATION_TYPE}`
    })
    .returning({ id: operationalEmailNotifications.id });

  return marker ?? null;
}

async function updateNotificationMarker({
  markerId,
  providerMessageId,
  reason,
  status
}: {
  markerId: string;
  providerMessageId?: string | null;
  reason?: string | null;
  status: "failed" | "sent" | "skipped";
}) {
  const now = new Date();

  await getDb()
    .update(operationalEmailNotifications)
    .set({
      lastReason: reason ?? null,
      providerMessageId: providerMessageId ?? null,
      sentAt: status === "sent" ? now : null,
      status,
      updatedAt: now
    })
    .where(eq(operationalEmailNotifications.id, markerId));
}

async function getDocumentRequestCompletedViewModel({
  appBaseUrl,
  applicationId,
  documentRequestRoundId,
  organizationId
}: {
  appBaseUrl: string;
  applicationId: string;
  documentRequestRoundId: string;
  organizationId: string;
}) {
  const [notification] = await getDb()
    .select({
      applicationId: applications.id,
      assignedAgentEmail: users.email,
      assignedAgentName: users.name,
      draftData: applications.draftData,
      merchantDisplayName: merchants.displayName,
      merchantDbaName: merchants.dbaName,
      merchantLegalName: merchants.legalName,
      publicSubmissionAutosaveData: publicSubmissionSessions.autosaveData,
      publicSubmissionEmail: publicSubmissionSessions.email,
      roundSubmittedAt: documentRequestRounds.submittedAt,
      roundStatus: documentRequestRounds.status
    })
    .from(documentRequestRounds)
    .innerJoin(
      applications,
      and(
        eq(documentRequestRounds.applicationId, applications.id),
        eq(documentRequestRounds.organizationId, applications.organizationId)
      )
    )
    .leftJoin(merchants, eq(merchants.id, applications.merchantId))
    .leftJoin(
      publicSubmissionSessions,
      and(
        eq(publicSubmissionSessions.organizationId, applications.organizationId),
        or(
          eq(publicSubmissionSessions.convertedApplicationId, applications.id),
          sql<boolean>`exists (
            select 1
            from ${individualPacketCompletionLinks}
            where ${individualPacketCompletionLinks.id} = ${publicSubmissionSessions.individualPacketCompletionLinkId}
              and ${individualPacketCompletionLinks.applicationId} = ${applications.id}
              and ${individualPacketCompletionLinks.organizationId} = ${applications.organizationId}
          )`
        )
      )
    )
    .leftJoin(users, eq(users.id, applications.assigneeUserId))
    .where(
      and(
        eq(documentRequestRounds.id, documentRequestRoundId),
        eq(documentRequestRounds.organizationId, organizationId),
        eq(documentRequestRounds.applicationId, applicationId),
        eq(documentRequestRounds.status, "submitted")
      )
    )
    .orderBy(
      sql`case when ${publicSubmissionSessions.status} = 'submitted' then 0 else 1 end`,
      desc(publicSubmissionSessions.submittedAt),
      desc(publicSubmissionSessions.updatedAt)
    )
    .limit(1);

  if (!notification?.roundSubmittedAt) {
    return null;
  }

  const reviewUrl = new URL(`/documents/${applicationId}`, appBaseUrl).toString();
  const draftData = isRecord(notification.draftData)
    ? notification.draftData
    : {};
  const publicSubmissionAutosaveData = isRecord(
    notification.publicSubmissionAutosaveData
  )
    ? notification.publicSubmissionAutosaveData
    : {};

  return {
    assigneeEmail: optionalText(notification.assignedAgentEmail),
    viewModel: {
      applicationId: notification.applicationId,
      assigneeName:
        optionalText(notification.assignedAgentName) ?? "Unassigned",
      eventAt: formatCompletedAt(notification.roundSubmittedAt),
      merchantName: buildMerchantName({
        draftData,
        merchantDisplayName: notification.merchantDisplayName,
        merchantDbaName: notification.merchantDbaName,
        merchantLegalName: notification.merchantLegalName,
        publicSubmissionAutosaveData,
        publicSubmissionEmail: notification.publicSubmissionEmail
      }),
      packageLabel: null,
      reviewUrl,
      sourceLabel: normalizeSourceLabel("Document Request"),
      timeZoneLabel: OPERATIONAL_EMAIL_TIME_ZONE_LABEL,
      type: DOCUMENT_REQUEST_COMPLETED_NOTIFICATION_TYPE
    } satisfies OperationalEmailViewModel
  };
}

export async function sendDocumentRequestCompletedNotification({
  applicationId,
  documentRequestRoundId,
  organizationId
}: SendDocumentRequestCompletedNotificationInput): Promise<SendDocumentRequestCompletedNotificationResult> {
  const normalizedApplicationId = optionalText(applicationId);
  const normalizedDocumentRequestRoundId = optionalText(documentRequestRoundId);
  const normalizedOrganizationId = optionalText(organizationId);

  if (
    !normalizedApplicationId ||
    !normalizedDocumentRequestRoundId ||
    !normalizedOrganizationId
  ) {
    return { status: "skipped", reason: "invalid_input" };
  }

  let marker: { id: string } | null;

  try {
    marker = await claimNotificationMarker({
      applicationId: normalizedApplicationId,
      documentRequestRoundId: normalizedDocumentRequestRoundId,
      organizationId: normalizedOrganizationId
    });
  } catch {
    logDocumentRequestCompletedNotificationFailed({
      applicationId: normalizedApplicationId,
      documentRequestRoundId: normalizedDocumentRequestRoundId,
      reason: "marker_unavailable"
    });

    return { status: "failed", reason: "marker_unavailable" };
  }

  if (!marker) {
    return { status: "skipped", reason: "duplicate" };
  }

  try {
    const configResult = getOperationalEmailConfig();

    if (!configResult.ok) {
      await updateNotificationMarker({
        markerId: marker.id,
        reason: "missing_config",
        status: "skipped"
      }).catch(() => {
        logDocumentRequestCompletedNotificationFailed({
          applicationId: normalizedApplicationId,
          documentRequestRoundId: normalizedDocumentRequestRoundId,
          reason: "marker_update_failed"
        });
      });

      logDocumentRequestCompletedNotificationSkipped({
        applicationId: normalizedApplicationId,
        documentRequestRoundId: normalizedDocumentRequestRoundId,
        reason: "missing_config"
      });

      return {
        status: "skipped",
        markerId: marker.id,
        reason: "missing_config"
      };
    }

    const notificationData = await getDocumentRequestCompletedViewModel({
      appBaseUrl: configResult.config.appBaseUrl,
      applicationId: normalizedApplicationId,
      documentRequestRoundId: normalizedDocumentRequestRoundId,
      organizationId: normalizedOrganizationId
    });

    if (!notificationData) {
      await updateNotificationMarker({
        markerId: marker.id,
        reason: "not_found",
        status: "skipped"
      }).catch(() => {
        logDocumentRequestCompletedNotificationFailed({
          applicationId: normalizedApplicationId,
          documentRequestRoundId: normalizedDocumentRequestRoundId,
          reason: "marker_update_failed"
        });
      });

      logDocumentRequestCompletedNotificationSkipped({
        applicationId: normalizedApplicationId,
        documentRequestRoundId: normalizedDocumentRequestRoundId,
        reason: "not_found"
      });

      return { status: "skipped", markerId: marker.id, reason: "not_found" };
    }

    const validation = validateOperationalEmailViewModel(
      notificationData.viewModel
    );

    if (!validation.ok) {
      await updateNotificationMarker({
        markerId: marker.id,
        reason: "invalid_view_model",
        status: "skipped"
      }).catch(() => {
        logDocumentRequestCompletedNotificationFailed({
          applicationId: normalizedApplicationId,
          documentRequestRoundId: normalizedDocumentRequestRoundId,
          reason: "marker_update_failed"
        });
      });

      logDocumentRequestCompletedNotificationSkipped({
        applicationId: normalizedApplicationId,
        documentRequestRoundId: normalizedDocumentRequestRoundId,
        reason: "invalid_view_model"
      });

      return {
        status: "skipped",
        markerId: marker.id,
        reason: "invalid_view_model"
      };
    }

    const content = buildOperationalEmailContent(notificationData.viewModel);
    const sendResult = await sendOperationalEmail({
      cc: getSafeCc({
        assigneeEmail: notificationData.assigneeEmail,
        defaultTo: configResult.config.defaultTo
      }),
      metadata: { type: DOCUMENT_REQUEST_COMPLETED_NOTIFICATION_TYPE },
      react: createElement(PanelOperationalEmail, {
        logoUrl: configResult.config.logoUrl,
        viewModel: notificationData.viewModel
      }),
      subject: content.subject,
      text: renderOperationalEmailText(notificationData.viewModel),
      to: configResult.config.defaultTo
    });

    if (sendResult.status === "sent") {
      await updateNotificationMarker({
        markerId: marker.id,
        providerMessageId: sendResult.id,
        status: "sent"
      }).catch(() => {
        logDocumentRequestCompletedNotificationFailed({
          applicationId: normalizedApplicationId,
          documentRequestRoundId: normalizedDocumentRequestRoundId,
          reason: "marker_update_failed"
        });
      });

      return {
        status: "sent",
        markerId: marker.id,
        providerMessageId: sendResult.id
      };
    }

    const markerStatus = sendResult.status === "skipped" ? "skipped" : "failed";
    const reason = sendResult.reason;

    await updateNotificationMarker({
      markerId: marker.id,
      reason,
      status: markerStatus
    }).catch(() => {
      logDocumentRequestCompletedNotificationFailed({
        applicationId: normalizedApplicationId,
        documentRequestRoundId: normalizedDocumentRequestRoundId,
        reason: "marker_update_failed"
      });
    });

    if (sendResult.status === "skipped") {
      return { status: "skipped", markerId: marker.id, reason: "send_skipped" };
    }

    return { status: "failed", markerId: marker.id, reason: "send_failed" };
  } catch {
    await updateNotificationMarker({
      markerId: marker.id,
      reason: "send_failed",
      status: "failed"
    }).catch(() => {
      logDocumentRequestCompletedNotificationFailed({
        applicationId: normalizedApplicationId,
        documentRequestRoundId: normalizedDocumentRequestRoundId,
        reason: "marker_update_failed"
      });
    });

    logDocumentRequestCompletedNotificationFailed({
      applicationId: normalizedApplicationId,
      documentRequestRoundId: normalizedDocumentRequestRoundId,
      reason: "send_failed"
    });

    return { status: "failed", markerId: marker.id, reason: "send_failed" };
  }
}
