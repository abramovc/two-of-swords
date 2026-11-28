import { isOpportunityUuid } from "./intake";

/** Finite, non-sensitive Business Enrichment evidence; never a provider payload. */
export type EnrichmentObservation = {
  kind: "name" | "formation" | "registration" | "registered_role" | "address" | "person" | "website" | "classification" | "email" | "phone";
  providerId?: string;
  provenance?: { surface: "rest" | "graphql"; responseId: string };
  attributes: Record<string, string | boolean | string[]>;
  sources: { id: string; type: string; state?: string; fileNumber?: string; status?: string; labels?: string[] }[];
};
export type EnrichmentEvidence = { version: 1 | 2; observations: EnrichmentObservation[]; limitations: string[]; peopleEvidenceComplete?: boolean };
// `true` retains the accepted Working Value projector. `outcome` is transient,
// server-only classification: display text limits cannot imply provider failure.
export type EvidenceProjection = boolean | "outcome";
export type EnrichmentOutcome = "reserved" | "uncertain" | "pending" | "completed" | "partial" | "no_result" | "failed" | "suppressed";
export type EnrichmentView = {
  outcome: EnrichmentOutcome | "unavailable";
  message: string;
  evidence: EnrichmentEvidence | null;
  checkedAt?: string;
};
export const enrichmentMessages: Record<EnrichmentOutcome | "unavailable", string> = {
  unavailable: "Business enrichment is unavailable. You can continue working manually.",
  reserved: "Business enrichment is ready to start.",
  uncertain: "The enrichment result is unconfirmed. Check again to retrieve existing work; an administrator may need to reconcile it.",
  pending: "Middesk Business Enrichment is pending. You can continue working.",
  completed: "Middesk Business Enrichment evidence is available.",
  partial: "Some enrichment evidence is available. See its limitations.",
  no_result: "Middesk completed enrichment without usable observations.",
  failed: "Business enrichment did not complete. Existing Opportunity work is unchanged.",
  suppressed: "Enrichment completion cannot change this Opportunity’s historical evidence.",
};

const allowedAttributes = {
  name: ["name", "type"], formation: ["entity_type", "formation_date", "formation_state"],
  registration: ["name", "status", "sub_status", "status_details", "jurisdiction", "entity_type", "file_number", "state", "country_code", "registration_date", "source"],
  registered_role: ["name", "role", "title", "titles", "reported_address", "registration_id", "state", "file_number", "source"],
  address: ["full_address", "address_line1", "address_line2", "city", "state", "postal_code", "labels", "is_registered_agent", "registration_id", "deliverable", "property_type", "cmra", "reported_agent_name"],
  person: ["name", "first_name", "last_name", "titles", "emails", "phones"], website: ["url", "status", "title", "description"],
  email: ["email"], phone: ["phone"],
  classification: ["name", "sector", "status", "naics_codes", "mcc_codes"],
};
const record = (value: unknown): Record<string, unknown> | null => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
export const malformedClassification = "Industry classification is malformed";
// Unscoped legacy diagnostics remain conservative. New diagnostics identify the
// category whose evidence was lost, including across the second publication read.
export const malformedObservations = {
  name: "Business name evidence is malformed", formation: "Formation evidence is malformed",
  registration: "Registration evidence is malformed", registered_role: "Registered role evidence is malformed",
  address: "Address evidence is malformed", person: "People evidence is malformed",
  website: "Website evidence is malformed", classification: "Classification evidence is malformed",
  email: "Business email evidence is malformed", phone: "Business phone evidence is malformed",
} satisfies Record<EnrichmentObservation["kind"], string>;
function malformedClassificationCodes(fields: Record<string, unknown>): boolean {
  return ["mcc_codes", "naics_codes"].some(key => {
    const codes = fields[key];
    return codes != null && (!Array.isArray(codes) || Array.from(codes).some(code =>
      typeof code !== "string" || !(key === "mcc_codes" ? /^\d{4}$/ : /^\d{2,6}$/).test(code.trim())));
  });
}
/** Retain only a bounded diagnostic, never a malformed provider value. Check
 * before lossy decoding as well as at the persisted evidence read boundary. */
export function hasMalformedIndustryClassification(value: unknown): boolean {
  if (value == null) return false;
  const classification = record(value);
  if (!classification) return true;
  const categories = classification.categories;
  return categories != null && (!Array.isArray(categories) || Array.from(categories).some(category => {
    const fields = record(category);
    return !fields || malformedClassificationCodes(fields);
  }));
}
const safeText = (value: unknown, maxLength = 500): string | undefined => typeof value === "string" && value.length <= maxLength && !/(?:^|\D)(?:\d{2}-\d{7}|\d{3}-\d{2}-\d{4}|\d{9})(?:\D|$)/.test(value) ? value : undefined;
/** Only complete server-side activity resolution bypasses the evidence text cap.
 * Inspect the entire string before the resolver bounds the Working Value. */
export const completeActivityText = (value: unknown) => safeText(value, Infinity)?.trim() || undefined;
/** Bound already-sanitized activity by UTF-16 units, as Working Values require,
 * without splitting a valid surrogate pair at the cutoff. */
export function boundedActivityText(value: string): string {
  const high = value.charCodeAt(1999), low = value.charCodeAt(2000);
  const splitPair = high >= 0xd800 && high <= 0xdbff && low >= 0xdc00 && low <= 0xdfff;
  return value.slice(0, splitPair ? 1999 : 2000);
}
const safeIdentity = (value: unknown) => isOpportunityUuid(value) ? value : safeText(value);
const filingNumber = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9 .:/-]{1,160}$/.test(value) ? value : undefined;
/** Ordinary read boundary: project persisted data again, never spread JSON props. */
export function readEnrichmentEvidence(value: unknown, complete: EvidenceProjection = false): EnrichmentEvidence | null {
  const textLimit = complete === "outcome" ? Infinity : complete ? 2000 : 500;
  const safeValue = (value: unknown) => safeText(value, textLimit);
  // The public filing exception remains bounded. Longer ordinary text can count
  // as evidence only after the normal protected-string exclusion succeeds.
  const safeFilingNumber = (value: unknown) => filingNumber(value) ??
    (complete === "outcome" && typeof value === "string" && /^[A-Za-z0-9 .:/-]+$/.test(value) ? safeValue(value) : undefined);
  const limit = (n: number) => complete ? Infinity : n;
  const input = record(value);
  if ((input?.version !== 1 && input?.version !== 2) || !Array.isArray(input.observations) || !Array.isArray(input.limitations)) return null;
  let truncated = input.observations.length > limit(200);
  let malformedIndustry = false;
  const malformed = new Set<string>();
  const observations: EnrichmentObservation[] = [];
  for (const raw of input.observations.slice(0, limit(200))) {
    const o = record(raw);
    if (!o || typeof o.kind !== "string" || !Object.hasOwn(allowedAttributes, o.kind)) continue;
    const kind = o.kind as EnrichmentObservation["kind"], fields = record(o.attributes), attributes: EnrichmentObservation["attributes"] = {};
    if (kind === "classification" && (!fields || malformedClassificationCodes(fields))) malformedIndustry = true;
    const peopleEvidence = complete && input.version === 2 && (kind === "person" || kind === "registered_role");
    if (!fields) { if (peopleEvidence) malformed.add(malformedObservations[kind]); continue; }
    for (const key of [...allowedAttributes[kind], "submitted", "created_at", "updated_at"]) {
      const field = fields[key];
      if (["submitted", "is_registered_agent", "deliverable", "cmra"].includes(key)) { if (typeof field === "boolean") attributes[key] = field; }
      else if (key === "file_number") {
        if (safeFilingNumber(field)) attributes[key] = safeFilingNumber(field)!;
        else if (complete === "outcome" && field != null) malformed.add(malformedObservations[kind]);
      }
      else if (key === "registration_id") { if (safeIdentity(field)) attributes[key] = safeIdentity(field)!; }
      else if (["titles", "labels", "naics_codes", "mcc_codes", "emails", "phones"].includes(key)) {
        if (peopleEvidence && key === "titles" && field != null && (!Array.isArray(field) || field.some(v => typeof v !== "string" || !v.trim() || v.length > textLimit))) malformed.add(malformedObservations[kind]);
        if (Array.isArray(field) && field.length > limit(20)) truncated = true;
        if (Array.isArray(field)) attributes[key] = field.slice(0, limit(20)).flatMap((v) => safeValue(v) === undefined ? [] : [safeValue(v)!]);
      } else {
        const value = complete && input.version === 2 && kind === "classification" && key === "name" ? completeActivityText(field) : safeValue(field);
        if (value !== undefined) attributes[key] = value;
        // Loss of a name/title can conceal a competing principal. Protected
        // strings remain excluded without diagnostics about their contents.
        if (peopleEvidence && field != null && (typeof field !== "string" || field.length > textLimit || !field.trim())) malformed.add(malformedObservations[kind]);
      }
    }
    const sources: EnrichmentObservation["sources"] = [];
    if (Array.isArray(o.sources) && o.sources.length > limit(10)) truncated = true;
    if (Array.isArray(o.sources)) for (const rawSource of o.sources.slice(0, limit(10))) {
      const s = record(rawSource), id = safeIdentity(s?.id), type = safeValue(s?.type);
      if (!id || !type) continue;
      if (Array.isArray(s?.labels) && s.labels.length > limit(20)) truncated = true;
      sources.push({ id, type, ...(safeValue(s?.state) ? { state: safeValue(s?.state) } : {}),
        ...(safeFilingNumber(s?.fileNumber) ? { fileNumber: safeFilingNumber(s?.fileNumber) } : {}),
        ...(safeValue(s?.status) ? { status: safeValue(s?.status) } : {}),
        ...(Array.isArray(s?.labels) ? { labels: s.labels.slice(0, limit(20)).flatMap(v => safeValue(v) ? [safeValue(v)!] : []) } : {}) });
    }
    const provenance = record(o.provenance);
    observations.push({ kind, attributes, sources, ...(safeIdentity(o.providerId) ? { providerId: safeIdentity(o.providerId) } : {}),
      ...(provenance && ["rest", "graphql"].includes(String(provenance.surface)) && isOpportunityUuid(provenance.responseId)
        ? { provenance: { surface: provenance.surface as "rest" | "graphql", responseId: provenance.responseId } } : {}) });
  }
  const limitations = input.limitations.filter((v): v is string => ["Observation limit reached", "Some observations were malformed", "Some source references were malformed", "Business website is unavailable", "Industry classification is incomplete", malformedClassification, ...Object.values(malformedObservations), "Middesk acquisition is incomplete", "Some Middesk retrievals failed or were interrupted"].includes(String(v)));
  limitations.push(...malformed);
  if (truncated) limitations.push("Observation limit reached");
  if (malformedIndustry) limitations.push(malformedClassification);
  return { version: input.version as 1 | 2, observations, limitations: [...new Set(limitations)],
    ...(typeof input.peopleEvidenceComplete === "boolean" ? { peopleEvidenceComplete: input.peopleEvidenceComplete } : {}) };
}
