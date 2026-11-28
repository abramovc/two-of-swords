import "server-only";
import { randomUUID } from "node:crypto";
import type { PartnerMachineActor } from "@/modules/partner-access/machine-auth";
import type { PoolClient } from "@neondatabase/serverless";
import { PartnerAccessDenied, type PartnerCapability, type PartnerTarget } from "@/modules/partner-access/authority";
import { ApiError, MAX_BODY_BYTES } from "./input";

export const API_LIMITS = { create: 30, read: 120, reissue: 30, windowSeconds: 60 } as const;
export const apiHeaders = { "Cache-Control": "no-store", "Pragma": "no-cache", "X-Content-Type-Options": "nosniff" };
const messages: Record<string, string> = {
  invalid_request: "The request is invalid.", unauthenticated: "Authentication is required.",
  capability_denied: "This operation is unavailable.", not_found: "Application not found.",
  request_conflict: "The request identifier was already used with different input.",
  handoff_changed: "The expected handoff is no longer current.",
  signing_input_locked: "Signing has already started.",
  already_signed: "Signing has already been accepted.",
  reissue_ineligible: "This Application cannot receive replacement access.",
  payload_too_large: "The request exceeds the payload limit.", unsupported_media_type: "Use application/json.",
  validation_failed: "Some input fields are invalid.", rate_limited: "The request rate limit was reached.",
  operation_unconfirmed: "The operation could not be confirmed. Retry the same request identifier and input.",
  protected_data_unavailable: "Current protected data is unavailable.",
  artifact_unavailable: "The artifact is unavailable.", artifact_not_ready: "The artifact is not ready.",
  service_unavailable: "The service is temporarily unavailable.",
};
export function apiErrorResponse(error: ApiError) {
  return Response.json({ error: { code: error.code, message: messages[error.code] ?? messages.service_unavailable,
    fields: error.fields, retryable: error.status === 429 || error.status === 503 }, supportReference: randomUUID() },
  { status: error.status, headers: { ...apiHeaders, ...(error.retryAfter ? { "Retry-After": String(error.retryAfter) } : {}) } });
}
export function apiResponse(body: unknown, status = 200) { return Response.json(body, { status, headers: apiHeaders }); }

export async function readCreateBody(request: Request, maximumBytes = MAX_BODY_BYTES): Promise<unknown> {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("content-type") ?? "") ||
      ![null, "identity"].includes(request.headers.get("content-encoding"))) throw new ApiError(415, "unsupported_media_type");
  const advertised = request.headers.get("content-length");
  if (advertised && (!/^\d+$/.test(advertised) || Number(advertised) > maximumBytes)) throw new ApiError(413, "payload_too_large");
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "invalid_request");
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => {
    void reader.cancel().catch(() => undefined); reject(new ApiError(400, "invalid_request"));
  }, 8000); });
  try {
    return await Promise.race([timeout, (async () => {
      const chunks: Uint8Array[] = []; let size = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > maximumBytes) { void reader.cancel().catch(() => undefined); throw new ApiError(413, "payload_too_large"); }
        chunks.push(chunk.value);
      }
      try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))); }
      catch { throw new ApiError(400, "invalid_request"); }
    })()]);
  } finally { if (timer) clearTimeout(timer); }
}

export async function countAttempt(db: PoolClient, target: PartnerTarget, operation: "create" | "read" | "reissue") {
  const maximum = API_LIMITS[operation];
  const { rows } = await db.query<{ attempts: number; retry: number }>(`
    insert into partner_api_rate_counters(environment, organization_id, caller_id, operation, window_started_at, attempts)
    values ($1, $2, $3, $4, clock_timestamp(), 1)
    on conflict (environment, organization_id, caller_id, operation) do update
    set attempts = case when partner_api_rate_counters.window_started_at + interval '60 seconds' <= clock_timestamp()
      then 1 else least(partner_api_rate_counters.attempts + 1, $5 + 1) end,
      window_started_at = case when partner_api_rate_counters.window_started_at + interval '60 seconds' <= clock_timestamp()
        then clock_timestamp() else partner_api_rate_counters.window_started_at end
    returning attempts, greatest(1, ceil(extract(epoch from (window_started_at + interval '60 seconds' - clock_timestamp()))))::integer as retry`,
  [target.environment, target.organizationId, target.callerId, operation, maximum]);
  return rows[0].attempts > maximum ? new ApiError(429, "rate_limited", [], rows[0].retry) : null;
}

/** 906 verifies real credentials and holds current authority through COMMIT.
 * Errors are values inside this transaction so rejected attempts still count.
 * No callback response leaves the server until the outer commit succeeds. */
export async function partnerApi(request: Request, capability: PartnerCapability, operation: "create" | "read" | "reissue",
  run: (db: PoolClient, target: PartnerTarget, actor: PartnerMachineActor) => Promise<Response>) {
  const { withAuthenticatedPartnerCapability, PartnerUnauthenticated } = await import("@/modules/partner-access/machine-auth");
  try {
    const bearer = request.headers.get("authorization");
    if (!bearer || bearer.length > 4096 || !/^Bearer [^\s]+$/i.test(bearer)) throw new PartnerUnauthenticated();
    return await withAuthenticatedPartnerCapability(capability, async (db, target, actor) => {
      const limited = await countAttempt(db, target, operation);
      if (limited) return apiErrorResponse(limited);
      await db.query("savepoint api_operation");
      try { return await run(db, target, actor); }
      catch (error) {
        await db.query("rollback to savepoint api_operation");
        return apiErrorResponse(error instanceof ApiError ? error : new ApiError(503, operation !== "read" ? "operation_unconfirmed" : "service_unavailable"));
      }
    }, { lockTimeoutMs: 5000, statementTimeoutMs: 15000 });
  } catch (error) {
    // Never serialize/capture database errors: parameters can contain protected data.
    return apiErrorResponse(error instanceof PartnerUnauthenticated ? new ApiError(401, "unauthenticated") :
      error instanceof PartnerAccessDenied ? new ApiError(403, "capability_denied") :
      new ApiError(503, operation !== "read" ? "operation_unconfirmed" : "service_unavailable"));
  }
}
