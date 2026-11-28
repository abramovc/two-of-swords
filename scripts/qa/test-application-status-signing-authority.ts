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

const statusWriter = read(
  "modules/applications/application-status-write.ts",
);
const actions = read("modules/applications/actions.ts");
const statusControl = read(
  "components/applications/application-status-control.tsx",
);
const appToast = read("components/ui/app-toast.tsx");
const dashboardShell = read("components/dashboard/dashboard-shell.tsx");
const acceptedExecution = read(
  "modules/online-forms/fiserv-signed-execution.ts",
);
const acceptedFinalization = read(
  "modules/applications/fiserv-final-artifacts/accepted-finalization.ts",
);
const acceptedFinalizationService = read(
  "modules/applications/fiserv-final-artifacts/accepted-finalization-service.ts",
);
const integration = read(
  "scripts/qa/test-fiserv-signing-input-snapshots-integration.ts",
);

assert.match(statusWriter, /for update of application/);
assert.match(statusWriter, /await db\.batch\(\[lockQuery, mutationQuery\]\)/);
assert.ok(
  statusWriter.indexOf("const lockQuery") <
    statusWriter.indexOf("const mutationQuery"),
  "The Application lock must precede the fresh-snapshot mutation statement.",
);
const signedCohort = sourceBetween(
  statusWriter,
  "(\n          application.processor_target = 'fiserv'",
  ") as signed_applications_detail_cohort",
);
assert.match(signedCohort, /setup\.packet_package = 'fiserv'/);
assert.match(signedCohort, /setup\.signature_required is true/);
assert.match(
  signedCohort,
  /application\.draft_data \? 'fiservApplicationFieldContractVersion'/,
);
assert.doesNotMatch(
  signedCohort,
  /fiservApplicationFieldContractVersion'\s*(?:=|in)/,
);
assert.doesNotMatch(signedCohort, /application_pricing/);
assert.doesNotMatch(signedCohort, /pricingContract/);
assert.match(
  statusWriter,
  /completion_link\.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'applications_detail'/,
);
assert.match(statusWriter, /setup\.signature_required is true/);
assert.match(
  statusWriter,
  /classified\.signed_applications_detail_cohort[\s\S]*\$\{status\}::application_status = 'submitted'[\s\S]*'signed_submission_boundary'/,
);
assert.match(
  statusWriter,
  /classified\.accepted_signed_execution[\s\S]*\$\{status\}::application_status in \('draft', 'in_progress'\)[\s\S]*'signed_pre_submission_boundary'/,
);

const statusAction = sourceBetween(
  actions,
  "export async function updateApplicationStatusAction({",
  "export async function createApplicationDraft()",
);
assert.match(statusAction, /updateApplicationStatusForContext\(getDb\(\),/);
assert.ok(
  statusAction.indexOf("updateApplicationStatusForContext") <
    statusAction.indexOf("sendApplicationSubmittedNotification"),
  "A rejected transition must not reach the notification boundary.",
);
assert.match(
  statusAction,
  /application\.changed &&[\s\S]*application\.status === "submitted"/,
);
assert.match(
  statusAction,
  /errorCode: "signed_submission_boundary"/,
);

assert.match(statusControl, /useAppToast\(\)/);
assert.match(
  statusControl,
  /result\.errorCode === "signed_submission_boundary"/,
);
assert.match(statusControl, /title: "Signature required"/);
assert.match(
  statusControl,
  /The merchant must complete signing before this application can be marked Submitted\./,
);
assert.ok(
  statusControl.indexOf('result.errorCode === "signed_submission_boundary"') <
    statusControl.indexOf("setError(result.error"),
  "The expected signing guard must use the toast before generic inline error handling.",
);
assert.doesNotMatch(
  statusControl,
  /Accepted signing must establish Submitted for this Application\./,
);
assert.match(appToast, /const DEFAULT_TOAST_DURATION_MS = 5_000/);
assert.match(appToast, /createPortal\(/);
assert.match(appToast, /pointer-events-none fixed/);
assert.match(appToast, /onMouseEnter=.*pauseDismiss/);
assert.match(appToast, /onMouseLeave=.*resumeDismiss/);
assert.match(appToast, /onFocusCapture=.*pauseDismiss/);
assert.match(appToast, /onBlurCapture=\{handleBlur\}/);
assert.match(appToast, /aria-label="Dismiss notification"/);
assert.match(appToast, /setToast\(\{[\s\S]*sequence: sequenceRef\.current/);
assert.match(appToast, /dismissToast\(\);[\s\S]*pathname/);
assert.match(dashboardShell, /<AppToastProvider>/);

const acceptedResolver = sourceBetween(
  acceptedExecution,
  "export async function getAcceptedFiservSignedExecutionState({",
  "export async function persistFiservSignedExecution({",
);
assert.doesNotMatch(acceptedResolver, /application\.status = 'submitted'/);
assert.match(acceptedResolver, /public_session\.status = 'submitted'/);
assert.match(acceptedResolver, /ceremony\.is_synthetic_fixture is false/);

const finalizationAuthority = sourceBetween(
  acceptedFinalization,
  "async function resolveAuthority({",
  "export async function resolveAcceptedFiservFinalizationAuthority({",
);
assert.doesNotMatch(finalizationAuthority, /application\.status = 'submitted'/);
assert.match(finalizationAuthority, /snapshot\.status = 'active'/);
assert.match(
  finalizationAuthority,
  /application\.signing_input_revision = snapshot\.revision/,
);

const artifactClaim = sourceBetween(
  acceptedFinalizationService,
  "async function claimArtifactVersion({",
  "async function claimAttempt({",
);
const artifactActivation = sourceBetween(
  acceptedFinalizationService,
  "async function activateArtifacts({",
  "async function cleanupAttempt({",
);
assert.doesNotMatch(artifactClaim, /application\.status = 'submitted'/);
assert.doesNotMatch(artifactActivation, /application\.status = 'submitted'/);
assert.match(artifactClaim, /application\.archived_at is null/);
assert.match(artifactActivation, /application\.archived_at is null/);
assert.match(
  artifactActivation,
  /application\.signing_input_revision = \$\{authority\.snapshot\.revision\}/,
);

assert.doesNotMatch(
  integration,
  /An in-progress Application must not resolve as accepted\./,
);
for (const retainedProof of [
  "Rejected manual submission must not change Application state.",
  "Accepted authority must survive an approved downstream status.",
  "Finalization authority must survive an approved downstream status.",
  'assert.equal(stillInReview?.status, "in_review", injectedPoint);',
  '["legacy applications new", "unsigned", "reusable"]',
]) {
  assert.match(integration, new RegExp(retainedProof.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}

console.log("Signed Application status and finalization authority contract: passed");
