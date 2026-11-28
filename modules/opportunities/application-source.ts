import {
  getFiservDraftPathValue,
  getFiservV3FieldDefinition,
} from "@/modules/applications/fiserv-v2-field-contract";
import { inheritedAddressPairs } from "./address-relationship";
import { projectOpportunityApplication } from "./application-projection";
import { opportunityReferenceFields } from "./reference";
import {
  effectiveOpportunityFields,
  parseOpportunityWorkingState,
  type WorkingContext,
} from "./working-state";
import { workspaceSource } from "./workspace-view";

/** Original handoff attribution, never a comparison with current Application answers. */
export function projectOpportunityApplicationSources(
  context: WorkingContext,
  workingState: unknown,
): Record<string, string> {
  const state = parseOpportunityWorkingState(workingState);
  // Inspect the sparse transfer, before any Application read defaults are applied.
  const transferred = projectOpportunityApplication(context, state);
  const fields = effectiveOpportunityFields(context, state);
  const mirrors = inheritedAddressPairs(fields);
  const sources: Record<string, string> = {};
  for (const [id] of Object.values(opportunityReferenceFields).flat()) {
    const definition = getFiservV3FieldDefinition(id);
    const value = getFiservDraftPathValue(transferred, definition.draftPath);
    if (
      definition.storageBoundary !== "normal_packet_data" ||
      value == null ||
      String(value).trim() === ""
    )
      continue;
    // Handoff re-encodes equality as Business -> Legal; attribution retains the
    // recorded Opportunity direction, not dormant values or today's relationship.
    const mirrored = mirrors.some(([target]) => target === id);
    const source = mirrored
      ? fields.legal_address_same_as_business?.addressSource === "legal"
        ? "Same as legal address"
        : "Same as business address"
      : workspaceSource({ context, state }, id);
    if (source) sources[definition.fieldKey] = source;
  }
  return sources;
}
