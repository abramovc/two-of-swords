import { isOpportunityUuid, parseOpportunityIntake, type OpportunityIntake } from "./intake";

export const OPPORTUNITY_INTAKE_SCOPE = "opportunities:intake";
export const OPPORTUNITY_INTAKE_SOURCE = "payline_website";
export const OPPORTUNITY_INTAKE_LABEL = "Two of Swords website";
export const MAX_INTAKE_BYTES = 32 * 1024;

/** A selection receipt, never an account-scoped Middesk Business or Order. */
export type UpstreamAutocomplete = {
  candidateReference: string;
  selectedCandidate?: Partial<Record<"name" | "address" | "city" | "state" | "postalCode" | "entityType", string>>;
};
export type ApiIntake = { submissionId: string; intake: OpportunityIntake; autocomplete: UpstreamAutocomplete | null };
export type IntakeMachine = { callerId: string; clerkOrganizationId: string };

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Only call with the object returned by Clerk verification, never request JSON. */
export function intakeMachineFromAuth(auth: {
  isAuthenticated: boolean; tokenType: string; subject?: unknown; scopes?: unknown; claims?: unknown;
}): IntakeMachine | null {
  if (!auth.isAuthenticated || auth.tokenType !== "api_key" ||
      typeof auth.subject !== "string" || !/^org_[a-zA-Z0-9]+$/.test(auth.subject) ||
      !Array.isArray(auth.scopes) || !auth.scopes.includes(OPPORTUNITY_INTAKE_SCOPE) ||
      !object(auth.claims) || !isOpportunityUuid(auth.claims.tennickelsIntakeCallerId)) return null;
  return { callerId: auth.claims.tennickelsIntakeCallerId.toLowerCase(), clerkOrganizationId: auth.subject };
}

export function parseApiIntake(value: unknown): ApiIntake | null {
  if (!object(value) || Object.keys(value).some((key) => !["submissionId", "intake", "autocomplete"].includes(key)) ||
      !isOpportunityUuid(value.submissionId)) return null;
  const intake = parseOpportunityIntake(value.intake ?? {});
  if (!intake) return null;
  let autocomplete: UpstreamAutocomplete | null = null;
  if (value.autocomplete != null) {
    const input = value.autocomplete;
    if (!object(input) || typeof input.candidateReference !== "string" ||
        !input.candidateReference.trim() || input.candidateReference.length > 256) return null;
    autocomplete = { candidateReference: input.candidateReference.trim() };
    if (input.selectedCandidate != null) {
      if (!object(input.selectedCandidate)) return null;
      const selected: NonNullable<UpstreamAutocomplete["selectedCandidate"]> = {};
      // Copy only explicitly permitted selection context. Provider TIN and all
      // other unsupported fields are discarded before storage/comparison/logging;
      // even malformed excluded fields must not invalidate permitted siblings.
      for (const key of ["name", "address", "city", "state", "postalCode", "entityType"] as const) {
        const item = input.selectedCandidate[key];
        if (item === undefined) continue;
        if (typeof item !== "string" || item.length > 2000) return null;
        if (item.trim()) selected[key] = item.trim();
      }
      if (Object.keys(selected).length) autocomplete.selectedCandidate = selected;
    }
  }
  return { submissionId: value.submissionId.toLowerCase(), intake, autocomplete };
}
