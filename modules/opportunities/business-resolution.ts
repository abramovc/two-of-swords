import { selectedOwnerDefaults } from "./owner-defaults";
import { FISERV_US_STATE_OPTIONS } from "@/modules/applications/fiserv-v2-field-contract";
import { boundedActivityText, malformedClassification, malformedObservations, type EnrichmentEvidence, type EnrichmentObservation as Observation } from "./enrichment-view";
import type { OpportunityField, OpportunityFieldId } from "./reference";
import { normalizeOpportunityValue } from "./working-state";
import { businessSources, type BusinessSupport } from "./business-source";
import { mccFromNaics } from "./naics-mcc";

type Proposal = { id: OpportunityFieldId; field: OpportunityField; explanation: string };
const text = (v: unknown) => typeof v === "string" ? v.trim() : "";
const strings = (v: unknown): string[] => Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
const key = (v: unknown) => text(v).toUpperCase().replace(/[.,]/g, "").replace(/\s+/g, " ");
const states = new Set(FISERV_US_STATE_OPTIONS.map(s => s.value));
const domestic = (o: Observation) => o.kind === "registration" && o.attributes.jurisdiction === "DOMESTIC" && (!o.attributes.country_code || o.attributes.country_code === "US");
const registrationMatch = (o: Observation, r: Observation) => !!r.providerId && (o.attributes.registration_id === r.providerId || o.sources.some(s => s.type === "registration" && s.id === r.providerId));

// Split unambiguous US addresses; otherwise retain the reported address text
// as an editable street value without inventing locality components.
function address(o: Observation) {
  const a = o.attributes;
  const parsed = text(a.full_address).match(/^(.+),\s*([^,]+),\s*([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/i);
  return [text(a.address_line1) ? [a.address_line1, a.address_line2].filter(Boolean).join(" ") : parsed?.[1] || text(a.full_address),
    text(a.city) || parsed?.[2], text(a.state) || parsed?.[3]?.toUpperCase(), text(a.postal_code) || parsed?.[4]].map(text);
}
function personName(o: Observation): [string, string] | null {
  const a = o.attributes, name = text(a.name);
  if (/\b(LLC|INC|CORP|COMPANY|TRUST|LTD|LP|LLP)\b/i.test(name)) return null;
  if (text(a.first_name) && text(a.last_name)) return [text(a.first_name), text(a.last_name)];
  const comma = name.match(/^([^,]+),\s*([^,]+)$/);
  if (comma) return [comma[2], comma[1]];
  const parts = name.split(/\s+/);
  return parts.length === 2 && parts.every(p => /^[\p{L}'’-]+$/u.test(p)) ? [parts[0], parts[1]] : null;
}
const personKey = (o: Observation) => { const n = personName(o); return n ? n.map(key).join("|") : key(o.attributes.name); };
const titles = (o: Observation) => [...strings(o.attributes.titles), text(o.attributes.title)].map(key).filter(Boolean);
const uboTitles = new Set(["UBO", "ULTIMATE BENEFICIAL OWNER", "BENEFICIAL OWNER"]);
const ownershipTitles = new Set(["MEMBER", "MANAGING MEMBER", "PARTNER", "GENERAL PARTNER", "LIMITED PARTNER", "OWNER"]);
function ownershipRole(role: string, registration: Observation) {
  const entity = key(registration.attributes.entity_type);
  return role === "OWNER" || (["MEMBER", "MANAGING MEMBER"].includes(role) && /LLC|LIMITED LIABILITY/.test(entity)) ||
    (["PARTNER", "GENERAL PARTNER", "LIMITED PARTNER"].includes(role) && /PARTNERSHIP|^LL?P$/.test(entity));
}

/** Finite Business projection. Unmarked records retain their original Owner rules.
 * Missing/error/truncated evidence cannot establish absence or hide a conflict. */
export function resolveBusinessValues(evidence: EnrichmentEvidence, selectedAddress?: string, ownerDefaultsVersion?: 2): Proposal[] {
  if (evidence.version !== 2 || evidence.limitations.includes("Observation limit reached")) return [];
  const observations = evidence.observations.filter(o => o.attributes.submitted !== true);
  const registrations = observations.filter(o => o.kind === "registration");
  const candidates = new Map<OpportunityFieldId, { value: NonNullable<OpportunityField["value"]>; observations: Observation[]; qualification: Observation[]; rule: BusinessSupport["rule"]; fallback: string }[]>();
  function add(id: OpportunityFieldId, raw: unknown, support: Observation[], rule: BusinessSupport["rule"] = "direct", fallback = "Business record", qualification: Observation[] = []) {
    if (!text(raw)) return;
    let value;
    try { value = normalizeOpportunityValue(id, text(raw)); } catch { return; }
    if (value == null) return;
    candidates.set(id, [...(candidates.get(id) ?? []), { value, observations: support, qualification, rule, fallback }]);
  }
  for (const o of observations) {
    const a = o.attributes;
    if (o.kind === "name") {
      if (a.type === "legal") add("business_legal_name", a.name, [o]);
      if (a.type === "dba") add("business_dba", a.name, [o]);
    }
    if (o.kind === "formation") {
      add("company_structure", a.entity_type, [o]);
      add("state_filed", a.formation_state, [o]);
      add("business_start_date", a.formation_date, [o], "registration");
    }
    if (domestic(o)) {
      add("state_filed", a.state, [o]);
      add("company_structure", a.entity_type, [o]);
      add("business_start_date", a.registration_date, [o], "registration");
    }
    if (o.kind === "website") add("business_website", a.url, [o], "direct", "Business website");
    if (o.kind === "email") add("business_email", a.email, [o], "direct", "Business contact");
    if (o.kind === "phone") add("business_phone", a.phone, [o], "direct", "Business contact");
  }
  // Choose a coherent tuple for each role. Registry/mailing/agent addresses are
  // useful legal defaults; they are not evidence of physical business operations.
  const sites = new Map<string, Observation[]>();
  const byProviderId = new Map<string, Observation[]>();
  const allAddresses = evidence.observations.filter(o => o.kind === "address");
  for (const o of allAddresses) {
    if (o.providerId) byProviderId.set(o.providerId, [...(byProviderId.get(o.providerId) ?? []), o]);
    const parts = address(o);
    if (!parts.some(Boolean) || parts[2] && !states.has(parts[2])) continue;
    const site = parts.map(key).join("|");
    sites.set(site, [...(sites.get(site) ?? []), o]);
  }
  const byStreet = new Map<string, Observation[]>();
  for (const site of sites.values()) {
    const street = key(address(site[0])[0]);
    byStreet.set(street, [...(byStreet.get(street) ?? []), ...site]);
  }
  const ranked = [...sites.entries()].map(([identity, site]) => {
    const parts = address(site[0]);
    const related = (byStreet.get(key(parts[0])) ?? []).filter(o => site.includes(o) ||
      key(address(o)[0]) === key(parts[0]) && address(o).every((v, i) => !v || !parts[i] || key(v) === key(parts[i])));
    const labels = related.flatMap(o => [...strings(o.attributes.labels), ...o.sources.flatMap(s => s.labels ?? [])]).map(l => key(l).replace(/_/g, " "));
    // Input echoes carry selected/legal identity, not an independently reported
    // physical role. A retrieved registration may independently supply that role.
    const physicalLabels = site.flatMap(o => [
      ...(o.attributes.submitted !== true ? strings(o.attributes.labels) : []),
      ...o.sources.filter(source => source.type === "registration" && registrations.some(r => r.providerId === source.id)).flatMap(source => source.labels ?? []),
    ]).map(l => key(l).replace(/_/g, " "));
    // Keep negative/conflicting representations by provider ID even when their
    // address is different, partial, or unusable as a candidate tuple.
    const sameIdentity = site.flatMap(o => o.providerId ? byProviderId.get(o.providerId) ?? [] : []);
    const identityConflict = sameIdentity.some(o => address(o).some((v, i) => v && parts[i] && key(v) !== key(parts[i])));
    const guards = [...related, ...sameIdentity];
    const agentLabels = guards.flatMap(o => [...strings(o.attributes.labels), ...o.sources.flatMap(source => source.labels ?? [])]).map(l => key(l).replace(/_/g, " "));
    const selected = !!selectedAddress && key(parts.join(", ")) === key(selectedAddress);
    const agent = guards.some(o => o.attributes.is_registered_agent === true) || agentLabels.some(l => ["REGISTERED AGENT", "INCORPORATION SERVICE"].includes(l));
    const operating = physicalLabels.some(l => ["PRINCIPAL", "PRINCIPAL ADDRESS", "BUSINESS", "BUSINESS ADDRESS", "OPERATING", "PHYSICAL"].includes(l));
    const primary = labels.includes("PRIMARY");
    const registry = site.some(o => o.sources.some(s => s.type === "registration") || o.attributes.registration_id);
    return { identity, site, parts, legalRank: selected ? 5 : labels.some(l => ["LEGAL", "LEGAL ADDRESS", "REGISTERED", "MAILING"].includes(l)) ? 4 : registry ? 3 : primary ? 2 : 1,
      businessRank: agent || identityConflict ? 0 : operating ? 2 : physicalLabels.includes("PRIMARY") ? 1 : 0 };
  });
  for (const [role, ids] of [
    ["legalRank", ["legal_address", "legal_city", "legal_state", "legal_zip"]],
    ["businessRank", ["business_address", "business_city", "business_state", "business_zip"]],
  ] as const) {
    const best = ranked.filter(s => s[role] > 0).sort((a, b) => b[role] - a[role] || b.parts.filter(Boolean).length - a.parts.filter(Boolean).length || a.identity.localeCompare(b.identity))[0];
    if (!best) continue;
    const support = [...best.site, ...registrations.filter(r => best.site.some(o => registrationMatch(o, r)))];
    ids.forEach((id, index) => add(id, best.parts[index], support, "merchant-address"));
  }
  const classifications = observations.filter(o => o.kind === "classification");
  // Reported activities remain useful even when a classification code/status is
  // incomplete. MCC resolution retains its independent supported-code contract.
  const descriptions = classifications.filter(o => text(o.attributes.name));
  const activities = [...new Set(descriptions.map(o => text(o.attributes.name)))].sort();
  if (activities.length) add("products_services_sold", boundedActivityText(activities.join("; ")), descriptions, "classification", "Business classification");
  if (!evidence.limitations.some(l => ["Industry classification is incomplete", malformedClassification].includes(l))) {
    const complete = classifications.filter(o => !o.attributes.status || o.attributes.status === "completed");
    const explicit = complete.flatMap(o => strings(o.attributes.mcc_codes));
    if (explicit.length) {
      // A malformed or disagreeing explicit code is not permission to choose a
      // convenient valid code or fall back to NAICS.
      try {
        const codes = explicit.map(code => normalizeOpportunityValue("business_industry", code));
        if (codes.every(Boolean) && new Set(codes).size === 1) add("business_industry", explicit[0], complete, "direct", "Business classification");
      } catch { /* Insufficient explicit classification. */ }
    }
    else {
      const code = complete.every(o => strings(o.attributes.naics_codes).length) ? mccFromNaics(complete.flatMap(o => strings(o.attributes.naics_codes)), complete.every(o => o.attributes.status === "completed") ? complete.map(o => text(o.attributes.name)) : []) : null;
      if (code) add("business_industry", code, complete, "naics-v2", "Derived from NAICS");
    }
  }

  const people = observations.filter(o => o.kind === "person" && personName(o));
  const owners = new Map<string, { person: Observation; support: Observation[]; titles: string[]; ubo: boolean }>();
  // One provider identity cannot become two owners through conflicting names.
  // Withhold selection/count while this contradiction remains; other fields
  // can still resolve independently.
  const identityConflict = people.some(p => people.some(other =>
    p.providerId && p.providerId === other.providerId && personKey(p) !== personKey(other)));
  for (const person of identityConflict ? [] : people) {
    const matching = observations.filter(o => o.kind === "registered_role" && o.attributes.role !== "Registered agent" && personKey(o) === personKey(person) &&
      registrations.some(r => registrationMatch(person, r) && registrationMatch(o, r) && titles(o).some(t => ownershipRole(t, r))));
    const ubo = titles(person).some(t => uboTitles.has(t));
    const roles = matching.flatMap(o => titles(o).filter(t => ownershipTitles.has(t) && registrations.some(r => registrationMatch(o, r) && ownershipRole(t, r))));
    if (!ubo && !roles.length) continue;
    const identity = personKey(person), prior = owners.get(identity);
    // REST enriches contacts while GraphQL carries registration links. Join
    // complementary observations only when the name has one provider identity.
    const samePerson = people.filter(p => personKey(p) === identity);
    if (new Set(samePerson.flatMap(p => p.providerId ? [p.providerId] : [])).size > 1) continue;
    const support = [...samePerson, ...matching, ...registrations.filter(r => matching.some(o => registrationMatch(o, r)))];
    const preferred = [...samePerson].sort((a, b) => Number(!!b.attributes.first_name) - Number(!!a.attributes.first_name) || text(a.attributes.name).localeCompare(text(b.attributes.name)))[0];
    owners.set(identity, { person: preferred, support: [...(prior?.support ?? []), ...support],
      titles: [...new Set([...(prior?.titles ?? []), ...(ubo ? titles(person).filter(t => uboTitles.has(t)) : roles)])].sort(), ubo: ubo || !!prior?.ubo });
  }
  // A sole owner or sole explicitly identified UBO can fill the primary slot.
  // Peer members never acquire primacy through alphabetical/provider ordering.
  const qualified = [...owners.entries()].sort(([a, x], [b, y]) => Number(y.ubo) - Number(x.ubo) || a.localeCompare(b));
  const ubos = qualified.filter(([, o]) => o.ubo);
  const primary = qualified.length === 1 ? qualified[0][1] : ubos.length === 1 ? ubos[0][1] : undefined;
  if (qualified.length > 1)
    add("has_additional_owners_25_pct", "Yes", qualified.flatMap(([, o]) => o.support), "ownership", "Ownership record");
  if (primary) {
    const name = personName(primary.person)!;
    add("owner_first_name", name[0], primary.support, "ownership", "Ownership record");
    add("owner_last_name", name[1], primary.support, "ownership", "Ownership record");
    const title = primary.ubo ? "Beneficial Owner" : primary.titles.includes("MANAGING MEMBER") ? "Managing Member" : primary.titles[0].toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
    add("owner_title", title, primary.support, "ownership", "Ownership record");
    for (const [id, attribute] of [["owner_email", "emails"], ["owner_phone", "phones"]] as const)
      for (const contact of primary.support.filter(o => o.kind === "person"))
        for (const value of strings(contact.attributes[attribute]))
          add(id, value, [contact], "ownership", "Business contact", primary.support);
    // No reported percentage is exposed by the current Person contract. Never
    // infer one from UBO, title, count, or the additional-owner working value.
  }
  // A sole principal is a provisional name/title default only. Any stronger
  // ownership signal, even one that cannot be resolved coherently, blocks fallback.
  const stronger = observations.some(o => ["person", "registered_role"].includes(o.kind) && titles(o).some(t => uboTitles.has(t) || ownershipTitles.has(t)));
  const completePeople = !evidence.limitations.some(l => ["Middesk acquisition is incomplete", "Some Middesk retrievals failed or were interrupted", "Some observations were malformed", malformedObservations.person, malformedObservations.registered_role, malformedObservations.registration].includes(l)) &&
    observations.filter(o => o.kind === "person").every(personName);
  // Keep roles whose names cannot be split: unresolved identity is not proof
  // that a competing principal is absent. personKey retains their literal name.
  const principalRoles = observations.filter(o => o.kind === "registered_role" && key(o.attributes.role) !== "REGISTERED AGENT" && titles(o).some(t => ["MANAGER", "OFFICER"].includes(t)));
  if (!primary && completePeople && !identityConflict && !stronger && people.length && new Set([...people, ...principalRoles].map(personKey)).size === 1 &&
    new Set(people.flatMap(p => p.providerId ? [p.providerId] : [])).size <= 1) {
    const person = [...people].sort((a, b) => Number(!!b.attributes.first_name) - Number(!!a.attributes.first_name) || text(a.attributes.name).localeCompare(text(b.attributes.name)))[0];
    const roles = observations.filter(o => o.kind === "registered_role" && key(o.attributes.role) !== "REGISTERED AGENT" && personKey(o) === personKey(person) &&
      registrations.some(r => people.some(p => registrationMatch(p, r)) && registrationMatch(o, r)));
    const literalTitles = (o: Observation) => [...strings(o.attributes.titles), text(o.attributes.title)].filter(Boolean);
    const roleTitles = roles.flatMap(literalTitles);
    const reported = roleTitles.length ? roleTitles : people.flatMap(literalTitles);
    const normalized = [...new Set([...roleTitles, ...people.flatMap(literalTitles)].map(key))];
    if (normalized.length === 1 && ["MANAGER", "OFFICER"].includes(normalized[0])) {
      const name = personName(person)!;
      const support = [...people, ...roles, ...registrations.filter(r => roles.some(o => registrationMatch(o, r)))];
      add("owner_first_name", name[0], support, "principal", "Business record");
      add("owner_last_name", name[1], support, "principal", "Business record");
      add("owner_title", [...reported].sort()[0], support, "principal", "Business record");
    }
  }
  if (ownerDefaultsVersion === 2) {
    // Keep the original rules for every unmarked (pre-966) Opportunity, even
    // one whose first publication has not settled yet.
    for (const id of ["owner_first_name", "owner_last_name", "owner_title"] as const) candidates.delete(id);
    const selected = selectedOwnerDefaults(evidence);
    for (const id of ["owner_email", "owner_phone"] as const) {
      // Existing contact rules must never attach another selected person's data.
      if (!selected || candidates.get(id)?.some(c => c.observations.some(o => !selected.observations.includes(o)))) candidates.delete(id);
    }
    if (selected) for (const [id, field] of [["owner_first_name", selected.first], ["owner_last_name", selected.last], ["owner_title", selected.title]] as const)
      if (field) add(id, field.value, field.support, "principal", "Business record");
  }
  const result: Proposal[] = [];
  for (const [id, values] of candidates) {
    if (new Set(values.map(v => key(String(v.value)))).size !== 1) continue;
    values.sort((a, b) => businessSources(b.observations).length - businessSources(a.observations).length || String(a.value).localeCompare(String(b.value)));
    const support = values.flatMap(v => v.observations), { rule, fallback } = values[0];
    const sources = rule === "naics-v2" ? [fallback] : businessSources(support);
    if (!sources.length) sources.push(fallback);
    const responseIds = [...new Set(support.flatMap(o => o.provenance ? [o.provenance.responseId] : []))].sort();
    // Ownership qualification is retained separately; it must not lend its SOS
    // attribution to a contact value present only in another response.
    const qualificationResponseIds = [...new Set(values.flatMap(v => v.qualification).flatMap(o => o.provenance ? [o.provenance.responseId] : []))].sort();
    const qualifications = [
      ...((rule === "principal" || id === "has_additional_owners_25_pct") ? ["Ownership unconfirmed"] : []),
      ...(rule === "merchant-address" && support.some(o => o.attributes.is_registered_agent === true) ? ["Address role conflict"] : []),
      ...(support.some(o => key(o.attributes.status) === "INACTIVE" || o.sources.some(s => key(s.status) === "INACTIVE")) ? ["Inactive registration"] : []),
    ];
    result.push({ id, field: { value: values[0].value, origin: { class: "provider", source: "Middesk" }, evidence: ["Middesk Business Enrichment"],
      businessSupport: { sources, responseIds, rule, ...(qualifications.length ? { qualifications } : {}), ...(qualificationResponseIds.length ? { qualificationResponseIds } : {}) } }, explanation: `${sources.join(" · ")}: ${rule === "naics-v2" ? "deterministic NAICS mapping v2" : id === "has_additional_owners_25_pct" ? "working assumption based on reported ownership roles" : rule === "ownership" ? "correlated ownership evidence" : rule === "principal" ? ownerDefaultsVersion === 2 ? "reported Person default; ownership unconfirmed" : "provisional principal; ownership unconfirmed" : "Business evidence"}${qualifications.length ? ` (${qualifications.join("; ")})` : ""}.` });
  }
  return result;
}
