import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { projectCanonicalEnrichment, type CanonicalPublication, type CanonicalResponse } from "@/modules/opportunities/middesk-evidence";
import { publishProviderValues } from "@/modules/opportunities/machine-working-state";
import { learnedOpportunityFacts } from "@/modules/opportunities/learned-facts";
import { readEnrichmentEvidence } from "@/modules/opportunities/enrichment-view";
import { changeOpportunityField } from "@/modules/opportunities/working-state";

const id = randomUUID(), businessId = randomUUID();
const graph = (business: Record<string, unknown>, errors?: unknown[]): CanonicalResponse => ({ id: randomUUID(), surface: "graphql", path: "/graphql", request: { variables: { id: businessId } }, httpStatus: 200, diagnostic: null, receivedAt: "2026-09-30T12:00:00Z", body: JSON.stringify({ data: { business: { id: businessId, externalId: `tennickels-enrichment:${id}`, ...business } }, ...(errors ? { errors } : {}) }) });
const response = graph({ formation: { state: "CT", date: "2020-01-01", entityType: "LLC" }, future: { retained: true } });
const domestic = { id: "CT-filing", name: "Synthetic", jurisdiction: "DOMESTIC", state: "CT", status: "inactive", subStatus: "dissolved", statusDetails: "Administrative dissolution", registrationDate: "2020-01-01", fileNumber: "123456789", source: "CT Secretary of State", registeredAgent: { name: "Synthetic Agent" }, officers: [{ name: "Synthetic Officer", title: "Manager" }] };
const registrations = graph({ registrations: { nodes: [domestic, { ...domestic, id: "NY-filing", jurisdiction: "FOREIGN", state: "NY", status: "active", subStatus: null }], pageInfo: { hasNextPage: false } } });
const rest: CanonicalResponse = { ...response, id: randomUUID(), surface: "rest", path: `/v1/businesses/${businessId}`, body: { object: "business", id: businessId, names: [{ name: "Synthetic Legal LLC", type: "legal", submitted: false }], tin: { tin: "SENSITIVE_CANARY" }, people: [{ name: "Synthetic Manager", titles: [{ title: "Manager" }] }], futureField: "NO_UI_CONSUMER" } };
const publication = (responses: CanonicalResponse[], partial = false): CanonicalPublication => ({ pin: { version: 1, acquisitionId: id, responseIds: responses.map(r => r.id), status: partial ? "partial" : "complete", diagnostic: partial ? "graphql_errors" : null, queryVersion: 1, progress: {} }, responses });
const context = { intake: {}, creatorName: "Synthetic", creatorEmail: null };
const evidence = projectCanonicalEnrichment(publication([rest, response, registrations]), businessId);
assert.equal(evidence.observations.filter(o => o.kind === "registration").length, 2);
assert.equal(evidence.observations.filter(o => o.kind === "registered_role").length, 4);
const registration = evidence.observations.find(o => o.kind === "registration")!;
assert.equal(registration.attributes.file_number, "123456789", "Public filing identity is not a tax number");
assert.equal(registration.attributes.sub_status, "dissolved");
assert.equal(registration.attributes.registration_date, "2020-01-01");
assert.equal(registration.attributes.source, "CT Secretary of State");
assert.deepEqual(registration.provenance, { surface: "graphql", responseId: registrations.id });
assert.equal(evidence.observations.find(o => o.kind === "name")!.provenance?.surface, "rest");
assert.ok(!JSON.stringify(evidence).includes("SENSITIVE_CANARY"));
assert.ok(!JSON.stringify(readEnrichmentEvidence(evidence)).includes("canonical"));
let state = publishProviderValues(context, { fields: {} }, evidence, randomUUID);
assert.equal(state.fields.state_filed!.current.value, "CT");
assert.equal(state.fields.state_filed!.current.origin.class, "provider");
assert.equal(state.fields.business_start_date?.current.value, "2020-01-01");
assert.equal(state.fields.owner_first_name, undefined);
const facts = learnedOpportunityFacts({ enrichment: { outcome: "completed", message: "", evidence }, business: [] });
assert.equal(facts.length, 2); assert.match(facts[0].value, /Inactive \/ dissolved · CT/);
assert.equal(facts[0].source, "CT SOS");
for (const records of [[domestic, { ...domestic, state: "NY" }], [{ ...domestic, state: "NY" }, domestic]]) {
  const conflict = projectCanonicalEnrichment(publication([response, graph({ registrations: { nodes: records } })]), businessId);
  assert.equal(publishProviderValues(context, { fields: {} }, conflict, randomUUID).fields.state_filed, undefined);
}
const limited = projectCanonicalEnrichment(publication([response, graph({ registrations: { nodes: Array.from({ length: 201 }, (_, i) => ({ ...domestic, state: i === 200 ? "NY" : "CT" })) } })]), businessId);
assert.ok(limited.limitations.includes("Observation limit reached"));
assert.equal(publishProviderValues(context, { fields: {} }, limited, randomUUID).fields.state_filed, undefined, "A capped projection cannot conceal a conflicting state");
const fullPublication = publication([response, graph({ registrations: { nodes: Array.from({ length: 201 }, (_, i) => ({ ...domestic, state: i === 200 ? "NY" : "CT" })) } })]);
const full = projectCanonicalEnrichment(fullPublication, businessId, true);
assert.ok(full.observations.length > 200);
assert.ok(!full.limitations.includes("Observation limit reached"));
const fullState = publishProviderValues(context, { fields: {} }, full, randomUUID);
assert.equal(fullState.fields.state_filed, undefined, "Late conflict is evaluated rather than hidden by a cap");
assert.equal(fullState.fields.business_start_date?.current.value, "2020-01-01", "Unrelated useful evidence still publishes");
assert.ok(!JSON.stringify(full).includes("SENSITIVE_CANARY"));
const longActivity = "Reported activity ".repeat(40).trim();
const long = projectCanonicalEnrichment(publication([{ ...rest, body: { object: "business", id: businessId, industry_classification: { status: "completed", categories: [{ name: longActivity }] } } }]), businessId, true);
assert.equal(publishProviderValues(context, { fields: {} }, long, randomUUID).fields.products_services_sold?.current.value, longActivity, "Display text limit does not suppress a valid working description");
const partial = projectCanonicalEnrichment(publication([rest, graph({ formation: { state: "NY" }, registrations: { nodes: [domestic] } }, [{ path: ["business", "formation"], message: "Synthetic error" }])], true), businessId);
assert.ok(partial.limitations.includes("Middesk acquisition is incomplete"));
assert.equal(partial.observations.filter(o => o.kind === "formation").length, 0);
assert.equal(publishProviderValues(context, { fields: {} }, partial, randomUUID).fields.state_filed!.current.value, "CT");
for (const rejected of [graph({ formation: { state: "NY" }, id: randomUUID() }), graph({ formation: { state: "NY" } }, [{ message: "No location" }]), { ...response, httpStatus: 503 }, { ...response, diagnostic: "request_timeout" }]) {
  assert.equal(projectCanonicalEnrichment(publication([rejected], true), businessId).observations.length, 0);
}
for (const value of ["AZ", ""]) {
  const changed = changeOpportunityField({ context, state, actor: { id: randomUUID(), name: "Synthetic" }, now: "2026-09-30T12:00:00Z", currentRevision: 1, request: { kind: "edit", fieldId: "state_filed", value, expectedRevision: 1, operationId: randomUUID() } }).state;
  assert.equal(publishProviderValues(context, changed, evidence, randomUUID).fields.state_filed!.current.value, value || null);
}
state = publishProviderValues(context, state, evidence, randomUUID);
assert.equal(state.fields.state_filed!.history.length, 0);
console.log("PASS canonical projections: complementary provenance, registration/role associations, public filing IDs, multiple/conflicting states, partial/error truth, human authority and neutral learned facts.");
