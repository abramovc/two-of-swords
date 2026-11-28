import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { projectCanonicalEnrichment, type CanonicalPublication } from "@/modules/opportunities/middesk-evidence";
import { readEnrichmentEvidence } from "@/modules/opportunities/enrichment-view";
import { selectedOwnerDefaults } from "@/modules/opportunities/owner-defaults";

const acquisitionId = randomUUID(), businessId = randomUUID(), restId = randomUUID(), registrationId = randomUUID(), failedId = randomUUID();
const source = "http://search.sunbiz.org/Inquiry/CorporationSearch/ByName";
const person = (name: string, title = "AUTHORIZED MEMBER", extra = {}) => ({ name, titles: [{ title }], ...extra });
function fixture(people: unknown[] = [person("SAMPLE ALEX B")], registrations: unknown[] = [{ id: "filing", state: "FL", source, officers: [{ name: "SAMPLE ALEX B", roles: ["AUTHORIZED MEMBER"] }], registeredAgent: {} }]): CanonicalPublication {
  return { pin: { version: 1, acquisitionId, queryVersion: 2, status: "partial", diagnostic: "graphql_errors", responseIds: [restId, registrationId, failedId],
    progress: { restResponses: { [`/v1/businesses/${businessId}`]: restId }, connections: { registrations: { complete: true, responseIds: [registrationId], after: null } } } },
    responses: [
      { id: restId, surface: "rest", path: `/v1/businesses/${businessId}`, request: {}, httpStatus: 200, diagnostic: null, receivedAt: "2026-11-18T00:00:00Z",
        body: { object: "business", id: businessId, people, orders: [{ product: "business_enrichment", status: "completed" }] } },
      { id: registrationId, surface: "graphql", path: "/graphql", request: { connection: "registrations", variables: { id: businessId, after: null } }, httpStatus: 200, diagnostic: null, receivedAt: "2026-11-18T00:00:01Z",
        body: { data: { business: { id: businessId, registrations: { nodes: registrations, pageInfo: { hasNextPage: false, endCursor: null } } } } } },
      { id: failedId, surface: "graphql", path: "/graphql", request: {}, httpStatus: 200, diagnostic: "graphql_errors", receivedAt: "2026-11-18T00:00:02Z",
        body: { errors: [{ message: "Field 'policyResults' has invalid selection on PolicyResultConnection" }] } },
    ] };
}
function values(f: CanonicalPublication) {
  const evidence = projectCanonicalEnrichment(f, businessId, true, false, true);
  assert.equal(readEnrichmentEvidence(evidence, true)!.peopleEvidenceComplete, evidence.peopleEvidenceComplete);
  const result = selectedOwnerDefaults(evidence);
  return [result?.first?.value ?? null, result?.last?.value ?? null, result?.title?.value ?? null];
}
assert.deepEqual(values(fixture()), ["ALEX B", "SAMPLE", "AUTHORIZED MEMBER"], "Synthetic equivalent of surname-first screenshot evidence");
for (const [name, expected] of [
  ["SAMPLE ALEX", ["ALEX", "SAMPLE"]], ["DE LA CRUZ ALEX B", ["ALEX B", "DE LA CRUZ"]],
  ["SAMPLE JR. ALEX B", ["ALEX B", "SAMPLE JR."]], ["DE LA CRUZ JR. ALEX B", ["ALEX B", "DE LA CRUZ JR."]],
  ["SAMPLE ALEX B JR.", ["ALEX B", "SAMPLE JR."]],
] as const) assert.deepEqual(values(fixture([person(name)], [{ id: "f", state: "FL", source, officers: [{ name }] }])), [...expected, "AUTHORIZED MEMBER"]);
for (const title of ["ORGANIZER", "SERVICE OF PROCESS", "MEMBER", "REGISTERED AGENT"]) {
  assert.deepEqual(values(fixture([person("Alex B. Sample", title)], [{ id: "f", state: "NY", officers: [{ name: "Alex B. Sample", roles: [title] }], registeredAgent: {} }])), ["Alex B.", "Sample", title]);
}
for (const [name, extra, expected] of [
  ["Alex B. Sample", { first_name: "Alex" }, ["Alex B.", "Sample"]],
  ["Sample Jr., Alex B.", {}, ["Alex B.", "Sample Jr."]],
  ["Alex B. de la Cruz Jr.", {}, ["Alex B.", "de la Cruz Jr."]],
  ["SAMPLE ALEX B", {}, [null, null]], // No source-based order: never B as surname.
  ["ALEX SAMPLE", {}, ["ALEX", "SAMPLE"]], // Capitals alone do not reverse it.
  ["Alex", {}, [null, null]],
] as const) assert.deepEqual(values(fixture([person(name, "Agent", extra)], [])), [...expected, "Agent"]);
assert.deepEqual(values(fixture([person("ALEX B SAMPLE", "Agent", { first_name: "ALEX", last_name: "SAMPLE" })], [{ id: "f", state: "FL", source, officers: [{ name: "ALEX B SAMPLE" }] }])), ["ALEX B", "SAMPLE", "Agent"]);
for (const extra of [{ first_name: "Alex" }, { last_name: "Sample" }]) {
  assert.deepEqual(values(fixture([person("Alex B. Sample", "Agent", extra)], [{ id: "f", state: "FL", source, officers: [{ name: "Alex B. Sample" }] }])), ["Alex B.", "Sample", "Agent"], "One coherent explicit component establishes ordinary order despite filing convention");
}
for (const extra of [{ first_name: "ALEX" }, { last_name: "SAMPLE" }])
  assert.deepEqual(values(fixture([person("SAMPLE ALEX B", "Agent", extra)])), ["ALEX B", "SAMPLE", "Agent"], "Explicit component also remains coherent with supported surname-first order");
assert.deepEqual(values(fixture([person("Alex B. Sample", "Agent", { first_name: "Sam" })], [{ id: "f", state: "FL", source, officers: [{ name: "Alex B. Sample" }] }])), [null, null, null], "A contradictory identity is not a parsing permission");
for (const agent of [{ address: "1 Example Street" }, { name: 42 }])
  assert.deepEqual(values(fixture([person("Alex Sample")], [{ id: "f", registeredAgent: agent }])), ["Alex", "Sample", "AUTHORIZED MEMBER"]);
for (const roles of [{ officers: [{}] }, { officers: [{ name: "Sam Other", roles: ["AUTHORIZED MEMBER"] }] }, { registeredAgent: { name: "Sam Other" } }])
  assert.deepEqual(values(fixture([person("Alex Sample")], [{ id: "f", ...roles }])), ["Alex", "Sample", "AUTHORIZED MEMBER"]);
assert.deepEqual(values(fixture([person("Alex Sample")], [{ id: "f", registeredAgent: { name: "Example Agent INC" } }])), ["Alex", "Sample", "AUTHORIZED MEMBER"]);
assert.deepEqual(values(fixture([person("Example Agent INC", "REGISTERED AGENT")], [])), [null, null, null]);
for (const people of [[person("Alex Sample"), {}], [person("Alex Sample"), person("Sam Other")], [person("Example Agent INC"), person("Alex Sample")]])
  assert.deepEqual(values(fixture(people, [])), ["Alex", "Sample", "AUTHORIZED MEMBER"]);
assert.deepEqual(values(fixture([person("Sam Other", "Director"), person("Alex Sample")], [])), ["Sam", "Other", "Director"]);
// Report completeness remains accurate without vetoing the first retained Person.
type RestBody = { orders: { status: string }[]; people?: unknown[] };
type RegistrationBody = { data: { business: { id: string; registrations: { pageInfo: { hasNextPage: boolean } } } } };
type Connections = Record<string, { complete: boolean; responseIds?: string[] }>;
for (const [index, mutate] of [
  (f: CanonicalPublication) => { f.responses[0].httpStatus = 500; },
  (f: CanonicalPublication) => { (f.responses[0].body as RestBody).orders[0].status = "pending"; },
  (f: CanonicalPublication) => { delete (f.responses[0].body as RestBody).people; },
  (f: CanonicalPublication) => { (f.pin.progress.connections as Connections).registrations.complete = false; },
  (f: CanonicalPublication) => { (f.responses[1].body as RegistrationBody).data.business.registrations.pageInfo.hasNextPage = true; },
  (f: CanonicalPublication) => { (f.pin.progress.connections as Connections).registrations.responseIds!.push(randomUUID()); },
  (f: CanonicalPublication) => { (f.pin.progress.connections as Connections).people = { complete: false }; },
  (f: CanonicalPublication) => { f.responses[2].request.connection = "people"; },
  (f: CanonicalPublication) => { (f.responses[1].request.variables as Record<string, unknown>).after = "missing-first-page"; },
  (f: CanonicalPublication) => { (f.responses[1].body as RegistrationBody).data.business.id = randomUUID(); },
].entries()) {
  const f = fixture(); mutate(f);
  assert.equal(projectCanonicalEnrichment(f, businessId, true, false, true).peopleEvidenceComplete, false);
  assert.deepEqual(values(f), [0, 2].includes(index) ? [null, null, null] : index === 9 ? [null, null, "AUTHORIZED MEMBER"] : ["ALEX B", "SAMPLE", "AUTHORIZED MEMBER"]);
}
console.log("PASS retained Owner: unrelated failure isolation, source-aware names, independent fields, first eligible person, other-person/agent/pagination failures do not veto usable defaults");
