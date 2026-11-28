import type { MiddeskSnapshot } from "./middesk-snapshot";
import "server-only";
import { middeskConfiguration, middeskConnection, type MiddeskAccess } from "./activation";
import { isOpportunityUuid } from "./intake";
import { completeActivityText, hasMalformedIndustryClassification, malformedClassification, malformedObservations, type EvidenceProjection, type EnrichmentEvidence, type EnrichmentObservation } from "./enrichment-view";

export type EnrichmentInput = { candidateReference: string; name: string; address: string };
export type EnrichmentProviderResult = {
  businessId?: string; orderId?: string; status?: string;
  diagnostic: "retrieved" | "pending" | "rejected" | "unexpected_status" | "unexpected_configuration" | "identity_unconfirmed" | "transport_unconfirmed" | "request_rejected";
  evidence?: EnrichmentEvidence;
};
export const enrichmentReference = (id: string) => `tennickels-enrichment:${id}`;
export function enrichmentConfigured() { return !!middeskConfiguration("enrichment"); }
const object = (v: unknown): Record<string, unknown> | null => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
const text = (v: unknown, limit = 500): string | undefined => typeof v === "string" && v.trim() && v.length <= limit ? v.trim() : undefined;
const uuid = (v: unknown) => isOpportunityUuid(v) ? v.toLowerCase() : undefined;
const sensitiveKey = /(?:^|_)(?:tin|ein|ssn|dob|date_of_birth|tax_id|taxpayer_id|tax_identification_number|social_security_number|bank_account|account_number|routing_number)(?:$|_)/i;

/** UI/provenance decoding, before finite evidence projection.
 * Excluded fields do not generate diagnostics, presence flags, or hashes. Error
 * bodies are never decoded.
 */
export function decodeEnrichmentBody(body: string): unknown {
  return JSON.parse(body, (key, value: unknown) => {
    if (sensitiveKey.test(key.replace(/([a-z])([A-Z])/g, "$1_$2"))) return undefined;
    // UUIDs and our opaque reference have defined non-tax semantics. Numeric
    // runs inside them must not destroy execution identity or source provenance.
    if ((key === "id" || key === "business_id") && uuid(value)) return value;
    // Secretary of State file numbers have known public registry semantics.
    if (key === "file_number" && typeof value === "string" && /^[A-Za-z0-9 .:/-]{1,160}$/.test(value)) return value;
    if ((key === "external_id" || key === "unique_external_id") && typeof value === "string" &&
        value.startsWith("tennickels-enrichment:") && uuid(value.slice("tennickels-enrichment:".length))) return value;
    // Exclude tax-number-shaped content even inside otherwise allowed text.
    if (typeof value === "string" && /(?:^|\D)(?:\d{2}-\d{7}|\d{3}-\d{2}-\d{4}|\d{9})(?:\D|$)/.test(value)) return undefined;
    return value;
  });
}
async function requestJson(path: string, method: "GET" | "POST", body: unknown, request: typeof fetch, access?: MiddeskAccess) {
  const { endpoint, key } = middeskConnection("enrichment", access);
  const response = await request(`${endpoint}${path}`, {
    method, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    await response.body?.cancel();
    // These explicit rejections do not authorize an automatic POST retry.
    return { rejected: [400, 401, 403, 422, 429].includes(response.status), value: null };
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Unavailable");
  const chunks: Uint8Array[] = []; let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 512 * 1024) throw new Error("Unavailable");
      chunks.push(value);
    }
  } finally { await reader.cancel(); }
  return { rejected: false, value: decodeEnrichmentBody(Buffer.concat(chunks).toString("utf8")) };
}
function referenceMatches(b: Record<string, unknown>, reference: string, required: boolean) {
  const identifiers = [b.external_id, b.unique_external_id].filter((v) => v != null);
  return (!required || identifiers.length > 0) && identifiers.every((v) => v === reference);
}
function orderFromBusiness(b: Record<string, unknown>, businessId: string) {
  if (!Array.isArray(b.orders)) return undefined;
  const orders = b.orders.map(object).filter((o) => o?.product === "business_enrichment");
  const order = orders.length === 1 ? orders[0] : null;
  return order && (order.business_id == null || order.business_id === businessId) ? uuid(order.id) : undefined;
}

/** Direct response is bound to this single claimed POST. Capture independent IDs
 * even when lifecycle/evidence is malformed; completion always requires GETs.
 */
export async function createEnrichment(id: string, input: EnrichmentInput, request: typeof fetch = fetch, access?: MiddeskAccess): Promise<EnrichmentProviderResult> {
  try {
    if (access && access.executionId !== id) throw new Error("Execution mismatch");
    const reference = enrichmentReference(id);
    const result = await requestJson("/businesses", "POST", {
      name: input.name, addresses: [{ full_address: input.address }],
      external_id: reference, unique_external_id: reference,
      orders: [{ product: "business_enrichment", subproducts: [] }],
    }, request, access);
    const b = object(result.value), businessId = uuid(b?.id);
    if (!b || b.object !== "business" || !businessId || !referenceMatches(b, reference, false))
      return { diagnostic: result.rejected ? "request_rejected" : "identity_unconfirmed" };
    return { businessId, orderId: orderFromBusiness(b, businessId), diagnostic: "pending" };
  } catch { return { diagnostic: "transport_unconfirmed" }; }
}

/** Recovery hints carry no authority. Unknown Businesses require authoritative
 * external-reference binding; known Businesses cannot be rebound to another ID.
 */
async function retrieveEnrichmentResource({ id, businessId, orderId, recoveryBusinessId }: {
  id: string; businessId: string | null; orderId: string | null; recoveryBusinessId?: string;
}, request: typeof fetch, access?: MiddeskAccess, proven?: MiddeskSnapshot["proven"]): Promise<EnrichmentProviderResult> {
  if (access && access.executionId !== id) return { diagnostic: "identity_unconfirmed" };
  let provenBusiness = businessId ?? undefined, provenOrder = orderId ?? undefined;
  try {
    const target = businessId ?? uuid(recoveryBusinessId);
    if (!target) return { diagnostic: "identity_unconfirmed" };
    const b = object((await requestJson(`/businesses/${target}`, "GET", null, request, access)).value);
    if (!b || b.object !== "business" || uuid(b.id) !== target || !referenceMatches(b, enrichmentReference(id), !businessId))
      return { diagnostic: "identity_unconfirmed" };
    provenBusiness = target;
    const foundOrder = orderFromBusiness(b, target);
    if (!foundOrder || (orderId && foundOrder !== orderId)) return { businessId: target, diagnostic: "identity_unconfirmed" };
    provenOrder = foundOrder;
    const o = object((await requestJson(`/businesses/${target}/orders/${foundOrder}`, "GET", null, request, access)).value);
    if (!o || o.object !== "order" || uuid(o.id) !== foundOrder || uuid(o.business_id) !== target || o.product !== "business_enrichment")
      return { businessId: target, orderId: foundOrder, diagnostic: "identity_unconfirmed" };
    if (!Array.isArray(b.orders) || b.orders.length !== 1 || !Array.isArray(o.subproducts) || o.subproducts.length || o.monitoring === true)
      return { businessId: target, orderId: foundOrder, diagnostic: "unexpected_configuration" };
    const status = ["created", "pending", "completed", "rejected", "approved", "audited"].includes(String(o.status)) ? String(o.status) : "unexpected";
    const ids = { businessId: target, orderId: foundOrder, status };
    if (status === "created" || status === "pending") return { ...ids, diagnostic: "pending" };
    if (status === "rejected") return { ...ids, diagnostic: "rejected" };
    if (status !== "completed") return { ...ids, diagnostic: "unexpected_status" };
    // Read evidence after proving terminal Order state, not a pre-completion
    // Business snapshot fetched while discovering the Order ID.
    const completed = object((await requestJson(`/businesses/${target}`, "GET", null, request, access)).value);
    if (!completed || completed.object !== "business" || uuid(completed.id) !== target ||
        !referenceMatches(completed, enrichmentReference(id), !businessId) ||
        !Array.isArray(completed.orders) || completed.orders.length !== 1 ||
        orderFromBusiness(completed, target) !== foundOrder || object(completed.orders[0])?.status !== "completed")
      return { ...ids, diagnostic: "identity_unconfirmed" };
    await proven?.({ businessId: target, orderId: foundOrder });
    return { ...ids, diagnostic: "retrieved", evidence: normalizeEvidence(completed) };
  } catch { return { businessId: provenBusiness, orderId: provenOrder, diagnostic: "transport_unconfirmed" }; }
}

const attributes = {
  name: ["name", "type"],
  formation: ["entity_type", "formation_date", "formation_state"],
  registration: ["name", "status", "sub_status", "status_details", "jurisdiction", "entity_type", "file_number", "state", "country_code", "registration_date", "source"],
  registered_role: ["name", "role", "title", "registration_id", "state", "file_number", "source"],
  address: ["full_address", "address_line1", "address_line2", "city", "state", "postal_code"],
  person: ["name", "first_name", "last_name"],
  email: ["email"], phone: ["phone"],
  website: ["url", "status", "title", "description"],
  classification: ["name", "sector", "status"],
} as const;
export function normalizeEvidence(b: Record<string, unknown>, version: 1 | 2 = 1, complete: EvidenceProjection = false, preserveUnidentifiedPeople = false): EnrichmentEvidence {
  const safeValue = (value: unknown) => text(value, complete === "outcome" ? Infinity : complete ? 2000 : 500);
  const limit = (n: number) => complete ? Infinity : n;
  const observations: EnrichmentObservation[] = [], limitations = new Set<string>();
  // Website facts remain available, but their defects cannot downgrade Business
  // completion or contaminate core report completeness. Display projection keeps
  // its existing warnings; canonical responses and publications are untouched.
  const note = (message: string, kind: EnrichmentObservation["kind"]) => {
    if (complete !== "outcome" || kind !== "website") limitations.add(message);
  };
  const malformed = (kind: EnrichmentObservation["kind"]) => note(version === 2 ? malformedObservations[kind] : "Some observations were malformed", kind);
  if (version === 2 && hasMalformedIndustryClassification(b.industry_classification)) limitations.add(malformedClassification);
  const add = (kind: EnrichmentObservation["kind"], value: unknown) => {
    if (observations.length >= limit(200)) { note("Observation limit reached", kind); return; }
    const source = object(value);
    if (!source) {
      if (value != null) malformed(kind);
      if (preserveUnidentifiedPeople && complete && version === 2 && kind === "person") observations.push({ kind, attributes: {}, sources: [] });
      return;
    }
    const values: EnrichmentObservation["attributes"] = {};
    const unavailableWebsite = version === 2 && kind === "website" &&
      (source.url == null || typeof source.url === "string" && !source.url.trim());
    if (unavailableWebsite) note("Business website is unavailable", kind);
    for (const key of [...attributes[kind], "created_at", "updated_at"] as string[]) {
      if (source[key] == null) continue;
      if (version === 2 && kind === "website" && typeof source[key] === "string" && !source[key].trim()) continue;
      const v = complete && version === 2 && kind === "classification" && key === "name" ? completeActivityText(source[key]) : safeValue(source[key]);
      if (v) values[key] = v; else malformed(kind);
    }
    if (typeof source.submitted === "boolean") values.submitted = source.submitted;
    if (version === 2 && kind === "address" && typeof source.is_registered_agent === "boolean") values.is_registered_agent = source.is_registered_agent;
    if (version === 2 && kind === "address") {
      for (const key of ["deliverable", "cmra"]) if (typeof source[key] === "boolean") values[key] = source[key];
      if (safeValue(source.property_type)) values.property_type = safeValue(source.property_type)!;
    }
    if (version === 2 && kind === "person") {
      for (const [key, property, field] of [["emails", "email_addresses", "email"], ["phones", "phone_numbers", "phone"]]) {
        if (complete === "outcome" && source[property] != null && !Array.isArray(source[property])) malformed(kind);
        const contacts = Array.isArray(source[property]) ? source[property] as unknown[] : [];
        if (contacts.length > limit(20)) note("Observation limit reached", kind);
        values[key] = contacts.slice(0, limit(20)).flatMap(v => {
          const c = object(v), value = safeValue(c?.[field]);
          if (complete === "outcome" && c?.submitted !== true && (!c || (c[field] != null && !value))) malformed(kind);
          return value && c?.submitted !== true ? [value] : [];
        });
      }
    }
    for (const key of kind === "person" ? ["titles"] : kind === "address" ? ["labels"] : kind === "classification" ? ["naics_codes", "mcc_codes"] : []) {
      if (source[key] == null) continue;
      if (!Array.isArray(source[key])) { malformed(kind); continue; }
      const items = source[key] as unknown[];
      if (items.length > limit(20)) note("Observation limit reached", kind);
      values[key] = items.slice(0, limit(20)).flatMap((v) => {
        const t = safeValue(key === "titles" ? object(v)?.title : v);
        if (!t && complete && version === 2 && (kind === "person" || complete === "outcome")) malformed(kind);
        return t ? [t] : [];
      });
    }
    // Metadata is explicitly projected. No free-form metadata or source payload.
    const sources: EnrichmentObservation["sources"] = [];
    if (Array.isArray(source.sources) && source.sources.length > limit(10)) note("Observation limit reached", kind);
    if (Array.isArray(source.sources)) for (const item of source.sources.slice(0, limit(10))) {
      const s = object(item), id = safeValue(s?.id), type = safeValue(s?.type), metadata = object(s?.metadata);
      if (!id || !type) { note("Some source references were malformed", kind); continue; }
      if (complete === "outcome" && metadata?.labels != null &&
        (!Array.isArray(metadata.labels) || metadata.labels.some(v => !safeValue(v)))) note("Some source references were malformed", kind);
      if (version === 2 && Array.isArray(metadata?.labels) && metadata.labels.length > limit(20)) note("Observation limit reached", kind);
      sources.push({ id, type, ...(safeValue(metadata?.state) ? { state: safeValue(metadata?.state) } : {}),
        ...(safeValue(metadata?.file_number) ? { fileNumber: safeValue(metadata?.file_number) } : {}),
        ...(safeValue(metadata?.status) ? { status: safeValue(metadata?.status) } : {}),
        ...(version === 2 && Array.isArray(metadata?.labels) ? { labels: metadata.labels.slice(0, limit(20)).flatMap(v => safeValue(v) ? [safeValue(v)!] : []) } : {}) });
    }
    if (source.sources != null && !Array.isArray(source.sources)) note("Some source references were malformed", kind);
    // An address-ID role/agent marker still constrains another representation
    // of that identity even when this response omits the address components.
    const addressRole = version === 2 && kind === "address" && safeValue(source.id) &&
      (typeof values.is_registered_agent === "boolean" || Array.isArray(values.labels) && values.labels.length > 0 || sources.some(source => source.labels?.length));
    // Retain an incomplete person as negative evidence rather than proving that
    // a usable person elsewhere is the sole principal.
    if (complete === "outcome" && kind === "person" &&
      ![values.name, values.first_name, values.last_name].some(v => typeof v === "string" && v.trim())) malformed(kind);
    if (!attributes[kind].some((key) => values[key] !== undefined) && !addressRole && !(complete && version === 2 && kind === "person")) return;
    observations.push({ kind, ...(safeValue(source.id) ? { providerId: safeValue(source.id) } : {}), attributes: values, sources });
  };
  const many = (key: string, kind: EnrichmentObservation["kind"]) => {
    if (b[key] == null) return;
    if (!Array.isArray(b[key])) {
      malformed(kind);
      if (preserveUnidentifiedPeople && complete && version === 2 && kind === "person") add(kind, {});
      return;
    }
    if (b[key].length > limit(100)) limitations.add("Observation limit reached");
    for (const item of b[key].slice(0, limit(100))) {
      if (item == null && complete && version === 2) {
        malformed(kind);
        if (preserveUnidentifiedPeople && kind === "person") add(kind, {});
      }
      else add(kind, item);
    }
  };
  many("names", "name"); add("formation", b.formation); many("registrations", "registration");
  many("addresses", "address"); many("people", "person"); add("website", b.website);
  if (version === 2) { many("email_addresses", "email"); many("phone_numbers", "phone"); }
  const classification = object(b.industry_classification);
  if (classification) {
    if (classification.status != null && classification.status !== "completed") limitations.add("Industry classification is incomplete");
    if (Array.isArray(classification.categories)) {
      if (classification.categories.length > limit(20)) limitations.add("Observation limit reached");
      for (const category of classification.categories.slice(0, limit(20))) {
        const fields = object(category);
        if (version === 2 && fields?.status != null && fields.status !== "completed") limitations.add("Industry classification is incomplete");
        add("classification", version === 2 && fields ? { ...fields, status: fields.status ?? classification.status } : category);
      }
    } else if (classification.categories != null) malformed("classification");
  } else if (b.industry_classification != null) malformed("classification");
  while (!complete && Buffer.byteLength(JSON.stringify(observations)) > 240 * 1024) {
    observations.pop(); limitations.add("Observation limit reached");
  }
  return { version, observations, limitations: [...limitations] };
}

/** Existing finite projection remains the only provider data exported to UI/history. */
export async function retrieveEnrichment(input: Parameters<typeof retrieveEnrichmentResource>[0], request: typeof fetch = fetch, access?: MiddeskAccess, proven?: MiddeskSnapshot["proven"]): Promise<EnrichmentProviderResult> {
  return retrieveEnrichmentResource(input, request, access, proven);
}
