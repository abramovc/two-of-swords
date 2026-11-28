import { spawn } from "node:child_process";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
// Fixed children, following 742. Fault/recovery/partial runs use the direct
// script and cannot claim aggregate success. No new orchestration abstraction.
if (process.argv.length !== 2) throw new Error("Use the 744 runbook for direct interruption/recovery commands.");
const environment = { ...process.env, NODE_OPTIONS: "", RESEND_API_KEY: "",
  FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1", DOCUMENT_UPLOAD_SAFETY_ALLOW: "1",
  FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL };
const proofs = [
  ["test-canonical-signed-journey.ts", false, ["--preflight-only"]],
  ["test-canonical-signed-journey.ts", false, []],
  ["test-fiserv-signed-review-action.ts", true, []],
  ["test-fiserv-signed-execution.ts", true, []],
];
let child;
let interrupted = false;
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { interrupted = true; child?.kill(signal); });
try {
  for (const [file, reactServer, args] of proofs) {
    if (interrupted) throw new Error("Interrupted; reconcile the active child's exact owned fixtures.");
    console.log(`744 RUN ${file} ${args.join(" ")}`);
    const result = await new Promise((resolve, reject) => {
      child = spawn(process.execPath, [...(reactServer ? ["--conditions=react-server"] : []), "--import", "tsx", `scripts/qa/${file}`, ...args], {
        env: environment, stdio: "inherit",
      });
      child.once("error", reject); child.once("exit", (code, signal) => resolve({ code, signal }));
    });
    child = undefined;
    if (result.code !== 0) throw new Error(`${file} failed (${result.signal ?? result.code}); no aggregate pass.`);
  }
  console.log("744 aggregate integration proof PASSED, including owned cleanup. Browser and retained independent high-risk suites remain separate gates: docs/qa/10n-744-canonical-signed-journey.md");
} catch (error) { console.error(error.message); process.exitCode = 1; }
