import type { CanonicalPublication, CanonicalResponse } from "./middesk-evidence";

const object = (v: unknown): Record<string, unknown> | null => v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
const body = (r: CanonicalResponse) => object(typeof r.body === "string" ? JSON.parse(r.body) : r.body);
const successful = (r: CanonicalResponse) => !r.diagnostic && r.httpStatus === 200;

/** People report completeness, derived from the immutable publication. A completed
 * REST Business contains People independently of the optional GraphQL core.
 * An unfinished People/registration connection remains visibly incomplete,
 * independently of first-Person editable defaults.
 * Never change acquisition status, versions, responses or the publication pin. */
export function retainedPeopleEvidenceComplete({ pin, responses }: CanonicalPublication, businessId: string): boolean {
  const connections = object(pin.progress.connections);
  const people = object(connections?.people);
  if (people && people.complete !== true) return false;
  const relevant = responses.filter(r => r.surface === "graphql" && ["people", "registrations"].includes(String(r.request.connection)));
  if (relevant.some(r => !successful(r) || (body(r)?.errors != null && (!Array.isArray(body(r)?.errors) || (body(r)!.errors as unknown[]).length)))) return false;
  // Preserve existing complete snapshots, including v1. Partial snapshots need
  // positive, independently retained proof below, not absence of an error.
  if (pin.status === "complete") return true;
  const rest = object(pin.progress.restResponses), registrations = object(connections?.registrations);
  const restId = rest?.[`/v1/businesses/${businessId}`];
  const response = responses.find(r => r.id === restId && pin.responseIds.includes(r.id) && r.surface === "rest" && r.path === `/v1/businesses/${businessId}` && successful(r));
  const business = response && body(response);
  if (!business || business.object !== "business" || business.id !== businessId || !Array.isArray(business.people) ||
    [business.external_id, business.unique_external_id].some(id => id != null && id !== `tennickels-enrichment:${pin.acquisitionId}`) ||
    !Array.isArray(business.orders) || business.orders.length !== 1 ||
    object(business.orders[0])?.product !== "business_enrichment" || object(business.orders[0])?.status !== "completed") return false;
  if (registrations?.complete !== true || !Array.isArray(registrations.responseIds) || !registrations.responseIds.length ||
    new Set(registrations.responseIds).size !== registrations.responseIds.length) return false;
  let after: unknown = null;
  for (const [index, id] of registrations.responseIds.entries()) {
    const r = relevant.find(r => r.id === id && pin.responseIds.includes(r.id) && r.request.connection === "registrations" && successful(r));
    if (!r || object(r.request.variables)?.after !== after) return false;
    const business = object(object(body(r)?.data)?.business), page = object(business?.registrations), info = object(page?.pageInfo);
    if (business?.id !== businessId || [business.externalId, business.uniqueExternalId].some(id => id != null && id !== `tennickels-enrichment:${pin.acquisitionId}`) ||
      !Array.isArray(page?.nodes) || !info || info.hasNextPage !== (index < registrations.responseIds.length - 1)) return false;
    if (info.hasNextPage && (typeof info.endCursor !== "string" || !info.endCursor || info.endCursor === after)) return false;
    after = info.endCursor;
  }
  return true;
}
