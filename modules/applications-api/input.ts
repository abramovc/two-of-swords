import "server-only";
import { prepareMerchantPrefill, MerchantPrefillValidationError } from "@/modules/applications/merchant-prefill";
import { FISERV_V3_FIELD_DEFINITIONS } from "@/modules/applications/fiserv-v2-field-contract";
import { getFiservCorePricingFields, getFiservAdvancedPricingFields, FISERV_INTERNAL_PRICING_KEYS,
  FOUR_MODEL_PRICING_REVISION, getInitialFiservPricingValues, getFiservPricingPayload,
  validateFiservPricingPayload, getFiservPublicPricingDisclosure, type FiservPricingMode } from "@/modules/pricing/fiserv-v2-pricing-contract";

export const MAX_BODY_BYTES = 65_536;
export const MAX_STRING_LENGTH = 2048;
export const MAX_PRICING_DIGITS = 128;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string,
    readonly fields: Array<{ path: string; code: string }> = [], readonly retryAfter?: number) {
    super("Application API request unavailable.");
  }
}
function invalid(path: string, code = "invalid_value"): never {
  throw new ApiError(422, "validation_failed", [{ path, code }]);
}
export function record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid(path);
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, allowed: readonly string[], path: string) {
  // Never echo an arbitrary property name supplied by the caller.
  if (Object.keys(value).some(key => !allowed.includes(key))) invalid(path, "unknown_field");
}
export function decimalIdentity(value: string) {
  const [whole, fraction = ""] = value.split(".");
  const integer = whole.replace(/^0+/, "") || "0";
  const tail = fraction.replace(/0+$/, "");
  return tail ? `${integer}.${tail}` : integer;
}
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`).join(",")}}`;
  return JSON.stringify(value);
}
export function normalizeCreateInput(raw: unknown) {
  const input = record(raw, "request");
  keys(input, ["requestId", "merchantData", "pricing", "ownerUserId", "assigneeUserId"], "request");
  if (typeof input.requestId !== "string" || !UUID_V4.test(input.requestId)) invalid("requestId");
  const requestId = input.requestId.toLowerCase();
  const allocation = (key: "ownerUserId" | "assigneeUserId") => {
    const value = input[key];
    if (value == null) return null;
    if (typeof value !== "string" || !UUID.test(value)) invalid(key);
    return value.toLowerCase();
  };
  const ownerUserId = allocation("ownerUserId"), assigneeUserId = allocation("assigneeUserId");
  const merchantData = record(input.merchantData, "merchantData");
  for (const [key, value] of Object.entries(merchantData)) {
    if (typeof value === "string" && value.length > MAX_STRING_LENGTH)
      invalid(FISERV_V3_FIELD_DEFINITIONS.some(f => f.id === key) ? `merchantData.${key}` : "merchantData", "too_long");
  }
  let merchant: ReturnType<typeof prepareMerchantPrefill>;
  try { merchant = prepareMerchantPrefill(merchantData); }
  catch (error) {
    if (!(error instanceof MerchantPrefillValidationError)) throw error;
    throw new ApiError(422, "validation_failed", error.fields.map(field => ({ code: field.code,
      path: FISERV_V3_FIELD_DEFINITIONS.some(f => f.id === field.path) ? `merchantData.${field.path}` : "merchantData" })));
  }
  const pricing = record(input.pricing, "pricing");
  keys(pricing, ["model", "overrides"], "pricing");
  if (!["ic_plus", "flat_rate", "surcharge", "cash_discount"].includes(pricing.model as string)) invalid("pricing.model");
  const model = pricing.model as FiservPricingMode;
  const numericKeys = [...getFiservCorePricingFields(model, FOUR_MODEL_PRICING_REVISION),
    ...getFiservAdvancedPricingFields("fiserv_v3")].map(f => f.key);
  const overrides = pricing.overrides === undefined ? {} : record(pricing.overrides, "pricing.overrides");
  keys(overrides, [...numericKeys, ...FISERV_INTERNAL_PRICING_KEYS], "pricing.overrides");
  const normalizedOverrides: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(overrides)) {
    const path = `pricing.overrides.${key}`;
    if (typeof value === "string" && value.length > (numericKeys.includes(key) ? MAX_PRICING_DIGITS : MAX_STRING_LENGTH))
      invalid(path, "too_long");
    if (numericKeys.includes(key)) {
      if (value !== null && typeof value !== "string") invalid(path);
      let text = (value as string | null)?.trim() || "0";
      if (text.length > MAX_PRICING_DIGITS || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) invalid(path);
      if (text.startsWith(".")) text = `0${text}`;
      normalizedOverrides[key] = text;
    } else if (key === "dns_number") {
      if (value !== null && typeof value !== "string") invalid(path);
      if (typeof value === "string" && value.length > MAX_STRING_LENGTH) invalid(path, "too_long");
      normalizedOverrides[key] = (value as string | null)?.trim() || null;
    } else {
      const allowed = key === "discount_method" ? ["monthly", "daily"] : ["yes", "no"];
      if (typeof value !== "string" || !allowed.includes(value.trim())) invalid(path);
      normalizedOverrides[key] = value.trim();
    }
  }
  const ordinary: Record<string, string> = {}, protectedValues: Record<string, string> = {};
  for (const field of FISERV_V3_FIELD_DEFINITIONS) {
    const value = merchant.normalizedValues[field.id];
    if (value === undefined) continue;
    const target = field.storageBoundary === "normal_packet_data" ? ordinary : protectedValues;
    target[field.id] = field.valueType === "currency" || field.valueType === "percent" ? decimalIdentity(value) : value;
  }
  const intent = { version: 1, merchantData: ordinary, pricing: { model, overrides: Object.fromEntries(
    Object.entries(normalizedOverrides).map(([key, value]) => [key, numericKeys.includes(key) ? decimalIdentity(value!) : value])) },
    ownerUserId, assigneeUserId };
  return { requestId, merchantData, intent, protectedValues, ownerUserId, assigneeUserId, model, normalizedOverrides };
}
export type CreateInput = ReturnType<typeof normalizeCreateInput>;

/** Called only after the durable receipt lookup: changing defaults never changes replay. */
export function resolveCreatePricing(input: CreateInput) {
  const values = getInitialFiservPricingValues(input.model, "fiserv_v3", FOUR_MODEL_PRICING_REVISION);
  for (const [key, value] of Object.entries(input.normalizedOverrides)) values[key] = value ?? "";
  const result = validateFiservPricingPayload(getFiservPricingPayload(input.model, values, "fiserv_v3", FOUR_MODEL_PRICING_REVISION));
  if (!result.pricing || result.error || !getFiservPublicPricingDisclosure(result.pricing.pricingData)) invalid("pricing");
  return result.pricing;
}
