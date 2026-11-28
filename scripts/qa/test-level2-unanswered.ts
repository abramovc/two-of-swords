import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { level2Fixture } from "./application-level2-fixture";
import {
  changedLevel2Rows,
  displayLevel2Value,
  toApplicationLevel2Data,
} from "@/modules/applications/application-level2";
import {
  getApplicationCurrentAnswers,
  updateApplicationCurrentAnswerRows,
} from "@/modules/applications/fiserv-current-answers";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import {
  FISERV_V3_FIELD_DEFINITIONS,
  getFiservDraftPathValue,
} from "@/modules/applications/fiserv-v2-field-contract";
import { projectOpportunityApplication } from "@/modules/opportunities/application-projection";
import {
  sectionChanges,
  sectionValues,
} from "@/modules/opportunities/section-save";
import {
  changeOpportunityField,
  parseOpportunityWorkingState,
  type OpportunityWorkingState,
} from "@/modules/opportunities/working-state";

const context = {
  intake: { business_legal_name: "835 synthetic" },
  creatorName: "Synthetic",
  creatorEmail: null,
};
const sparse = {
  ...projectOpportunityApplication(context, { fields: {} }),
  fiservApplicationFieldContractVersion: 3,
};
function level2(raw: Record<string, unknown>) {
  return toApplicationLevel2Data({
    ...level2Fixture,
    currentAnswers: getApplicationCurrentAnswers(raw),
    detailSections: { business: [], owners: [], processing: [], bank: [] },
    completionLinkLabel: "",
    completionLinkUnavailable: true,
  });
}
const roundTrip = (raw: Record<string, unknown>) =>
  JSON.parse(JSON.stringify(raw));
for (const answer of [undefined, null, true, false]) {
  const business = {
    legalName: "835 synthetic",
    ...(answer !== undefined ? { legalAddressSameAsBusiness: answer } : {}),
  };
  const before = { ...sparse, business };
  const rows = level2(before).rows.business;
  const equality = rows.find(
    (r) => r.fieldKey === "legal_address_same_as_business",
  )!;
  assert.equal(equality.value, answer == null ? "" : String(answer));
  assert.equal(
    displayLevel2Value(equality),
    answer == null ? "—" : answer ? "Yes" : "No",
  );
  const edits = changedLevel2Rows(
    rows.map((r) =>
      r.fieldKey === "business_email"
        ? { ...r, value: "edit@example.test" }
        : r,
    ),
    rows,
  );
  assert.deepEqual(
    edits.map((r) => r.fieldKey),
    ["business_email"],
  );
  const saved = roundTrip(
    updateApplicationCurrentAnswerRows(before, "business", edits),
  );
  assert.deepEqual(saved, {
    ...before,
    business: { ...business, email: "edit@example.test" },
  });
  assert.equal(
    level2(saved).rows.business.find((r) => r.fieldKey === equality.fieldKey)!
      .value,
    equality.value,
  );
  assert.deepEqual(
    updateApplicationCurrentAnswerRows(before, "business", []),
    before,
  );
  for (const choice of ["true", "false", ""]) {
    const savedChoice = roundTrip(
      updateApplicationCurrentAnswerRows(before, "business", [
        { fieldKey: equality.fieldKey, value: choice },
      ]),
    );
    assert.equal(
      savedChoice.business.legalAddressSameAsBusiness,
      choice === "" ? null : choice === "true",
    );
    assert.equal(
      level2(savedChoice).rows.business.find(
        (r) => r.fieldKey === equality.fieldKey,
      )!.value,
      choice,
    );
  }
}
const sparseRows = level2(sparse).rows;
for (const field of FISERV_V3_FIELD_DEFINITIONS.filter(
  (f) =>
    f.storageBoundary === "normal_packet_data" &&
    (f.valueType === "boolean" || f.options?.length),
)) {
  const section =
    field.internalSection === "owner" ? "owners" : field.internalSection;
  const rows = sparseRows[section as keyof typeof sparseRows];
  assert.equal(rows.find((r) => r.fieldKey === field.fieldKey)!.value, "");
  const choice =
    field.valueType === "boolean" ? "false" : field.options![0].value;
  const set = updateApplicationCurrentAnswerRows(sparse, section, [
    { fieldKey: field.fieldKey, value: choice },
  ]);
  assert.equal(
    getFiservDraftPathValue(set, field.draftPath),
    field.valueType === "boolean" ? false : choice,
  );
  const clear = roundTrip(
    updateApplicationCurrentAnswerRows(set, section, [
      { fieldKey: field.fieldKey, value: "" },
    ]),
  );
  assert.equal(
    Object.values(level2(clear).rows)
      .flat()
      .find((r) => r.fieldKey === field.fieldKey)!.value,
    "",
  );
  if (field.valueType === "boolean")
    assert.equal(getFiservDraftPathValue(clear, field.draftPath), null);
}
const zero = updateApplicationCurrentAnswerRows(sparse, "processing", [
  { fieldKey: "processing_average_ticket", value: "0" },
]);
assert.deepEqual(zero, { ...sparse, processing: { averageTicket: "0" } });
const owner = updateApplicationCurrentAnswerRows(sparse, "owners", [
  { fieldKey: "owner_first_name", value: "Synthetic" },
  { fieldKey: "owner_ssn", value: "protected-canary" },
]);
assert.deepEqual(owner, { ...sparse, owners: [{ firstName: "Synthetic" }] });
const mirror = {
  ...sparse,
  business: {
    legalAddressSameAsBusiness: true,
    businessAddress: { street: "Source" },
    legalAddress: { street: "Source" },
  },
};
const moved = getApplicationCurrentAnswers(
  updateApplicationCurrentAnswerRows(mirror, "business", [
    { fieldKey: "business_address", value: "Moved" },
  ]),
);
assert.equal(moved.business.legalAddress.street, "Moved");
const separate = getApplicationCurrentAnswers(
  updateApplicationCurrentAnswerRows(mirror, "business", [
    { fieldKey: "legal_address_same_as_business", value: "" },
    { fieldKey: "legal_address", value: "Separate" },
  ]),
);
assert.equal(separate.business.legalAddressSameAsBusiness, null);
assert.equal(separate.business.legalAddress.street, "Separate");
for (const version of [undefined, 2])
  assert.equal(
    getFiservDraftData({ fiservApplicationFieldContractVersion: version })
      .business.legalAddressSameAsBusiness,
    false,
    "Historical normalization unchanged",
  );
for (const value of [null, true, false]) {
  let state: OpportunityWorkingState = parseOpportunityWorkingState({
    fields: {
      legal_address_same_as_business: {
        current: {
          value,
          origin:
            value === null
              ? { class: "unresolved" }
              : { class: "internal", actorName: "Synthetic" },
        },
        decision: null,
        alternatives: [],
        history: [],
      },
    },
  });
  const changes = sectionChanges(context, state, "Business", {
    ...sectionValues(context, state),
    business_email: "edit@example.test",
  });
  assert.deepEqual(changes, [
    { fieldId: "business_email", kind: "edit", value: "edit@example.test" },
  ]);
  const original = structuredClone(state.fields.legal_address_same_as_business);
  state = changeOpportunityField({
    context,
    state,
    request: { ...changes[0], operationId: randomUUID(), expectedRevision: 0 },
    actor: { id: randomUUID(), name: "Synthetic" },
    now: new Date().toISOString(),
    currentRevision: 0,
  }).state;
  assert.deepEqual(
    parseOpportunityWorkingState(roundTrip(state)).fields
      .legal_address_same_as_business,
    original,
  );
}
console.log(
  "PASS 835: sparse projection/patch/reload, null/Yes/No/clear, changed rows, neighboring selects, zero, protected exclusion, address dependency, historical versions and Opportunity preservation (in-memory).",
);
