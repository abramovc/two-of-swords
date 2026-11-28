import assert from "node:assert/strict";

import { runFullStandardSetupFlow } from "@/modules/applications/full-standard-setup-flow";

const setupInput = { applicationId: "application" };
const readySetup = {
  error: null,
  fieldErrors: {},
  readiness: { ready: true },
};

async function main() {
  let prepareCalls = 0;
  const events: string[] = [];
  const success = await runFullStandardSetupFlow(setupInput, {
    saveSetup: async () => {
      events.push("setup_saved");
      return readySetup;
    },
    onSetupConfirmed: () => events.push("setup_confirmed"),
    prepareLink: async () => {
      events.push("link_prepared");
      prepareCalls += 1;
      return { error: null, url: "https://example.test/forms/packet/token" };
    },
  });

  assert.deepEqual(events, ["setup_saved", "setup_confirmed", "link_prepared"]);
  assert.deepEqual(success, {
    state: "link_available",
    url: "https://example.test/forms/packet/token",
  });
  assert.equal(prepareCalls, 1);

  const validationFailure = await runFullStandardSetupFlow(setupInput, {
    saveSetup: async () => ({
      error: null,
      fieldErrors: { primaryOwnerEmail: "Enter a valid email address." },
      readiness: null,
    }),
    onSetupConfirmed: () => assert.fail("setup must not be confirmed"),
    prepareLink: async () => {
      assert.fail("link preparation must not run");
    },
  });
  assert.equal(validationFailure.state, "setup_not_confirmed");

  const controlledLinkFailure = await runFullStandardSetupFlow(setupInput, {
    saveSetup: async () => readySetup,
    onSetupConfirmed: () => undefined,
    prepareLink: async () => ({ error: "Unavailable", url: null }),
  });
  assert.deepEqual(controlledLinkFailure, { state: "link_unavailable" });

  const ambiguousLinkResponse = await runFullStandardSetupFlow(setupInput, {
    saveSetup: async () => readySetup,
    onSetupConfirmed: () => undefined,
    prepareLink: async () => {
      throw new Error("transport response lost");
    },
  });
  assert.deepEqual(ambiguousLinkResponse, { state: "link_unavailable" });

  console.log("Full Standard setup flow checks passed.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Setup flow checks failed.");
  process.exitCode = 1;
});
