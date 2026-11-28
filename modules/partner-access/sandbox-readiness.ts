import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { getPartnerRuntime } from "./runtime";
import { selectFiservWorkerBypass } from "@/modules/applications/fiserv-pdf-generation/python-function-client";

export function sandboxSqlIdentity(env: Environment = process.env) {
  return { project: env.SANDBOX_NEON_PROJECT_ID, branch: env.SANDBOX_NEON_BRANCH_ID,
    endpoint: env.SANDBOX_NEON_ENDPOINT_ID, database: env.SANDBOX_DATABASE_NAME, role: env.SANDBOX_DATABASE_ROLE };
}

type Environment = Readonly<Record<string, string | undefined>>;
type Dependencies = { readIdentity: () => Promise<Record<string, unknown>>; now?: () => number };
const response = (status: number, data: unknown = { error: "Unavailable" }) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

/** Operator-only, read-only proof. No Clerk session, SQL input, credential export,
 * business writer or worker invocation. Domain separation prevents replaying a
 * worker request as a readiness request (or using the proof as a worker HMAC).
 */
export async function sandboxReadiness(request: Request, env: Environment, deps: Dependencies) {
  const identity = sandboxSqlIdentity(env);
  if (Object.values(identity).some(value => !value?.trim()) || !env.SANDBOX_VERCEL_PROJECT_ID || !env.SANDBOX_CLERK_ISSUER) return response(404);
  if (env.VERCEL !== "1" || env.VERCEL_ENV !== "preview" ||
      env.VERCEL_TARGET_ENV !== "partner-sandbox" ||
      env.VERCEL_PROJECT_ID !== env.SANDBOX_VERCEL_PROJECT_ID ||
      getPartnerRuntime(env)?.environment !== "sandbox" ||
      getPartnerRuntime(env)?.issuer !== env.SANDBOX_CLERK_ISSUER) return response(404);
  if (request.method !== "POST" || request.headers.has("origin")) return response(404);
  const secret = env.FISERV_PDF_WORKER_SIGNING_SECRET?.trim();
  const timestamp = request.headers.get("x-sandbox-proof-timestamp") ?? "";
  const signature = request.headers.get("x-sandbox-proof-signature") ?? "";
  const now = deps.now?.() ?? Date.now();
  if (!secret || secret.length < 32 || !/^\d{10}$/.test(timestamp) ||
      Math.abs(now / 1000 - Number(timestamp)) > 60 || !/^[a-f0-9]{64}$/.test(signature)) return response(401);

  const reader = request.body?.getReader();
  if (!reader) return response(400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 256) { await reader.cancel(); return response(413); }
      chunks.push(value);
    }
  } catch { return response(400); }
  const body = Buffer.concat(chunks).toString("utf8");
  const expected = createHmac("sha256", secret).update(`10n905:readiness:v1:${timestamp}:${body}`).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) return response(401);
  let nonce: string;
  try {
    const input = JSON.parse(body);
    if (!input || Object.keys(input).length !== 1 || typeof input.nonce !== "string" ||
        !/^[a-f0-9]{64}$/.test(input.nonce)) return response(400);
    nonce = input.nonce;
  } catch { return response(400); }

  const selection = selectFiservWorkerBypass(env);
  const bypass = selection.ok ? selection.secret : undefined;
  const deploymentId = env.VERCEL_DEPLOYMENT_ID;
  const host = env.VERCEL_URL;
  if (!bypass || !deploymentId?.match(/^dpl_[A-Za-z0-9]+$/) ||
      !host?.match(/^[a-z0-9-]+\.vercel\.app$/)) return response(503);
  try {
    const actual = await deps.readIdentity();
    if (Object.entries(identity).some(([key, value]) => actual[key] !== value)) return response(503);
    // Same trimmed runtime variable used by requestFiservPdfPythonFunction.
    // The operator compares this nonce-bound proof privately with staged custody.
    const bypassProof = createHmac("sha256", bypass)
      .update(`10n905:bypass:v1:${nonce}:${deploymentId}:${host}`).digest("hex");
    return response(200, { identity, deploymentId, host, nonce, bypassProof });
  } catch { return response(503); } // Never serialize provider errors or configuration.
}
