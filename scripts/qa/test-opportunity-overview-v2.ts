import {
  overviewReportLabel,
  overviewJurisdiction,
  overviewFilings,
} from "@/modules/opportunities/overview-evidence";
import {
  productionShapeFixture,
  productionShapeNames,
} from "./overview-v2-production-shapes";
import assert from "node:assert/strict";
import {
  overviewWorkingFact,
  overviewAddress,
} from "@/modules/opportunities/overview-working";
import { reportedEvidence } from "@/modules/opportunities/reported-evidence";
import {
  projectCanonicalReports,
  projectCanonicalEnrichment,
  type CanonicalPublication,
} from "@/modules/opportunities/middesk-evidence";
import { changeOpportunityField } from "@/modules/opportunities/working-state";
import { workspaceFixture } from "./opportunity-workspace-fixture";
const data = workspaceFixture("settled");
const actor = { id: crypto.randomUUID(), name: "Synthetic reviewer" };
const edit = (
  fieldId: "products_services_sold" | "business_website" | "business_address",
  kind: "edit" | "no_website",
  value = "",
) => {
  const result = changeOpportunityField({
    context: data.context,
    state: data.state,
    currentRevision: data.revision,
    request: {
      operationId: crypto.randomUUID(),
      expectedRevision: data.revision,
      fieldId,
      kind,
      value,
    },
    actor,
    now: "2026-10-25T00:00:00Z",
  });
  data.state = result.state;
  data.revision += Number(result.changed);
};
edit("products_services_sold", "edit", "Human selected services");
assert.equal(
  overviewWorkingFact(data, "products_services_sold").value,
  "Human selected services",
);
edit("products_services_sold", "edit", "");
const cleared = overviewWorkingFact(data, "products_services_sold");
assert.equal(cleared.value, "");
assert.equal(cleared.empty, "Not set");
assert.match(cleared.attribution, /Cleared by Synthetic/);
edit("business_website", "no_website");
assert.equal(overviewWorkingFact(data, "business_website").value, "No website");
edit("business_website", "edit", "human-site.test");
edit("business_website", "edit", "");
assert.equal(overviewWorkingFact(data, "business_website").value, "");
edit("business_address", "edit", "");
assert(
  !overviewAddress(data, "business").value.includes("Warner"),
  "Cleared street must not reappear from legal/report fallback",
);
const frozen = JSON.stringify(data);
for (let i = 0; i < 3; i++) overviewWorkingFact(data, "products_services_sold");
assert.equal(
  JSON.stringify(data),
  frozen,
  "Read presentation cannot rewrite decisions/history",
);
const businessId = crypto.randomUUID(),
  responseId = crypto.randomUUID();
const filing = {
  id: "filing-one",
  state: "CA",
  jurisdiction: "FOREIGN",
  status: "inactive",
  registrationDate: "2025-01-02",
  fileNumber: "111222333",
  registeredAgent: {
    name: "Agent Example",
    address: "10 Synthetic Agent Street",
    ssn: "PRIVATE_CANARY",
  },
  officers: [{ name: "Same Name", title: "Director", email: "PRIVATE_CANARY" }],
};
const publication: CanonicalPublication = {
  pin: {
    version: 1,
    acquisitionId: crypto.randomUUID(),
    responseIds: [responseId],
    status: "complete",
    diagnostic: null,
    queryVersion: 2,
    progress: {},
  },
  responses: [
    {
      id: responseId,
      surface: "graphql",
      path: "/graphql",
      request: {},
      httpStatus: 200,
      diagnostic: null,
      receivedAt: "2026-10-25T00:00:00Z",
      body: {
        data: {
          business: {
            id: businessId,
            registrations: {
              nodes: [
                filing,
                {
                  ...filing,
                  id: "filing-two",
                  registrationDate: "2026-02-03",
                  status: "active",
                  registeredAgent: null,
                  officers: [],
                },
                { ...filing, status: "active" },
              ],
            },
            people: {
              nodes: [
                {
                  id: "person-one",
                  name: "Same Name",
                  titles: [{ title: "Member" }],
                  emailAddresses: [{ email: "PRIVATE_CANARY" }],
                },
                {
                  id: "person-two",
                  name: "Same Name",
                  titles: [{ title: "Member" }],
                },
              ],
            },
            addresses: {
              nodes: [
                {
                  id: "address-one",
                  fullAddress: "10 Synthetic Street",
                  submitted: true,
                  labels: ["registered_agent"],
                  isRegisteredAgent: false,
                },
              ],
            },
          },
        },
      },
    },
  ],
};
const before = JSON.stringify(publication);
const oldProjection = projectCanonicalEnrichment(publication, businessId, true);
const projected = projectCanonicalReports(publication, businessId);
assert(
  !JSON.stringify(oldProjection).includes("10 Synthetic Agent Street"),
  "Publisher/resolver projection unchanged",
);
const report = reportedEvidence(projected.evidence, "a".repeat(64));
const filings = report.groups.registrations.rows;
assert.equal(
  filings.length,
  3,
  "Two same-state filing IDs and a conflicting report remain distinct",
);
assert.equal(filings.filter((r) => r.filing?.conflict).length, 2);
assert.equal(
  filings.find((r) => r.filing?.identity === "id:filing-two")?.filing
    ?.registeredOn,
  "2026-02-03",
);
assert.equal(
  filings.find((r) => r.filing?.identity === "id:filing-two")?.filing?.agents
    .length,
  0,
  "Never attach an agent by shared state/name",
);
assert.equal(filings[0].filing?.agents[0].address, "10 Synthetic Agent Street");
assert.equal(filings[0].filing?.officers[0].name, "Same Name");
assert.equal(
  report.groups.people.rows.filter((r) => r.detail?.kind === "person").length,
  2,
  "Equal names cannot merge person IDs",
);
assert(!JSON.stringify(report).includes("PRIVATE_CANARY"));
assert(
  !JSON.stringify(report).includes(responseId),
  "Raw response identity is not a generic browser field",
);
assert(
  report.groups.addresses.rows.some(
    (r) =>
      r.detail?.kind === "address" &&
      r.detail.notes.some((n) => n.includes("not flagged")),
  ),
  "Submitted address role metadata survives without counting as corroboration",
);
assert.equal(
  report.summary.formation.filter((r) => r.detail?.kind === "formation").length,
  0,
  "Registration date is not formation",
);
assert.equal(JSON.stringify(publication), before, "Retained inputs unchanged");
const recovered = reportedEvidence(
  projected.evidence,
  "a".repeat(64),
  undefined,
  [],
  { [responseId]: "2026-10-25T01:00:00Z" },
);
assert(
  recovered.groups.registrations.rows.every((r) =>
    /Middesk recovery/.test(r.source),
  ),
);
const classification = reportedEvidence(
  {
    version: 2,
    limitations: [],
    observations: [
      {
        kind: "classification",
        attributes: { name: "Insufficient data", naics_codes: ["999999"] },
        sources: [],
      },
    ],
  },
  "b".repeat(64),
);
assert.equal(
  classification.groups.naics.rows[0].detail?.kind,
  "classification",
);
assert.equal(
  classification.groups.naics.rows[0].detail &&
    "description" in classification.groups.naics.rows[0].detail
    ? classification.groups.naics.rows[0].detail.description
    : "",
  "Insufficient data",
);
assert.equal(reportedEvidence(null, "x").websiteState, "unavailable");
assert.equal(
  reportedEvidence({ version: 2, observations: [], limitations: [] }, "x")
    .websiteState,
  "not-reported",
);
console.log(
  "PASS: human authority/clear/no-website, unchanged inputs, same-state filings, exact role joins, distinct same-name people, address metadata, registration-vs-formation, paired literal classification and sensitive-data allowlist. Synthetic projection proof, not live authorization proof.",
);

for (const name of productionShapeNames) {
  const shape = productionShapeFixture(name);
  const original = JSON.stringify(shape);
  if (["populated", "human", "historical"].includes(name))
    assert.equal(overviewWorkingFact(shape, "company_structure").value, "LLC");
  if (["human", "historical"].includes(name)) {
    assert.equal(
      overviewWorkingFact(shape, "products_services_sold").value,
      "Human selected services",
    );
    assert.equal(overviewWorkingFact(shape, "business_industry").code, "5999");
    assert.ok(shape.application);
  }
  if (name === "historical")
    assert.equal(
      overviewWorkingFact(shape, "business_website").value,
      "saved-human-site.test",
    );
  if (name === "partial") assert.equal(shape.research?.enrichment, "partial");
  if (name === "inactive") {
    assert.equal(shape.status, "new");
    assert.equal(
      shape.reported?.groups.registrations.rows[0].filing?.standing,
      "inactive",
    );
  }
  assert.equal(JSON.stringify(shape), original);
}
console.log(
  "PASS: five minimal synthetic Production shape equivalents preserve selected/absent facts, human activity/MCC, historical website and workflow-vs-standing distinctions.",
);

const sentinel = productionShapeFixture("populated");
sentinel.state.fields.products_services_sold!.current.value =
  "Insufficient data";
const providerSentinel = overviewWorkingFact(
  sentinel,
  "products_services_sold",
);
assert.equal(providerSentinel.unavailable, true);
assert(
  providerSentinel.sources.some((s) => s.asReported === "Insufficient data"),
);
sentinel.state = changeOpportunityField({
  context: sentinel.context,
  state: sentinel.state,
  currentRevision: sentinel.revision,
  request: {
    operationId: crypto.randomUUID(),
    expectedRevision: sentinel.revision,
    fieldId: "products_services_sold",
    kind: "edit",
    value: "Insufficient data",
  },
  actor,
  now: "2026-10-25T00:00:00Z",
}).state;
assert.equal(
  overviewWorkingFact(sentinel, "products_services_sold").unavailable,
  undefined,
);
assert.equal(
  overviewWorkingFact(sentinel, "products_services_sold").value,
  "Insufficient data",
);
sentinel.state.fields.products_services_sold!.decision!.kind = "accept";
assert.equal(
  overviewWorkingFact(sentinel, "products_services_sold").unavailable,
  undefined,
);
assert.equal(
  overviewReportLabel("GOVERNINGPERSON · EXECUTOR · Officer"),
  "Governing person · Executor · Officer",
);
assert.equal(overviewReportLabel("GOOD_STANDING"), "Good standing");
assert.equal(overviewReportLabel("CORPORATION"), "Corporation");
for (const literal of [
  "UNKNOWN_STATUS",
  "constructor",
  "toString",
  "__proto__",
])
  assert.equal(overviewReportLabel(literal), literal);
assert.equal(overviewJurisdiction("NM"), "New Mexico");
const ordered = overviewFilings(
  {
    version: 2,
    limitations: [],
    observations: [
      {
        kind: "registration",
        providerId: "foreign",
        sources: [],
        attributes: { state: "CA", jurisdiction: "FOREIGN", status: "active" },
      },
      {
        kind: "registration",
        providerId: "domestic",
        sources: [],
        attributes: { state: "WY", jurisdiction: "DOMESTIC", status: "active" },
      },
    ],
  },
  {},
);
assert.equal(ordered[0].filing.identity, "id:domestic");
console.log(
  "PASS: provider-only sentinel adaptation preserves deliberate human values; bounded known-token labels leave unknowns literal; explicit domestic filing precedes foreign without merging identities.",
);
