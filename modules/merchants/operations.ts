export const MERCHANT_STATUS_LABELS = {
  boarding: "Boarding",
  live: "Live",
  canceled: "Canceled",
  closed: "Closed",
} as const;
export type MerchantStatus = keyof typeof MERCHANT_STATUS_LABELS;
export const MERCHANT_REASONS = {
  canceled: ["Pricing", "Support", "Solutions", "Not boarded", "Other"],
  closed: [
    "Likely fraud",
    "Chargebacks",
    "Compliance / risk",
    "Processor decision",
    "Other",
  ],
} as const;
export type MerchantOperationalField =
  | "status"
  | "waitingOn"
  | "assigneeUserId"
  | "ownerUserId"
  | "mid";
export type MerchantOperationInput = {
  merchantId: string;
  field: MerchantOperationalField;
  value: string | null;
  reason?: string | null;
  expectedRevision: number;
  requestId?: string;
  accountId?: string;
  expectedAccountVersion?: number;
};
export type MerchantOperations = {
  recordOrigin?: "legacy" | "minimal";
  waitingKnown?: boolean;
  accountAuthorityVersion?: number;
  legacyAccountId?: string | null;
  legacyAccountVersion?: number | null;
  status: MerchantStatus | null;
  statusReason: string | null;
  waitingOn: string | null;
  ownerUserId: string | null;
  assigneeUserId: string | null;
  assigneeName: string;
  mid: string | null;
  revision: number;
  canEdit: boolean;
  canAssign: boolean;
  statusSince: Date | null;
  waitingSince: Date | null;
  assigneeSince: Date | null;
};
export type MerchantPersonOption = { userId: string; name: string };
export type MerchantOperationResult =
  | { ok: true; changed: boolean }
  | { ok: false; error: "invalid" | "denied" | "conflict" | "unconfirmed" };
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function validMerchantOperation(input: MerchantOperationInput): boolean {
  if (
    !input ||
    !uuid.test(input.merchantId) ||
    !Number.isSafeInteger(input.expectedRevision) ||
    input.expectedRevision < 0
  )
    return false;
  if (input.field !== "status" && input.reason != null) return false;
  switch (input.field) {
    case "status": {
      if (!input.value || !Object.hasOwn(MERCHANT_STATUS_LABELS, input.value))
        return false;
      const reasons = MERCHANT_REASONS[
        input.value as keyof typeof MERCHANT_REASONS
      ] as readonly string[] | undefined;
      return reasons
        ? typeof input.reason === "string" && reasons.includes(input.reason)
        : input.reason == null;
    }
    case "waitingOn":
      return (
        input.value === null ||
        input.value === "payline" ||
        input.value === "merchant"
      );
    case "ownerUserId":
      return typeof input.value === "string" && uuid.test(input.value);
    case "assigneeUserId":
      return (
        input.value === null ||
        (typeof input.value === "string" && uuid.test(input.value))
      );
    case "mid":
      return (
        input.value === null ||
        (typeof input.value === "string" && /^[0-9]+$/.test(input.value))
      );
    default:
      return false;
  }
}
export function merchantStatusLabel(value: MerchantStatus | null) {
  return value === null ? "Unavailable" : MERCHANT_STATUS_LABELS[value];
}

// Null on a legacy row retains the established Complete meaning. Minimal intake
// provides no waiting-state evidence; activation must not turn absence into completion.
export function merchantWaitingLabel(value: string | null, recordOrigin: "legacy" | "minimal" = "legacy", waitingKnown = false) {
  return value === "payline"
    ? "Two of Swords"
    : value === "merchant"
      ? "Merchant"
      : recordOrigin === "minimal" && !waitingKnown ? "Unavailable" : "Complete";
}
