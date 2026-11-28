import { credentialPhase, collectCredentialPhases } from "./credential-timing";
import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { partnerTransaction, PartnerAccessDenied } from "./authority";

// Two fixed directions, never an arbitrary URL or generic service proxy.
export type ServicePurpose = "credentials" | "eligibility";
const paths = { credentials: "/api/internal/developer-credentials", eligibility: "/api/internal/developer-eligibility" } as const;
export function serviceConfig(purpose: ServicePurpose) {
  const origin = process.env[purpose === "credentials" ? "DEVELOPER_SANDBOX_ORIGIN" : "DEVELOPER_PRODUCTION_ORIGIN"];
  const key = process.env[purpose === "credentials" ? "DEVELOPER_CREDENTIAL_SERVICE_SECRET" : "DEVELOPER_ELIGIBILITY_SERVICE_SECRET"];
  if (!origin || new URL(origin).origin !== origin || !origin.startsWith("https://") || !key || key.length < 32) throw new Error("Developer service unavailable");
  return { origin, key, path: paths[purpose] };
}
export function serviceSignature(key: string, purpose: ServicePurpose, stamp: string, nonce: string, body: string, audience: string) {
  return createHmac("sha256", key).update(`${purpose}\n${audience}\n${paths[purpose]}\n${stamp}\n${nonce}\n${body}`).digest("hex");
}
export function validServiceSignature(key: string, purpose: ServicePurpose, stamp: string, nonce: string, body: string, signature: string, audience: string, now = Date.now()) {
  if (!/^\d{13}$/.test(stamp) || Math.abs(now - Number(stamp)) > 30000 || !/^[a-f0-9-]{36}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(signature)) return false;
  return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(serviceSignature(key, purpose, stamp, nonce, body, audience), "hex"));
}
export async function readSmallJson(request: Request): Promise<{ raw: string; value: unknown }> {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") throw new PartnerAccessDenied();
  const reader = request.body?.getReader(); if (!reader) throw new PartnerAccessDenied();
  const chunks: Uint8Array[] = []; let length = 0;
  try { for (;;) { const { value, done } = await reader.read(); if (done) break;
    length += value.length; if (length > 4096) { await reader.cancel(); throw new PartnerAccessDenied(); } chunks.push(value);
  } } finally { reader.releaseLock(); }
  const raw = Buffer.concat(chunks).toString("utf8"); return { raw, value: JSON.parse(raw) };
}
export async function receiveService(request: Request, purpose: ServicePurpose) {
  const { key, origin } = serviceConfig(purpose);
  if (new URL(request.url).origin !== origin || new URL(request.url).pathname !== paths[purpose]) throw new PartnerAccessDenied();
  const { raw, value } = await readSmallJson(request);
  const stamp = request.headers.get("x-payline-time") ?? "", nonce = request.headers.get("x-payline-nonce") ?? "";
  if (!validServiceSignature(key, purpose, stamp, nonce, raw, request.headers.get("x-payline-signature") ?? "", origin)) throw new PartnerAccessDenied();
  // Commit consumption before external effects. A lost response is never replayed.
  await partnerTransaction(async db => {
    const result = await db.query(`insert into partner_service_nonces(nonce, expires_at) values($1,$2)
      on conflict do nothing returning nonce`, [`${purpose}:${nonce}`, new Date(Number(stamp) + 60000)]);
    if (result.rowCount !== 1) throw new PartnerAccessDenied();
    await db.query(`delete from partner_service_nonces where nonce in
      (select nonce from partner_service_nonces where expires_at < now() limit 100)`);
  });
  return value;
}
export async function callService<T>(purpose: ServicePurpose, value: unknown): Promise<T> {
  const { origin, key, path } = serviceConfig(purpose), body = JSON.stringify(value);
  const stamp = String(Date.now()), nonce = randomUUID();
  const response = await credentialPhase(purpose === "eligibility" ? "eligibility_http" : "credentials_http", () => fetch(origin + path, { method: "POST", redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(purpose === "eligibility" ? 8000 : 45000),
    headers: { "Content-Type": "application/json", "x-payline-time": stamp, "x-payline-nonce": nonce,
      "x-payline-signature": serviceSignature(key, purpose, stamp, nonce, body, origin) }, body }));
  collectCredentialPhases(response.headers.get("Server-Timing"));
  if (response.status === 403) throw new PartnerAccessDenied();
  if (!response.ok) throw new Error("Developer service unavailable");
  return await response.json() as T;
}
export const personalReply = (body: unknown, status = 200) => Response.json(body, { status,
  headers: { "Cache-Control": "no-store, private", Pragma: "no-cache", Vary: "Cookie", "X-Content-Type-Options": "nosniff" } });
