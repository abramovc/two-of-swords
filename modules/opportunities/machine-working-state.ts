import { identityField } from "./research";
import { currentWorkingField, type OpportunityWorkingState, type WorkingContext } from "./working-state";
import type { OpportunityField, OpportunityFieldId } from "./reference";
import { readEnrichmentEvidence } from "./enrichment-view";
import { resolveBusinessValues } from "./business-resolution";

/** Machine publication never records a human decision. Retained alternatives are
 * evidence/history, not an acceptance queue. All callers persist under native locks. */
export function publishMachineValue(context: WorkingContext, state: OpportunityWorkingState, id: OpportunityFieldId, proposal: OpportunityField, explanation: string, uuid: () => string) {
  if (id === "business_legal_name" || identityField(id) && context.research?.settled) return;
  if (id === "business_tax_id" || proposal.origin.class !== "provider" || proposal.value == null) return;
  const field = currentWorkingField(context, state, id);
  const current = field.current;
  const human = !!field.decision || field.current.evidence?.includes("Middesk Autocomplete") || ["internal", "merchant", "intake"].includes(field.current.origin.class);
  const rejected = field.alternatives.some(a => a.status === "rejected" && a.field.value === proposal.value);
  if (rejected) return;
  const direct = current.value != null && current.origin.class === "provider";
  const canPublish = !human && (!direct || proposal.origin.class === "provider" && current.value === proposal.value);
  // Repeated reconciliation is a no-op, including a withheld lower-authority claim.
  const retained = field.alternatives.find(a => a.status === "pending" && JSON.stringify(a.field) === JSON.stringify(proposal) && a.context === explanation);
  const alternatives = retained ? field.alternatives : [...field.alternatives,
  { id: uuid(), status: "pending" as const, field: proposal, context: explanation }];
  state.fields[id] = { ...field, current: canPublish ? proposal : field.current, alternatives };
}

/** Only the canonical deterministic Business projection publishes values. */
export function publishProviderValues(context: WorkingContext, state: OpportunityWorkingState, enrichment: unknown, uuid: () => string) {
  const be = readEnrichmentEvidence(enrichment, true);
  if (enrichment != null && be?.version !== 2) throw new Error("Canonical Business evidence unavailable");
  if (be?.version === 2) {
    const resolved = resolveBusinessValues(be, context.selectedBusinessAddress, state.ownerDefaultsVersion);
    // A human-established primary identity must not acquire another person's
    // contact/title fields from a machine-selected owner.
    const ownerConflict = ["owner_first_name", "owner_last_name"].some(id => {
      const field = currentWorkingField(context, state, id as OpportunityFieldId);
      const proposed = resolved.find(p => p.id === id)?.field.value;
      const human = !!field.decision || field.current.evidence?.includes("Middesk Autocomplete") || ["internal", "merchant", "intake"].includes(field.current.origin.class);
      return human && (field.current.value == null || String(field.current.value).toLowerCase() !== String(proposed).toLowerCase());
    });
    // Never complete a selected/edited address using parts of a different site.
    // A deliberate component clear also prevents machine reconstruction.
    const protectedAddress = new Set<string>();
    for (const ids of [["legal_address", "legal_city", "legal_state", "legal_zip"], ["business_address", "business_city", "business_state", "business_zip"]] as const) {
      if (ids.some(id => {
        const field = currentWorkingField(context, state, id);
        const proposed = resolved.find(p => p.id === id)?.field.value;
        return !!field.decision || field.current.value != null && proposed != null &&
          String(field.current.value).trim().toLowerCase() !== String(proposed).trim().toLowerCase();
      })) ids.forEach(id => protectedAddress.add(id));
    }
    for (const proposal of resolved) {
      if (protectedAddress.has(proposal.id)) continue;
      if (ownerConflict && proposal.id.startsWith("owner_")) continue;
      publishMachineValue(context, state, proposal.id, proposal.field, proposal.explanation, uuid);
    }
  }
  return state;
}
