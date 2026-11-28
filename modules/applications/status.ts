export const APPLICATION_STATUS_VALUES = [
  "draft",
  "in_progress",
  "submitted",
  "in_review",
  "needs_information",
  "pending",
  "approved",
  "declined",
  "boarded",
  "live",
  "dormant",
  "closed"
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUS_VALUES)[number];

export type ApplicationStatusTone =
  | "neutral"
  | "blue"
  | "green"
  | "amber"
  | "teal"
  | "red";

export const APPLICATION_STATUS_OPTIONS: {
  value: ApplicationStatus;
  label: string;
  tone: ApplicationStatusTone;
}[] = [
  { value: "draft", label: "Draft", tone: "neutral" },
  { value: "in_progress", label: "In progress", tone: "blue" },
  { value: "submitted", label: "Submitted", tone: "teal" },
  { value: "in_review", label: "In review", tone: "amber" },
  { value: "needs_information", label: "Needs information", tone: "red" },
  { value: "pending", label: "Pending", tone: "amber" },
  { value: "approved", label: "Approved", tone: "green" },
  { value: "declined", label: "Declined", tone: "red" },
  { value: "boarded", label: "Boarded", tone: "teal" },
  { value: "live", label: "Live", tone: "green" },
  { value: "dormant", label: "Dormant", tone: "neutral" },
  { value: "closed", label: "Closed", tone: "neutral" }
];

export const APPLICATION_STATUS_LABELS = Object.fromEntries(
  APPLICATION_STATUS_OPTIONS.map((option) => [option.value, option.label])
) as Record<ApplicationStatus, string>;

export const APPLICATION_STATUS_TONES = Object.fromEntries(
  APPLICATION_STATUS_OPTIONS.map((option) => [option.value, option.tone])
) as Record<ApplicationStatus, ApplicationStatusTone>;

const APPLICATION_STATUS_SET = new Set<string>(APPLICATION_STATUS_VALUES);

export function isApplicationStatus(value: string): value is ApplicationStatus {
  return APPLICATION_STATUS_SET.has(value);
}

export function formatApplicationStatus(status: string) {
  return isApplicationStatus(status)
    ? APPLICATION_STATUS_LABELS[status]
    : status.replace(/[_-]+/g, " ");
}

export function getApplicationStatusTone(status: string): ApplicationStatusTone {
  return isApplicationStatus(status) ? APPLICATION_STATUS_TONES[status] : "neutral";
}

export function getApplicationStatusDate({
  status,
  statusChangedAt,
  submittedAt,
  publicSubmissionCreatedAt,
  createdAt,
  updatedAt
}: {
  status: string;
  statusChangedAt?: Date | string | null;
  submittedAt?: Date | string | null;
  publicSubmissionCreatedAt?: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}) {
  if (statusChangedAt) {
    return statusChangedAt;
  }

  if (status === "submitted" && submittedAt) {
    return submittedAt;
  }

  if (status === "in_progress") {
    return publicSubmissionCreatedAt ?? createdAt;
  }

  if (status === "draft") {
    return createdAt;
  }

  return updatedAt ?? createdAt;
}
