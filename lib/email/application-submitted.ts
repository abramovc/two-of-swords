import "server-only";
import { getApplicationSubmissionOccurrence } from "@/modules/applications/submission-occurrence";

import { formatOperationalTimestamp } from "@/lib/datetime";
import { createElement } from "react";
import { and, desc, eq, or, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  applicationPacketSetups,
  applications,
  individualPacketCompletionLinks,
  merchants,
  operationalEmailNotifications,
  publicSubmissionSessions,
  users
} from "@/db/schema";
import { getOperationalEmailConfig } from "@/lib/email/config";
import {
  buildOperationalEmailContent,
  normalizePackageLabel,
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
import { getRuntimePackageDisplayName } from "@/modules/package-policy";

const APPLICATION_SUBMITTED_NOTIFICATION_TYPE = "application_submitted";

type ApplicationSubmittedNotificationSource = "public_submit" | "manual_status";

type SendApplicationSubmittedNotificationInput = {
  applicationId: string;
  organizationId: string;
  submittedAt: Date;
  source: ApplicationSubmittedNotificationSource;
};

export type SendApplicationSubmittedNotificationResult =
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
        | "not_accepted"
        | "send_skipped";
    }
  | { status: "failed"; markerId?: string; reason: "marker_unavailable" | "send_failed" };

function optionalText(value: string | null | undefined) {
  const normalized = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";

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
  merchantLegalName
}: {
  draftData: Record<string, unknown>;
  merchantDisplayName?: string | null;
  merchantDbaName: string | null;
  merchantLegalName: string | null;
}) {
  const business = getRecord(draftData, "business");

  return firstNonBlank([
    merchantDisplayName,
    merchantDbaName,
    merchantLegalName,
    getRecordString(business, "dbaName"),
    getRecordString(business, "dba"),
    getRecordString(business, "businessName"),
    getRecordString(business, "legalName")
  ]);
}

function normalizePacketPackage(value: string | null) {
  if (!value) {
    return null;
  }

  return normalizePackageLabel(getRuntimePackageDisplayName(value, value));
}

function getSourceLabel(sourceType: string | null | undefined) {
  if (sourceType === "individual_packet") {
    return normalizeSourceLabel("Individual Packet");
  }

  if (sourceType === "evergreen_online_form") {
    return normalizeSourceLabel("Online Form");
  }

  return null;
}

function formatSubmittedAt(value: Date) {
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

function logApplicationSubmittedNotificationSkipped({
  applicationId,
  reason,
  source
}: {
  applicationId: string;
  reason: string;
  source: ApplicationSubmittedNotificationSource;
}) {
  console.warn("Application submitted operational email skipped", {
    applicationId,
    notificationType: APPLICATION_SUBMITTED_NOTIFICATION_TYPE,
    reason,
    source
  });
}

function logApplicationSubmittedNotificationFailed({
  applicationId,
  reason,
  source
}: {
  applicationId: string;
  reason: string;
  source: ApplicationSubmittedNotificationSource;
}) {
  console.error("Application submitted operational email failed", {
    applicationId,
    notificationType: APPLICATION_SUBMITTED_NOTIFICATION_TYPE,
    reason,
    source
  });
}

async function claimNotificationMarker({
  applicationId,
  organizationId
}: {
  applicationId: string;
  organizationId: string;
}) {
  const now = new Date();
  const db = getDb();

  const [marker] = await db
    .insert(operationalEmailNotifications)
    .values({
      applicationId,
      createdAt: now,
      lastReason: null,
      notificationType: APPLICATION_SUBMITTED_NOTIFICATION_TYPE,
      organizationId,
      status: "pending",
      updatedAt: now
    })
    .onConflictDoNothing({
      target: [
        operationalEmailNotifications.applicationId,
        operationalEmailNotifications.notificationType
      ],
      where: sql`${operationalEmailNotifications.notificationType} = ${APPLICATION_SUBMITTED_NOTIFICATION_TYPE}`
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

async function getApplicationSubmittedViewModel({
  applicationId,
  appBaseUrl,
  organizationId,
  submittedAt,
  canonical = false,
}: {
  applicationId: string;
  appBaseUrl: string;
  organizationId: string;
  submittedAt: Date;
  canonical?: boolean;
}) {
  const db = getDb();
  const [application] = await db
    .select({
      assignedAgentEmail: users.email,
      assignedAgentName: users.name,
      draftData: applications.draftData,
      id: applications.id,
      merchantDisplayName: merchants.displayName,
      merchantDbaName: merchants.dbaName,
      merchantLegalName: merchants.legalName,
      organizationId: applications.organizationId,
      packetPackage: applicationPacketSetups.packetPackage
    })
    .from(applications)
    .leftJoin(merchants, eq(merchants.id, applications.merchantId))
    .leftJoin(
      applicationPacketSetups,
      and(
        eq(applicationPacketSetups.applicationId, applications.id),
        eq(applicationPacketSetups.organizationId, applications.organizationId)
      )
    )
    .leftJoin(users, eq(users.id, applications.assigneeUserId))
    .where(
      and(
        eq(applications.id, applicationId),
        eq(applications.organizationId, organizationId)
      )
    );

  if (!application) {
    return null;
  }

  const [submissionSource] = canonical ? [] : await db
    .select({
      sourceType: publicSubmissionSessions.sourceType
    })
    .from(publicSubmissionSessions)
    .leftJoin(
      individualPacketCompletionLinks,
      eq(
        individualPacketCompletionLinks.id,
        publicSubmissionSessions.individualPacketCompletionLinkId
      )
    )
    .where(
      and(
        eq(publicSubmissionSessions.organizationId, application.organizationId),
        or(
          eq(publicSubmissionSessions.convertedApplicationId, applicationId),
          eq(individualPacketCompletionLinks.applicationId, applicationId)
        )
      )
    )
    .orderBy(
      sql`case when ${publicSubmissionSessions.status} = 'submitted' then 0 else 1 end`,
      desc(publicSubmissionSessions.submittedAt),
      desc(publicSubmissionSessions.updatedAt)
    )
    .limit(1);

  const reviewUrl = new URL(`/applications/${applicationId}`, appBaseUrl).toString();
  const eventAt = formatSubmittedAt(submittedAt);
  const draftData = isRecord(application.draftData) ? application.draftData : {};

  return {
    assigneeEmail: optionalText(application.assignedAgentEmail),
    viewModel: {
      applicationId,
      assigneeName: optionalText(application.assignedAgentName) ?? "Unassigned",
      eventAt,
      merchantName: buildMerchantName({
        draftData,
        merchantDisplayName: application.merchantDisplayName,
        merchantDbaName: application.merchantDbaName,
        merchantLegalName: application.merchantLegalName
      }),
      packageLabel: normalizePacketPackage(application.packetPackage),
      reviewUrl,
      sourceLabel: canonical
        ? normalizeSourceLabel(getRecord(draftData, "applicationEntry").kind === "online_form" ? "Online Form" : "Individual Packet")
        : getSourceLabel(submissionSource?.sourceType),
      timeZoneLabel: OPERATIONAL_EMAIL_TIME_ZONE_LABEL,
      type: APPLICATION_SUBMITTED_NOTIFICATION_TYPE
    } satisfies OperationalEmailViewModel
  };
}

export async function sendApplicationSubmittedNotification({
  applicationId,
  organizationId,
  source,
  submittedAt
}: SendApplicationSubmittedNotificationInput): Promise<SendApplicationSubmittedNotificationResult> {
  const normalizedApplicationId = optionalText(applicationId);
  const normalizedOrganizationId = optionalText(organizationId);

  if (!normalizedApplicationId || !normalizedOrganizationId) {
    return { status: "skipped", reason: "invalid_input" };
  }

  let marker: { id: string } | null;
  let canonical = false;

  try {
    const [authority] = await getDb().select({
      draftData: applications.draftData,
      packetPackage: applicationPacketSetups.packetPackage,
      signatureRequired: applicationPacketSetups.signatureRequired,
      sessionId: publicSubmissionSessions.id,
      convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
      submittedAt: publicSubmissionSessions.submittedAt,
    }).from(applications).leftJoin(applicationPacketSetups, and(
      eq(applicationPacketSetups.applicationId, applications.id),
      eq(applicationPacketSetups.organizationId, applications.organizationId)))
      .leftJoin(publicSubmissionSessions, and(
        eq(publicSubmissionSessions.convertedApplicationId, applications.id),
        eq(publicSubmissionSessions.organizationId, applications.organizationId)))
      .where(and(eq(applications.id, normalizedApplicationId), eq(applications.organizationId, normalizedOrganizationId)));
    canonical = authority?.draftData.fiservApplicationFieldContractVersion === 3 &&
      authority.packetPackage === "fiserv";
    if (canonical) {
      const occurrence = authority?.sessionId ? getApplicationSubmissionOccurrence(normalizedApplicationId, {
        id: authority.sessionId, convertedApplicationId: authority.convertedApplicationId, submittedAt: authority.submittedAt,
      }) : null;
      // An operational label cannot consume the merchant-submission marker.
      if (!occurrence) return { status: "skipped", reason: "not_accepted" };
      submittedAt = occurrence.submittedAt;
    }
    marker = await claimNotificationMarker({
      applicationId: normalizedApplicationId,
      organizationId: normalizedOrganizationId
    });
  } catch {
    logApplicationSubmittedNotificationFailed({
      applicationId: normalizedApplicationId,
      reason: "marker_unavailable",
      source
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
        logApplicationSubmittedNotificationFailed({
          applicationId: normalizedApplicationId,
          reason: "marker_update_failed",
          source
        });
      });

      logApplicationSubmittedNotificationSkipped({
        applicationId: normalizedApplicationId,
        reason: "missing_config",
        source
      });

      return { status: "skipped", markerId: marker.id, reason: "missing_config" };
    }

    const notificationData = await getApplicationSubmittedViewModel({
      appBaseUrl: configResult.config.appBaseUrl,
      applicationId: normalizedApplicationId,
      organizationId: normalizedOrganizationId,
      submittedAt,
      canonical,
    });

    if (!notificationData) {
      await updateNotificationMarker({
        markerId: marker.id,
        reason: "not_found",
        status: "skipped"
      }).catch(() => {
        logApplicationSubmittedNotificationFailed({
          applicationId: normalizedApplicationId,
          reason: "marker_update_failed",
          source
        });
      });

      logApplicationSubmittedNotificationSkipped({
        applicationId: normalizedApplicationId,
        reason: "not_found",
        source
      });

      return { status: "skipped", markerId: marker.id, reason: "not_found" };
    }

    const validation = validateOperationalEmailViewModel(notificationData.viewModel);

    if (!validation.ok) {
      await updateNotificationMarker({
        markerId: marker.id,
        reason: "invalid_view_model",
        status: "skipped"
      }).catch(() => {
        logApplicationSubmittedNotificationFailed({
          applicationId: normalizedApplicationId,
          reason: "marker_update_failed",
          source
        });
      });

      logApplicationSubmittedNotificationSkipped({
        applicationId: normalizedApplicationId,
        reason: "invalid_view_model",
        source
      });

      return { status: "skipped", markerId: marker.id, reason: "invalid_view_model" };
    }

    const content = buildOperationalEmailContent(notificationData.viewModel);
    const sendResult = await sendOperationalEmail({
      cc: getSafeCc({
        assigneeEmail: notificationData.assigneeEmail,
        defaultTo: configResult.config.defaultTo
      }),
      metadata: { type: APPLICATION_SUBMITTED_NOTIFICATION_TYPE },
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
        logApplicationSubmittedNotificationFailed({
          applicationId: normalizedApplicationId,
          reason: "marker_update_failed",
          source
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
      logApplicationSubmittedNotificationFailed({
        applicationId: normalizedApplicationId,
        reason: "marker_update_failed",
        source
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
      logApplicationSubmittedNotificationFailed({
        applicationId: normalizedApplicationId,
        reason: "marker_update_failed",
        source
      });
    });

    logApplicationSubmittedNotificationFailed({
      applicationId: normalizedApplicationId,
      reason: "send_failed",
      source
    });

    return { status: "failed", markerId: marker.id, reason: "send_failed" };
  }
}
