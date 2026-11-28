import { isOpportunityUuid, parseOpportunityIntake, type OpportunityIntake } from "@/modules/opportunities/intake";
import { readBusinessCorrelation, type BusinessCorrelation } from "@/modules/opportunities/correlation";

export type OpportunityStartIntent = {
  operationId: string;
  intake: OpportunityIntake;
  opportunityId?: string;
  correlation?: BusinessCorrelation;
};

export function opportunityStartStorageKey(organizationId: string, userId: string) {
  return `opportunity-start:${organizationId}:${userId}`;
}

export function readOpportunityStartIntent(value: string | null): OpportunityStartIntent | null {
  if (value === null) return null;
  const parsed = JSON.parse(value);
  const intake = parseOpportunityIntake(parsed?.intake);
  const correlation = parsed?.correlation == null ? null : readBusinessCorrelation(parsed.correlation);
  if (!intake || (parsed?.correlation != null && !correlation) || !isOpportunityUuid(parsed?.operationId) ||
    (parsed.opportunityId !== undefined && !isOpportunityUuid(parsed.opportunityId))) {
    // Do not discard an unreadable receipt and silently mint a new intent.
    throw new Error("Opportunity start receipt is unavailable.");
  }
  return { operationId: parsed.operationId, intake, opportunityId: parsed.opportunityId, ...(correlation ? { correlation } : {}) };
}
