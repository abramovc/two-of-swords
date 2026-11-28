import { getFiservV3FieldDefinition } from "@/modules/applications/fiserv-v2-field-contract";
import { normalizeFiservNormalFieldValue, validateFiservPublicField } from "@/modules/applications/fiserv-v2-field-validation";
import { effectiveOpportunityFields, parseOpportunityWorkingState, type WorkingContext } from "./working-state";
import { opportunityReferenceFields } from "./reference";

/** One-time sparse projection, not an Application draft parser or a new catalog.
 * The frozen linked Opportunity retains origin, evidence and decision history.
 */
export function projectOpportunityApplication(context: WorkingContext, workingState: unknown): Record<string, unknown> {
  // Effective values already apply the Opportunity's recorded address direction.
  // The Application keeps its established Business->Legal equality encoding.
  const fields = effectiveOpportunityFields(context, parseOpportunityWorkingState(workingState));
  const draft: Record<string, unknown> = {};
  // Public form names are section-scoped (Business and Owner both use phone).
  const sections: Record<string, Record<string, string>> = {};
  for (const [id] of Object.values(opportunityReferenceFields).flat()) {
    const definition = getFiservV3FieldDefinition(id);
    const value = fields[id]?.value;
    const values = sections[definition.publicSection!] ??= {};
    if (value != null && fields[id]?.origin.class !== "unresolved") values[definition.publicFormFieldName!] = String(value);
  }
  for (const [id] of Object.values(opportunityReferenceFields).flat()) {
    const definition = getFiservV3FieldDefinition(id);
    const values = sections[definition.publicSection!];
    const raw = values[definition.publicFormFieldName!];
    if (raw === undefined || !raw.trim()) continue;
    if (definition.storageBoundary !== "normal_packet_data") throw new Error("Excluded Opportunity field");
    if (validateFiservPublicField({ section: definition.publicSection!, fieldName: definition.publicFormFieldName!, value: raw, values, contractVersion: 3, phase: "partial_save" })) continue;
    if (id === "current_processor" && values.currentlyProcessesCreditCards !== "true") continue;
    const sameAddress = sections.business?.legalAddressSameAsBusiness === "true";
    if (sameAddress && (id === "billing_address_source" || ["legal_address", "legal_city", "legal_state", "legal_zip"].includes(id))) continue;
    const normalized = normalizeFiservNormalFieldValue({ fieldId: id, value: raw, contractVersion: 3 });
    if (!normalized) continue;
    // Paths come only from the finite canonical definitions, never from input.
    const path = definition.draftPath.split(".");
    let target: Record<string, unknown> = draft;
    path.slice(0, -1).forEach((part, index) => {
      target[part] ??= path[index + 1] === "0" ? [] : {};
      target = target[part] as Record<string, unknown>;
    });
    target[path.at(-1)!] = definition.valueType === "boolean" ? normalized === "true" : normalized;
  }
  // Mirror only an explicit role answer and only validated address components.
  const business = draft.business as Record<string, unknown> | undefined;
  if (business?.legalAddressSameAsBusiness === true && business.businessAddress) {
    business.legalAddress = { ...business.businessAddress as Record<string, unknown> };
  }
  return draft;
}
