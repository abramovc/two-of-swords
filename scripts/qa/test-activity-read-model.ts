import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  mergeWorkspaceActivitySources,
  resolveActivityRecordLabel,
  type WorkspaceActivityRow
} from "@/modules/activity/read-model";

const baseRecord = {
  applicationId: "application-one",
  applicationExternalReference: "APP-1001",
  applicationDraftDba: "Draft DBA",
  applicationDraftLegalName: "Draft Legal",
  publicSubmissionDba: "Public DBA",
  publicSubmissionLegalName: "Public Legal",
  merchantId: "merchant-one",
  merchantDbaName: "Merchant DBA",
  merchantLegalName: "Merchant Legal"
};

assert.equal(resolveActivityRecordLabel(baseRecord), "Merchant DBA");
assert.equal(
  resolveActivityRecordLabel({
    ...baseRecord,
    merchantDbaName: " ",
    merchantLegalName: null
  }),
  "Draft DBA"
);
assert.equal(
  resolveActivityRecordLabel({
    ...baseRecord,
    merchantDbaName: null,
    merchantLegalName: null,
    applicationDraftDba: null,
    applicationDraftLegalName: null,
    publicSubmissionDba: null,
    publicSubmissionLegalName: null
  }),
  "APP-1001"
);
assert.equal(
  resolveActivityRecordLabel({
    ...baseRecord,
    merchantDbaName: null,
    merchantLegalName: null,
    applicationDraftDba: null,
    applicationDraftLegalName: null,
    publicSubmissionDba: null,
    publicSubmissionLegalName: null,
    applicationExternalReference: "public-session:protected-token"
  }),
  "Application"
);

function row(
  id: string,
  occurredAt: string,
  sourceType: WorkspaceActivityRow["sourceType"] = "application_created"
): WorkspaceActivityRow {
  return {
    id,
    occurredAt,
    actorKind: "internal",
    actorDisplay: "Internal user",
    activityLabel: "Application created",
    recordKey: "application:application-one",
    recordLabel: "Application",
    destination: "/applications/application-one",
    sourceType,
    result: null
  };
}

const merged = mergeWorkspaceActivitySources(
  [
    [row("created:older", "2026-09-04T12:00:00.000Z")],
    [
      row(
        "submitted:newer",
        "2026-09-05T12:00:00.000Z",
        "application_submitted"
      )
    ]
  ],
  { rowLimit: 10, sourceLimit: 10 }
);
assert.deepEqual(
  merged.rows.map((item) => item.id),
  ["submitted:newer", "created:older"]
);
assert.equal(merged.isTruncated, false);

const truncatedByMerge = mergeWorkspaceActivitySources(
  [[row("one", "2026-09-05T12:00:00.000Z")], [row("two", "2026-09-04T12:00:00.000Z")]],
  { rowLimit: 1, sourceLimit: 10 }
);
assert.equal(truncatedByMerge.rows.length, 1);
assert.equal(truncatedByMerge.isTruncated, true);

const truncatedBySource = mergeWorkspaceActivitySources(
  [
    [
      row("one", "2026-09-05T12:00:00.000Z"),
      row("two", "2026-09-04T12:00:00.000Z")
    ]
  ],
  { rowLimit: 10, sourceLimit: 1 }
);
assert.equal(truncatedBySource.rows.length, 1);
assert.equal(truncatedBySource.isTruncated, true);

const repositoryRoot = process.cwd();
const readModelSource = readFileSync(
  path.join(repositoryRoot, "modules/activity/read-model.ts"),
  "utf8"
);
const activityUiSource = readFileSync(
  path.join(repositoryRoot, "components/activity/activity-log.tsx"),
  "utf8"
);

assert.equal(
  readModelSource.match(/getApplicationDirectVisibilityWhere\(appContext\)/g)
    ?.length,
  7,
  "Every source-specific read must apply existing Application visibility."
);

for (const forbiddenProjection of [
  "applicationNotes.body",
  "operationalEmailNotifications.lastReason",
  "operationalEmailNotifications.providerMessageId",
  "applications.statusChangedAt",
  "applicationSigningCeremonies"
]) {
  assert.equal(
    readModelSource.includes(forbiddenProjection),
    false,
    `Activity read model must not project ${forbiddenProjection}.`
  );
}

assert.equal(activityUiSource.toLowerCase().includes("inspected-row"), false);
assert.equal(activityUiSource.toLowerCase().includes("inspect row"), false);

console.log("Activity read-model contract checks passed.");
