import { FISERV_V3_FIELD_DEFINITIONS } from "../../modules/applications/fiserv-v2-field-contract";
import { FOUR_MODEL_PRICING_REVISION, getFiservAdvancedPricingFields, getFiservCorePricingFields,
  getInitialFiservPricingValues, getFiservPricingPayload, validateFiservPricingPayload } from "../../modules/pricing/fiserv-v2-pricing-contract";

// Illustrations only. No API calls, credentials, database reads or persisted state.
export const applicationId = "a7d12cb4-2430-4e9d-a414-89fe4f52ee10";
const versionId = "3a62d6eb-5226-4d13-9c75-22edb84de811";
const requestId = "6de50264-993b-4ac3-9232-1b8ca6d784c1";
const reissueRequestId = "6e037ebc-8094-4dc9-83e3-dcf3b9bb7505";
export const handoff = {
  id: "71a6b94b-e538-494f-a7cb-e61dbe9a9871", state: "active",
  url: "https://merchant.example.invalid/forms/packet/DEMO-NOT-A-TOKEN",
  issuedAt: "2026-10-30T18:00:00Z", expiresAt: "2026-11-29T18:00:00Z", purpose: "completion_or_signing",
};
const replacement = { ...handoff, id: "87b0ff13-1f9e-45e6-a83b-25bf1168b258",
  url: "https://merchant.example.invalid/forms/packet/DEMO-REPLACEMENT-NOT-A-TOKEN",
  issuedAt: "2026-10-31T18:00:00Z", expiresAt: "2026-11-30T18:00:00Z" };
export const example = (value: unknown, summary: string) => ({ summary, value });
export const created = { requestId, applicationId, disposition: "created", status: "draft", handoff };
export const recovered = { ...created, disposition: "recovered" };
export const reissued = { requestId: reissueRequestId, applicationId, disposition: "reissued", status: "draft", handoff: replacement };
export const unsigned = { applicationId, status: "draft", archivedAt: null, ownerUserId: null, assigneeUserId: null,
  signing: { accepted: false, acceptedAt: null, disposition: null },
  artifacts: { state: "not_started", versionId: null, items: [] } };
const accepted = { ...unsigned, status: "submitted",
  signing: { accepted: true, acceptedAt: "2026-10-30T18:15:00Z", disposition: null } };
export const statusExamples = {
  unsigned: example(unsigned, "Unsigned Application"),
  finalizing: example({ ...accepted, artifacts: { state: "finalizing", versionId: null, items: [] } }, "Signing accepted; PDFs processing"),
  failed: example({ ...accepted, artifacts: { state: "finalization_failed", versionId: null, items: [] } }, "Signing remains accepted after a file failure"),
  finalized: example({ ...accepted, artifacts: { state: "finalized", versionId,
    items: ["signed_pdf", "esignature_certificate"].map(kind => ({ kind, mediaType: "application/pdf",
      downloadPath: `/api/v1/applications/${applicationId}/artifacts/${versionId}/${kind}` })) } }, "Signed files ready"),
};
const merchantData = Object.fromEntries(FISERV_V3_FIELD_DEFINITIONS.map(field => [field.id,
  field.id === "business_legal_name" ? "Sandbox Cedar Shop LLC" : field.id === "currently_processing_credit_cards" ? false : null]));
const fieldStates = Object.fromEntries(FISERV_V3_FIELD_DEFINITIONS.map(field => [field.id,
  field.id === "current_processor" ? "not_applicable" : merchantData[field.id] === null ? "absent" : "available"]));
const pricing = validateFiservPricingPayload(getFiservPricingPayload("ic_plus",
  getInitialFiservPricingValues("ic_plus", "fiserv_v3", FOUR_MODEL_PRICING_REVISION), "fiserv_v3", FOUR_MODEL_PRICING_REVISION));
if (!pricing.pricing || pricing.error) throw new Error("Documentation pricing example is invalid");
const pricingKeys = [...getFiservCorePricingFields("ic_plus", FOUR_MODEL_PRICING_REVISION), ...getFiservAdvancedPricingFields("fiserv_v3")].map(field => field.key);
export const currentApplication = { ...unsigned, merchantData, fieldStates, pricing: { model: "ic_plus", contract: "fiserv_v3",
  revision: FOUR_MODEL_PRICING_REVISION, values: Object.fromEntries([...pricingKeys, "discount_method", "pin_debit", "accept_ebt", "dns_number"]
    .map(key => [key, pricing.pricing!.pricingData[key] ?? null])) } };
export const directory = { users: [{ userId: "1aed1b83-6b6d-4112-a0f8-943f8dce2983", name: "Alex Example",
  email: "alex@example.invalid", eligibleFor: ["owner", "assignee"] }], nextCursor: null };
export const handoffExamples = {
  active: example({ applicationId, status: "draft", handoff }, "Current unsigned access"),
  expired: example({ applicationId, status: "draft", handoff: { ...handoff, state: "expired", url: null } }, "Expired access has no usable URL"),
  confirmation: example({ applicationId, status: "submitted", handoff: { ...handoff, purpose: "confirmation" } }, "After signing, the URL opens confirmation"),
};

// Match transport.ts messages and retry semantics; examples never echo submitted values.
const errors: Record<string, [string, string]> = {
  "400": ["invalid_request", "The request is invalid."],
  "401": ["unauthenticated", "Authentication is required."],
  "403": ["capability_denied", "This operation is unavailable."],
  "404": ["not_found", "Application not found."],
  "409": ["request_conflict", "The request identifier was already used with different input."],
  "413": ["payload_too_large", "The request exceeds the payload limit."],
  "415": ["unsupported_media_type", "Use application/json."],
  "422": ["validation_failed", "Some input fields are invalid."],
  "429": ["rate_limited", "The request rate limit was reached."],
  "503": ["operation_unconfirmed", "The operation could not be confirmed. Retry the same request identifier and input."],
};
export function errorExample(status: number, read = false, artifact = false) {
  const [code, message] = read && status === 503 ? ["service_unavailable", "The service is temporarily unavailable."] :
    artifact && status === 409 ? ["artifact_not_ready", "The artifact is not ready."] : errors[String(status)];
  return { error: { code, message, fields: status === 422 ? [{ path: "requestId", code: "invalid_value" }] : [],
    retryable: status === 429 || status === 503 }, supportReference: "c01b0f09-68f5-43e7-8685-a1994c07ed91" };
}

// All snippets write to private files. Paths/IDs are illustrative, never real credentials.
export function curlSample(method: "GET" | "POST", path: string, output: string, input?: string) {
  const command = ["set +x", "umask 077", ': "${APPLICATIONS_API_BASE:?Use the trusted API base from Developer Settings}"',
    ': "${APPLICATIONS_API_KEY:?Load your Test key through your secret manager}"',
    ...(path.includes("$APPLICATION_ID") ? [': "${APPLICATION_ID:?Use the ID from successful creation}"'] : []),
    ...(path.includes("$ARTIFACT_VERSION_ID") ? [': "${ARTIFACT_VERSION_ID:?Use a finalized version from status}"'] : []),
    `curl --silent --show-error --fail-with-body --request ${method} \\`,
    `  --url "$APPLICATIONS_API_BASE${path}" \\`, '  --header "Authorization: Bearer $APPLICATIONS_API_KEY" \\',
    ...(input ? ["  --header 'Content-Type: application/json' \\", `  --data-binary @${input} \\`] : []),
    `  --output ${output}`].join("\n");
  return [{ lang: "curl", label: "Server request · private output", source: command }];
}
