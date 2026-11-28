import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

// Run with --check: this validation must never silently repair a stale copy.
assert.deepEqual(process.argv.slice(2), ["--check"]);
await import("./sync-developer-openapi.mjs");
const root = new URL("../../docs/developer/", import.meta.url);
const config = JSON.parse(readFileSync(new URL("docs.json", root), "utf8"));
assert.equal(config.api.playground.display, "none", "Launch must not enable API submission");
const spec = JSON.parse(readFileSync(new URL("openapi/applications-v1.json", root), "utf8"));
const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addSchema({ $id: "https://payline.example/openapi", ...spec });
const schemas = { "create-applications": "CreateInput", "reissue-access": "ReissueInput" };
let jsonCount = 0, shellCount = 0;
for (const group of config.navigation.tabs[0].groups) {
  for (const page of group.pages) {
    assert(!page.includes("..") && !page.startsWith("/"));
    const content = readFileSync(new URL(`${page}.mdx`, root), "utf8");
    for (const [, language, body] of content.matchAll(/```(json|bash)\n([\s\S]*?)```/g)) {
      if (language === "json") {
        assert(schemas[page], `Missing example schema for ${page}`);
        const validate = ajv.compile({ $ref: `https://payline.example/openapi#/components/schemas/${schemas[page]}` });
        assert(validate(JSON.parse(body)), `${page}: ${JSON.stringify(validate.errors)}`);
        jsonCount++;
      } else {
        const result = spawnSync("bash", ["-n"], { input: body, encoding: "utf8" });
        assert.equal(result.status, 0, `${page}: ${result.stderr}`);
        shellCount++;
      }
    }
  }
}
assert.equal(jsonCount, 3, "All three guide request examples must be checked");
assert.equal(shellCount, 9, "All nine guide shell examples must be checked");
console.log(`${jsonCount} request examples match OpenAPI; ${shellCount} shell blocks pass bash -n. No API requests executed.`);

// Generated examples must be valid *and* tell a coherent story across responses.
let responseCount = 0;
for (const methods of Object.values(spec.paths)) {
  for (const operation of Object.values(methods)) {
    const slug = operation.summary.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    assert.equal(operation["x-mint"].href, `/api-reference/${slug}`, "Preserve existing generated routes");
    for (const sample of operation["x-codeSamples"]) {
      const result = spawnSync("bash", ["-n"], { input: sample.source, encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      assert(sample.source.includes("--output "), "Do not print sensitive responses or PDF bytes");
      assert(sample.source.includes("--fail-with-body"));
      assert(sample.source.includes("set +x") && sample.source.includes("umask 077"));
      assert(sample.source.includes('$APPLICATIONS_API_KEY') && !sample.source.includes("Bearer <token>"));
    }
    for (const [status, response] of Object.entries(operation.responses)) {
      const json = response.content?.["application/json"];
      if (!json) continue; // application/pdf stays binary, not a JSON sample.
      assert(json.examples && Object.keys(json.examples).length > 0, "Do not synthesize responses from enum defaults");
      const validate = ajv.compile({ ...json.schema, $ref: json.schema.$ref.replace("#/", "https://payline.example/openapi#/") });
      for (const { value } of Object.values(json.examples)) {
        assert(validate(value), `${operation.operationId}/${status}: ${JSON.stringify(validate.errors)}`);
        assert(!JSON.stringify(value).includes("<string>"));
        if (value.error) {
          assert.equal(value.error.retryable, status === "429" || status === "503");
          const codes = { 400: "invalid_request", 401: "unauthenticated", 403: "capability_denied", 404: "not_found",
            413: "payload_too_large", 415: "unsupported_media_type", 422: "validation_failed", 429: "rate_limited" };
          if (codes[status]) assert.equal(value.error.code, codes[status]);
        }
        if (operation.operationId === "createApplication" && !value.error) {
          assert.equal(value.disposition, status === "201" ? "created" : "recovered");
          assert.equal(value.requestId, operation.requestBody.content["application/json"].examples.minimal.value.requestId);
          assert.notEqual(value.requestId, value.applicationId);
        }
        if (value.handoff) {
          assert.equal(Date.parse(value.handoff.expiresAt) - Date.parse(value.handoff.issuedAt), 30 * 86400000);
          if (value.handoff.url) assert.equal(new URL(value.handoff.url).hostname, "merchant.example.invalid");
          if (value.handoff.state !== "active") assert.equal(value.handoff.url, null);
        }
        if (value.signing) {
          assert.equal(value.signing.acceptedAt !== null, value.signing.accepted);
          if (value.signing.accepted) assert(!["draft", "in_progress"].includes(value.status));
          if (value.artifacts.state === "finalized") {
            assert(value.signing.accepted && value.artifacts.versionId);
            assert.deepEqual(value.artifacts.items.map(item => item.kind).sort(), ["esignature_certificate", "signed_pdf"]);
          } else {
            assert.equal(value.artifacts.versionId, null);
            assert.deepEqual(value.artifacts.items, []);
          }
        }
        if (value.fieldStates) for (const [field, state] of Object.entries(value.fieldStates)) {
          assert.equal(value.merchantData[field] !== null, state === "available", field);
        }
        responseCount++;
      }
    }
  }
}
console.log(`${responseCount} generated JSON examples match schemas and status/lifecycle semantics; 7 private-output curl snippets pass bash -n.`);
