import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  APPLICATION_OPERATIONAL_TEXT_MAX_LENGTH,
  APPLICATION_OPERATIONAL_URL_MAX_LENGTH,
  getSafeApplicationOperationalUrl,
  normalizeApplicationOperationalDetails
} from "@/modules/applications/operational-details";
import { getApplicationResponsibilityCapabilities } from "@/modules/applications/responsibility";
import { fingerprint } from "@/modules/applications/fiserv-final-artifacts/crypto";

const empty = normalizeApplicationOperationalDetails({
  middeskUrl: " \t ",
  hubspotUrl: "",
  processor: "\n",
  gateway: "  "
});
assert.deepEqual(empty, {
  ok: true,
  details: {
    middeskUrl: null,
    hubspotUrl: null,
    processor: null,
    gateway: null
  }
});

const normalized = normalizeApplicationOperationalDetails({
  middeskUrl: " HTTPS://Example.COM:443/path/to/case?next=%2Fhome#review ",
  hubspotUrl: "http://EXAMPLE.com:80/crm?id=123#company",
  processor: "  First   Data  ",
  gateway: "  Authorize.Net  "
});
assert.deepEqual(normalized, {
  ok: true,
  details: {
    middeskUrl: "https://example.com/path/to/case?next=%2Fhome#review",
    hubspotUrl: "http://example.com/crm?id=123#company",
    processor: "First   Data",
    gateway: "Authorize.Net"
  }
});

for (const [field, value] of [
  ["middeskUrl", "/relative/path"],
  ["middeskUrl", "example.com/path"],
  ["middeskUrl", "ftp://example.com/file"],
  ["middeskUrl", "https://?case=missing-host"],
  ["hubspotUrl", "javascript:alert(1)"],
  ["hubspotUrl", "https://user:secret@example.com/company"]
] as const) {
  const result = normalizeApplicationOperationalDetails({
    middeskUrl: "",
    hubspotUrl: "",
    processor: "",
    gateway: "",
    [field]: value
  });

  assert.equal(result.ok, false, `${field} must reject ${value}`);
  if (!result.ok) {
    assert.ok(result.fieldErrors[field]);
  }
}

const exactUrlPrefix = "https://example.com/";
const exactLengthUrl = `${exactUrlPrefix}${"a".repeat(
  APPLICATION_OPERATIONAL_URL_MAX_LENGTH - exactUrlPrefix.length
)}`;
const exactUrlResult = normalizeApplicationOperationalDetails({
  middeskUrl: exactLengthUrl,
  hubspotUrl: "",
  processor: "",
  gateway: ""
});
assert.equal(exactUrlResult.ok, true);

const longUrlResult = normalizeApplicationOperationalDetails({
  middeskUrl: `${exactLengthUrl}a`,
  hubspotUrl: "",
  processor: "",
  gateway: ""
});
assert.equal(longUrlResult.ok, false);
if (!longUrlResult.ok) {
  assert.equal(
    longUrlResult.fieldErrors.middeskUrl,
    `Middesk URL must be ${APPLICATION_OPERATIONAL_URL_MAX_LENGTH} characters or fewer.`
  );
}

const exactText = "p".repeat(APPLICATION_OPERATIONAL_TEXT_MAX_LENGTH);
assert.equal(
  normalizeApplicationOperationalDetails({
    middeskUrl: "",
    hubspotUrl: "",
    processor: exactText,
    gateway: exactText
  }).ok,
  true
);
const longTextResult = normalizeApplicationOperationalDetails({
  middeskUrl: "",
  hubspotUrl: "",
  processor: `${exactText}p`,
  gateway: `${exactText}g`
});
assert.equal(longTextResult.ok, false);
if (!longTextResult.ok) {
  assert.deepEqual(Object.keys(longTextResult.fieldErrors).sort(), [
    "gateway",
    "processor"
  ]);
}

assert.equal(
  getSafeApplicationOperationalUrl("https://Example.com/case?q=1#review"),
  "https://example.com/case?q=1#review"
);
assert.equal(getSafeApplicationOperationalUrl("javascript:alert(1)"), null);
assert.equal(getSafeApplicationOperationalUrl(null), null);

const malformedInput = normalizeApplicationOperationalDetails({
  middeskUrl: 42,
  hubspotUrl: null,
  processor: {},
  gateway: []
});
assert.equal(malformedInput.ok, false);
if (!malformedInput.ok) {
  assert.deepEqual(Object.keys(malformedInput.fieldErrors).sort(), [
    "gateway",
    "hubspotUrl",
    "middeskUrl",
    "processor"
  ]);
}
assert.equal(normalizeApplicationOperationalDetails(null).ok, false);

for (const [userId, role, expected] of [
  ["admin", "admin", true],
  ["owner", "standard", true],
  ["assignee", "standard", true],
  ["unrelated", "standard", false]
] as const) {
  assert.equal(
    getApplicationResponsibilityCapabilities({
      actor: { userId, role },
      application: { ownerUserId: "owner", assigneeUserId: "assignee" }
    }).canUpdateWaitingOn,
    expected
  );
}

const repositoryRoot = process.cwd();
const schemaSource = readFileSync(
  path.join(repositoryRoot, "db/schema.ts"),
  "utf8"
);
const querySource = readFileSync(
  path.join(repositoryRoot, "modules/applications/queries.ts"),
  "utf8"
);
const writerSource = readFileSync(
  path.join(
    repositoryRoot,
    "modules/applications/operational-details-write.ts"
  ),
  "utf8"
);
const finalizationSource = readFileSync(
  path.join(
    repositoryRoot,
    "modules/applications/fiserv-final-artifacts/finalization.ts"
  ),
  "utf8"
);
const signingSnapshotSource = readFileSync(
  path.join(
    repositoryRoot,
    "modules/applications/fiserv-signing-input-snapshots/snapshot.ts"
  ),
  "utf8"
);
const pageSource = readFileSync(
  path.join(repositoryRoot, "modules/applications/application-detail-data.ts"),
  "utf8"
);
const workspaceSource = readFileSync(
  path.join(
    repositoryRoot,
    "app/dashboard/applications/[id]/application-detail-workspace.tsx"
  ),
  "utf8"
);

assert.match(schemaSource, /"application_operational_details"/);
assert.match(schemaSource, /application_operational_details_nonempty_check/);
assert.match(schemaSource, /application_operational_details_application_scope_fk/);
assert.match(
  querySource,
  /middeskUrl: applicationOperationalDetails\.middeskUrl/
);
assert.match(querySource, /\.leftJoin\(\s*applicationOperationalDetails/);
assert.match(writerSource, /membership\.status = 'active'/);
assert.match(writerSource, /application\.archived_at is null/);
assert.match(writerSource, /actor_membership\.role = 'admin'/);
assert.match(writerSource, /application\.owner_user_id = \$\{/);
assert.match(writerSource, /application\.assignee_user_id = \$\{/);
assert.match(writerSource, /on conflict \(application_id\) do update/);
assert.match(writerSource, /delete from application_operational_details/);
assert.match(writerSource, /for update of application/);
assert.doesNotMatch(writerSource, /update applications/);
assert.doesNotMatch(
  writerSource,
  /processor_target|draft_data|signing_input|application\.updated_at/
);

const applicationFingerprintStart = finalizationSource.indexOf(
  "function buildApplicationDataSnapshotFingerprint("
);
const applicationFingerprintEnd = finalizationSource.indexOf(
  "function buildMetadataSnapshot(",
  applicationFingerprintStart
);
assert.ok(applicationFingerprintStart >= 0);
assert.ok(applicationFingerprintEnd > applicationFingerprintStart);
const applicationFingerprintSource = finalizationSource.slice(
  applicationFingerprintStart,
  applicationFingerprintEnd
);
assert.match(applicationFingerprintSource, /applicationUpdatedAt/);
assert.match(applicationFingerprintSource, /draftDataFingerprint/);
assert.match(applicationFingerprintSource, /publicSubmissionUpdatedAt/);
assert.match(applicationFingerprintSource, /pricingUpdatedAt/);
assert.match(applicationFingerprintSource, /draftPdfChecksumSha256/);
assert.doesNotMatch(
  applicationFingerprintSource,
  /middesk|hubspot|operational|processor|gateway/i
);
assert.match(
  signingSnapshotSource,
  /application\.updated_at as "applicationUpdatedAt"/
);

function fixtureApplicationDataSnapshotFingerprint(application: {
  id: string;
  updatedAt: Date;
  draftData: Record<string, unknown>;
  middeskUrl: string | null;
  hubspotUrl: string | null;
  processor: string | null;
  gateway: string | null;
}) {
  return fingerprint({
    applicationId: application.id,
    applicationUpdatedAt: application.updatedAt.toISOString(),
    draftDataFingerprint: fingerprint(application.draftData),
    publicSubmissionId: null,
    publicSubmissionUpdatedAt: null,
    pricingId: null,
    pricingUpdatedAt: null,
    draftPdfChecksumSha256: "fixture-draft-pdf-checksum"
  });
}

const fingerprintApplication = {
  id: "application-id",
  updatedAt: new Date("2026-08-20T12:00:00.000Z"),
  draftData: { signing: "input" },
  middeskUrl: null,
  hubspotUrl: null,
  processor: null,
  gateway: null
};
assert.equal(
  fixtureApplicationDataSnapshotFingerprint(fingerprintApplication),
  fixtureApplicationDataSnapshotFingerprint({
    ...fingerprintApplication,
    middeskUrl: "https://app.middesk.com/businesses/fixture",
    hubspotUrl: "https://app.hubspot.com/contacts/fixture",
    processor: "Operational processor",
    gateway: "Operational gateway"
  })
);

assert.match(
  pageSource,
  /canEditOperationalDetails:\s*application\.archivedAt === null &&\s*responsibilityCapabilities\.canUpdateWaitingOn/
);
assert.doesNotMatch(pageSource, /label: "Gateway"/);
assert.doesNotMatch(pageSource, /label: "Processor reference"/);
assert.doesNotMatch(pageSource, /label: "CRM record"/);
assert.match(workspaceSource, /function OperationalDetailsEditor\(/);
assert.match(
  readFileSync("components/applications/application-overview.tsx", "utf8"),
  /<OperationalDetailsEditor key=\{application\.id\} application=\{application\} \/>/
);
assert.match(workspaceSource, /target="_blank"/);
assert.match(workspaceSource, /rel="noopener noreferrer"/);
assert.match(workspaceSource, /<FieldRow label="Processor target">/);
assert.doesNotMatch(workspaceSource, /<FieldRow label="Processor">/);

console.log("Application operational details pre-migration tests passed.");
