export const CALLER_CLAIM = "tennickelsPartnerCallerId";
export const ATTEMPT_CLAIM = "tennickelsCredentialAttemptId";
export type CredentialState = "reserved" | "pending" | "abandoned" | "issued" | "delivered" | "revoking" | "revoked";
export type CredentialMetadata = {
  name?: string | null;
  attemptId: string; keyId: string | null; createdAt: string; state: CredentialState;
  status: "Needs review" | "Not issued" | "Active" | "Expired" | "Revoked";
  predecessorKeyId: string | null; scopes: string[];
};
export type CredentialOverview = {
  organization: string; callerId: string; environment: "sandbox" | "production";
  canIssue: boolean; approvalRequired?: boolean; apiBaseUrl?: string; credentials: CredentialMetadata[]; hasMore: boolean;
};
export type CredentialResult =
  | { status: "issued"; attemptId: string; secret: string }
  | { status: "renamed"; attemptId: string; name: string | null }
  | { status: "invalid-name"; message: string }
  | { status: "complete" }
  | { status: "review" }
  | { status: "denied" }
  | { status: "unavailable"; retryAfterSeconds: number };
