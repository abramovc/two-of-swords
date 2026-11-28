import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { projectOpportunityApplicationSources } from "@/modules/opportunities/application-source";
import { projectOpportunityApplication } from "@/modules/opportunities/application-projection";
import {
  toApplicationLevel2Data,
  visibleLevel2Rows,
} from "@/modules/applications/application-level2";
import {
  getApplicationCurrentAnswers,
  updateApplicationCurrentAnswerRows,
} from "@/modules/applications/fiserv-current-answers";
import type {
  OpportunityField,
  OpportunityFieldId,
} from "@/modules/opportunities/reference";
import type { OpportunityWorkingState } from "@/modules/opportunities/working-state";
import { level2Fixture } from "./application-level2-fixture";

const context = {
  intake: { business_legal_name: "Synthetic handoff" },
  creatorName: "Original agent",
  creatorEmail: null,
};
const state: OpportunityWorkingState = { fields: {} };
const put = (id: OpportunityFieldId, field: OpportunityField) => {
  state.fields[id] = {
    current: field,
    decision: null,
    history: [],
    alternatives: [],
  };
};
const provider = (value: string | boolean): OpportunityField => ({
  value,
  origin: { class: "provider", source: "Middesk" },
  evidence: ["Arizona registry"],
});
put("state_filed", provider("AZ"));
put("business_email", provider("invalid-email"));
put("business_phone", {
  ...provider("6025550123"),
  evidence: ["Middesk Business Enrichment"],
});
put("business_dba", { value: null, origin: { class: "unresolved" } });
put("business_website", {
  ...provider("https://example.test"),
  businessSupport: {
    sources: ["Business website"],
    responseIds: [randomUUID()],
    rule: "direct",
  },
});
put("business_industry", {
  ...provider("5411"),
  evidence: [],
  businessSupport: {
    sources: ["Derived from NAICS"],
    responseIds: [],
    rule: "naics-v1",
  },
});
put("processing_average_ticket", {
  value: "0",
  origin: { class: "internal", actorName: "Original agent" },
});
put("currently_processing_credit_cards", {
  value: false,
  origin: { class: "internal", actorName: "Original agent" },
});
put("current_processor", provider("Must not transfer"));
const sources = projectOpportunityApplicationSources(context, state);
assert.deepEqual(sources, {
  business_legal_name: "Original agent",
  business_industry: "Based on NAICS",
  business_website: "Website · AZ Registry",
  state_filed: "AZ Registry",
  currently_processing_credit_cards: "Original agent",
  processing_average_ticket: "Original agent",
});
assert.doesNotMatch(
  JSON.stringify(sources),
  /Middesk|invalid-email|responseIds|history/,
);
const initial = {
  ...projectOpportunityApplication(context, state),
  fiservApplicationFieldContractVersion: 3,
};
const project = (
  answers: Record<string, unknown>,
  originalSources: Record<string, string> | null = sources,
) =>
  toApplicationLevel2Data({
    ...level2Fixture,
    currentAnswers: getApplicationCurrentAnswers(answers),
    opportunitySources: originalSources,
    detailSections: { business: [], owners: [], processing: [], bank: [] },
    completionLinkLabel: "",
    completionLinkUnavailable: true,
  });
for (const value of ["CA", "", "AZ"]) {
  const edited = updateApplicationCurrentAnswerRows(initial, "business", [
    { fieldKey: "state_filed", value },
    { fieldKey: "business_dba", value: "Entered later" },
  ]);
  const data = project(edited);
  assert.equal(data.showSource, true);
  assert.equal(
    data.rows.business.find((r) => r.fieldKey === "state_filed")?.source,
    "AZ Registry",
  );
  assert.equal(
    data.rows.business.find((r) => r.fieldKey === "business_dba")?.source,
    undefined,
  );
}
const data = project(initial);
const locked = toApplicationLevel2Data({
  ...level2Fixture,
  statusLabel: "Submitted",
  canEditApplicationAnswers: false,
  signedInputsLocked: true,
  opportunitySources: sources,
  detailSections: data.rows,
  completionLinkLabel: "",
  completionLinkUnavailable: true,
});
assert.equal(
  locked.rows.business.find((r) => r.fieldKey === "state_filed")?.source,
  "AZ Registry",
);
assert.equal(project(initial, null).showSource, false);
assert.equal(
  project(initial, {}).showSource,
  true,
  "Linked but no attributable fields still has Source",
);
for (const direction of [undefined, "legal"] as const) {
  put("legal_address_same_as_business", {
    value: true,
    origin: { class: "internal", actorName: "Address agent" },
    ...(direction ? { addressSource: direction } : {}),
  });
  put("legal_address", provider("1 Legal St"));
  put("business_address", {
    value: "2 Business St",
    origin: { class: "internal", actorName: "Business agent" },
  });
  put("billing_address_source", provider("legal"));
  const historical = projectOpportunityApplicationSources(context, state);
  assert.equal(historical.billing_address_source, undefined);
  assert.equal(
    historical[direction ? "business_address" : "legal_address"],
    direction ? "Same as legal address" : "Same as business address",
  );
  assert.equal(
    historical[direction ? "legal_address" : "business_address"],
    direction ? "AZ Registry" : "Business agent",
  );
  const handoff = {
    ...projectOpportunityApplication(context, state),
    fiservApplicationFieldContractVersion: 3,
  };
  for (const equality of ["true", "false", ""]) {
    const edited = updateApplicationCurrentAnswerRows(handoff, "business", [
      { fieldKey: "legal_address_same_as_business", value: equality },
    ]);
    const rows = visibleLevel2Rows(project(edited, historical).rows.business);
    assert.equal(
      rows.find((r) => r.fieldKey === "legal_address")?.source,
      historical.legal_address,
    );
    assert.equal(
      rows.find((r) => r.fieldKey === "business_address")?.source,
      historical.business_address,
    );
  }
}
const empty = projectOpportunityApplicationSources(
  { ...context, intake: {} },
  { fields: {} },
);
assert.deepEqual(empty, {});
assert.throws(() =>
  projectOpportunityApplicationSources(context, { fields: { owner_ssn: {} } }),
);
assert.deepEqual(
  projectOpportunityApplicationSources(context, {
    ...state,
    banking: "protected-canary",
  }),
  projectOpportunityApplicationSources(context, state),
);
console.log(
  "PASS 838: actual sparse transfer eligibility, approved vocabulary, false/zero, excluded/invalid fields, historical edit/clear/re-entry and locked rows, both address directions and two-column origin flag (in-memory).",
);
