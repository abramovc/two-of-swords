import type { IndividualPacketSetupSnapshot } from "@/db/schema";
import { isApplicationDetailFullStandard } from "@/modules/online-forms/full-standard-public-application-eligibility";

export { isApplicationDetailFullStandard } from "@/modules/online-forms/full-standard-public-application-eligibility";

export function isApplicationDetailFullStandardSignedReviewHandoff({
  sourceType,
  setupSnapshot,
  signatureRequired,
  sessionStatus,
  applicationStatus,
}: {
  sourceType: string | null | undefined;
  setupSnapshot: IndividualPacketSetupSnapshot | null | undefined;
  signatureRequired: boolean | null | undefined;
  sessionStatus: string | null | undefined;
  applicationStatus: string | null | undefined;
}) {
  return (
    isApplicationDetailFullStandard({ sourceType, setupSnapshot }) &&
    signatureRequired === true &&
    sessionStatus === "in_progress" &&
    applicationStatus === "in_progress"
  );
}

export function resolvePublicPacketCompletionSession<
  TCurrentSession extends { status: string },
  TSubmittedSession extends { status: string },
>({
  sourceType,
  setupSnapshot,
  currentSession,
  submittedSession,
}: {
  sourceType: string | null | undefined;
  setupSnapshot: IndividualPacketSetupSnapshot | null | undefined;
  currentSession: TCurrentSession | null;
  submittedSession: TSubmittedSession | null;
}):
  | {
      unavailable: true;
      effectiveSession: null;
    }
  | {
      unavailable: false;
      effectiveSession: TCurrentSession | TSubmittedSession | null;
    } {
  const isApplicationDetail = isApplicationDetailFullStandard({
    sourceType,
    setupSnapshot,
  });
  const signatureRequired = setupSnapshot?.signatureRequired;

  if (
    isApplicationDetail &&
    (typeof signatureRequired !== "boolean" ||
      (signatureRequired &&
        (currentSession?.status === "submitted" || submittedSession !== null)))
  ) {
    return { unavailable: true, effectiveSession: null };
  }

  return {
    unavailable: false,
    effectiveSession: submittedSession ?? currentSession,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getStringValue(value: Record<string, unknown>, key: string) {
  const candidate = value[key];

  return typeof candidate === "string" ? candidate.trim() : "";
}

export function getFullStandardSubmittedByName({
  autosaveData,
  firstName,
  lastName,
}: {
  autosaveData: unknown;
  firstName: string | null;
  lastName: string | null;
}) {
  const owners = isRecord(autosaveData) ? autosaveData.owners : null;
  const owner =
    Array.isArray(owners) && isRecord(owners[0]) ? owners[0] : {};
  const ownerName = [
    getStringValue(owner, "firstName"),
    getStringValue(owner, "lastName"),
  ]
    .filter(Boolean)
    .join(" ");
  const sessionName = [firstName?.trim(), lastName?.trim()]
    .filter(Boolean)
    .join(" ");

  return ownerName || getStringValue(owner, "fullName") || sessionName || "On file";
}
