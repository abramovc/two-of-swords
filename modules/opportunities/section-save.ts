import { inheritedAddressPairs } from "./address-relationship";
import {
  opportunityReferenceFields,
  type OpportunityFieldId,
  type OpportunitySubject,
} from "./reference";
import {
  effectiveOpportunityFields,
  normalizeOpportunityValue,
  type FieldRequest,
  type OpportunityWorkingState,
  type WorkingContext,
} from "./working-state";
import { immutableOpportunityField } from "./research";

export type SectionChange =
  | { fieldId: OpportunityFieldId; kind: "edit"; value: string }
  | { fieldId: "business_website"; kind: "no_website" };
export type SectionDraft = Partial<Record<OpportunityFieldId, string>>;
export function sectionValues(
  context: WorkingContext,
  state: OpportunityWorkingState,
): SectionDraft {
  const fields = effectiveOpportunityFields(context, state);
  return Object.fromEntries(
    Object.values(opportunityReferenceFields)
      .flat()
      .map(([id]) => [
        id,
        fields[id]?.value == null ? "" : String(fields[id]!.value),
      ]),
  );
}
/** Validate every changed input before the first write; preserve server validators too. */
export function sectionChanges(
  context: WorkingContext,
  state: OpportunityWorkingState,
  subject: OpportunitySubject,
  draft: SectionDraft,
  noWebsite = false,
) {
  const baseline = sectionValues(context, state);
  const fields = effectiveOpportunityFields(context, state);
  const equality = draft.legal_address_same_as_business;
  // A changed equality choice uses the existing writer's legal-first encoding.
  if (equality !== baseline.legal_address_same_as_business)
    fields.legal_address_same_as_business = {
      value: equality === "true",
      origin: { class: "internal", actorName: "" },
      addressSource: "legal",
    };
  const mirrored = new Set(
    inheritedAddressPairs(fields).map(([target]) => target),
  );
  const changed: SectionChange[] = opportunityReferenceFields[subject].flatMap(
    ([id]) => {
      const value = draft[id] ?? "";
      if (
        (noWebsite && id === "business_website") ||
        value === baseline[id] ||
        mirrored.has(id) ||
        immutableOpportunityField(id)
      )
        return [];
      normalizeOpportunityValue(id, value);
      return [{ fieldId: id, kind: "edit" as const, value }];
    },
  );
  if (
    subject === "Business" &&
    noWebsite &&
    state.fields.business_website?.decision?.kind !== "no_website"
  )
    changed.push({ fieldId: "business_website", kind: "no_website" });
  // Remove inheritance before editing a formerly mirrored field. Establish it
  // after source edits; dormant target values/history remain owned by the writer.
  return changed.sort((a, b) =>
    a.kind === "edit" && a.fieldId === "legal_address_same_as_business"
      ? a.value === "true"
        ? 1
        : -1
      : b.kind === "edit" && b.fieldId === "legal_address_same_as_business"
        ? b.value === "true"
          ? -1
          : 1
        : 0,
  );
}
export type SectionSaveAttempt = {
  remaining: SectionChange[];
  revision: number;
  request: FieldRequest | null;
  confirmed: number;
};
