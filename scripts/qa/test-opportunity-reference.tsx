import assert from "node:assert/strict";
import { createRequire } from "node:module";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FISERV_V3_FIELD_DEFINITIONS } from "@/modules/applications/fiserv-v2-field-contract";
import { buildOpportunityReference, referenceFromOpportunity, type OpportunityFields, type OpportunityReference, type OpportunitySubject } from "@/modules/opportunities/reference";

// Only CSS loading is stubbed; render the actual subject component and rows.
const require = createRequire(import.meta.url);
require.extensions[".css"] = (module) => { module.exports = {}; };
Object.assign(globalThis, { React });
const { OpportunityReferenceView } = require("@/components/opportunities/reference") as typeof import("@/components/opportunities/reference");
const render = (reference: OpportunityReference, subject: OpportunitySubject) => {
  const html = renderToStaticMarkup(<OpportunityReferenceView reference={reference} name="Synthetic opportunity" initialSubject={subject} onBack={() => undefined} />);
  assert.ok(!/Middesk|Smart Populate/i.test(html), "Rendered values, provenance, evidence and accessible copy use approved source language");
  return html;
};
const rows = (reference: OpportunityReference) => [...reference.Business, ...reference.Owners.flatMap((owner) => owner.rows), ...reference.Processing];
const blank = buildOpportunityReference();
assert.equal(blank.Business.length, 22);
assert.equal(blank.Owners[0].rows.length, 10);
assert.equal(blank.Processing.length, 8);
assert.equal(blank.Owners[0].personId, null, "Base Owner fields are not a person record");
assert.deepEqual(rows(blank).map((row) => row.id).sort(), FISERV_V3_FIELD_DEFINITIONS.filter((field) => field.storageBoundary === "normal_packet_data").map((field) => field.id).sort());
for (const subject of ["Business", "Owners", "Processing"] as const) {
  const html = render(blank, subject);
  const count = subject === "Business" ? 22 : subject === "Owners" ? 10 : 8;
  assert.equal((html.match(/data-field-id=/g) ?? []).length, count);
  assert.equal((html.match(/>Awaiting confirmation</g) ?? []).length, count, "Every unresolved row retains its approved attribution label");
  assert.equal((html.match(/>Not yet established</g) ?? []).length, count, "Disclosure meaning still explains unresolved state");
  assert.ok(!/\bEdit\b|Banking|SSN|Date of birth|payment.mix/i.test(html));
}

const record = {
  intake: { business_legal_name: "QA 762", business_email: "qa@example.test" },
  creatorName: "Actual creator", creatorEmail: "creator@example.test",
  ownerUserId: "operational-owner", assigneeUserId: "operational-assignee"
};
const before = JSON.stringify(record);
const manual = referenceFromOpportunity(record);
assert.equal(JSON.stringify(record), before, "Read projection does not change receipt input");
assert.equal(rows(manual).filter((row) => row.value).length, 2);
assert.equal(manual.Business[0].provenance.label, "Human established");
assert.deepEqual(manual.Business[0].evidence, ["Intake form", "Actual creator"]);
const external = referenceFromOpportunity({ ...record, creatorName: null, creatorEmail: null, source: "payline_website" });
const externalHtml = render(external, "Business");
assert.equal(external.Business[0].provenance.class, "intake");
assert.equal(external.Business[0].provenance.label, "Two of Swords website");
assert.ok(externalHtml.includes("<p>Supplied through external intake form</p>"));
assert.ok(externalHtml.includes('title="Supplied through external intake form · Intake form"'));
assert.ok(!/merchant provided|merchant confirmed/i.test(externalHtml));
assert.throws(() => referenceFromOpportunity({ ...record, source: "api" }), /Invalid Opportunity intake attribution/, "API transport alone does not establish external intake provenance");
assert.ok(!externalHtml.includes("Established by a Two of Swords user") && !externalHtml.includes("Actual creator"));
assert.equal((externalHtml.match(/data-field-id=/g) ?? []).length, 22);
assert.ok(manual.Owners[0].rows.every((row) => row.value === ""));
assert.ok(!JSON.stringify(manual).includes("operational-"));
assert.throws(() => referenceFromOpportunity({ ...record, intake: Object.assign({}, record.intake, { owner_ssn: "protected-canary" }) }), /Invalid Opportunity intake/);

const fields: OpportunityFields = {
  business_legal_name: { value: "QA Provider Name", origin: { class: "provider", source: "Middesk" }, evidence: ["Middesk Business Enrichment"] },
  business_dba: { value: "QA Working Name", origin: { class: "internal", actorName: "Actual editor" } },
  products_services_sold: { value: "Provisional description", origin: { class: "provider", source: "Middesk" }, evidence: ["Middesk Business Enrichment", "Middesk Business Enrichment"] },
  business_phone: { value: "555-0100", origin: { class: "merchant" }, evidence: ["Application confirmation"] },
  business_website: { value: "synthetic.example", origin: { class: "provider", source: "Middesk" }, evidence: ["Middesk Business Enrichment"] },
  business_address: { value: "Candidate must not become answer", origin: { class: "unresolved" }, evidence: ["Arizona registry"] },
  legal_address_same_as_business: { value: false, origin: { class: "internal", actorName: "Actual editor" } },
  has_additional_owners_25_pct: { value: "No", origin: { class: "merchant" } }
};
const retainedFields = JSON.stringify(fields);
const rich = buildOpportunityReference({ business: fields, processing: {
  processing_average_ticket: { value: 0, origin: { class: "provider", source: "Middesk" }, evidence: ["Middesk Business Enrichment"] },
  currently_processing_credit_cards: { value: false, origin: { class: "merchant" } }
} });
assert.equal(rich.Business.find((row) => row.id === "business_address")?.value, "");
assert.deepEqual(rich.Business.find((row) => row.id === "business_address")?.evidence, ["Arizona registry"]);
assert.equal(rich.Business.find((row) => row.id === "products_services_sold")?.provenance.label, "Business Enrichment");
assert.equal(rich.Business.find((row) => row.id === "legal_address_same_as_business")?.value, "Different from business address");
assert.equal(rich.Processing.find((row) => row.id === "processing_average_ticket")?.value, "$0");
assert.equal(rich.Processing[0].value, "No");
assert.equal(rich.Processing.length, 8, "Current Processor remains even for No");
const html = render(rich, "Business");
for (const label of ["Business Enrichment", "Actual editor", "Business Enrichment", "Merchant confirmed", "Awaiting confirmation", "Supporting evidence"]) assert.ok(html.includes(label));
assert.equal(rich.Business[0].provenance.label, "Business Enrichment");
assert.equal(rich.Business.find(row => row.id === "business_website")?.provenance.label, "Business Enrichment");
assert.equal(JSON.stringify(fields), retainedFields, "Display vocabulary does not rewrite retained provider identity/evidence");
assert.ok(!html.includes("Candidate must not become answer"));
const withdrawn = buildOpportunityReference({ business: {
  business_dba: { ...fields.business_dba!, evidence: [] },
  products_services_sold: { value: null, origin: { class: "unresolved" }, evidence: [] }
} });
assert.equal(withdrawn.Business.find((row) => row.id === "business_dba")?.value, "QA Working Name", "Removing evidence does not erase an established human answer");
assert.equal(withdrawn.Business.find((row) => row.id === "products_services_sold")?.value, "");
assert.equal(rows(withdrawn).length, 40, "Withdrawn or pending input does not remove rows");

const mirrored = buildOpportunityReference({ business: { ...fields,
  business_address: { value: "1 Synthetic Street", origin: { class: "provider", source: "Middesk" }, evidence: ["Middesk Business Enrichment"] },
  legal_address_same_as_business: { value: true, origin: { class: "internal", actorName: "Role decider" }, evidence: ["Intake form"] }
} });
const legalStreet = mirrored.Business.find((row) => row.id === "legal_address")!;
assert.equal(legalStreet.value, "1 Synthetic Street");
assert.equal(legalStreet.provenance.label, "Human established", "Provider address evidence did not establish its legal role");
assert.ok(legalStreet.relationship?.includes("Business Enrichment"));
assert.deepEqual(legalStreet.evidence, ["Business Enrichment", "Intake form", "Role decider"]);
render(mirrored, "Business");

const person = (id: string, name: string) => ({ id, fields: { owner_first_name: { value: name, origin: { class: "merchant" as const } } } });
const owners = buildOpportunityReference({ primaryOwner: person("person-a", "Alpha"), additionalOwners: [person("person-c", "Gamma"), person("person-b", "Beta")] });
assert.equal(rows(owners).length, 60);
assert.deepEqual(owners.Owners.map((owner) => [owner.personId, owner.name]), [["person-a", "Alpha"], ["person-c", "Gamma"], ["person-b", "Beta"]]);
assert.equal((render(owners, "Owners").match(/data-field-id=/g) ?? []).length, 30);
assert.throws(() => buildOpportunityReference({ primaryOwner: person("same", "One"), additionalOwners: [person("same", "Two")] }), /identity/);
const dirty = buildOpportunityReference({ business: {
  ...fields,
  business_email: { value: null, origin: { class: "unresolved" }, evidence: ["Middesk Business Enrichment", "raw-protected-canary" as "Middesk Business Enrichment"], raw: "raw-protected-canary" },
  owner_ssn: { value: "raw-protected-canary" }
} as OpportunityFields });
assert.ok(!JSON.stringify(dirty).includes("raw-protected-canary"));
console.log("PASS: actual reference renders, 40-row canonical inventory, primary slot, provenance/evidence separation, zero/No/unset, address roles, person identity, bounded payload and unchanged intake.");
