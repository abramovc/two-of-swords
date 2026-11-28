import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function read(relativePath: string) {
  return readFileSync(resolve(process.cwd(), relativePath), "utf8");
}

function sourceBetween(source: string, start: string, end: string) {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex);

  assert.notEqual(startIndex, -1, `Missing source boundary: ${start}`);
  assert.notEqual(endIndex, -1, `Missing source boundary: ${end}`);

  return source.slice(startIndex, endIndex);
}

const authority = read(
  "modules/applications/fiserv-accepted-execution-authority.ts",
);
const writer = read(
  "modules/applications/application-signed-input-write.ts",
);
const actions = read("modules/applications/actions.ts");
const page = read("modules/applications/application-detail-data.ts");
const workspace = read(
  "app/dashboard/applications/[id]/application-detail-workspace.tsx",
);
const canonicalBuilder = read(
  "modules/applications/fiserv-pdf-generation/application-draft.ts",
);
const integration = read(
  "scripts/qa/test-fiserv-signing-input-snapshots-integration.ts",
);

assert.match(authority, /accepted_ceremony\.is_synthetic_fixture is false/);
assert.match(authority, /'signed_pending_finalization'/);
assert.match(authority, /'finalization_failed'/);
assert.match(authority, /'finalized'/);
assert.match(authority, /signing_input_snapshot_id is not null/);
assert.match(authority, /evidence_snapshot ->> 'source' = 'production'/);
assert.match(
  authority,
  /FISERV_FULL_STANDARD_EXECUTION_CONTRACT_VERSION/,
);
assert.doesNotMatch(authority, /applications?\.status|strict|finalization resolver/i);
assert.doesNotMatch(authority, /evidenceFingerprint|protected|signerTyped/);

const draftWriter = sourceBetween(
  writer,
  "export async function updateFiservApplicationDraftInputsForContext(",
  "export async function updateFiservApplicationPricingForContext(",
);
const pricingWriter = sourceBetween(
  writer,
  "export async function updateFiservApplicationPricingForContext(",
  "export async function updateFiservApplicationSetupForContext(",
);
const setupWriter = writer.slice(
  writer.indexOf(
    "export async function updateFiservApplicationSetupForContext(",
  ),
);

for (const materialWriter of [draftWriter, pricingWriter]) {
  assert.match(materialWriter, /getAuthorizedApplicationLockSql/);
  assert.match(materialWriter, /getAcceptedFiservExecutionExistsSql/);
  assert.match(materialWriter, /database\.batch\(\[lockQuery, mutationQuery\]\)/);
  assert.ok(
    materialWriter.indexOf("const lockQuery") <
      materialWriter.indexOf("const mutationQuery"),
    "Application serialization must be constructed before the fresh-snapshot mutation statement.",
  );
  assert.match(materialWriter, /decision\.accepted is false/);
}
assert.match(writer, /for update of application/);
assert.match(draftWriter, /draft_data is not distinct from/);
assert.match(draftWriter, /decision\.source_current is true/);
assert.match(pricingWriter, /insert into application_pricing/);
assert.match(pricingWriter, /on conflict \(application_id\) do update/);

assert.match(setupWriter, /jsonb_set\(/);
assert.match(setupWriter, /'\{fiservSetup\}'::text\[\]/);
assert.match(
  setupWriter,
  /'tennickels\.signing_input_invalidated_applications'/,
);
assert.match(setupWriter, /set_config\(/);
// Existing setup callers remain non-material; the Level 2 opt-in rejects a
// stale setup/signing authority and accepted execution under the same lock.
assert.match(setupWriter, /input.expectedSetup === undefined/);
assert.match(setupWriter, /getAcceptedFiservExecutionExistsSql/);
assert.match(setupWriter, /decision.source_current is true/);
assert.doesNotMatch(canonicalBuilder, /fiservSetup/);

assert.match(actions, /updateFiservApplicationDraftInputsForContext\(db,/);
assert.match(actions, /updateFiservApplicationPricingForContext\(db,/);
assert.match(actions, /updateFiservApplicationSetupForContext\(db,/);
assert.match(
  writer,
  /Signed Application inputs cannot be edited after signing\. Corrections require a replacement Application\./,
);
assert.match(actions, /ACCEPTED_SIGNED_INPUT_LOCK_MESSAGE/);

assert.match(page, /signedInputsLockedPromise = isFiserv[\s\S]*hasAcceptedFiservExecution\(\{/);
assert.match(page, /await signedInputsLockedPromise/);
assert.match(page, /signedInputsLocked,/);
assert.match(workspace, /signedInputsLocked: boolean/);
assert.match(
  workspace,
  /application\.signedInputsLocked &&[\s\S]*active === "business"[\s\S]*active === "owners"[\s\S]*active === "processing"/,
);
assert.match(
  workspace,
  /application\.isFiserv && application\.signedInputsLocked/,
);
assert.match(workspace, /Signed inputs are read-only/);
assert.match(workspace, /Corrections[\s\S]*require a replacement Application/);

// Non-material writer/finalization proof below remains; the obsolete UI paths are retired.
assert.doesNotMatch(workspace, /function FiservSetupEditor|function FiservEquipmentEditor|updateApplicationFiservSetup/);
assert.doesNotMatch(actions, /export async function updateApplicationFiservSetup/);
assert.match(actions, /export async function updateApplicationFiservEquipment/);

assert.doesNotMatch(
  integration,
  /A post-acceptance material source change must still invalidate/,
);
for (const retainedProof of [
  "Business edit before acceptance",
  "Owner edit before acceptance",
  "Processing edit before acceptance",
  "A real internal post-acceptance material writer must fail closed.",
  "Non-material setup must not strand exact-snapshot finalization authority.",
]) {
  assert.match(integration, new RegExp(retainedProof.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}

console.log("Accepted signed-input lock contract: passed");
