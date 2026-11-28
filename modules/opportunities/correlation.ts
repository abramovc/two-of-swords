import type { UpstreamAutocomplete } from "./api-intake";

export type BusinessCorrelation = UpstreamAutocomplete & {
  selectedCandidate: NonNullable<UpstreamAutocomplete["selectedCandidate"]> & { name: string };
};
export type CorrelationMatch = { selection: BusinessCorrelation; existing?: { id: string; owner: string; opened: string } };
export type CorrelationSearch = { ok: true; matches: CorrelationMatch[] } | { ok: false; reason?: "paused" };

/** Candidate context only. Never a Business/Order identity or canonical answers.
 * Explicit projection also discards unsupported (including malformed TIN) data.
 */
export function readBusinessCorrelation(value: unknown): BusinessCorrelation | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  if (typeof input.candidateReference !== "string" || !input.candidateReference.trim() || input.candidateReference.length > 256) return null;
  if (!input.selectedCandidate || typeof input.selectedCandidate !== "object" || Array.isArray(input.selectedCandidate)) return null;
  const source = input.selectedCandidate as Record<string, unknown>;
  const selected: NonNullable<UpstreamAutocomplete["selectedCandidate"]> = {};
  for (const key of ["name", "address", "city", "state", "postalCode", "entityType"] as const) {
    const item = source[key];
    if (item === undefined) continue;
    if (typeof item !== "string" || item.length > 2000) return null;
    if (item.trim()) selected[key] = item.trim();
  }
  if (!selected.name) return null;
  return { candidateReference: input.candidateReference.trim(), selectedCandidate: { ...selected, name: selected.name } };
}

export function opportunityCorrelation(upstream: unknown, internal: unknown) {
  return readBusinessCorrelation(upstream) ?? readBusinessCorrelation(internal);
}

export function correlationAddress(selection: BusinessCorrelation) {
  const c = selection.selectedCandidate;
  return c.address || [c.city, c.state, c.postalCode].filter(Boolean).join(", ");
}

/** A display anchor, never a canonical field fallback. Human clears win too. */
export function correlatedOpportunityName(currentName: string | undefined, hasNameDecision: boolean, correlation?: BusinessCorrelation | null) {
  return currentName || (!hasNameDecision ? correlation?.selectedCandidate.name : null) || "Opportunity";
}

/** List locality belongs to the saved selection, independently of Working Values.
 * Use the same conservative address shape as creation seeding; never infer missing parts.
 */
export function capturedOpportunityLocality(correlation?: BusinessCorrelation | null) {
  const candidate = correlation?.selectedCandidate;
  const parsed = candidate?.address?.match(/^(.+),\s*([^,]+),\s*([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/i);
  return {
    city: candidate?.city?.trim() || parsed?.[2]?.trim() || "",
    state: candidate?.state?.trim() || parsed?.[3]?.toUpperCase() || "",
  };
}
