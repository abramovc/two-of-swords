import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { normalizeReissueInput, REISSUE_MAX_BODY_BYTES } from "../../modules/applications-api/reissue";
import { ApiError } from "../../modules/applications-api/input";
import { readCreateBody, apiErrorResponse, API_LIMITS } from "../../modules/applications-api/transport";

async function main() {
  const input = { requestId: randomUUID(), expectedHandoffId: randomUUID() };
  assert.deepEqual(normalizeReissueInput(input), input);
  assert.deepEqual(normalizeReissueInput({ requestId: input.requestId.toUpperCase(), expectedHandoffId: input.expectedHandoffId.toUpperCase() }), input);
  for (const invalid of [null, [], {}, { ...input, requestId: "bad" }, { ...input, expectedHandoffId: null },
    { ...input, requestId: "00000000-0000-1000-8000-000000000000" }, { ...input, SECRET_SENTINEL: "private" }]) {
    assert.throws(() => normalizeReissueInput(invalid), ApiError);
  }
  const request = (body: string, headers: Record<string, string> = {}) => new Request("https://example.test/api/v1/applications/id/handoff/reissue", {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body,
  });
  assert.deepEqual(await readCreateBody(request(JSON.stringify(input)), REISSUE_MAX_BODY_BYTES), input);
  await assert.rejects(readCreateBody(request(" ".repeat(1025), { "content-length": "1" }), REISSUE_MAX_BODY_BYTES),
    (e: unknown) => e instanceof ApiError && e.status === 413);
  assert.equal(API_LIMITS.reissue, 30);
  const document = JSON.parse(readFileSync("docs/openapi/applications-v1.json", "utf8"));
  const ajv = new Ajv2020({ strict: false, allErrors: true }); addFormats(ajv);
  ajv.addSchema({ $id: "https://example.test/openapi", ...document });
  const validate = ajv.compile({ $ref: "https://example.test/openapi#/components/schemas/ReissueInput" });
  assert(validate(input));
  assert(!validate({ ...input, extra: "not allowed" }));
  const route = document.paths["/applications/{applicationId}/handoff/reissue"].post;
  assert.equal(route["x-capability"], "applications:handoff:reissue");
  assert(validate(route.requestBody.content["application/json"].example));
  const errorValidate = ajv.compile({ $ref: "https://example.test/openapi#/components/schemas/Error" });
  for (const code of ["handoff_changed", "request_conflict", "already_signed", "signing_input_locked", "reissue_ineligible"]) {
    const response = apiErrorResponse(new ApiError(409, code));
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    const body = await response.json() as { error: { retryable: boolean } };
    assert(errorValidate(body)); assert.equal(body.error.retryable, false);
    assert(!JSON.stringify(body).includes("SECRET_SENTINEL"));
  }
  console.log("911 normalization, bounded transport, safe errors and OpenAPI passed (no database proof claimed).");
}
void main().catch(() => { console.error("911 focused checks failed"); process.exitCode = 1; });
