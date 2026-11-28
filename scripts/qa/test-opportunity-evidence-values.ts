/** 851 author proof: real canonical projection, both read passes and pure handoff.
 * No database or browser claims; Development publication has a separate fixture. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { projectCanonicalEnrichment, type CanonicalPublication, type CanonicalResponse } from "@/modules/opportunities/middesk-evidence";
import { malformedObservations, readEnrichmentEvidence } from "@/modules/opportunities/enrichment-view";
import { publishProviderValues } from "@/modules/opportunities/machine-working-state";
import { projectOpportunityApplication } from "@/modules/opportunities/application-projection";
import { changeOpportunityField, parseOpportunityWorkingState } from "@/modules/opportunities/working-state";
import { reportedEvidence } from "@/modules/opportunities/reported-evidence";

const acquisitionId = randomUUID(), businessId = randomUUID(), responseId = randomUUID();
const context = { intake: {}, creatorName: null, creatorEmail: null };
const manager = { id: "person-1", name: "Alex Sample", titles: [{ title: "Manager" }] };
const longActivity = "Useful reported activity ".repeat(90).slice(0, 2001);
function publication(fields: Record<string, unknown>, surface: CanonicalResponse["surface"] = "rest"): CanonicalPublication {
  const business = { id: businessId, ...fields };
  return { pin: { version: 1, acquisitionId, responseIds: [responseId], status: "complete", diagnostic: null, queryVersion: 1, progress: {} },
    responses: [{ id: responseId, surface, path: surface === "rest" ? `/v1/businesses/${businessId}` : "/graphql", request: {}, httpStatus: 200, diagnostic: null, receivedAt: "2026-10-13T12:00:00Z",
      body: surface === "rest" ? { object: "business", ...business } : { data: { business } } }] };
}
const classification = (name: string) => ({ status: "completed", categories: [{ name }] });
const project = (p: CanonicalPublication) => projectCanonicalEnrichment(p, businessId, true);
// Unmarked pre-966 fixtures deliberately retain the legacy resolver.
const publish = (evidence: unknown) => publishProviderValues(context, { fields: {} }, evidence, randomUUID);
const principal = (evidence: unknown) => publish(evidence).fields.owner_first_name?.current.value;

// The storage bound counts UTF-16 units, not Unicode code points. A pair must
// either fit entirely or be omitted, including after deterministic joining.
for (const [names, expected] of [
  [["A".repeat(1998) + "😀"], "A".repeat(1998) + "😀"],
  [["A".repeat(1999) + "😀"], "A".repeat(1999)],
  [["A".repeat(2000) + "😀"], "A".repeat(2000)],
  [["A", "B".repeat(1996) + "😀"], "A; " + "B".repeat(1996)],
] as const) {
  for (const ordered of [names, [...names].reverse()]) {
    const evidence = project(publication({ industry_classification: { status: "completed", categories: ordered.map(name => ({ name })) } }));
    const state = parseOpportunityWorkingState(publish(evidence));
    assert.equal(state.fields.products_services_sold?.current.value, expected);
    const draft = projectOpportunityApplication(context, state) as { business: { productsServicesSold: string } };
    assert.equal(draft.business.productsServicesSold, expected);
    const rows = reportedEvidence(evidence, "test").groups.activities.rows;
    for (const row of rows) {
      assert.ok(row.value.length <= 2000);
      assert.ok(!/[\uD800-\uDFFF]/u.test(row.value), "Display must not contain an unpaired surrogate");
    }
    if (names.length === 1) assert.equal(rows[0].value, expected);
  }
}

for (const surface of ["rest", "graphql"] as const) {
  for (const length of [1999, 2000, 2001, 4000]) {
    const activity = longActivity.repeat(2).slice(0, length);
    const p = publication({ [surface === "rest" ? "industry_classification" : "industryClassification"]: classification(activity) }, surface);
    const before = JSON.stringify(p), evidence = project(p);
    assert.equal(evidence.observations[0].attributes.name, activity.trim());
    const reread = readEnrichmentEvidence(evidence, true)!;
    assert.equal(reread.observations[0].attributes.name, activity.trim());
    const state = parseOpportunityWorkingState(publish(reread));
    assert.equal(state.fields.products_services_sold?.current.value, activity.slice(0, 2000).trim());
    assert.deepEqual(state.fields.products_services_sold?.current.businessSupport?.responseIds, [responseId]);
    const draft = projectOpportunityApplication(context, state) as { business: { productsServicesSold: string } };
    assert.equal(draft.business.productsServicesSold, activity.slice(0, 2000).trim());
    assert.equal(JSON.stringify(p), before, "Canonical source stays unchanged");
    assert.equal(projectCanonicalEnrichment(p, businessId).observations.some(o => o.attributes.name === activity), false, "Finite evidence limits remain");
    assert.ok(reportedEvidence(evidence, "test").groups.activities.rows.every(row => row.value.length <= 2000));
  }
}
// A protected value after the eventual cutoff must exclude the entire activity.
for (const protectedValue of ["12-3456789", "123-45-6789", "123456789"]) {
  const name = `${longActivity}😀 ${protectedValue}`;
  const evidence = project(publication({ industry_classification: classification(name), tin: "PROTECTED_CANARY" }));
  assert.equal(publish(evidence).fields.products_services_sold, undefined);
  assert.equal(JSON.stringify(evidence).includes(protectedValue), false);
  assert.equal(JSON.stringify(evidence).includes("PROTECTED_CANARY"), false);
  // Also challenge the ordinary read boundary without relying on provider decoding.
  const reread = readEnrichmentEvidence({ version: 2, limitations: [], observations: [{ kind: "classification", attributes: { name }, sources: [] }] }, true)!;
  assert.equal(publish(reread).fields.products_services_sold, undefined);
}
const valid = project(publication({ people: [manager], industry_classification: classification(longActivity) }));
assert.equal(principal(valid), "Alex");
for (const names of [[longActivity, "Another activity"], ["Another activity", longActivity]]) {
  const evidence = project(publication({ industry_classification: { status: "pending", categories: names.map(name => ({ name })) } }));
  assert.equal(publish(evidence).fields.products_services_sold?.current.value, `Another activity; ${longActivity}`.slice(0, 2000).trim(), "Full activities resolve deterministically, independently of MCC eligibility");
  assert.equal(publish(evidence).fields.business_industry, undefined);
}
for (const description of ["W".repeat(2001), 42, { invalid: true }]) {
  const evidence = project(publication({ people: [manager], website: { url: "https://example.test", description } }));
  assert.deepEqual(evidence.limitations, [malformedObservations.website]);
  const state = publish(evidence);
  assert.equal(state.fields.owner_first_name?.current.value, "Alex");
  assert.equal(state.fields.owner_title?.current.value, "Manager");
  assert.deepEqual(state.fields.owner_title?.current.businessSupport?.qualifications, ["Ownership unconfirmed"]);
  for (const id of ["owner_ownership_pct", "has_additional_owners_25_pct", "owner_email", "owner_phone"] as const) assert.equal(state.fields[id], undefined);
  const baseline = reportedEvidence(project(publication({ people: [manager] })), "test").groups;
  assert.deepEqual(Object.values(reportedEvidence(evidence, "test").groups).map(group => group.notice), Object.values(baseline).map(group => group.notice));
}
// A Website failure must not hide either malformed or genuinely competing people.
for (const people of [
  [manager, null], [manager, {}], [manager, 42], [manager, { name: "N".repeat(2001) }],
  [manager, { ...manager, name: "Other Person" }], [manager, { ...manager, id: "other" }],
  [{ ...manager, titles: [{ title: "Manager" }, { title: 42 }] }],
  [manager, { name: "Sam Jordan Other", titles: [{ title: "Manager" }] }],
]) assert.equal(principal(project(publication({ people, website: { description: 42 } }))), undefined);
for (const officers of [42, [null], [{ name: 42, title: "Manager" }], [{ name: "Sam Other", title: 42 }],
  [{ name: "Sam Other", roles: ["Manager", 42] }], [{ name: "Sam Jordan Other", title: "Manager" }],
  [{ name: "Sam Other", title: "T".repeat(2001) }]]) {
  assert.equal(principal(project(publication({ people: [manager], registrations: [{ id: "filing", officers }], website: { description: 42 } }))), undefined);
}
for (const key of ["people", "registrations"]) assert.equal(principal(project(publication({ people: { nodes: [manager] }, [key]: { nodes: 42 } }, "graphql"))), undefined);
for (const limitation of ["Some observations were malformed", "Observation limit reached", "Middesk acquisition is incomplete", "Some Middesk retrievals failed or were interrupted", malformedObservations.person, malformedObservations.registered_role, malformedObservations.registration]) {
  assert.equal(principal({ ...valid, limitations: [limitation] }), undefined);
}
for (const [limitation, affected] of [
  [malformedObservations.classification, "activities"], [malformedObservations.formation, "formation"],
  [malformedObservations.person, "people"], [malformedObservations.registered_role, "people"],
  [malformedObservations.address, "addresses"], [malformedObservations.registration, "registrations"],
]) {
  const baseline = reportedEvidence(valid, "test").groups;
  const groups = reportedEvidence(readEnrichmentEvidence({ ...valid, limitations: [limitation] }, true), "test").groups;
  for (const [group, page] of Object.entries(groups)) {
    if (limitation === malformedObservations.classification && group === "naics") assert.equal(page.notice, "Activity classification is unavailable.");
    else if (limitation === malformedObservations.registered_role && group === "registrations") assert.equal(page.notice, "Available filing details may be incomplete.");
    else if (group === affected) assert.match(page.notice, /incomplete/);
    else assert.equal(page.notice, baseline[group as keyof typeof baseline].notice);
  }
}
for (const value of ["Human activity", ""]) {
  const state = changeOpportunityField({ context, state: publish(valid), actor: { id: randomUUID(), name: "Editor" }, now: "2026-10-13T12:00:00Z", currentRevision: 1,
    request: { kind: "edit", fieldId: "products_services_sold", value, expectedRevision: 1, operationId: randomUUID() } }).state;
  const next = publishProviderValues(context, state, valid, randomUUID);
  assert.equal(next.fields.products_services_sold?.current.value, value || null);
  assert.deepEqual(publishProviderValues(context, structuredClone(next), valid, randomUUID), next, "Retry is idempotent");
}
console.log("PASS 851: complete activity/privacy boundaries, bounded values and pure handoff, scoped diagnostics, ambiguous people/roles, provenance and human authority.");
