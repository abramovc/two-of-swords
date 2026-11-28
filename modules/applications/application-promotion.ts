import type {
  PaymentProcessingEconomicsField,
  PaymentProcessingProcessor,
  PaymentProcessingRiskType
} from "@/modules/merchants/payment-processing-economics-v1";
import type { ApplicationStatus } from "@/modules/applications/status";

export const APPLICATION_PROMOTION_STATUSES = [
  "approved",
  "boarded",
  "live"
] as const satisfies readonly ApplicationStatus[];

const APPLICATION_PROMOTION_STATUS_SET = new Set<ApplicationStatus>(
  APPLICATION_PROMOTION_STATUSES
);

export type ApplicationPromotionEconomicsInput = {
  processor: PaymentProcessingProcessor | "";
  otherProcessorName?: string;
  riskType: PaymentProcessingRiskType | "";
  approvedMonthlyProcessingVolumeCents: string;
  basisPoints: string;
};

export type ApplicationPromotionFieldErrors = Partial<
  Record<PaymentProcessingEconomicsField, string>
>;

export type ApplicationPromotionEligibility =
  | { state: "linked"; disabledReason: null }
  | { state: "hidden"; disabledReason: null }
  | { state: "disabled"; disabledReason: string }
  | { state: "available"; disabledReason: null };

export function isApplicationPromotionStatus(
  status: string
): status is (typeof APPLICATION_PROMOTION_STATUSES)[number] {
  return APPLICATION_PROMOTION_STATUS_SET.has(status as ApplicationStatus);
}

export function getApplicationPromotionEligibility({
  isAdmin,
  status,
  merchantId,
  hasLegalName
}: {
  isAdmin: boolean;
  status: string;
  merchantId: string | null;
  hasLegalName: boolean;
}): ApplicationPromotionEligibility {
  if (merchantId) {
    return { state: "linked", disabledReason: null };
  }

  if (!isAdmin) {
    return { state: "hidden", disabledReason: null };
  }

  if (!isApplicationPromotionStatus(status)) {
    return {
      state: "disabled",
      disabledReason: "This application status is not eligible for promotion."
    };
  }

  if (!hasLegalName) {
    return {
      state: "disabled",
      disabledReason: "Add the merchant legal name before promoting this application."
    };
  }

  return { state: "available", disabledReason: null };
}

const POSTGRES_BIGINT_MAX = BigInt("9223372036854775807");

export function parsePromotionVolumeToCents(value: string) {
  const normalized = value.trim().replace(/^\$/, "").replaceAll(",", "");
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(normalized);

  if (!match) {
    return null;
  }

  const wholeDollars = match[1]!.replace(/^0+(?=\d)/, "");

  if (wholeDollars.length > 17) {
    return null;
  }

  const dollars = BigInt(wholeDollars);
  const cents = BigInt((match[2] ?? "").padEnd(2, "0") || "0");
  const total = dollars * BigInt(100) + cents;

  return total > BigInt(0) && total <= POSTGRES_BIGINT_MAX
    ? total.toString()
    : null;
}
