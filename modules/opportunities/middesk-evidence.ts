import "server-only";
import { retainedPeopleEvidenceComplete } from "./people-evidence";
import { sql } from "drizzle-orm";
import { isOpportunityUuid } from "./intake";
import { decodeEnrichmentBody, normalizeEvidence } from "./enrichment-provider";
import { hasMalformedIndustryClassification, malformedClassification, malformedObservations, readEnrichmentEvidence, type EvidenceProjection, type EnrichmentEvidence, type EnrichmentObservation } from "./enrichment-view";

export type CanonicalPin = {
  version: 1; acquisitionId: string; responseIds: string[]; status: string;
  diagnostic: string | null; queryVersion: number; progress: Record<string, unknown>;
};
export type CanonicalResponse = {
  id: string; surface: "rest" | "graphql"; path: string; request: Record<string, unknown>;
  body: unknown; httpStatus: number | null; diagnostic: string | null; receivedAt: string;
};
export type CanonicalPublication = { pin: CanonicalPin; responses: CanonicalResponse[] };
// Read JSON as text so large JSONB numeric literals retain precision without a JS
// floating-point round trip. Projection alone decodes that text locally.
export const canonicalResponseColumns = sql`response.id, response.surface, response.path, response.request, response.body::text as body,
  response.http_status as "httpStatus", response.diagnostic, response.received_at::text as "receivedAt"`;
const object = (v: unknown): Record<string, unknown> | null => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;

/** Only references/settlement metadata are added to published evidence. Bodies
 * remain in the immutable canonical response rows, never in browser props. */
export function parseCanonicalPin(value: unknown): CanonicalPin {
  const pin = object(value);
  if (pin?.version !== 1 || !isOpportunityUuid(pin.acquisitionId) || !Array.isArray(pin.responseIds) ||
    !pin.responseIds.length || !pin.responseIds.every(isOpportunityUuid) || new Set(pin.responseIds).size !== pin.responseIds.length ||
    !["partial", "complete"].includes(String(pin.status)) || typeof pin.queryVersion !== "number" ||
    !(pin.diagnostic === null || typeof pin.diagnostic === "string") || !object(pin.progress)) throw new Error("Invalid canonical publication");
  return pin as CanonicalPin;
}

/** GraphQL field names are translated only for the existing UI projector. The
 * original response is never transformed for storage. */
function snake(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(snake);
  const record = object(value);
  return record ? Object.fromEntries(Object.entries(record).map(([key, v]) => [key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase(), snake(v)])) : value;
}

export function projectCanonicalEnrichment(publication: CanonicalPublication, businessId: string, complete: EvidenceProjection = false, reportDetails = false, preserveUnidentifiedPeople = false): EnrichmentEvidence & { canonical: CanonicalPin } {
  const observations: EnrichmentObservation[] = [], limitations = new Set<string>();
  if (publication.pin.status !== "complete") limitations.add("Middesk acquisition is incomplete");
  if (publication.pin.diagnostic) limitations.add("Some Middesk retrievals failed or were interrupted");
  for (const response of publication.responses) {
    if (response.diagnostic || !response.httpStatus || response.httpStatus < 200 || response.httpStatus >= 300) continue;
    const envelope = object(typeof response.body === "string" ? JSON.parse(response.body) : response.body);
    let business: Record<string, unknown> | null;
    if (response.surface === "graphql") {
      business = object(object(envelope?.data)?.business);
      if (!business || business.id !== businessId || [business.externalId, business.uniqueExternalId].some(v => v != null && v !== `tennickels-enrichment:${publication.pin.acquisitionId}`)) continue;
      business = structuredClone(business);
      // Retain the full error envelope in canonical storage. For direct facts,
      // omit affected top-level fields; unlocated errors make this page unusable.
      if (envelope?.errors != null) {
        if (!Array.isArray(envelope.errors)) continue;
        let unlocated = false;
        for (const error of envelope.errors) {
          const path = object(error)?.path;
          if (!Array.isArray(path) || path[0] !== "business" || typeof path[1] !== "string" || ["id", "externalId", "uniqueExternalId"].includes(path[1])) { unlocated = true; break; }
          delete business[path[1]];
        }
        if (unlocated) continue;
      }
      for (const [key, kind] of [["names", "name"], ["addresses", "address"], ["people", "person"], ["registrations", "registration"]] as const) {
        if (business[key] != null) {
          const nodes = object(business[key])?.nodes;
          if (complete && !Array.isArray(nodes)) limitations.add(malformedObservations[kind]);
          business[key] = preserveUnidentifiedPeople && kind === "person" && !Array.isArray(nodes) ? [{}] : nodes;
        }
      }
      business = object(snake(business));
      const formation = object(business?.formation);
      if (formation) business!.formation = { ...formation, formation_state: formation.state, formation_date: formation.date };
    } else {
      business = envelope?.object === "business" && envelope.id === businessId ? envelope : null;
    }
    if (!business) continue;
    if (hasMalformedIndustryClassification(business.industry_classification)) limitations.add(malformedClassification);
    const safe = object(decodeEnrichmentBody(JSON.stringify(business)));
    if (!safe) continue;
    const projected = normalizeEvidence(safe, 2, complete, preserveUnidentifiedPeople);
    if (reportDetails && Array.isArray(safe.addresses)) {
      for (const rawAddress of safe.addresses) {
        const address = object(rawAddress);
        if (typeof address?.id !== "string" || typeof address.registered_agent_name !== "string") continue;
        const observation = projected.observations.find(o => o.kind === "address" && o.providerId === address.id);
        if (observation) observation.attributes.reported_agent_name = address.registered_agent_name;
      }
    }
    projected.limitations.forEach(l => limitations.add(l));
    const provenance = { surface: response.surface, responseId: response.id };
    observations.push(...projected.observations.map(o => ({ ...o, provenance })));
    // Keep registration associations; the resolver decides supported field roles.
    for (const raw of Array.isArray(safe.registrations) ? safe.registrations : []) {
      const registration = object(raw); if (!registration) continue;
      for (const address of Array.isArray(registration.addresses) ? registration.addresses : []) {
        if (typeof address !== "string" || typeof registration.id !== "string") continue;
        observations.push({ kind: "address", attributes: { full_address: address, registration_id: registration.id }, sources: [], provenance });
      }
      if (complete && registration.officers != null && !Array.isArray(registration.officers)) limitations.add(malformedObservations.registered_role);
      const roles: [unknown, string][] = [[registration.registered_agent, "Registered agent"],
        ...(Array.isArray(registration.officers) ? registration.officers.map((v): [unknown, string] => [v, "Officer"]) : [])];
      for (const [rawRole, role] of roles) {
        const person = object(rawRole), name = typeof rawRole === "string" ? rawRole : person?.name;
        if (typeof name !== "string") {
          const absentAgent = role === "Registered agent" && person && Object.keys(person).length === 0;
          if (complete && !absentAgent && (rawRole != null || role === "Officer")) limitations.add(malformedObservations.registered_role);
          continue;
        }
        const attributes: EnrichmentObservation["attributes"] = { name, role };
        for (const key of ["id", "state", "file_number", "source"]) if (typeof registration[key] === "string") attributes[key === "id" ? "registration_id" : key] = registration[key];
        if (complete && (person?.title != null && typeof person.title !== "string" || person?.roles != null && (!Array.isArray(person.roles) || person.roles.some(v => typeof v !== "string")))) limitations.add(malformedObservations.registered_role);
        // Display-only extension: never enabled by publisher/resolver consumers.
        if (reportDetails && role === "Registered agent" && typeof person?.address === "string") attributes.reported_address = person.address;
        if (typeof person?.title === "string") attributes.title = person.title;
        if (Array.isArray(person?.roles)) attributes.titles = person.roles.filter((v): v is string => typeof v === "string");
        observations.push({ kind: "registered_role", attributes, sources: [], provenance });
      }
    }
  }
  if (!complete && observations.length > 200) limitations.add("Observation limit reached");
  // A bounded UI view is a consumer, never the retained record or AI boundary.
  const result = readEnrichmentEvidence({ version: 2, observations, limitations: [...limitations], peopleEvidenceComplete: retainedPeopleEvidenceComplete(publication, businessId) }, complete)!;
  while (!complete && Buffer.byteLength(JSON.stringify({ ...result, canonical: publication.pin })) > 240 * 1024 && result.observations.length) {
    result.observations.pop();
    if (!result.limitations.includes("Observation limit reached")) result.limitations.push("Observation limit reached");
  }
  return { ...result, canonical: publication.pin };
}

/** Classify only the immutable publication, before any presentation budget.
 * This projection never becomes persisted evidence, Working Values or a DTO.
 * Incomplete/semantically unavailable evidence takes precedence over emptiness.
 */
export function classifyCanonicalEnrichment(publication: CanonicalPublication, businessId: string): "completed" | "partial" | "no_result" {
  const evidence = projectCanonicalEnrichment(publication, businessId, "outcome");
  if (evidence.limitations.length) return "partial";
  const usable = evidence.observations.some(o => Object.entries(o.attributes).some(([key, value]) =>
    !["submitted", "created_at", "updated_at"].includes(key) &&
    !(o.kind === "classification" && key === "status") &&
    (typeof value === "string" ? !!value.trim() : Array.isArray(value) ? value.some(v => !!v.trim()) : true)));
  return usable ? "completed" : "no_result";
}

/** Report values keep 851's bounds; research notices use pre-display semantics.
 * Never pass the outcome projection's unbounded values to report consumers.
 */
export function projectCanonicalReports(publication: CanonicalPublication, businessId: string) {
  const evidence = projectCanonicalEnrichment(publication, businessId, true, true);
  const semantic = projectCanonicalEnrichment(publication, businessId, "outcome", true);
  const displayLimitedKinds = [...new Set(semantic.observations.map(o => o.kind))].filter(kind =>
    JSON.stringify(evidence.observations.filter(o => o.kind === kind)) !== JSON.stringify(semantic.observations.filter(o => o.kind === kind)));
  return { evidence: { ...evidence, limitations: semantic.limitations }, displayLimitedKinds };
}
