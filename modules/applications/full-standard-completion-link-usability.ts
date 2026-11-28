import type { IndividualPacketSetupSnapshot } from "@/db/schema";

export const PACKET_COMPLETION_PUBLIC_PATH_SQL_PATTERN =
  "^/forms/packet/[^/[:space:]]+$";

const packetCompletionPublicPathPattern = /^\/forms\/packet\/[^/\s]+$/;

export type PersistedCompletionLinkForUsability = {
  status: string;
  revokedAt: Date | null;
  tokenExpiresAt: Date | null;
  publicPath: string | null;
  setupSnapshot: IndividualPacketSetupSnapshot;
};

export type ApplicationDetailCompletionLinkState =
  | "none"
  | "usable"
  | "unusable"
  | "legacy"
  | "other";

export function getFullStandardWorkspaceLifecycleLabel({
  completionLinkState,
  setupComplete,
  hasCopyableLink,
  hasOpenedLink,
}: {
  completionLinkState: ApplicationDetailCompletionLinkState;
  setupComplete: boolean;
  hasCopyableLink: boolean;
  hasOpenedLink: boolean;
}) {
  if (completionLinkState === "unusable") {
    return "Draft";
  }

  if (hasOpenedLink) {
    return "Opened";
  }

  if (hasCopyableLink) {
    return "Link available";
  }

  return setupComplete && completionLinkState === "none" ? "Ready" : "Draft";
}

export function hasValidPacketCompletionPublicPath(
  publicPath: string | null | undefined,
) {
  return typeof publicPath === "string" && packetCompletionPublicPathPattern.test(publicPath);
}

export function isUsableCompletionLink(
  link: Pick<
    PersistedCompletionLinkForUsability,
    "status" | "revokedAt" | "tokenExpiresAt" | "publicPath"
  >,
  now = new Date(),
) {
  return (
    link.status === "active" &&
    link.revokedAt === null &&
    (link.tokenExpiresAt === null || link.tokenExpiresAt > now) &&
    hasValidPacketCompletionPublicPath(link.publicPath)
  );
}

export function getApplicationDetailCompletionLinkState(
  link: PersistedCompletionLinkForUsability | null | undefined,
  now = new Date(),
): ApplicationDetailCompletionLinkState {
  if (!link) {
    return "none";
  }

  const createdFrom = link.setupSnapshot.sourceMetadata?.createdFrom;

  if (link.setupSnapshot.fiservApplicationFieldContractVersion !== 3) return "legacy";

  if (
    createdFrom === "applications_detail" ||
    link.setupSnapshot.applicationAccessContractVersion === 1
  ) {
    return isUsableCompletionLink(link, now) ? "usable" : "unusable";
  }

  if (createdFrom === "applications_new") {
    return "legacy";
  }

  return "other";
}
