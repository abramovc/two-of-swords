import assert from "node:assert/strict";
import {
  reportedEvidence,
  evidenceGroups,
  evidencePageSize,
  validEvidenceRequest,
} from "@/modules/opportunities/reported-evidence";
import { opportunityBusinessSummary } from "@/modules/opportunities/business-summary";
import { readEnrichmentEvidence } from "@/modules/opportunities/enrichment-view";
import { workspaceSource } from "@/modules/opportunities/workspace-view";
import { changeOpportunityField } from "@/modules/opportunities/working-state";
import { projectOpportunityApplicationSources } from "@/modules/opportunities/application-source";
import { reportedEvidenceFixture } from "./reported-evidence-fixture";
import { workspaceFixture } from "./opportunity-workspace-fixture";
const key = "a".repeat(64),
  raw = reportedEvidenceFixture();
const before = JSON.stringify(raw);
const full = readEnrichmentEvidence(raw, true)!;
const report = reportedEvidence(full, key);
for (const limitation of [
  "Industry classification is incomplete",
  "Industry classification is malformed",
]) {
  for (const populated of [false, true]) {
    const evidence = readEnrichmentEvidence(
      {
        ...raw,
        limitations: [limitation],
        observations: raw.observations.filter(
          (o) => populated || o.kind !== "classification",
        ),
      },
      true,
    )!;
    const groups = reportedEvidence(evidence, key).groups;
    assert.equal(
      groups.activities.notice,
      populated
        ? "Activity classification may be incomplete."
        : "Activity classification is unavailable.",
    );
    assert.equal(groups.activities.total, populated ? 4 : 0);
    for (const group of evidenceGroups.filter((g) => g !== "activities" && g !== "naics")) {
      assert.equal(
        groups[group].notice,
        "",
        `${limitation} is scoped to activities`,
      );
      assert.equal(groups[group].total, report.groups[group].total);
    }
  }
}
assert.equal(
  reportedEvidence({ ...full, observations: [] }, key).groups.activities.notice,
  "",
  "Known-empty activity reports remain distinct from unavailable classification",
);
const person = {
  kind: "person",
  attributes: {
    name: "Alex Example",
    titles: ["Member"],
    emails: ["alex.one@example.com"],
  },
  sources: [],
};
const otherPerson = {
  ...person,
  attributes: { ...person.attributes, emails: ["alex.two@example.com"] },
};
const peopleReport = (observations: unknown[]) =>
  reportedEvidence(
    readEnrichmentEvidence({ version: 2, observations, limitations: [] }, true),
    key,
  );
assert.equal(
  peopleReport([person, otherPerson]).groups.people.total,
  2,
  "Same name/role without identity must not merge different people",
);
assert.equal(
  peopleReport([person, person]).groups.people.total,
  2,
  "Repeated unidentified reports do not prove a shared identity",
);
assert.equal(
  peopleReport([
    { ...person, providerId: "person-1" },
    { ...otherPerson, providerId: "person-2" },
  ]).groups.people.total,
  2,
);
assert.equal(
  peopleReport([
    { ...person, providerId: "person-1" },
    { ...person, providerId: "person-1" },
  ]).groups.people.total,
  1,
  "Compatible repeated explicit identities still deduplicate",
);
assert.equal(
  peopleReport(
    [1, 2].map(() => ({
      kind: "registered_role",
      attributes: {
        name: "Alex Example",
        role: "Member",
        registration_id: "same-filing",
      },
      sources: [],
    })),
  ).groups.people.total,
  2,
  "A shared filing does not establish person identity",
);
const unidentified = peopleReport(
  Array.from({ length: 7 }, (_, i) => ({
    ...person,
    attributes: { ...person.attributes, emails: [`alex.${i}@example.com`] },
  })),
);
assert.equal(unidentified.groups.people.total, 7);
assert.equal(unidentified.groups.people.rows.length, 5);
assert(
  !JSON.stringify(unidentified).includes("@example.com"),
  "Identity preservation must not expose contact data",
);
assert.equal(report.groups.registrations.total, 13);
assert.equal(report.groups.people.total, 8);
assert.equal(report.groups.addresses.total, 231);
assert.equal(report.groups.activities.total, 4);
const unrelatedAddress = reportedEvidence(
  {
    ...full,
    observations: [
      {
        kind: "registration",
        attributes: { state: "DE", status: "active" },
        sources: [],
      },
      {
        kind: "address",
        attributes: { full_address: "1 Example Road" },
        sources: [],
      },
    ],
  },
  key,
);
assert.equal(
  unrelatedAddress.groups.addresses.rows[0].source,
  "Business record",
  "Missing identifiers never associate an address with an unrelated registry",
);
assert(report.groups.activities.rows.some((r) => /wholesaling/.test(r.value)));
assert.equal(
  reportedEvidence(readEnrichmentEvidence(raw), key).groups.people.total,
  0,
  "Fixture really defeats the old display cap",
);
for (const group of evidenceGroups) {
  const received = [];
  for (
    let offset = 0;
    offset < report.groups[group].total;
    offset += evidencePageSize
  ) {
    const page = reportedEvidence(full, key, { key, group, offset }).groups[
      group
    ];
    assert(page.rows.length <= evidencePageSize);
    received.push(...page.rows);
  }
  assert.equal(
    received.length,
    report.groups[group].total,
    `${group}: every report reachable`,
  );
  if (group === "registrations")
    assert.equal(
      received.filter((r) => /Conflicting evidence/.test(r.value)).length,
      2,
    );
}
assert.equal(JSON.stringify(raw), before);
const data = workspaceFixture("manual");
data.research = data.context.research = {
  enrichment: "completed",
  settled: true,
};
data.state = { fields: {} };
data.reported = report;
const codesOnly = workspaceFixture("manual");
codesOnly.state = { fields: {} };
codesOnly.reported = reportedEvidence(
  {
    ...full,
    observations: [
      {
        kind: "classification",
        attributes: { naics_codes: ["238990"] },
        sources: [],
      },
    ],
  },
  key,
);
assert(
  opportunityBusinessSummary(codesOnly).some(
    (row) => row.value === "Reported classification: NAICS 238990",
  ),
);
const summary = opportunityBusinessSummary(data);
assert(summary.some((r) => r.value.includes("Corporation")));
assert(summary.some((r) => r.value.includes("Formed January 2, 2018")));
assert(summary.some((r) => r.value.includes("Commercial shade")));
assert(summary.some((r) => r.value.includes("Member")));
assert(!summary.some((r) => /started|primary|% ownership/i.test(r.value)));
const crowded = {
  ...full,
  observations: [
    ...Array.from({ length: 8 }, (_, i) => ({
      kind: "formation" as const,
      attributes: { entity_type: `Reported structure ${i}` },
      sources: [],
    })),
    ...full.observations,
  ],
};
data.reported = reportedEvidence(crowded, key);
assert(
  !data.reported.groups.formation.rows.some((r) => r.topic === "formation"),
);
assert(
  opportunityBusinessSummary(data).some((r) =>
    r.value.includes("Formed January 2, 2018"),
  ),
  "Formation orientation is independent of inventory page order",
);
data.reported = report;
const actor = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Human Editor",
};
for (const fieldId of [
  "products_services_sold",
  "company_structure",
  "business_start_date",
  "owner_first_name",
  "owner_last_name",
  "owner_title",
] as const) {
  data.state = changeOpportunityField({
    context: data.context,
    state: data.state,
    actor,
    now: new Date().toISOString(),
    currentRevision: data.revision,
    request: {
      kind: "edit",
      fieldId,
      value: "",
      expectedRevision: data.revision,
      operationId: crypto.randomUUID(),
    },
  }).state;
}
assert.equal(
  opportunityBusinessSummary(data).length,
  0,
  "Explicit human clears never refill the summary from reports",
);
assert.equal(
  data.reported.groups.people.total,
  8,
  "Reported evidence stays inspectable",
);
data.state.fields.products_services_sold = {
  current: {
    value: "Human corrected activity",
    origin: { class: "internal", actorName: actor.name },
  },
  decision: null,
  alternatives: [],
  history: [],
};
assert.deepEqual(opportunityBusinessSummary(data), [
  {
    value: "Products / services: Human corrected activity",
    source: actor.name,
  },
]);
data.state.fields.has_additional_owners_25_pct = {
  current: {
    value: "Yes",
    origin: { class: "provider", source: "Middesk" },
    businessSupport: {
      rule: "ownership",
      sources: ["Ownership record"],
      responseIds: [],
      qualifications: ["Ownership unconfirmed"],
    },
  },
  decision: null,
  alternatives: [],
  history: [],
};
assert.equal(
  workspaceSource(data, "has_additional_owners_25_pct"),
  "Inferred from ownership roles",
);
assert(
  opportunityBusinessSummary(data).some(
    (row) =>
      row.value === "Additional owners (25%+): Yes" &&
      row.source === "Inferred from ownership roles",
  ),
);
assert.equal(
  projectOpportunityApplicationSources(data.context, data.state)
    .has_additional_owners_25_pct,
  "Inferred from ownership roles",
);
data.state.fields.business_start_date = {
  current: {
    value: "2020-02-03",
    origin: { class: "internal", actorName: actor.name },
  },
  decision: null,
  alternatives: [],
  history: [],
};
assert(
  opportunityBusinessSummary(data).some(
    (row) =>
      row.value === "Business start / formation date: February 3, 2020" &&
      row.source === actor.name,
  ),
);
const privateReport = readEnrichmentEvidence(
  {
    ...raw,
    observations: [
      {
        kind: "person",
        attributes: {
          name: "123-45-6789",
          dob: "PRIVATE_CANARY",
          titles: ["Director"],
          bank: "PRIVATE_CANARY",
        },
        sources: [],
      },
    ],
  },
  true,
);
assert(
  !JSON.stringify(reportedEvidence(privateReport, key)).includes(
    "PRIVATE_CANARY",
  ),
);
assert.equal(reportedEvidence(privateReport, key).groups.people.total, 1);
assert.match(reportedEvidence(privateReport, key).groups.people.rows[0].value, /Name not reported/);
assert(!JSON.stringify(reportedEvidence(privateReport, key)).includes("123-45-6789"));
for (const offset of [-1, 1, Infinity, NaN, "5"])
  assert.equal(validEvidenceRequest({ key, group: "people", offset }), false);
assert.equal(validEvidenceRequest({ key, group: "people", offset: 5 }), true);
assert.equal(validEvidenceRequest({ key, group: "raw", offset: 0 }), false);
console.log(
  "PASS: category completeness and paging, filing conflicts, generic structure/formation/activity/people summary, human edits/clears, inferred-owner handoff and sanitized output.",
);
