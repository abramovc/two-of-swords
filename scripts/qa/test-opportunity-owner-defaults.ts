import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { projectCanonicalEnrichment, type CanonicalPublication } from "@/modules/opportunities/middesk-evidence";
import { publishProviderValues } from "@/modules/opportunities/machine-working-state";
import { initialOpportunityWorkingState } from "@/modules/opportunities/initial-working-state";
import { changeOpportunityField, parseOpportunityWorkingState, workingOpportunityReference } from "@/modules/opportunities/working-state";
import { projectOpportunityApplication } from "@/modules/opportunities/application-projection";
import { createOrRecoverOpportunity } from "@/modules/opportunities/create";
import { createOrRecoverApiOpportunity } from "@/modules/opportunities/api-create";
import type { OpportunityDb } from "@/modules/opportunities/queries";

const context = { intake: {}, creatorName: null, creatorEmail: null };
const businessId = randomUUID(), acquisitionId = randomUUID(), responseId = randomUUID();
const person = (name: string | undefined, positions: string[], extra = {}) => ({ id: "person-966", ...(name === undefined ? {} : { name }), titles: positions.map(title => ({ title })), ...extra });
function project(people: unknown, extra = {}, status = "complete") {
  const publication: CanonicalPublication = { pin: { version: 1, acquisitionId, responseIds: [responseId], status, diagnostic: null, queryVersion: 2, progress: {} },
    responses: [{ id: responseId, surface: "rest", path: "/synthetic", request: {}, httpStatus: 200, diagnostic: null, receivedAt: "2026-11-14T00:00:00Z",
      body: { object: "business", id: businessId, people, ...extra } }] };
  return projectCanonicalEnrichment(publication, businessId, true, false, true);
}
const publish = (evidence: unknown, state = initialOpportunityWorkingState(null)) => parseOpportunityWorkingState(publishProviderValues(context, structuredClone(state), evidence, randomUUID));
const ids = ["owner_first_name", "owner_last_name", "owner_title"] as const;
const values = (evidence: unknown) => ids.map(id => publish(evidence).fields[id]?.current.value ?? null);

for (const title of ["Director", "CEO", "President", "Registered Agent", "Member", "Officer", "Manager"]) {
  const evidence = project([person("Alex Sample", [title])]);
  assert.deepEqual(values(evidence), ["Alex", "Sample", title]);
  assert.deepEqual(ids.map(id => publishProviderValues(context, { fields: {} }, evidence, randomUUID).fields[id]?.current.value ?? null),
    ["Manager", "Officer"].includes(title) ? ["Alex", "Sample", title] : [null, null, null], "Existing unmarked Opportunities retain their old rules");
}
for (const [input, expected] of [
  [person("Alex Sample", []), ["Alex", "Sample", null]],
  [person("Alex Sample", ["Officer", "Manager", "Manager"]), ["Alex", "Sample", "Manager; Officer"]],
  [person("Alex Sample", ["Registered Agent", "CEO"]), ["Alex", "Sample", "CEO; Registered Agent"]],
  [person("Alex M. Sample Jr.", ["Agent"]), ["Alex M.", "Sample Jr.", "Agent"]],
  [person("Sample, Alex M.", ["Agent"]), ["Alex M.", "Sample", "Agent"]],
  [person("A. Sample", ["Agent"]), ["A.", "Sample", "Agent"]],
  [person("Alex van Sample", ["Registered Agent"], { first_name: "Alex", last_name: "van Sample" }), ["Alex", "van Sample", "Registered Agent"]],
  [person("Alex van Sample", ["Agent"], { last_name: "van Sample" }), ["Alex", "van Sample", "Agent"]],
  [person("Alex M. van Sample Jr.", ["Agent"], { last_name: "van Sample" }), ["Alex M.", "van Sample", "Agent"]],
  [person("van Sample, Alex M.", ["Agent"], { first_name: "Alex", last_name: "van Sample" }), ["Alex M.", "van Sample", "Agent"]],
  [person(undefined, ["Registered Agent"], { first_name: "Alex" }), ["Alex", null, "Registered Agent"]],
  [person(undefined, ["Registered Agent"], { last_name: "Sample" }), [null, "Sample", "Registered Agent"]],
  [person("Unparseable / name", ["Agent"], { first_name: "Alex" }), ["Alex", null, "Agent"]],
  [person(undefined, ["Agent"]), [null, null, "Agent"]],
  [{ titles: [{ title: "Registered Agent" }] }, [null, null, "Registered Agent"]],
  [person("Alex", ["Agent"]), [null, null, "Agent"]],
  [person("Entity LLC", ["Registered Agent"]), [null, null, null]],
  [person("Alex Sample", ["Agent"], { submitted: true }), [null, null, null]],
] as const) {
  const evidence = project([input]), state = publish(evidence);
  assert.deepEqual(values(evidence), expected);
  const reference = workingOpportunityReference(context, state);
  assert.equal(reference.Owners.length, 1);
  assert.equal(reference.Owners[0].personId, null);
  assert.deepEqual(ids.map(id => reference.Owners[0].rows.find(row => row.id === id)!.value || null), expected);
  const draft = projectOpportunityApplication(context, state) as { owners?: { firstName?: string; lastName?: string; title?: string }[] };
  assert.deepEqual([draft.owners?.[0]?.firstName ?? null, draft.owners?.[0]?.lastName ?? null, draft.owners?.[0]?.title ?? null], expected);
  for (const id of ids) if (state.fields[id]) {
    assert.deepEqual(state.fields[id]!.current.businessSupport?.responseIds, [responseId]);
    assert.deepEqual(state.fields[id]!.current.businessSupport?.qualifications, ["Ownership unconfirmed"]);
  }
  assert.equal(state.fields.owner_ownership_pct, undefined);
  assert.equal(state.fields.owner_email, undefined);
  assert.equal(state.fields.has_additional_owners_25_pct, undefined);
}
const agent = person("Alex Sample", ["Registered Agent"]);
// November 18 Product decision: choose the first eligible Person, not a
// unique-person/ownership ranking. Only conflicts within that Person disqualify it.
for (const people of [
  [agent, person("Sam Other", ["Registered Agent"])], // Same ID, conflicting identity.
  [person("Alex Sample", ["Agent"], { first_name: "Sam", last_name: "Sample" })],
  [person("Alex van Sample", ["Agent"], { first_name: "Alex", last_name: "Other" })],
  [person("Alex van Sample", ["Agent"], { first_name: "Alex van", last_name: "van Sample" })],
]) for (const ordered of [people, [...people].reverse()]) assert.deepEqual(values(project(ordered)), [null, null, null], "Conflicting selected-person identity is not mixed");
const other = person("Sam Other", ["UBO"], { id: "other" });
assert.deepEqual(values(project([agent, other])), ["Alex", "Sample", "Registered Agent"]);
assert.deepEqual(values(project([other, agent])), ["Sam", "Other", "UBO"], "Provider order, not role ranking");
assert.deepEqual(values(project([person("Alex Sample", []), other])), ["Alex", "Sample", null], "Never borrow a later person's Title");
assert.deepEqual(values(project([agent, { ...agent, id: "other" }])), ["Alex", "Sample", "Registered Agent"]);
for (const unusable of [null, {}, 42, person("Entity L.L.C.", ["Agent"], { id: "entity" }), person("Submitted Person", ["Agent"], { id: "submitted", submitted: true })])
  for (const ordered of [[unusable, agent], [agent, unusable]]) assert.deepEqual(values(project(ordered)), ["Alex", "Sample", "Registered Agent"]);
const anonymous = { titles: [{ title: "Agent" }] };
assert.deepEqual(values(project([anonymous, { titles: [{ title: "Director" }] }])), [null, null, "Agent"], "Keep the first person's Title without borrowing another person's name or position");
assert.deepEqual(values(project([anonymous, agent])), [null, null, "Agent"]);
assert.deepEqual(values(project([agent, anonymous])), ["Alex", "Sample", "Registered Agent"]);
assert.deepEqual(values(project([agent, agent])), ["Alex", "Sample", "Registered Agent"]);
assert.deepEqual(values(project([person("Alex van Sample", ["Agent"]), person(undefined, ["Agent"], { first_name: "Alex", last_name: "van Sample" })])), ["Alex", "van Sample", "Agent"], "Same reported identity does not depend on inferred component boundaries");
assert.deepEqual(values(project([person(undefined, ["Agent"], { first_name: "Alex" }), person(undefined, ["Agent"], { last_name: "Sample" })])), ["Alex", "Sample", "Agent"]);
assert.deepEqual(values(project([person("Alex Sample", ["Agent", "UBO"]), person("Sam Other", ["Agent"], { id: "other" })])), ["Alex", "Sample", "Agent; UBO"]);
assert.deepEqual(values(project([agent], {}, "partial")), ["Alex", "Sample", "Registered Agent"], "Incomplete other-person evidence does not veto retained first-person defaults");
const malformedTitle = { ...agent, titles: [{ title: "Agent" }, { title: 42 }] };
assert.deepEqual(values(project([malformedTitle])), ["Alex", "Sample", "Agent"], "Unusable title does not erase independently supplied names");
assert.deepEqual(values(project([person(undefined, ["Agent"], { name: 42, first_name: "Alex" })])), ["Alex", null, "Agent"]);
assert.deepEqual(values(project([agent], { registrations: [{ id: "filing", officers: [{ name: "Sam Other", roles: ["Manager"] }] }] })), ["Alex", "Sample", "Registered Agent"]);
// The actual canonical publication -> working-state parser must remain readable.
// Retain every supplied position if the combination fits; otherwise omit only
// Title, never truncate a position or suppress the independently useful names.
for (const positions of [
  ["A".repeat(999), "B".repeat(999)],
  ["A".repeat(1000), "B".repeat(999)],
  ["A".repeat(1500), "B".repeat(1500)],
  ["😀".repeat(499), "😁".repeat(500)],
  ["😀".repeat(500), "😁".repeat(500)],
]) {
  const joined = positions.join("; ");
  for (const ordered of [positions, [...positions].reverse()])
    assert.deepEqual(values(project([person("Alex Sample", ordered)])), ["Alex", "Sample", joined.length <= 2000 ? joined : null]);
}

const evidence = project([agent]);
for (const fieldId of ids) for (const value of ["", "Human correction"]) {
  const state = changeOpportunityField({ context, state: publish(evidence), actor: { id: randomUUID(), name: "Synthetic editor" }, now: "2026-11-14T00:00:00Z", currentRevision: 1,
    request: { fieldId, kind: "edit", value, expectedRevision: 1, operationId: randomUUID() } }).state;
  assert.equal(state.ownerDefaultsVersion, 2);
  const next = publish(evidence, state);
  assert.equal(next.fields[fieldId]?.current.value, value || null);
  assert.deepEqual(publish(evidence, next), next);
}
for (const value of ["", "Other person"]) {
  const state = changeOpportunityField({ context, state: initialOpportunityWorkingState(null), actor: { id: randomUUID(), name: "Synthetic editor" }, now: "2026-11-14T00:00:00Z", currentRevision: 0,
    request: { fieldId: "owner_first_name", kind: "edit", value, expectedRevision: 0, operationId: randomUUID() } }).state;
  const next = publish(evidence, state);
  assert.equal(next.fields.owner_first_name?.current.value, value || null);
  assert.equal(next.fields.owner_last_name, undefined);
  assert.equal(next.fields.owner_title, undefined);
}
assert.deepEqual(parseOpportunityWorkingState({ fields: {} }), { fields: {} });
assert.throws(() => parseOpportunityWorkingState({ ownerDefaultsVersion: 3, fields: {} }));

// Real creation functions, synthetic SQL boundary: both INSERTs opt in, recovery
// has no UPDATE. Real DB creation/recovery is independently exercised in Profile 3.
async function creation() {
  const statements: { sql: string; params: unknown[] }[] = [], id = randomUUID();
  const db = { execute: async (statement: SQL) => {
    const query = new PgDialect().sqlToQuery(statement); statements.push(query);
    return { rows: [{ id, equivalent: true }] };
  } } as unknown as OpportunityDb;
  const actor = { organizationId: randomUUID(), userId: randomUUID() };
  await createOrRecoverOpportunity({ actor, operationId: randomUUID(), intake: {}, db });
  await createOrRecoverApiOpportunity({ machine: { callerId: randomUUID(), clerkOrganizationId: "org_synthetic" }, input: { submissionId: randomUUID(), intake: {}, autocomplete: { candidateReference: "test", selectedCandidate: { name: "Synthetic", address: "1 Example St, Dover, DE 19901" } } }, db });
  const inserts = statements.filter(q => q.sql.includes("insert into opportunities"));
  assert.equal(inserts.length, 2);
  for (const insert of inserts) {
    assert.ok(insert.params.some(p => typeof p === "string" && p.includes('"ownerDefaultsVersion":2')));
    assert.match(insert.sql, /on conflict[\s\S]*do nothing/);
  }
  assert.ok(statements.every(q => !/\bupdate\b/i.test(q.sql)));
}
void creation().then(() => console.log("PASS 966: independent fields/titles, coherent selection, provenance/handoff, human authority, creation-only marker and legacy compatibility."));
