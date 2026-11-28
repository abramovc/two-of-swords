import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { FISERV_MCC_OPTIONS } from "@/modules/applications/fiserv-mcc-options";
import { projectCanonicalEnrichment, type CanonicalResponse } from "@/modules/opportunities/middesk-evidence";
import { publishProviderValues } from "@/modules/opportunities/machine-working-state";
import { resolveBusinessValues } from "@/modules/opportunities/business-resolution";
import { malformedClassification, malformedObservations, readEnrichmentEvidence } from "@/modules/opportunities/enrichment-view";
import { projectOpportunityRow } from "@/modules/opportunities/reference";
import { mccFromNaics, NAICS_MCC } from "@/modules/opportunities/naics-mcc";
import { changeOpportunityField, effectiveOpportunityFields, parseOpportunityWorkingState, workingOpportunityReference, type OpportunityWorkingState } from "@/modules/opportunities/working-state";
import { projectOpportunityApplication } from "@/modules/opportunities/application-projection";
import { publishAvailableOpportunityValues } from "@/modules/opportunities/working-publication";
import type { OpportunityDb } from "@/modules/opportunities/queries";

const acquisitionId = randomUUID(), businessId = randomUUID(), registrationId = "11111111-1111-4111-8111-123456789abc";
const context = { intake: {}, creatorName: "Synthetic reviewer", creatorEmail: null };
const actor = { id: randomUUID(), name: "Synthetic reviewer" };
const source = { id: registrationId, type: "registration", metadata: { state: "DE" } };
const rest: CanonicalResponse = { id: randomUUID(), surface: "rest", path: `/v1/businesses/${businessId}`, request: {}, httpStatus: 200, diagnostic: null, receivedAt: "2026-10-03T12:00:00Z", body: {
  object: "business", id: businessId, names: [{ name: "Synthetic 802 LLC", type: "legal" }],
  formation: { entity_type: "LLC", formation_date: "2020-01-02" }, website: { url: "https://synthetic.example" },
  industry_classification: { status: "completed", categories: [{ name: "Veterinary services", naics_codes: ["541940"] }] },
  people: [{ name: "Rae Example", titles: [{ title: "Member" }], email_addresses: [{ email: "rae@example.test" }], phone_numbers: [{ phone: "602-555-0123" }] }],
  tin: { tin: "SENSITIVE_CANARY" },
} };
const graph = (data: Record<string, unknown>): CanonicalResponse => ({ ...rest, id: randomUUID(), surface: "graphql", path: "/graphql", body: { data: { business: { id: businessId, externalId: `tennickels-enrichment:${acquisitionId}`, ...data } } } });
const registration = { id: registrationId, name: "Synthetic 802 LLC", state: "DE", jurisdiction: "DOMESTIC", entityType: "LLC", registrationDate: "2020-01-02", source: "DE SOS", addresses: ["1 Synthetic St, Dover, DE 19901"], officers: [{ name: "Example, Rae", roles: ["Member"] }], registeredAgent: { name: "Agent Inc" } };
const person = { id: randomUUID(), name: "Rae Example", firstName: "Rae", lastName: "Example", titles: [{ title: "MEMBER" }], sources: [source], submitted: false };
const graphResponse = graph({ formation: { date: "2020-01-02", state: "DE", entityType: "LLC", sources: [source] }, registrations: { nodes: [registration] }, people: { nodes: [person] }, addresses: { nodes: [{ fullAddress: registration.addresses[0], labels: ["principal"], sources: [source] }] } });
function project(responses: CanonicalResponse[]) {
  return projectCanonicalEnrichment({ pin: { version: 1, acquisitionId, responseIds: responses.map(r => r.id), status: "complete", diagnostic: null, queryVersion: 1, progress: {} }, responses }, businessId);
}
const evidence = project([rest, graphResponse]);
// Legacy/unmarked compatibility; corrected defaults are proved in test-opportunity-owner-defaults.ts.
const resolve = (responses: CanonicalResponse[]) => Object.fromEntries(resolveBusinessValues(project(responses)).map(p => [p.id, p.field.value]));
const values = resolve([rest, graphResponse]);
assert.deepEqual(values, {
  business_legal_name: "Synthetic 802 LLC", company_structure: "LLC", business_start_date: "2020-01-02", business_website: "synthetic.example", state_filed: "DE",
  legal_address: "1 Synthetic St", legal_city: "Dover", legal_state: "DE", legal_zip: "19901", business_address: "1 Synthetic St", business_city: "Dover", business_state: "DE", business_zip: "19901", business_industry: "0742", products_services_sold: "Veterinary services",
  owner_first_name: "Rae", owner_last_name: "Example", owner_title: "Member", owner_email: "rae@example.test", owner_phone: "602-555-0123",
});
assert.deepEqual(resolve([graphResponse, rest]), values, "Page order cannot choose a different result");
assert.ok(!JSON.stringify(evidence).includes("SENSITIVE_CANARY"));
assert.equal(resolveBusinessValues({ ...evidence, version: 1 }).length, 0, "No 802 backfill of old publications");
assert.equal(resolveBusinessValues({ ...evidence, limitations: ["Observation limit reached"] }).length, 0);
for (const mcc of Object.values(NAICS_MCC)) assert.ok(FISERV_MCC_OPTIONS.some(o => o.value === mcc));
assert.equal(mccFromNaics(["812111", "812112"]), "7230");
for (const codes of [[], ["522320"], ["5419"], ["541940", "621210"], ["541940", "999999"]]) assert.equal(mccFromNaics(codes), null);
const explicit = structuredClone(rest);
const raw = explicit.body as { industry_classification: { status: string; categories: Record<string, unknown>[] } };
raw.industry_classification.categories[0].mcc_codes = ["8021"];
assert.equal(resolve([explicit]).business_industry, "8021");
raw.industry_classification.categories[0].mcc_codes = ["8021", "0742"];
assert.equal(resolve([explicit]).business_industry, undefined);
raw.industry_classification.categories[0].mcc_codes = ["8021", "invalid"];
assert.equal(resolve([explicit]).business_industry, undefined);
raw.industry_classification.status = "pending";
assert.equal(resolve([explicit]).business_industry, undefined);

// Malformed codes must survive both lossy canonical projection and persisted
// re-reading as a bounded diagnostic, including text the privacy decoder omits.
for (const [attribute, malformed] of [
  ["mcc_codes", ["0742", 42]], ["mcc_codes", "8021"], ["mcc_codes", 42],
  ["mcc_codes", "123456789"], ["mcc_codes", ["0742", null]], ["mcc_codes", ["0742", ""]],
  ["naics_codes", ["541940", 42]], ["naics_codes", "541940"], ["naics_codes", { code: "541940" }],
] as const) {
  const category = { name: "Synthetic classification", naics_codes: ["541940"], [attribute]: malformed };
  const badRest = { ...rest, body: { ...rest.body as Record<string, unknown>, industry_classification: { status: "completed", categories: [category] } } };
  const badGraph = graph({ industryClassification: { status: "completed", categories: [category] } });
  for (const response of [badRest, badGraph]) {
    const retained = JSON.stringify(response);
    const projected = project([response]);
    const reread = readEnrichmentEvidence(JSON.parse(JSON.stringify(projected)))!;
    assert.ok(reread.limitations.includes(malformedClassification));
    assert.ok(!resolveBusinessValues(reread).some(p => p.id === "business_industry"));
    assert.equal(JSON.stringify(response), retained, "Raw canonical response stays untouched");
  }
  const persisted = readEnrichmentEvidence({ version: 2, limitations: [], observations: [{ kind: "classification", attributes: category, sources: [] }] })!;
  assert.ok(persisted.limitations.includes(malformedClassification));
  assert.ok(!resolveBusinessValues(persisted).some(p => p.id === "business_industry"));
}

for (const role of ["Manager", "Officer", "Director", "Registered Agent"]) {
  const response = graph({ registrations: { nodes: [{ ...registration, officers: [{ name: person.name, roles: [role] }] }] }, people: { nodes: [{ ...person, titles: [{ title: role }] }] } });
  assert.equal(resolve([response]).owner_first_name, ["Manager", "Officer"].includes(role) ? "Rae" : undefined);
  assert.equal(resolve([response]).has_additional_owners_25_pct, undefined, `${role} is not ownership`);
}
const unrelated = graph({ registrations: { nodes: [registration] }, people: { nodes: [{ ...person, sources: [{ ...source, id: randomUUID() }] }] } });
assert.equal(resolve([unrelated]).owner_first_name, undefined);
const two = graph({ registrations: { nodes: [{ ...registration, officers: [...registration.officers, { name: "Ari Example", roles: ["Managing Member"] }] }] }, people: { nodes: [person, { ...person, id: randomUUID(), name: "Ari Example", firstName: "Ari", titles: [{ title: "Managing Member" }] }] } });
assert.equal(resolve([two]).has_additional_owners_25_pct, "Yes");
assert.equal(resolve([two]).owner_first_name, undefined, "Peer members have no arbitrary primary");
const ubo = graph({ people: { nodes: [{ ...person, id: randomUUID(), name: "Zoe Test", firstName: "Zoe", lastName: "Test", titles: [{ title: "UBO" }] }] } });
assert.equal(resolve([two, ubo]).owner_first_name, "Zoe");
assert.equal(resolve([two, ubo]).owner_ownership_pct, undefined);
const secondUbo = graph({ people: { nodes: [{ ...person, id: randomUUID(), name: "Uma Test", firstName: "Uma", lastName: "Test", titles: [{ title: "Ultimate Beneficial Owner" }] }] } });
assert.equal(resolve([ubo, secondUbo]).has_additional_owners_25_pct, "Yes");
const identityId = randomUUID();
const identityA = graph({ people: { nodes: [{ ...person, id: identityId, name: "Ari Example", firstName: "Ari", titles: [{ title: "UBO" }] }] } });
const identityB = graph({ people: { nodes: [{ ...person, id: identityId, name: "Zoe Different", firstName: "Zoe", lastName: "Different", titles: [{ title: "UBO" }] }] } });
for (const responses of [[identityA, identityB], [identityB, identityA], [identityA, identityB, secondUbo]]) {
  const result = resolve(responses);
  assert.ok(!Object.keys(result).some(id => id.startsWith("owner_") || id === "has_additional_owners_25_pct"), "Conflicting names on one provider person cannot select/count owners");
}
assert.equal(resolve([identityA, identityA]).owner_first_name, "Ari");
assert.equal(resolve([identityA, identityA]).has_additional_owners_25_pct, undefined, "Repeated evidence of one owner is not another owner");
for (const id of ["owner_email", "owner_phone"]) {
  const contact = resolveBusinessValues(evidence).find(p => p.id === id)!;
  assert.deepEqual(contact.field.businessSupport?.sources, ["Business contact"]);
  assert.deepEqual(contact.field.businessSupport?.responseIds, [rest.id], "Only the contact-bearing response supports the value");
  assert.deepEqual(contact.field.businessSupport?.qualificationResponseIds, [rest.id, graphResponse.id].sort(), "Ownership qualification remains separately inspectable");
  assert.equal(projectOpportunityRow(contact.id, "", contact.field).provenance.label, "Business contact");
}
const sourcedContact = { ...rest, body: { ...rest.body as Record<string, unknown>, people: [{ id: person.id, name: person.name,
  email_addresses: [{ email: "rae@example.test" }], sources: [source] }] } };
const directContact = resolveBusinessValues(project([sourcedContact, graphResponse])).find(p => p.id === "owner_email")!;
assert.deepEqual(directContact.field.businessSupport?.sources, ["DE SOS"], "Direct contact source attribution is preserved when actually present");
assert.deepEqual(directContact.field.businessSupport?.responseIds, [sourcedContact.id]);
const conflicts = graph({ registrations: { nodes: [{ ...registration, id: randomUUID(), state: "NY", registrationDate: "2021-02-03", addresses: ["2 Conflict St, Albany, NY 12201"] }] } });
for (const id of ["state_filed", "business_start_date"]) assert.equal(resolve([graphResponse, conflicts])[id], undefined);
const foreign = graph({ registrations: { nodes: [{ ...registration, id: randomUUID(), jurisdiction: "FOREIGN", state: "NY", registrationDate: "2021-02-03", addresses: ["2 Foreign St, Albany, NY 12201"] }] } });
assert.equal(resolve([graphResponse, foreign]).business_start_date, "2020-01-02");
assert.equal(resolve([graphResponse, foreign]).legal_state, "DE");
const partialAddress = graph({ registrations: { nodes: [{ ...registration, addresses: [] }] }, addresses: { nodes: [{ addressLine1: "1 Partial St", labels: ["principal"], sources: [source] }] } });
assert.equal(resolve([partialAddress]).legal_address, "1 Partial St");
assert.equal(resolve([partialAddress]).legal_city, undefined);

// Production-learned shapes with entirely synthetic identities/addresses. No
// retained customer payload or sensitive value is copied into these fixtures.
const merchantAddress = "42 Example Ave Ste 7, Chicago, IL 60601";
const agentAddress = "SYNTHETIC FORMATION CENTER, Dover, DE 19901";
const foreignId = randomUUID();
const merchantSource = { id: foreignId, type: "registration", metadata: { state: "IL", status: "inactive", labels: ["primary"] } };
const principalPerson = { id: randomUUID(), name: "Alex Sample", titles: [{ title: "MANAGER" }], submitted: false, sources: [merchantSource] };
const merchant = { fullAddress: merchantAddress, submitted: true, isRegisteredAgent: true, deliverable: true, propertyType: "COMMERCIAL", sources: [merchantSource] };
const agentSite = { fullAddress: agentAddress, isRegisteredAgent: false, deliverable: false, sources: [{ ...source, metadata: { state: "DE", labels: ["registered_agent"] } }] };
const foreignRegistration = { ...registration, id: foreignId, state: "IL", jurisdiction: "FOREIGN", status: "inactive", addresses: [merchantAddress], officers: [{ name: principalPerson.name, roles: ["Manager"] }] };
const deltaGraph = (addresses = [merchant, agentSite], people = [principalPerson], officers = foreignRegistration.officers) => graph({
  registrations: { nodes: [{ ...registration, addresses: [agentAddress], officers: [] }, { ...foreignRegistration, officers }] },
  addresses: { nodes: addresses }, people: { nodes: people }, industryClassification: null,
});
const deltaRest: CanonicalResponse = { ...rest, body: { object: "business", id: businessId,
  names: [{ name: "Synthetic Delta LLC", type: "legal" }],
  formation: { entity_type: "LLC", formation_date: "2020-01-02", formation_state: "DE" },
  website: { url: "", title: "", description: "", status: "offline", error: "discovery failed" },
  people: [{ name: "Alex Sample", titles: [{ title: "MANAGER" }], email_addresses: [{ email: "alex@example.test" }] }],
  industry_classification: { status: "completed", categories: [{ name: "Financial Transactions Processing, Reserve, and Clearinghouse Activities", naics_codes: ["522320"] }] },
} };
const deltaEvidence = project([deltaRest, deltaGraph()]);
const delta = resolveBusinessValues(deltaEvidence, merchantAddress);
const deltaValues = Object.fromEntries(delta.map(p => [p.id, p.field.value]));
assert.equal(Object.keys(deltaValues).length, 12);
assert.equal(deltaValues.legal_address, "42 Example Ave Ste 7");
assert.equal(deltaValues.business_address, undefined, "Agent flag does not establish physical operations");
assert.equal(deltaValues.legal_state, "IL");
assert.equal(deltaValues.state_filed, "DE");
assert.equal(deltaValues.owner_first_name, "Alex");
assert.equal(deltaValues.owner_last_name, "Sample");
assert.equal(deltaValues.owner_title, "Manager");
for (const id of ["business_industry", "owner_ownership_pct", "has_additional_owners_25_pct", "owner_email", "owner_phone", "legal_address_same_as_business", "business_website"])
  assert.equal(deltaValues[id], undefined, `${id} is not established by this evidence`);
assert.ok(deltaEvidence.limitations.includes("Business website is unavailable"));
assert.ok(!deltaEvidence.limitations.includes("Some observations were malformed"));
assert.deepEqual(resolveBusinessValues(readEnrichmentEvidence(deltaEvidence)!, merchantAddress), delta, "Qualifications and address metadata survive persisted reads");
assert.deepEqual(Object.fromEntries(resolveBusinessValues(project([deltaGraph(), deltaRest]), merchantAddress).map(p => [p.id, p.field.value])), deltaValues);
for (const id of ["owner_first_name", "owner_last_name", "owner_title"]) {
  const p = delta.find(p => p.id === id)!;
  assert.match(projectOpportunityRow(p.id, "", p.field).provenance.label, /IL SOS.*Ownership unconfirmed.*Inactive registration/);
}
assert.match(projectOpportunityRow("legal_address", "", delta.find(p => p.id === "legal_address")!.field).provenance.label, /Address role conflict/);
assert.ok(resolveBusinessValues(deltaEvidence).some(p => p.id === "legal_address"), "Received registry addresses remain useful without physical proof");
const labeledAgent = { ...merchant, sources: [{ ...merchantSource, metadata: { ...merchantSource.metadata, labels: ["registered_agent", "primary"] } }] };
const legalAgent = resolveBusinessValues(project([deltaGraph([labeledAgent, agentSite])]), merchantAddress);
assert.ok(legalAgent.some(p => p.id === "legal_address"));
assert.ok(!legalAgent.some(p => p.id === "business_address"));
const principalSite = { ...merchant, fullAddress: "9 Principal Rd, Dover, DE 19901", submitted: false, isRegisteredAgent: false, sources: [{ ...merchantSource, metadata: { ...merchantSource.metadata, labels: ["principal"] } }] };
const separate = resolveBusinessValues(project([deltaGraph([merchant, agentSite, principalSite])]), merchantAddress);
assert.equal(separate.find(p => p.id === "legal_address")?.field.value, "42 Example Ave Ste 7");
assert.equal(separate.find(p => p.id === "business_address")?.field.value, "9 Principal Rd");
const peerSite = { ...principalSite, fullAddress: "8 Competing Rd, Dover, DE 19901" };
const peers = [principalSite, peerSite];
assert.deepEqual(resolve([deltaGraph(peers)]), resolve([deltaGraph([...peers].reverse())]), "Stable address choice");
assert.equal(resolve([graph({ registrations: { nodes: [registration] } })]).legal_address, "1 Synthetic St", "Registry address is a useful legal default");
assert.equal(resolve([graph({ registrations: { nodes: [registration] } })]).business_address, undefined);
// 843 B correction: keep useful legal defaults while requiring a physical role
// beyond submitted input and retaining contradictory provider-identity evidence.
const physicalIds = ["business_address", "business_city", "business_state", "business_zip"];
const echo = { fullAddress: "1 Echo St, Dover, DE 19901", submitted: true, labels: ["primary"] };
const operatingAddress = { id: "same-address-id", fullAddress: "2 Operating St, Dover, DE 19901", labels: ["principal"] };
const agentAddressObservation = { id: "same-address-id", fullAddress: "1 Agent St, Dover, DE 19901", isRegisteredAgent: true };
const addressEvidence = (addresses: Record<string, unknown>[], includeRegistration = false) => project([graph({
  addresses: { nodes: addresses },
  ...(includeRegistration ? { registrations: { nodes: [{ ...registration, addresses: [], officers: [] }] } } : {}),
})]);
const addressValues = (addresses: Record<string, unknown>[], includeRegistration = false) => Object.fromEntries(resolveBusinessValues(addressEvidence(addresses, includeRegistration)).map(p => [p.id, p.field.value]));
for (const addresses of [
  [echo],
  [{ ...echo, labels: ["principal"] }],
  [{ ...echo, sources: [{ ...source, metadata: { state: "DE", labels: ["primary"] } }] }],
  [agentAddressObservation, operatingAddress],
  [{ ...agentAddressObservation, isRegisteredAgent: false }, operatingAddress],
  [{ id: "same-address-id", isRegisteredAgent: true }, operatingAddress],
  [{ id: "same-address-id", sources: [{ ...source, metadata: { labels: ["registered_agent"] } }] }, operatingAddress],
  [{ ...agentAddressObservation, fullAddress: operatingAddress.fullAddress }, operatingAddress],
  [{ ...agentAddressObservation, isRegisteredAgent: false, labels: ["registered_agent"] }, operatingAddress],
]) {
  for (const ordered of [addresses, [...addresses].reverse()]) {
    const result = addressValues(ordered);
    assert.ok(result.legal_address, "Submitted, agent and conflicting evidence retain a useful legal address");
    for (const id of physicalIds) assert.equal(result[id], undefined, `No physical ${id} from an input echo or contradictory identity`);
  }
}
for (const labels of [["primary"], ["principal"]]) {
  assert.equal(addressValues([{ ...echo, submitted: false, labels }]).business_address, "1 Echo St", "An independently reported physical role still populates");
  const sourcedEcho = { ...echo, labels: [], sources: [{ ...source, metadata: { state: "DE", labels } }] };
  assert.equal(addressValues([sourcedEcho], true).business_address, "1 Echo St", "A retrieved registration can independently establish an echoed address's role");
}
const independentPhysical = { id: "independent-address-id", fullAddress: "3 Separate Site, Dover, DE 19901", labels: ["physical"] };
assert.equal(addressValues([agentAddressObservation, operatingAddress, independentPhysical]).business_address, "3 Separate Site", "Conflicts do not cancel unrelated physical evidence");
const duplicatePhysical = addressValues([operatingAddress, { ...operatingAddress }]);
assert.equal(duplicatePhysical.business_address, "2 Operating St", "Consistent repeated provider identity remains usable");
const storedEcho = publishProviderValues(context, { fields: {} }, addressEvidence([echo]), randomUUID);
assert.equal(storedEcho.fields.legal_address?.current.value, "1 Echo St");
assert.equal(storedEcho.fields.business_address, undefined, "Echo cannot become a Working Value through machine publication");
const echoDraft = projectOpportunityApplication(context, storedEcho) as { business: Record<string, unknown> };
assert.deepEqual(echoDraft.business.legalAddress, { street: "1 Echo St", city: "Dover", state: "DE", zip: "19901" });
assert.equal(echoDraft.business.businessAddress, undefined);
const reportedAddress = readEnrichmentEvidence({ version: 2, limitations: [], observations: [{ kind: "address", attributes: { full_address: "Reported mailing location" }, sources: [] }] })!;
assert.equal(resolveBusinessValues(reportedAddress).find(p => p.id === "legal_address")?.field.value, "Reported mailing location");
assert.ok(!resolveBusinessValues(reportedAddress).some(p => p.id === "business_address"));
const otherPerson = { ...principalPerson, id: randomUUID(), name: "Sam Alternate" };
for (const people of [[principalPerson, otherPerson], [{ ...principalPerson, name: "Synthetic Agent LLC" }], [principalPerson, { ...principalPerson, name: "Conflicting Name" }]])
  assert.equal(resolve([deltaGraph(undefined, people)]).owner_first_name, undefined);
assert.equal(resolve([deltaGraph(undefined, [principalPerson], [{ name: principalPerson.name, roles: ["Manager", "Officer"] }])]).owner_first_name, undefined);
// An unsplittable registration-only name is still competing principal evidence.
// Do not interpret the finite name parser's limits as proof of a sole person.
for (const competitor of ["Sam Other", "Sam Jordan Other", "Other, Sam Jordan"]) {
  for (const role of ["Manager", "Officer"]) {
    const officers = [...foreignRegistration.officers, { name: competitor, roles: [role] }];
    for (const ordered of [officers, [...officers].reverse()]) {
      const response = deltaGraph(undefined, [principalPerson], ordered);
      const projected = project([response]);
      assert.ok(projected.observations.some(o => o.kind === "registered_role" && o.attributes.name === competitor));
      const result = resolveBusinessValues(projected);
      for (const id of ["owner_first_name", "owner_last_name", "owner_title", "has_additional_owners_25_pct"])
        assert.ok(!result.some(p => p.id === id), `Competing ${role} ${competitor} must block ${id}`);
      assert.equal(resolve([response, ubo]).owner_first_name, "Zoe", "Competing principals do not displace an explicit UBO");
    }
  }
}
assert.equal(resolve([deltaGraph(), ubo]).owner_first_name, "Zoe", "Explicit UBO takes precedence over provisional manager");
assert.equal(resolve([deltaGraph(undefined, [{ ...principalPerson, titles: [{ title: "Director" }] }])]).owner_first_name, undefined, "Conflicting person/registration roles stay unresolved");
for (const limitation of ["Middesk acquisition is incomplete", "Some Middesk retrievals failed or were interrupted", "Some observations were malformed"])
  assert.ok(!resolveBusinessValues({ ...deltaEvidence, limitations: [limitation] }, merchantAddress).some(p => p.id.startsWith("owner_")), "Partial retrieval cannot establish absence of stronger people evidence");
const classified = (status: unknown, categories: unknown[]) => ({ ...rest, body: { object: "business", id: businessId, industry_classification: { status, categories } } });
assert.equal(resolve([classified("completed", [{ name: "Document copying services", naics_codes: ["561439"] }])]).business_industry, "7338");
assert.equal(resolve([classified("completed", [{ name: "Sw im unrelated", naics_codes: ["561790"] }])]).business_industry, undefined);
for (const [codes, descriptions, expected] of [
  [["541110"], [], "8111"], [["541310", "541330"], [], "8911"], [["561720"], [], "7349"],
  [["561439"], ["Photocopying services"], "7338"], [["561790"], ["Swimming pool cleaning and maintenance services"], "7349"],
  [["561439"], ["Other Business Service Centers (including Copy Shops)"], null],
  [["561439"], ["No document copying services"], null], [["561439"], ["Document copying services and financial services"], null],
  [["561439"], ["Document copying services", "Unknown activity"], null],
  [["561439", "541110"], ["Document copying services"], null],
  [["522320"], ["Financial Transactions Processing, Reserve, and Clearinghouse Activities"], null],
] as const) assert.equal(mccFromNaics([...codes], [...descriptions]), expected);
for (const status of ["pending", "failed", undefined]) {
  const result = resolve([classified(status, [{ name: "Document copying services", naics_codes: ["561439"] }])]);
  assert.equal(result.products_services_sold, "Document copying services");
  assert.equal(result.business_industry, undefined);
}
assert.equal(resolve([classified("completed", [{ name: "Activity A" }, { name: "Activity B" }])]).products_services_sold, "Activity A; Activity B");
assert.equal(resolve([classified("completed", [{ name: "Activity A", status: "pending" }])]).products_services_sold, "Activity A");
for (const website of [null, {}, { url: null }, { url: "   ", title: "", description: "" }, { status: "offline" }]) {
  const projected = project([{ ...rest, body: { object: "business", id: businessId, website } }]);
  assert.ok(!projected.limitations.includes("Some observations were malformed"));
  assert.ok(!resolveBusinessValues(projected).some(p => p.id === "business_website"));
}
assert.ok(project([{ ...rest, body: { object: "business", id: businessId, website: { url: 42 } } }]).limitations.includes(malformedObservations.website));
const deltaContext = { ...context, selectedBusinessAddress: merchantAddress };
let deltaState = publishProviderValues(deltaContext, { fields: {} }, deltaEvidence, randomUUID);
assert.deepEqual(parseOpportunityWorkingState(deltaState), deltaState);
const deltaDraft = projectOpportunityApplication(deltaContext, deltaState) as { business: Record<string, unknown>; owners: Record<string, unknown>[] };
assert.equal(deltaDraft.business.legalAddressSameAsBusiness, undefined);
assert.ok(!JSON.stringify(deltaDraft).match(/ownershipPercent|signingAuthority|signer/i));
for (const fieldId of ["legal_address", "business_address", "owner_first_name", "products_services_sold"] as const) {
  deltaState = changeOpportunityField({ context: deltaContext, state: deltaState, actor, now: "2026-10-03T12:00:00Z", currentRevision: 0,
    request: { kind: "edit", fieldId, value: "", operationId: randomUUID(), expectedRevision: 0 } }).state;
}
deltaState = publishProviderValues(deltaContext, deltaState, deltaEvidence, randomUUID);
for (const fieldId of ["legal_address", "business_address", "owner_first_name", "products_services_sold"] as const) assert.equal(deltaState.fields[fieldId]?.current.value, null);

let state = publishProviderValues(context, { fields: {} }, evidence, randomUUID), revision = 0;
function edit(fieldId: Parameters<typeof changeOpportunityField>[0]["request"]["fieldId"], value: string) {
  const result = changeOpportunityField({ context, state, actor, now: "2026-10-03T12:00:00Z", currentRevision: revision,
    request: { kind: "edit", fieldId, value, operationId: randomUUID(), expectedRevision: revision } });
  state = result.state; if (result.changed) revision++; return result;
}
assert.deepEqual(parseOpportunityWorkingState(state), state);
assert.deepEqual(publishProviderValues(context, structuredClone(state), evidence, randomUUID), state, "Publication is idempotent");
let reference = workingOpportunityReference(context, state);
assert.equal(reference.Business.find(r => r.id === "legal_address")?.provenance.label, "DE SOS");
assert.equal(reference.Business.find(r => r.id === "business_industry")?.provenance.label, "Derived from NAICS");
assert.ok(reference.Business.findIndex(r => r.id === "legal_address") < reference.Business.findIndex(r => r.id === "business_address"));
edit("business_address", "Dormant human street");
edit("legal_address_same_as_business", "true");
assert.equal(effectiveOpportunityFields(context, state).business_address?.value, "1 Synthetic St");
assert.throws(() => edit("business_address", "Forbidden while inherited"));
edit("legal_address", "3 Human Legal St");
const draft = projectOpportunityApplication(context, state) as { business: Record<string, unknown> };
assert.deepEqual(draft.business.businessAddress, { street: "3 Human Legal St", city: "Dover", state: "DE", zip: "19901" });
assert.deepEqual(draft.business.legalAddress, draft.business.businessAddress);
assert.equal(draft.business.legalAddressSameAsBusiness, true);
edit("legal_address_same_as_business", "false");
assert.equal(projectOpportunityRow("legal_address_same_as_business", "", state.fields.legal_address_same_as_business!.history.at(-1)!.before.current).value, "Same as legal address", "History formats the actual previous source direction");
edit("legal_address_same_as_business", "true");
assert.equal(projectOpportunityRow("legal_address_same_as_business", "", state.fields.legal_address_same_as_business!.history.at(-1)!.before.current).value, "Different from legal address");
edit("legal_address_same_as_business", "false");
assert.equal(effectiveOpportunityFields(context, state).business_address?.value, "Dormant human street");
edit("legal_address", "");
state = publishProviderValues(context, state, evidence, randomUUID);
assert.equal(state.fields.legal_address?.current.value, null);
edit("owner_first_name", "Human");
edit("owner_email", "");
state = publishProviderValues(context, state, evidence, randomUUID);
assert.equal(state.fields.owner_first_name?.current.value, "Human");
assert.equal(state.fields.owner_email?.current.value, null);
reference = workingOpportunityReference(context, state);
assert.equal(reference.Owners[0].rows[0].provenance.label, "Human established");
const legacy: OpportunityWorkingState = { fields: {
  business_address: { current: { value: "Legacy street", origin: { class: "provider", source: "Middesk" } }, decision: null, history: [], alternatives: [] },
  legal_address_same_as_business: { current: { value: true, origin: { class: "internal", actorName: actor.name } }, decision: null, history: [], alternatives: [] },
} };
const legacyBefore = JSON.stringify(legacy);
assert.equal(workingOpportunityReference(context, legacy).Business.find(r => r.id === "legal_address")?.value, "Legacy street");
assert.equal((projectOpportunityApplication(context, legacy).business as { legalAddress: { street: string } }).legalAddress.street, "Legacy street");
assert.equal(JSON.stringify(legacy), legacyBefore);
assert.equal(projectOpportunityRow("legal_address_same_as_business", "", legacy.fields.legal_address_same_as_business!.current).value, "Same as business address", "Actual legacy snapshots retain their direction");

// Real publisher with a synthetic SQL boundary: force one lost CAS, then expose
// a concurrent human edit. This is orchestration proof, not PostgreSQL concurrency.
async function publicationRace() {
  const dialect = new PgDialect(), opportunityId = randomUUID(); let reads = 0, writes = 0;
  const record = { ...context, workingState: { fields: {} }, workingRevision: 0, settled: false, evidence, executionId: acquisitionId, publishedAt: "2026-10-03T12:00:00Z", outcome: "completed" };
  const db = { execute: async (statement: SQL) => {
    const q = dialect.sqlToQuery(statement);
    if (q.sql.includes('as "workingState"')) { reads++; return { rows: [record] }; }
    if (q.sql.includes("from eligible\n      join opportunity_middesk_acquisitions")) return { rows: [rest, graphResponse].map(r => ({ ...r, businessId })) };
    writes++;
    if (writes === 1) {
      record.workingState = changeOpportunityField({ context, state: publishProviderValues(context, { fields: {} }, evidence, randomUUID), actor, now: "2026-10-03T12:00:00Z", currentRevision: 0,
        request: { kind: "edit", fieldId: "company_structure", value: "", operationId: randomUUID(), expectedRevision: 0 } }).state;
      delete (record.workingState as OpportunityWorkingState).fields.business_start_date;
      record.workingRevision = 1; return { rows: [] };
    }
    const saved = q.params.find(p => typeof p === "string" && p.startsWith('{"fields":')) as string;
    const next = parseOpportunityWorkingState(JSON.parse(saved));
    assert.equal(next.fields.company_structure?.current.value, null);
    assert.equal(next.fields.business_start_date?.current.value, "2020-01-02");
    return { rows: [{ id: opportunityId }] };
  } } as unknown as OpportunityDb;
  assert.equal(await publishAvailableOpportunityValues({ authority: { actor: { organizationId: randomUUID(), userId: actor.id } }, opportunityId, db }), true);
  assert.equal(reads, 2); assert.equal(writes, 2);
}
void publicationRace().then(() => console.log("PASS 802 synthetic canonical resolution, conflicts, ownership exclusions/precedence, crosswalk, human authority, address/handoff compatibility and bounded publication CAS recovery."));
