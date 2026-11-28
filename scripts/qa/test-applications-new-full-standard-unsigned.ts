import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function readSource(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

const actionsSource = readSource("modules/applications/actions.ts");
const legacyPageSource = readSource("app/dashboard/applications/new/page.tsx");
const creationSource = readSource("modules/applications/new-application-entry-core.ts");
const pilotWriterSource = readSource(
  "modules/applications/full-standard-draft-write.ts",
);

// 746 retires the coupled v2 creation implementation. Actual denied action bodies
// are executed by test-canonical-entry; preserve the canonical signed/unsigned invariants below.
assert.doesNotMatch(actionsSource, /function getFiservPacketSnapshot/);
assert.match(legacyPageSource, /redirect/);

// The pilot menu predates the current single canonical Start. It no longer
// exists at this base: creation is unsigned, with signature acquired separately.
assert.match(
  creationSource,
  /actions\.create\(\{\s*signatureRequired: false, startOperationId: input\.operationId,/,
  "Current Start must explicitly request unsigned creation with its durable operation identity.",
);
assert.match(
  actionsSource,
  /if \(signatureRequired !== false \|\| !startOperationId\)/,
  "The current server action must enforce the canonical Start choice and identity.",
);
assert.match(
  pilotWriterSource,
  /insert into application_packet_setups[\s\S]*?select organization_id, id, 'fiserv', \$\{signatureRequired\}/,
  "The atomic foundation writer must preserve its caller's explicit signed/unsigned boolean.",
);
assert.match(
  pilotWriterSource,
  /return withFiservApplicationFieldContractVersion\([\s\S]*?CURRENT_FULL_STANDARD_CONTRACT\.fieldContractVersion,/,
  "The canonical draft writer must stamp the current contract bundle.",
);
assert.doesNotMatch(
  pilotWriterSource,
  /LEGACY_FULL_STANDARD_SIGNATURE_REQUIRED/,
  "The legacy semantic source must not affect the new pilot writer.",
);

console.log("Canonical /applications/new and unsigned Start source contracts: passed");
