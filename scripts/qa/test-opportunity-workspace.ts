import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { workspaceFixture } from "./opportunity-workspace-fixture";
import {
  workspaceResearch,
  workspaceSource,
  workspaceFieldSource,
} from "@/modules/opportunities/workspace-view";
import {
  sectionChanges,
  sectionValues,
} from "@/modules/opportunities/section-save";
import { changeOpportunityField } from "@/modules/opportunities/working-state";
const manual = workspaceFixture("manual");
assert.equal(workspaceResearch(manual, Date.now()).kind, "unavailable");
assert.doesNotMatch(
  JSON.stringify(workspaceResearch(manual, Date.now())),
  /Researching|Thinking|Still working/,
);
for (const [fixture, kind] of [
  ["enriching", "enriching"],
  ["taking-longer", "taking-longer"],
  ["failed", "failed"],
  ["unconfirmed", "unconfirmed"],
  ["settled", "settled"],
  ["historical", "historical"],
])
  assert.equal(
    workspaceResearch(workspaceFixture(fixture), Date.now()).kind,
    kind,
  );
manual.execution = { startedAt: null, businessId: null };
manual.research!.enrichment = "completed";
assert.equal(
  workspaceResearch(manual, Date.now()).kind,
  "publishing",
  "Provider terminal is not settlement",
);
manual.research!.enrichment = "reserved";
assert.equal(workspaceResearch(manual, Date.now()).kind, "queued");
const data = workspaceFixture();
assert.equal(workspaceSource(data, "state_filed"), "AZ Registry");
const baseline = sectionValues(data.context, data.state);
assert.equal(
  sectionChanges(data.context, data.state, "Business", baseline).length,
  0,
);
assert.equal(
  sectionChanges(data.context, data.state, "Business", {
    ...baseline,
    business_legal_name: "Other",
    business_website: "other.example",
  }).length,
  1,
  "Website is editable after settlement while Legal Business Name stays locked",
);
assert.throws(
  () =>
    sectionChanges(data.context, data.state, "Business", {
      ...baseline,
      business_dba: "valid",
      business_email: "invalid",
    }),
  "Validate entire section before a write",
);
const edits = sectionChanges(data.context, data.state, "Business", {
  ...baseline,
  business_dba: "",
  legal_address_same_as_business: "true",
  business_address: "must not save",
  legal_address: "2 Example St",
});
assert(!edits.some((e) => e.fieldId === "business_address"));
assert.equal(edits.at(-1)!.fieldId, "legal_address_same_as_business");
let state = data.state,
  revision = 0;
const actor = { id: randomUUID(), name: "Actual editor" };
for (const change of edits) {
  const result = changeOpportunityField({
    context: data.context,
    state,
    request: {
      ...change,
      operationId: randomUUID(),
      expectedRevision: revision,
    },
    actor,
    now: new Date().toISOString(),
    currentRevision: revision,
  });
  state = result.state;
  revision += Number(result.changed);
}
assert.equal(state.fields.business_dba!.decision!.kind, "clear");
assert.equal(
  workspaceSource({ ...data, state }, "business_dba"),
  "Actual editor",
);
assert.equal(
  sectionValues(data.context, state).business_address,
  "2 Example St",
);
const separate = sectionChanges(data.context, state, "Business", {
  ...sectionValues(data.context, state),
  legal_address_same_as_business: "false",
  business_address: "3 Example St",
});
assert.equal(separate[0].fieldId, "legal_address_same_as_business");
const notStarted = workspaceFixture("manual");
const manualValues = sectionValues(notStarted.context, notStarted.state);
assert.deepEqual(
  sectionChanges(
    notStarted.context,
    notStarted.state,
    "Business",
    manualValues,
    true,
  ).filter((c) => c.fieldId === "business_website"),
  [{ fieldId: "business_website", kind: "no_website" }],
);
assert.equal(
  workspaceFieldSource({
    value: "AZ",
    origin: { class: "provider", source: "Middesk" },
    evidence: ["Arizona registry"],
  }),
  "AZ Registry",
);
assert.equal(
  workspaceFieldSource({
    value: "known",
    origin: { class: "provider", source: "Middesk" },
    evidence: ["Middesk Business Enrichment"],
  }),
  "",
);
assert.equal(
  sectionChanges(data.context, data.state, "Processing", {
    ...baseline,
    gross_monthly_sales_volume: "0",
    currently_processing_credit_cards: "false",
  }).length,
  2,
);
assert.equal(
  workspaceFieldSource({
    value: "AZ",
    origin: { class: "provider", source: "Arizona registry" },
  }),
  "AZ Registry",
);
const selected = workspaceFixture("selected");
assert.equal(workspaceSource(selected, "legal_address"), "Selected from Autocomplete");
const corrected = changeOpportunityField({ context: selected.context, state: selected.state, actor, now: new Date().toISOString(), currentRevision: 0,
  request: { kind: "edit", fieldId: "legal_address", value: "4 Corrected St", operationId: randomUUID(), expectedRevision: 0 } }).state;
assert.equal(workspaceFieldSource(corrected.fields.legal_address!.current), actor.name);
assert.equal(workspaceSource({ ...selected, state: corrected }, "legal_address"), actor.name);
assert.equal(workspaceFieldSource({ value: "Yes", origin: { class: "provider", source: "Middesk" }, businessSupport: { sources: ["Ownership record"], responseIds: [], rule: "ownership", qualifications: ["Ownership unconfirmed"] } }), "Inferred from ownership roles");
console.log(
  "PASS: honest execution states/settlement, provenance, locked identity, prevalidation, explicit clear, legal-first mirror order and retained writer transitions.",
);
