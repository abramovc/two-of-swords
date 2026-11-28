import { ATTEMPT_CLAIM, CALLER_CLAIM } from "./credential-contract";
import { validCallerId, type PartnerCapability } from "./authority";

type VerifiedKey = { isAuthenticated: boolean; tokenType: string | null; id?: unknown;
  subject?: unknown; scopes?: unknown; claims?: unknown };

/** Only consume the result of Clerk verification, never request JSON/headers. */
export function partnerMachineFromAuth(key: VerifiedKey, capability: PartnerCapability) {
  const claims = key.claims && typeof key.claims === "object" ? key.claims as Record<string, unknown> : {};
  const callerId = claims[CALLER_CLAIM];
  const attemptId = claims[ATTEMPT_CLAIM];
  if (!key.isAuthenticated || key.tokenType !== "api_key" || typeof key.id !== "string" ||
    typeof key.subject !== "string" || !/^org_[a-zA-Z0-9]+$/.test(key.subject) ||
    !Array.isArray(key.scopes) || !key.scopes.includes(capability) || typeof callerId !== "string" ||
    !validCallerId(callerId) || typeof attemptId !== "string" || !validCallerId(attemptId)) return null;
  return { keyId: key.id, subject: key.subject, callerId, attemptId };
}
