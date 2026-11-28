import { isOpportunityUuid } from "./intake";

export const OPPORTUNITY_STATUSES = ["New", "Researching", "Follow-up", "Application created", "Closed"] as const;
export const CLOSURE_REASONS = ["Low quality", "Likely fraud", "Not a fit", "Duplicate", "Other"] as const;
export const WAITING_CHOICES = ["Two of Swords", "Merchant", "None"] as const;
export const WAITING_VALUES = ["Two of Swords", "Merchant", "Application", "None"] as const;
export type OpportunityStatus = typeof OPPORTUNITY_STATUSES[number];
export type ClosureReason = typeof CLOSURE_REASONS[number];
export type WaitingOnParty = typeof WAITING_VALUES[number];
export const STATUS_VALUE = { New: "new", Researching: "researching", "Follow-up": "follow_up", "Application created": "application_created", Closed: "closed" } as const;
export const WAITING_VALUE = { "Two of Swords": "payline", Merchant: "merchant", None: "none", Application: "application" } as const;
export type OperationalChange =
  | { kind: "status"; status: Exclude<OpportunityStatus, "Application created">; reason?: ClosureReason }
  | { kind: "waiting"; waiting: typeof WAITING_CHOICES[number] }
  | { kind: "owner" | "assignee"; userId: string | null }
  | { kind: "archive" };
export type OperationalRequest = { expectedRevision: number; change: OperationalChange };
export type OperationalResult = { ok: true; changed: boolean } | { ok: false; error: "invalid" | "conflict_or_denied" | "unconfirmed"; message: string };

export function parseOperationalRequest(input: unknown): OperationalRequest {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid operation");
  const { expectedRevision, change } = input as OperationalRequest;
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || !change || typeof change !== "object") throw new Error("Invalid operation");
  switch (change.kind) {
    case "status":
      if (!["New", "Researching", "Follow-up", "Closed"].includes(change.status)) throw new Error("Invalid status");
      if (change.status === "Closed" && !CLOSURE_REASONS.includes(change.reason!)) throw new Error("Choose a closure reason");
      return { expectedRevision, change: { kind: "status", status: change.status, ...(change.status === "Closed" ? { reason: change.reason } : {}) } };
    case "waiting":
      if (!WAITING_CHOICES.includes(change.waiting)) throw new Error("Invalid Waiting On");
      return { expectedRevision, change: { kind: "waiting", waiting: change.waiting } };
    case "owner": case "assignee":
      if (change.userId !== null && !isOpportunityUuid(change.userId)) throw new Error("Invalid member");
      return { expectedRevision, change: { kind: change.kind, userId: change.userId } };
    case "archive": return { expectedRevision, change: { kind: "archive" } };
    default: throw new Error("Invalid operation");
  }
}

export function operationalCapabilities(role: "admin" | "standard", userId: string, row: { ownerUserId: string | null; assigneeUserId: string | null; status: string }) {
  const related = role === "admin" || row.ownerUserId === userId || row.assigneeUserId === userId;
  return {
    assign: role === "admin", archive: role === "admin",
    status: related && ["new", "researching", "follow_up", "closed"].includes(row.status),
    waiting: related && ["new", "researching", "follow_up"].includes(row.status)
  };
}
