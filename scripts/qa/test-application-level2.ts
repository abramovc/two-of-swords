import assert from "node:assert/strict";
import { level2Fixture } from "./application-level2-fixture";
import {
  visibleLevel2Rows,
  displayLevel2Value,
  toApplicationLevel2Data,
} from "@/modules/applications/application-level2";
import { FISERV_V3_FIELD_DEFINITIONS } from "@/modules/applications/fiserv-v2-field-contract";

const rows = Object.values(level2Fixture.rows).flat();
assert.deepEqual(
  rows.map((row) => row.fieldKey).sort(),
  FISERV_V3_FIELD_DEFINITIONS.map((field) => field.fieldKey).sort(),
);
for (const row of rows.filter(
  (row) =>
    row.fieldKey?.startsWith("bank_") ||
    ["owner_ssn", "owner_date_of_birth"].includes(row.fieldKey!),
))
  assert.equal(row.readOnly, true);
assert.equal(
  rows.find((row) => row.fieldKey === "owner_ssn")?.value,
  "On file",
);
assert.equal(
  rows.find((row) => row.fieldKey === "owner_date_of_birth")?.value,
  "On file",
);
assert.ok(!JSON.stringify(level2Fixture).includes("SSN ending"));
const historicalRows = {
  ...level2Fixture.rows,
  business: [{ label: "Historical field", value: "Original value" }],
};
assert.deepEqual(
  toApplicationLevel2Data({
    ...level2Fixture,
    canEditApplicationAnswers: false,
    detailSections: historicalRows,
    completionLinkLabel: "",
    completionLinkUnavailable: true,
  }).rows,
  historicalRows,
);
assert.equal(displayLevel2Value({ label: "Empty", value: "" }), "—");
assert.equal(
  displayLevel2Value({ label: "Zero", value: "0", unit: "percent" }),
  "0%",
);
assert.equal(
  displayLevel2Value({
    label: "No",
    value: "false",
    optionLabels: { false: "No" },
  }),
  "No",
);
const same = visibleLevel2Rows(
  level2Fixture.rows.business.map((row) =>
    row.fieldKey === "legal_address_same_as_business"
      ? { ...row, value: "true" }
      : row,
  ),
);
assert.ok(!same.some((row) => row.fieldKey === "billing_address_source"));
assert.equal(
  same.find((row) => row.fieldKey === "legal_address")?.value,
  same.find((row) => row.fieldKey === "business_address")?.value,
);
assert.equal(
  same.find((row) => row.fieldKey === "legal_address")?.readOnly,
  true,
);
assert.ok(
  !visibleLevel2Rows(level2Fixture.rows.processing).some(
    (row) => row.fieldKey === "current_processor",
  ),
);
assert.ok(
  visibleLevel2Rows(
    level2Fixture.rows.processing.map((row) =>
      row.fieldKey === "currently_processing_credit_cards"
        ? { ...row, value: "true" }
        : row,
    ),
  ).some((row) => row.fieldKey === "current_processor"),
);
console.log(
  "Level 2 catalogue completeness, protected summaries, conditional rows and empty/zero/No passed (no database writes).",
);
