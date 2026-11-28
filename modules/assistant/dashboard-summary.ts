import "server-only";

import type { AppContext } from "@/lib/visibility";
import {
  listAssistantApplications,
  type AssistantApplicationSummary
} from "@/modules/assistant/application-read-model";
import { getSafeRouteLink } from "@/modules/assistant/route-links";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function getDateTime(value: Date | string | null | undefined) {
  if (!value) {
    return 0;
  }

  return new Date(value).getTime();
}

function isWithinRollingWindow(value: Date | string | null | undefined, now: Date) {
  return getDateTime(value) >= now.getTime() - THIRTY_DAYS_MS;
}

function getAttentionApplicationAction({
  application,
  reason
}: {
  application: AssistantApplicationSummary;
  reason: string;
}) {
  if (!application.action) {
    return null;
  }

  return {
    ...application.action,
    title: application.displayName,
    meta: [application.statusLabel, application.packageLabel, reason]
      .filter(Boolean)
      .join(" · ")
  };
}

export async function getDashboardSummary({
  appContext,
  limit = 5
}: {
  appContext: AppContext;
  limit?: number;
}) {
  const now = new Date();
  const applications = await listAssistantApplications({ appContext });
  const created = applications.filter((application) =>
    isWithinRollingWindow(application.createdAt, now)
  );
  const submitted = applications.filter(
    (application) =>
      application.status === "submitted" &&
      isWithinRollingWindow(application.statusSince, now)
  );
  const approved = applications.filter(
    (application) =>
      application.status === "approved" &&
      isWithinRollingWindow(application.statusSince, now)
  );
  const inProgress = applications.filter(
    (application) => application.status === "in_progress"
  );
  const attention = applications
    .filter((application) => application.attentionReasons.length > 0)
    .sort((a, b) => getDateTime(b.lastActivityAt) - getDateTime(a.lastActivityAt));

  return {
    counts: {
      totalApplications: applications.length,
      createdRolling30Days: created.length,
      submittedRolling30Days: submitted.length,
      approvedRolling30Days: approved.length,
      inProgress: inProgress.length,
      needingAttention: attention.length
    },
    attentionRows: attention.slice(0, Math.max(1, Math.min(limit, 8))).map((application) => {
      const reason =
        application.attentionReasons[0] ?? "Application may need review.";

      return {
        id: application.id,
        displayName: application.displayName,
        status: application.status,
        statusLabel: application.statusLabel,
        packageLabel: application.packageLabel,
        missingDocumentCount: application.missingDocumentCount,
        reason,
        action: getAttentionApplicationAction({ application, reason })
      };
    }),
    action: getSafeRouteLink({ kind: "applications" })
  };
}

export async function getRecentApplicationsNeedingAttention({
  appContext,
  limit = 5
}: {
  appContext: AppContext;
  limit?: number;
}) {
  const summary = await getDashboardSummary({ appContext, limit });

  return {
    applications: summary.attentionRows,
    action: summary.action
  };
}
