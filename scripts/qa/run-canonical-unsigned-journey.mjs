import { spawn } from "node:child_process";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
// Fixed sequence, existing self-executing assets, isolated runtime conditions.
// Invoking this command opts into synthetic Development mutations, never Production.
const environment = {
  ...process.env,
  NODE_OPTIONS: "",
  FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1",
  FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL,
  DOCUMENT_UPLOAD_SAFETY_ALLOW: "1",
  RESEND_API_KEY: "",
};
const journey = "scripts/qa/test-canonical-unsigned-journey.ts";
const proofs = [
  [journey, false, ["--preflight-only"]],
  [journey, false, process.argv.slice(2)],
  ["scripts/qa/test-application-current-answers-integration.ts", false],
  ["scripts/qa/test-application-start-integration.ts", false],
  ["scripts/qa/test-individual-packet-session-integration.ts", false],
  ["scripts/qa/test-canonical-submission-integration.ts", false],
  ["scripts/qa/test-full-standard-public-application-write-guards-integration.ts", true],
  ["scripts/qa/test-document-upload-safety-integration.ts", true],
  ["scripts/qa/test-document-public-upload-targeting.ts", true],
  ["scripts/qa/test-fiserv-consumer-conformance.tsx", false],
  ["scripts/qa/test-public-form-resume-routing.ts", false],
  ["scripts/qa/test-full-standard-public-application-routing.tsx", false],
  ["scripts/qa/test-full-standard-public-application-integration.ts", true],
  ["scripts/qa/test-fiserv-signing-input-snapshots-integration.ts", true, [], { FISERV_PACKET_DOCUMENT_RACE_ONLY: "1" }],
];
// Only the intentional negative control is forwarded through the aggregate.
// Recovery/partial runs are direct commands and cannot accidentally claim a full pass.
if (process.argv.slice(2).some(arg => arg !== "--break-invariant")) {
  throw new Error("Only --break-invariant is supported here; see the runbook for same-run recovery.");
}
let child;
let interrupted = false;
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => {
  interrupted = true;
  child?.kill(signal);
});
try {
  for (const [file, reactServer, args = [], overrides = {}] of proofs) {
    if (interrupted) throw new Error("Interrupted; reconcile the active child before rerunning.");
    console.log(`742 RUN ${file}${args.length ? ` ${args.join(" ")}` : ""}${reactServer ? " [react-server]" : ""}`);
    const exit = await new Promise((resolve, reject) => {
      child = spawn(process.execPath, [...(reactServer ? ["--conditions=react-server"] : []), "--import", "tsx", file, ...args], {
        env: { ...environment, ...overrides }, stdio: "inherit",
      });
      child.once("error", reject);
      child.once("exit", (code, signal) => resolve({ code, signal }));
    });
    child = undefined;
    if (exit.code !== 0) throw new Error(`${file} failed (${exit.signal ?? exit.code}); no aggregate pass. Reconcile any retained recovery state.`);
  }
  console.log("742 aggregate integration proof PASSED; children retained independently. Browser procedure remains separately required: docs/qa/10n-742-canonical-unsigned-journey.md");
  console.log("No signature acquisition/artifact, complete legacy runtime, Production, real email delivery, every field/round/provider failure, or scheduled monitoring claim.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
