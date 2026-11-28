import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { normalizeCreateInput, canonicalJson, decimalIdentity, resolveCreatePricing, ApiError } from "../../modules/applications-api/input";
import { readCreateBody, apiErrorResponse } from "../../modules/applications-api/transport";
import { sanitizeSentryEvent } from "../../modules/observability/sentry-privacy";
import { encryptSensitiveJsonPayload, decryptSensitiveJsonPayload } from "../../modules/online-forms/sensitive-data";

async function main() {
  const original = { requestId: randomUUID(), merchantData: { business_legal_name: " Synthetic 909 LLC " }, pricing: { model: "ic_plus" } };
  const input = normalizeCreateInput(original);
  const same = normalizeCreateInput({ ...original, requestId: original.requestId.toUpperCase(), ownerUserId: null,
    merchantData: { owner_first_name: null, owner_last_name: "  ", business_legal_name: "Synthetic 909 LLC" } });
  assert.equal(canonicalJson(input.intent), canonicalJson(same.intent));
  for (const [a, b] of [["0.100", ".1"], ["000000.000", "0"], ["123456789012345678901234567890.01000", "123456789012345678901234567890.01"]])
    assert.equal(decimalIdentity(a), decimalIdentity(b));
  const overrides = (value: unknown) => normalizeCreateInput({ ...original, pricing: { model: "ic_plus", overrides: { transaction_fee: value } } });
  for (const value of [null, "", "   ", "0.000"]) assert.equal(canonicalJson(overrides(value).intent), canonicalJson(overrides("0").intent));
  assert.notEqual(canonicalJson(input.intent), canonicalJson(overrides("0.10").intent));
  assert.equal(canonicalJson(overrides(" .100 ").intent), canonicalJson(overrides("0.1").intent));
  assert.equal(resolveCreatePricing(overrides(" .100 ")).pricingData.transaction_fee, "0.100");
  for (const model of ["ic_plus", "flat_rate", "surcharge", "cash_discount"]) {
    const pricing = resolveCreatePricing(normalizeCreateInput({ ...original, pricing: { model } }));
    assert.equal(pricing.pricingData.fiservPricingMode, model);
    assert.equal(pricing.pricingData.pricingRevision, "four_model_v1");
    assert.equal(pricing.pricingData.gateway_setup, null);
  }
  for (const value of [1, true, {}, [], "-1", "1e2", "NaN", "Infinity", "$0.10", "3%", "1,000", "1".repeat(129), " ".repeat(129) + "1"])
    assert.throws(() => overrides(value), (error: unknown) => error instanceof ApiError && error.status === 422);
  for (const [key, value] of [["pin_debit", "yes"], ["accept_ebt", "no"], ["discount_method", "monthly"]])
    assert.throws(() => normalizeCreateInput({ ...original, pricing: { model: "ic_plus", overrides: { [key]: " ".repeat(2049) + value } } }), ApiError);
  for (const merchantData of [null, { bank_name: "test" }, { currently_processing_credit_cards: true }, { business_legal_name: "x".repeat(2049) }])
    assert.throws(() => normalizeCreateInput({ ...original, merchantData: merchantData ? { business_legal_name: "Synthetic 909 LLC", ...merchantData } : null }), ApiError);
  const protectedInput = normalizeCreateInput({ ...original, merchantData: { ...original.merchantData, owner_ssn: "123-45-6789", owner_date_of_birth: "1990-01-02",
    bank_name: "Synthetic Bank", bank_account_type: "checking", bank_routing_number: "021000021", bank_account_number: "12345678901" } });
  for (const key of Object.keys(protectedInput.protectedValues)) assert.equal(Object.hasOwn(protectedInput.intent.merchantData, key), false);
  process.env.FORM_SENSITIVE_DATA_KEY = "ab".repeat(32);
  const encrypted = encryptSensitiveJsonPayload(protectedInput.protectedValues);
  assert.deepEqual(decryptSensitiveJsonPayload(encrypted.encryptedPayload), protectedInput.protectedValues);
  for (const secret of ["123456789", "12345678901", "1990-01-02", "Synthetic Bank"]) assert.equal(JSON.stringify(encrypted).includes(secret), false);
  try { normalizeCreateInput({ ...original, merchantData: { ...original.merchantData, SECRET_SENTINEL: "private" } }); assert.fail(); }
  catch (error) { assert(error instanceof ApiError); assert.equal(JSON.stringify(await apiErrorResponse(error).json()).includes("SECRET_SENTINEL"), false); }
  const request = (body: string, extra: Record<string, string> = {}) => new Request("https://example.test/api/v1/applications", { method: "POST", headers: { "content-type": "application/json", ...extra }, body });
  assert.deepEqual(await readCreateBody(request(JSON.stringify(original))), original);
  await assert.rejects(readCreateBody(request(" ".repeat(65537), { "content-length": "1" })), (e: unknown) => e instanceof ApiError && e.status === 413);
  await assert.rejects(readCreateBody(request("{}", { "content-type": "text/plain" })), (e: unknown) => e instanceof ApiError && e.status === 415);
  await assert.rejects(readCreateBody(request("{")), (e: unknown) => e instanceof ApiError && e.status === 400);
  const event = sanitizeSentryEvent({ type: undefined, request: { url: "https://example.test/api/v1/applications?SECRET_SENTINEL", headers: { Authorization: "SECRET_SENTINEL" }, data: "SECRET_SENTINEL" }, extra: { secret: "SECRET_SENTINEL" }, message: "SECRET_SENTINEL", exception: { values: [{ value: "SECRET_SENTINEL" }] } });
  assert.equal(JSON.stringify(event).includes("SECRET_SENTINEL"), false);
  const document = JSON.parse(readFileSync("docs/openapi/applications-v1.json", "utf8"));
  assert.equal(JSON.stringify(document.components.schemas.CreateInput).includes('"default"'), false);
  const ajv = new Ajv2020({ strict: false, allErrors: true }); addFormats(ajv);
  ajv.addSchema({ $id: "https://example.test/openapi", ...document });
  const validate = ajv.compile({ $ref: "https://example.test/openapi#/components/schemas/CreateInput" });
  for (const example of Object.values(document.paths["/applications"].post.requestBody.content["application/json"].examples) as Array<{ value: unknown }>) {
    assert(validate(example.value), JSON.stringify(validate.errors)); normalizeCreateInput(example.value);
  }
  for (const bad of [{ ...original, unknown: true }, { ...original, pricing: { model: "ic_plus", overrides: { transaction_fee: 2 } } },
    { ...original, pricing: { model: "ic_plus", overrides: { pin_debit: " ".repeat(2049) + "yes" } } }]) assert.equal(validate(bad), false);
  const errorValidate = ajv.compile({ $ref: "https://example.test/openapi#/components/schemas/Error" });
  const response = apiErrorResponse(new ApiError(429, "rate_limited", [], 42));
  assert.equal(response.headers.get("Cache-Control"), "no-store"); assert.equal(response.headers.get("Retry-After"), "42");
  assert(errorValidate(await response.json()), JSON.stringify(errorValidate.errors));
  console.log("909 input, four-model pricing, protected receipt, bounded transport, telemetry and OpenAPI checks passed.");
}
void main().catch(() => { console.error("909 focused checks failed"); process.exitCode = 1; });
