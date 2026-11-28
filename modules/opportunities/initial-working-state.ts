import type { UpstreamAutocomplete } from "./api-intake";
import type { OpportunityFieldId } from "./reference";
import { normalizeOpportunityValue, type OpportunityWorkingState } from "./working-state";

/** Insert-only selection receipt. Recovery never reseeds or overwrites edits.
 * An Autocomplete address establishes the selected legal identity, not proof of
 * physical operations or an implicit legal/business equality choice. */
export function initialOpportunityWorkingState(selection: UpstreamAutocomplete | null): OpportunityWorkingState {
  // Insert-only opt-in: unmarked existing Opportunities retain their resolver.
  const state: OpportunityWorkingState = { ownerDefaultsVersion: 2, fields: {} };
  const candidate = selection?.selectedCandidate;
  if (!candidate) return state;
  const parsed = candidate.address?.match(/^(.+),\s*([^,]+),\s*([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/i);
  const values: Partial<Record<OpportunityFieldId, string | undefined>> = {
    business_legal_name: candidate.name,
    legal_address: parsed?.[1] ?? candidate.address,
    legal_city: candidate.city ?? parsed?.[2],
    legal_state: candidate.state ?? parsed?.[3]?.toUpperCase(),
    legal_zip: candidate.postalCode ?? parsed?.[4],
  };
  for (const [id, raw] of Object.entries(values)) {
    if (!raw) continue;
    try {
      const value = normalizeOpportunityValue(id as OpportunityFieldId, raw);
      if (value != null) state.fields[id as OpportunityFieldId] = {
        current: { value, origin: { class: "provider", source: "Middesk" }, evidence: ["Middesk Autocomplete"] },
        decision: null, alternatives: [], history: [],
      };
    } catch { /* Keep the original receipt even if a component needs correction. */ }
  }
  return state;
}
