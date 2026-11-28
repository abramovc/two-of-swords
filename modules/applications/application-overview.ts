import type { ApplicationDetailWorkspaceData } from "@/app/dashboard/applications/[id]/application-detail-workspace";
import { formatCompactOperationalTimestamp } from "@/lib/datetime";

/** Recorded transitions only. An ordinary update never supplies a "Since" date. */
export function getOverviewStandingTimestamps(application: {
  statusChangedAt: unknown;
  updatedAt: unknown;
  responsibilityHistory: readonly { responsibilityType: string; occurredAt: Date | string | null }[];
}) {
  const waitingChanges = application.responsibilityHistory.filter(
    (item) => item.responsibilityType === "waiting_on",
  );
  // With an undated transition, we cannot establish which event is latest.
  const waitingChange = waitingChanges.every(
    (item) => formatCompactOperationalTimestamp(item.occurredAt) !== null,
  ) ? waitingChanges.sort(
    (a, b) => new Date(b.occurredAt!).getTime() - new Date(a.occurredAt!).getTime(),
  )[0] : undefined;
  return {
    statusSinceLabel: formatCompactOperationalTimestamp(application.statusChangedAt),
    waitingSinceLabel: formatCompactOperationalTimestamp(waitingChange?.occurredAt),
    lastActivityLabel: formatCompactOperationalTimestamp(application.updatedAt) ?? "Not available",
  };
}

export type OverviewSignatureState =
  | "unspecified"
  | "none"
  | "added"
  | "awaiting"
  | "finalizing"
  | "failed"
  | "available";
export type ApplicationOverviewData = {
  signatureState: OverviewSignatureState;
  signedAtLabel: string | null;
  statusSinceLabel: string | null;
  waitingSinceLabel: string | null;
  lastActivityLabel: string;
  canArchive: boolean;
  activity: {
    id: string;
    label: string;
    actor: string;
    occurredAt: string;
    timeLabel: string;
    body?: string;
    origin?: string;
    opportunityHref?: string;
  }[];
};

/** Accepted execution always wins, including the interval before an artifact row exists. */
export function getOverviewSignatureState({
  signatureRequired,
  accepted,
  awaiting,
  artifacts,
}: {
  signatureRequired: boolean | null;
  accepted: boolean;
  awaiting: boolean;
  artifacts: ApplicationDetailWorkspaceData["fiservFinalArtifacts"];
}): OverviewSignatureState {
  if (accepted) {
    if (
      artifacts?.state === "finalized" &&
      !artifacts.isSyntheticFixture &&
      artifacts.signedPdfDownloadUrl &&
      artifacts.certificateDownloadUrl
    )
      return "available";
    if (artifacts?.state === "failed" && !artifacts.isSyntheticFixture)
      return "failed";
    return "finalizing";
  }
  if (signatureRequired === null) return "unspecified";
  if (!signatureRequired) return "none";
  return awaiting ? "awaiting" : "added";
}

/** File identity, not requirement count: supporting uploads also remain visible. */
export function getOverviewReceivedFiles(
  application: Pick<
    ApplicationDetailWorkspaceData,
    "documents" | "supportingDocuments"
  >,
) {
  return [
    ...new Map(
      [...application.documents, ...application.supportingDocuments].flatMap(
        (document) => document.files.map((file) => [file.id, file] as const),
      ),
    ).values(),
  ];
}
