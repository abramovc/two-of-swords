import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import {
  requestFiservPdfPythonFunction,
  shouldUseFiservPdfPythonFunction,
} from "../../modules/applications/fiserv-pdf-generation/python-function-client";
import { runFiservPythonHelper } from "../../modules/applications/fiserv-final-artifacts/python";

const BODY = JSON.stringify({ schemaVersion: "fiserv-pdf-writer:v2" });
const NOW = 1_777_777_777_000;
const SECRET = "test-only-worker-secret";
const ENVIRONMENT = {
  VERCEL: "1",
  VERCEL_URL: "example-worker.vercel.app",
  FISERV_PDF_WORKER_SIGNING_SECRET: SECRET,
  VERCEL_AUTOMATION_BYPASS_SECRET: "test-only-bypass",
};

async function run() {
  assert.equal(shouldUseFiservPdfPythonFunction({}), false);
  assert.equal(shouldUseFiservPdfPythonFunction({ VERCEL: "1" }), true);
  assert.equal(
    shouldUseFiservPdfPythonFunction({ VERCEL_ENV: "preview" }),
    true,
  );

  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;
  const fetchImplementation = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    capturedUrl = String(input);
    capturedInit = init;
    return new Response(Buffer.from("%PDF-test"), {
      status: 200,
      headers: { "Content-Type": "application/pdf" },
    });
  }) as typeof fetch;

  const success = await requestFiservPdfPythonFunction({
    body: BODY,
    timeoutMs: 20_000,
    maxResponseBytes: 128_000,
    requirePdfHeader: true,
    dependencies: {
      environment: ENVIRONMENT,
      fetchImplementation,
      now: () => NOW,
    },
  });
  assert.equal(success.ok, true);
  assert.equal(capturedUrl, "https://example-worker.vercel.app/api/fiserv_pdf_writer");
  assert.equal(capturedInit?.method, "POST");
  assert.equal(capturedInit?.body, BODY);
  assert.equal(capturedInit?.cache, "no-store");

  const headers = new Headers(capturedInit?.headers);
  const timestamp = String(Math.floor(NOW / 1000));
  assert.equal(headers.get("cache-control"), "no-store");
  assert.equal(headers.get("content-type"), "application/json");
  assert.equal(headers.get("x-fiserv-pdf-timestamp"), timestamp);
  assert.equal(headers.get("x-vercel-protection-bypass"), "test-only-bypass");
  assert.equal(
    headers.get("x-fiserv-pdf-signature"),
    createHmac("sha256", SECRET)
      .update(`${timestamp}.${BODY}`)
      .digest("hex"),
  );

  // Exercise the actual client headers, including a valid project default.
  for (const target of [undefined, "development", "preview", "production", "partner-sandbox"]) {
    const result = await requestFiservPdfPythonFunction({
      body: BODY, timeoutMs: 20_000, maxResponseBytes: 128_000,
      dependencies: { environment: { ...ENVIRONMENT, VERCEL_TARGET_ENV: target,
        PARTNER_SANDBOX_AUTOMATION_BYPASS_SECRET: "  dedicated-sandbox  " },
        fetchImplementation, now: () => NOW },
    });
    assert.equal(result.ok, true);
    assert.equal(new Headers(capturedInit?.headers).get("x-vercel-protection-bypass"),
      target === "partner-sandbox" ? "dedicated-sandbox" : "test-only-bypass");
  }
  for (const dedicated of [undefined, "", "   "]) {
    let fetched = false;
    const result = await requestFiservPdfPythonFunction({
      body: BODY, timeoutMs: 20_000, maxResponseBytes: 128_000,
      dependencies: { environment: { ...ENVIRONMENT, VERCEL_TARGET_ENV: "partner-sandbox",
        PARTNER_SANDBOX_AUTOMATION_BYPASS_SECRET: dedicated },
        fetchImplementation: (async () => { fetched = true; throw Error("must not fetch"); }) as typeof fetch },
    });
    assert.deepEqual(result, { ok: false, error: "PDF writer sandbox protection is not configured." });
    assert.equal(fetched, false);
  }
  const ordinaryWithoutBypass = await requestFiservPdfPythonFunction({
    body: BODY, timeoutMs: 20_000, maxResponseBytes: 128_000,
    dependencies: { environment: { ...ENVIRONMENT, VERCEL_AUTOMATION_BYPASS_SECRET: undefined },
      fetchImplementation, now: () => NOW },
  });
  assert.equal(ordinaryWithoutBypass.ok, true);
  assert.equal(new Headers(capturedInit?.headers).has("x-vercel-protection-bypass"), false);

  const missingUrl = await requestFiservPdfPythonFunction({
    body: BODY,
    timeoutMs: 20_000,
    maxResponseBytes: 128_000,
    dependencies: { environment: { VERCEL: "1" } },
  });
  assert.deepEqual(missingUrl, {
    ok: false,
    error: "PDF writer route is unavailable.",
  });

  const missingSecret = await requestFiservPdfPythonFunction({
    body: BODY,
    timeoutMs: 20_000,
    maxResponseBytes: 128_000,
    dependencies: {
      environment: { VERCEL: "1", VERCEL_URL: "example.test" },
    },
  });
  assert.deepEqual(missingSecret, {
    ok: false,
    error: "PDF writer signing secret is not configured.",
  });

  const oversizedRequest = await requestFiservPdfPythonFunction({
    body: "x".repeat(33),
    timeoutMs: 20_000,
    maxRequestBytes: 32,
    maxResponseBytes: 128_000,
    dependencies: { environment: ENVIRONMENT },
  });
  assert.deepEqual(oversizedRequest, {
    ok: false,
    error: "PDF writer request was too large.",
  });

  for (const [response, expectedError] of [
    [
      new Response("<html>sensitive framework failure</html>", { status: 401 }),
      "PDF writer rejected the authenticated request.",
    ],
    [
      new Response(JSON.stringify({ error: "PDF writer request timestamp is stale." }), {
        status: 401,
      }),
      "PDF writer request timestamp is stale.",
    ],
    [
      new Response("not a PDF", {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      }),
      "PDF writer returned an invalid response type.",
    ],
    [
      new Response(Buffer.alloc(0), {
        status: 200,
        headers: { "Content-Type": "application/pdf" },
      }),
      "PDF writer returned an empty response.",
    ],
    [
      new Response("not-pdf", {
        status: 200,
        headers: { "Content-Type": "application/pdf" },
      }),
      "PDF writer returned an invalid PDF response.",
    ],
  ] as const) {
    const result = await requestFiservPdfPythonFunction({
      body: BODY,
      timeoutMs: 20_000,
      maxResponseBytes: 128_000,
      requirePdfHeader: true,
      dependencies: {
        environment: ENVIRONMENT,
        fetchImplementation: (async () => response) as typeof fetch,
        now: () => NOW,
      },
    });
    assert.deepEqual(result, { ok: false, error: expectedError });
  }

  const oversizedResponse = await requestFiservPdfPythonFunction({
    body: BODY,
    timeoutMs: 20_000,
    maxResponseBytes: 4,
    dependencies: {
      environment: ENVIRONMENT,
      fetchImplementation: (async () =>
        new Response("%PDF-test", {
          status: 200,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Length": "9",
          },
        })) as typeof fetch,
      now: () => NOW,
    },
  });
  assert.deepEqual(oversizedResponse, {
    ok: false,
    error: "PDF writer response was too large.",
  });

  const timeout = await requestFiservPdfPythonFunction({
    body: BODY,
    timeoutMs: 20_000,
    maxResponseBytes: 128_000,
    dependencies: {
      environment: ENVIRONMENT,
      fetchImplementation: (async () => {
        const error = new Error("must remain redacted");
        error.name = "AbortError";
        throw error;
      }) as typeof fetch,
      now: () => NOW,
    },
  });
  assert.deepEqual(timeout, {
    ok: false,
    error: "PDF writer timed out after 20 seconds.",
  });

  const originalEnvironment = {
    VERCEL: process.env.VERCEL,
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_URL: process.env.VERCEL_URL,
    FISERV_PDF_WORKER_SIGNING_SECRET:
      process.env.FISERV_PDF_WORKER_SIGNING_SECRET,
    FISERV_PDF_PYTHON: process.env.FISERV_PDF_PYTHON,
  };
  const originalFetch = globalThis.fetch;
  let deployedHelperCalled = false;
  try {
    process.env.VERCEL = "1";
    delete process.env.VERCEL_ENV;
    process.env.VERCEL_URL = "example-worker.vercel.app";
    process.env.FISERV_PDF_WORKER_SIGNING_SECRET = SECRET;
    process.env.FISERV_PDF_PYTHON = "/must/not/run/in/vercel";
    globalThis.fetch = (async () => {
      deployedHelperCalled = true;
      return new Response("%PDF-deployed-helper", {
        status: 200,
        headers: { "Content-Type": "application/pdf" },
      });
    }) as typeof fetch;

    const deployedHelper = await runFiservPythonHelper({
      script: "must-not-run.py",
      payload: { schemaVersion: "fiserv-finalize-signed-artifact:v1" },
      fallbackError: "test fallback",
      maxRequestBytes: 1_500_000,
      maxResponseBytes: 4_000_000,
    });
    assert.equal(deployedHelperCalled, true);
    assert.equal(deployedHelper.ok, true);

    globalThis.fetch = (async () => new Response('{"canRender":false}', {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as typeof fetch;
    const preflight = await runFiservPythonHelper({
      script: "must-not-run.py",
      payload: { schemaVersion: "fiserv-signature-preflight:v1", text: "A Name" },
      fallbackError: "test fallback",
      maxRequestBytes: 4096,
      maxResponseBytes: 1024,
      responseContentType: "application/json",
    });
    assert.equal(preflight.ok, true);
    if (preflight.ok) assert.deepEqual(JSON.parse(preflight.bytes.toString()), { canRender: false });
    const wrongType = await runFiservPythonHelper({
      script: "must-not-run.py",
      payload: { schemaVersion: "fiserv-finalize-signed-artifact:v1" },
      fallbackError: "test fallback",
      maxRequestBytes: 4096,
      maxResponseBytes: 1024,
    });
    assert.deepEqual(wrongType, { ok: false, error: "PDF writer returned an invalid response type." });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }

  console.log("Fiserv Python Function client contract checks passed.");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
