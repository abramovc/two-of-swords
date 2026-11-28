import type { OpportunityFields, OpportunityFieldId } from "./reference";

export const addressPairs = [
  ["legal_address", "business_address"], ["legal_city", "business_city"],
  ["legal_state", "business_state"], ["legal_zip", "business_zip"],
] as const;
export function inheritedAddressPairs(fields: OpportunityFields): readonly (readonly [OpportunityFieldId, OpportunityFieldId])[] {
  const choice = fields.legal_address_same_as_business;
  if (choice?.origin.class === "unresolved" || ![true, "true"].includes(choice?.value as boolean)) return [];
  // Absence is the actual pre-802 persisted shape. Do not reverse old decisions.
  return choice?.addressSource === "legal" ? addressPairs.map(([legal, business]) => [business, legal] as const) : addressPairs;
}
export function inheritOpportunityAddress(fields: OpportunityFields): OpportunityFields {
  const result = { ...fields }, choice = fields.legal_address_same_as_business;
  for (const [target, source] of inheritedAddressPairs(fields)) {
    const field = fields[source];
    result[target] = field?.value != null && field.origin.class !== "unresolved"
      ? { ...field, origin: choice!.origin, evidence: [...new Set([...(field.evidence ?? []), ...(choice?.evidence ?? [])])] }
      : { value: null, origin: { class: "unresolved" } };
  }
  return result;
}
