import type { PublicSubmissionOwnerIdentityFieldKey } from "@/db/schema";

export const SENSITIVE_DATA_REVEAL_AUTH_POLICY =
  "clerk_recent_first_factor_lt_10m:v1" as const;

export const SENSITIVE_DATA_REVEAL_REQUEST_HEADER =
  "x-tennickels-sensitive-data-reveal" as const;

export type SensitiveDataRevealField =
  | { status: "revealed"; value: string }
  | { status: "not_saved" }
  | { status: "not_applicable" }
  | { status: "unreadable" };

export type SensitiveDataRevealOwner = {
  ownerIndex: number;
  fields: Record<
    PublicSubmissionOwnerIdentityFieldKey,
    SensitiveDataRevealField
  >;
};

export type SensitiveDataRevealSuccess = {
  ok: true;
  firstFactorAgeMinutes: number;
  owners: SensitiveDataRevealOwner[];
  bank: {
    routingNumber: SensitiveDataRevealField;
    accountNumber: SensitiveDataRevealField;
  };
};

export type SensitiveDataRevealErrorCode =
  | "invalid_request"
  | "not_authenticated"
  | "not_authorized"
  | "application_ineligible"
  | "fresh_auth_required"
  | "no_revealable_values"
  | "protected_data_unavailable"
  | "service_unavailable";

export type SensitiveDataRevealFailureClass =
  | "authentication_required"
  | "known_no_data"
  | "non_retriable"
  | "retriable"
  | "session_ended";

export function getSensitiveDataRevealFailureClass(
  code: SensitiveDataRevealErrorCode,
): SensitiveDataRevealFailureClass {
  switch (code) {
    case "fresh_auth_required":
      return "authentication_required";
    case "no_revealable_values":
      return "known_no_data";
    case "service_unavailable":
      return "retriable";
    case "not_authenticated":
      return "session_ended";
    case "invalid_request":
    case "not_authorized":
    case "application_ineligible":
    case "protected_data_unavailable":
      return "non_retriable";
  }
}

export type SensitiveDataRevealFailure = {
  ok: false;
  code: SensitiveDataRevealErrorCode;
  expectedEmail?: string;
};

export type SensitiveDataRevealResponse =
  | SensitiveDataRevealSuccess
  | SensitiveDataRevealFailure;
