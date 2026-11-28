import { normalizeWebsite } from "./website-state";
import { getFiservV3FieldDefinition } from "@/modules/applications/fiserv-v2-field-contract";
import { normalizeFiservNormalFieldValue, validateFiservPublicField } from "@/modules/applications/fiserv-v2-field-validation";
import { isOpportunityUuid, parseOpportunityIntake } from "./intake";
import { inheritOpportunityAddress, inheritedAddressPairs } from "./address-relationship";
import { businessQualifications, businessSourceLabels } from "./business-source";
import { buildOpportunityReference, opportunityReferenceFields, opportunityEvidenceLabels, opportunityProviderLabels, opportunityIntakeOrigin, type OpportunityField, type OpportunityFieldId, type OpportunityFields } from "./reference";

export type FieldActor = { id: string; name: string };
export type FieldDecision = { kind: "edit" | "clear" | "accept" | "reject" | "undo" | "no_website"; actor: FieldActor; at: string; alternativeId?: string };
export type FieldAlternative = { id: string; field: OpportunityField; context: string; status: "pending" | "accepted" | "rejected" };
export type FieldSnapshot = { current: OpportunityField; decision: FieldDecision | null; alternatives: FieldAlternative[] };
export type FieldChange = { request: FieldRequest; before: FieldSnapshot; after: FieldSnapshot; revision: number };
export type WorkingField = FieldSnapshot & { history: FieldChange[] };
// The finite 40-field base includes the primary Owner slot, not an operational user
// or an invented person. Additional-owner creation/producer persistence is not here.
export type OpportunityWorkingState = { ownerDefaultsVersion?: 2; fields: Partial<Record<OpportunityFieldId, WorkingField>> };
export type FieldRequest = { operationId: string; expectedRevision: number; fieldId: OpportunityFieldId } & (
  | { kind: "edit"; value: string }
  | { kind: "no_website" }
  | { kind: "accept" | "reject"; alternativeId: string }
  | { kind: "undo"; undoOperationId: string }
);
export type WorkingContext = { intake: unknown; selectedBusinessAddress?: string; creatorName: string | null; creatorEmail: string | null; source?: string; research?: import("./research").ResearchState };
export const EMPTY_WORKING_STATE: OpportunityWorkingState = { fields: {} };
export const OPPORTUNITY_RECEIPT_MS = 10_000;
const fieldIds = new Set<string>(Object.values(opportunityReferenceFields).flatMap((rows) => rows.map(([id]) => id)));
const unset = (): OpportunityField => ({ value: null, origin: { class: "unresolved" } });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid Opportunity working state");
  return value as Record<string, unknown>;
}
function text(value: unknown, limit = 2000): string {
  if (typeof value !== "string" || value.length > limit) throw new Error("Invalid Opportunity text");
  return value;
}
function uuid(value: unknown): string {
  if (!isOpportunityUuid(value)) throw new Error("Invalid Opportunity identity");
  return value;
}
function revision(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0) throw new Error("Invalid Opportunity revision");
  return Number(value);
}
function fieldId(value: unknown): OpportunityFieldId {
  if (typeof value !== "string" || !fieldIds.has(value)) throw new Error("Unsupported Opportunity field");
  return value as OpportunityFieldId;
}
export function parseFieldRequest(value: unknown): FieldRequest {
  const input = object(value);
  const base = { operationId: uuid(input.operationId), expectedRevision: revision(input.expectedRevision), fieldId: fieldId(input.fieldId) };
  if (input.kind === "no_website" && base.fieldId === "business_website") return { ...base, kind: "no_website" };
  if (input.kind === "edit") return { ...base, kind: "edit", value: text(input.value) };
  if (input.kind === "accept" || input.kind === "reject") return { ...base, kind: input.kind, alternativeId: uuid(input.alternativeId) };
  if (input.kind === "undo") return { ...base, kind: "undo", undoOperationId: uuid(input.undoOperationId) };
  throw new Error("Invalid Opportunity decision");
}
function parseField(value: unknown): OpportunityField {
  const input = object(value), origin = object(input.origin);
  const v = input.value;
  if (!(v === null || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.length <= 2000))) throw new Error("Invalid Opportunity value");
  let source: OpportunityField["origin"];
  if (origin.class === "internal") source = { class: "internal", actorName: text(origin.actorName), ...(origin.actorUserId ? { actorUserId: uuid(origin.actorUserId) } : {}) };
  else if (origin.class === "intake" && origin.source === "payline_website") source = { class: "intake", source: "payline_website" };
  else if (origin.class === "provider" && opportunityProviderLabels.has(text(origin.source))) source = { class: "provider", source: text(origin.source) };
  else if (origin.class === "merchant" || origin.class === "unresolved") source = { class: origin.class };
  else throw new Error("Invalid Opportunity origin");
  const evidence = input.evidence ?? [];
  if (!Array.isArray(evidence) || evidence.some((label) => !opportunityEvidenceLabels.has(label))) throw new Error("Invalid Opportunity evidence");
  let businessSupport: OpportunityField["businessSupport"];
  if (input.businessSupport !== undefined) {
    const support = object(input.businessSupport);
    if (!Array.isArray(support.sources) || !support.sources.length || support.sources.length > 60 || support.sources.some(s => !businessSourceLabels.has(s)) ||
      !Array.isArray(support.responseIds) || support.responseIds.length > 2000 || !["direct", "registration", "ownership", "naics-v1", "naics-v2", "principal", "merchant-address", "classification"].includes(String(support.rule))) throw new Error("Invalid Business support");
    if (support.qualificationResponseIds !== undefined && (!Array.isArray(support.qualificationResponseIds) || support.qualificationResponseIds.length > 2000)) throw new Error("Invalid Business qualification support");
    if (support.qualifications !== undefined && (!Array.isArray(support.qualifications) || support.qualifications.length > 3 || support.qualifications.some(q => !businessQualifications.has(q)))) throw new Error("Invalid Business qualifications");
    businessSupport = { sources: [...new Set(support.sources)], responseIds: support.responseIds.map(uuid), rule: support.rule as NonNullable<OpportunityField["businessSupport"]>["rule"],
      ...(Array.isArray(support.qualifications) ? { qualifications: [...new Set(support.qualifications)] } : {}),
      ...(Array.isArray(support.qualificationResponseIds) ? { qualificationResponseIds: support.qualificationResponseIds.map(uuid) } : {}) };
  }
  if (input.addressSource !== undefined && input.addressSource !== "legal") throw new Error("Invalid address relationship");
  return { value: v as OpportunityField["value"], origin: source, evidence: [...new Set(evidence)], ...(businessSupport ? { businessSupport } : {}), ...(input.addressSource === "legal" ? { addressSource: "legal" } : {}) };
}
function parseSnapshot(value: unknown): FieldSnapshot {
  const input = object(value);
  let decision: FieldDecision | null = null;
  if (input.decision != null) {
    const d = object(input.decision), actor = object(d.actor);
    if (!["edit", "clear", "accept", "reject", "undo", "no_website"].includes(String(d.kind)) || !Number.isFinite(Date.parse(text(d.at)))) throw new Error("Invalid Opportunity decision");
    decision = { kind: d.kind as FieldDecision["kind"], actor: { id: uuid(actor.id), name: text(actor.name) }, at: text(d.at), ...(d.alternativeId ? { alternativeId: uuid(d.alternativeId) } : {}) };
  }
  if (!Array.isArray(input.alternatives)) throw new Error("Invalid Opportunity alternatives");
  const alternatives = input.alternatives.map((value): FieldAlternative => {
    const a = object(value);
    if (!["pending", "accepted", "rejected"].includes(String(a.status))) throw new Error("Invalid Opportunity alternative");
    return { id: uuid(a.id), field: parseField(a.field), context: text(a.context), status: a.status as FieldAlternative["status"] };
  });
  if (new Set(alternatives.map((a) => a.id)).size !== alternatives.length) throw new Error("Duplicate Opportunity alternative");
  return { current: parseField(input.current), decision, alternatives };
}
/** Explicit allowlisted read boundary: never spread persisted JSON into client props. */
export function parseOpportunityWorkingState(value: unknown): OpportunityWorkingState {
  const input = object(value), fields = object(input.fields);
  if (input.ownerDefaultsVersion !== undefined && input.ownerDefaultsVersion !== 2) throw new Error("Unsupported Owner defaults version");
  const result: OpportunityWorkingState = { ...(input.ownerDefaultsVersion === 2 ? { ownerDefaultsVersion: 2 } : {}), fields: {} };
  for (const [key, value] of Object.entries(fields)) {
    const id = fieldId(key), entry = object(value);
    if (!Array.isArray(entry.history)) throw new Error("Invalid Opportunity history");
    result.fields[id] = { ...parseSnapshot(entry), history: entry.history.map((item) => {
      const h = object(item), request = parseFieldRequest(h.request);
      if (request.fieldId !== id) throw new Error("Invalid Opportunity history field");
      return { request, before: parseSnapshot(h.before), after: parseSnapshot(h.after), revision: revision(h.revision) };
    }) };
  }
  return result;
}

export function effectiveOpportunityFields(context: WorkingContext, state: OpportunityWorkingState): OpportunityFields {
  const intake = parseOpportunityIntake(context.intake);
  if (!intake) throw new Error("Invalid Opportunity intake");
  let fields: OpportunityFields = {};
  for (const [id, value] of Object.entries(intake)) fields[id as OpportunityFieldId] = { value, origin: opportunityIntakeOrigin(context), evidence: ["Intake form"] };
  for (const [id, entry] of Object.entries(state.fields)) fields[id as OpportunityFieldId] = entry!.current;
  fields = inheritOpportunityAddress(fields);
  // Display and handoff share canonical applicability. Preserve stored human
  // values/history even when a controlling answer makes a field inapplicable.
  const sections: Record<string, Record<string, string>> = {};
  for (const [id, field] of Object.entries(fields)) {
    const definition = getFiservV3FieldDefinition(id);
    if (field?.value != null && field.origin.class !== "unresolved") (sections[definition.publicSection!] ??= {})[definition.publicFormFieldName!] = String(field.value);
  }
  for (const [id, field] of Object.entries(fields)) {
    if (!field || field.value == null) continue;
    const definition = getFiservV3FieldDefinition(id), values = sections[definition.publicSection!] ?? {};
    const inapplicable = id === "current_processor" && values.currentlyProcessesCreditCards !== "true"
      || id === "billing_address_source" && sections.business?.legalAddressSameAsBusiness === "true";
    if (inapplicable || validateFiservPublicField({ section: definition.publicSection!, fieldName: definition.publicFormFieldName!, value: String(field.value), values, contractVersion: 3, phase: "partial_save" })) {
      fields[id as OpportunityFieldId] = { ...field, value: null, origin: { class: "unresolved" } };
    }
  }
  return fields;
}
export function workingOpportunityReference(context: WorkingContext, state: OpportunityWorkingState) {
  const fields = effectiveOpportunityFields(context, state);
  // The primary slot remains a slot. Supplying fields does not manufacture a person.
  return buildOpportunityReference({ business: fields, primaryOwnerFields: fields, processing: fields });
}
export function currentWorkingField(context: WorkingContext, state: OpportunityWorkingState, id: OpportunityFieldId): WorkingField {
  return state.fields[id] ?? { current: effectiveOpportunityFields(context, state)[id] ?? unset(), decision: null, alternatives: [], history: [] };
}
export function normalizeOpportunityValue(id: OpportunityFieldId, raw: string): OpportunityField["value"] {
  if (id === "business_website" && raw.trim()) {
    const site = normalizeWebsite(raw);
    if (!site) throw new Error("Enter a usable website, or choose no website.");
    return site.value;
  }
  const definition = getFiservV3FieldDefinition(id);
  const error = validateFiservPublicField({ section: definition.publicSection!, fieldName: definition.publicFormFieldName!, value: raw, contractVersion: 3, phase: "partial_save" });
  if (error) throw new Error(error);
  if (!raw.trim()) return null;
  const normalized = normalizeFiservNormalFieldValue({ fieldId: id, value: raw, contractVersion: 3 });
  // Do not allow malformed nonblank input to normalize into a clear.
  if (!normalized) throw new Error("Enter a valid value or clear the field.");
  return definition.valueType === "boolean" ? normalized === "true" : normalized;
}
function equalValue(id: OpportunityFieldId, a: OpportunityField["value"], b: OpportunityField["value"]) {
  const normalize = (value: OpportunityField["value"]) => value == null ? null : normalizeFiservNormalFieldValue({ fieldId: id, value: String(value), contractVersion: 3 });
  return normalize(a) === normalize(b);
}
export function findWorkingOperation(state: OpportunityWorkingState, request: FieldRequest) {
  return Object.values(state.fields).flatMap((f) => f?.history ?? []).find((h) => h.request.operationId === request.operationId);
}
export function opportunityFieldsEditable(status: string) {
  return ["new", "researching", "follow_up", "closed"].includes(status);
}
/** Only a deliberate human operation establishes authority. No producer writer exists here. */
export function changeOpportunityField({ context, state, request, actor, now, currentRevision }: {
  context: WorkingContext; state: OpportunityWorkingState; request: FieldRequest; actor: FieldActor; now: string; currentRevision: number;
}): { state: OpportunityWorkingState; changed: boolean } {
  if (request.fieldId === "business_legal_name") throw new Error("Legal Business Name is fixed when the Opportunity is created.");
  if (request.expectedRevision !== currentRevision) throw new Error("This Opportunity changed. Reload before saving.");
  const existing = currentWorkingField(context, state, request.fieldId);
  const before: FieldSnapshot = structuredClone({ current: existing.current, decision: existing.decision, alternatives: existing.alternatives });
  let after = structuredClone(before);
  const decision: FieldDecision = { kind: request.kind, actor, at: now };
  if (request.kind === "edit" || request.kind === "accept") {
    // Both legacy and Legal-first relationships preserve dormant human values.
    const fields = effectiveOpportunityFields(context, state);
    if (inheritedAddressPairs(fields).some(([target]) => target === request.fieldId)) throw new Error("Turn off address equality before editing the inherited address.");
  }
  if (request.kind === "edit" || request.kind === "no_website") {
    const value = request.kind === "no_website" ? null : normalizeOpportunityValue(request.fieldId, request.value);
    const newAddressDirection = request.fieldId === "legal_address_same_as_business" && before.current.addressSource !== "legal";
    const human = !!before.decision || ["internal", "merchant", "intake"].includes(before.current.origin.class);
    if (!newAddressDirection && human && equalValue(request.fieldId, before.current.value, value) &&
      (request.kind !== "no_website" || before.decision?.kind === "no_website")) return { state, changed: false };
    decision.kind = request.kind === "no_website" ? "no_website" : value === null ? "clear" : "edit";
    after.current = { value, origin: value === null ? { class: "unresolved" } : { class: "internal", actorName: actor.name, actorUserId: actor.id }, evidence: before.current.evidence ?? [] };
    if (request.fieldId === "legal_address_same_as_business") after.current.addressSource = "legal";
  } else if (request.kind === "undo") {
    const change = existing.history.at(-1);
    if (!change || change.request.operationId !== request.undoOperationId || change.revision !== currentRevision || !change.after.decision || change.after.decision.actor.id !== actor.id || Date.parse(now) - Date.parse(change.after.decision.at) > OPPORTUNITY_RECEIPT_MS) throw new Error("This change can no longer be undone.");
    after = structuredClone(change.before);
  } else {
    const alternative = after.alternatives.find((a) => a.id === request.alternativeId);
    if (!alternative || alternative.status !== "pending") throw new Error("This alternative is no longer awaiting a decision.");
    decision.alternativeId = alternative.id;
    if (request.kind === "accept") {
      if (alternative.field.origin.class === "unresolved" || alternative.field.value == null) throw new Error("This evidence does not establish a value.");
      const value = normalizeOpportunityValue(request.fieldId, String(alternative.field.value));
      after.current = { ...structuredClone(alternative.field), value };
    }
    alternative.status = request.kind === "accept" ? "accepted" : "rejected";
  }
  after.decision = decision;
  const change: FieldChange = { request, before, after, revision: currentRevision + 1 };
  return { changed: true, state: { ...state, fields: { ...state.fields, [request.fieldId]: { ...after, history: [...existing.history, change] } } } };
}
export function isRecoveredWorkingOperation(state: OpportunityWorkingState, request: FieldRequest, actorId: string) {
  const change = findWorkingOperation(state, request);
  return !!change && same(change.request, request) && change.after.decision?.actor.id === actorId;
}
