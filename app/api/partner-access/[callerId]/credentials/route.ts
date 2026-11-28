import { credentialName } from "@/modules/partner-access/credential-name";
import { credentialOverview, issueCredential, acknowledgeCredential, revokeCredential, renameCredential, safeCredentialOperation } from "@/modules/partner-access/credentials";
import { PartnerAccessDenied, validCallerId } from "@/modules/partner-access/authority";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: {
  "Cache-Control": "no-store, private", "Pragma": "no-cache", "Vary": "Cookie", "X-Content-Type-Options": "nosniff",
} });
type Context = { params: Promise<{ callerId: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { callerId } = await params;
    const page = Number(new URL(request.url).searchParams.get("page") ?? "0");
    return reply(await credentialOverview(callerId.toLowerCase(), page));
  } catch (error) {
    return reply({ status: error instanceof PartnerAccessDenied ? "denied" : "unavailable" },
      error instanceof PartnerAccessDenied ? 403 : 503);
  }
}

export async function POST(request: Request, { params }: Context) {
  // Cookie-authenticated management is same-origin only. No machine credential
  // can exercise these operations and no caller-supplied environment is accepted.
  if (request.headers.get("origin") !== new URL(request.url).origin ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply({ status: "denied" }, 403);
  let body: Record<string, unknown>;
  try {
    const reader = request.body?.getReader();
    if (!reader) return reply({ status: "denied" }, 400);
    const chunks: Uint8Array[] = []; let length = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        length += value.length;
        if (length > 2048) { await reader.cancel(); return reply({ status: "denied" }, 413); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!body || Array.isArray(body) || typeof body !== "object" ||
      Object.keys(body).some(key => !["action", "attemptId", "predecessorKeyId", "name"].includes(key)) ||
      typeof body.attemptId !== "string" || !validCallerId(body.attemptId) ||
      (body.predecessorKeyId != null && (typeof body.predecessorKeyId !== "string" || body.predecessorKeyId.length > 200))) {
      return reply({ status: "denied" }, 400);
    }
  } catch { return reply({ status: "denied" }, 400); }
  if (('name' in body && !['issue','rename'].includes(String(body.action))) || (body.action==='rename' && (!('name' in body) || body.predecessorKeyId!==undefined))) return reply({status:"denied"},400);
  const callerId = (await params).callerId.toLowerCase();
  const attemptId = (body.attemptId as string).toLowerCase();
  const result = await safeCredentialOperation(async () => {
    switch (body.action) {
      case "issue": return issueCredential(callerId, attemptId, body.predecessorKeyId as string | null ?? null, undefined, credentialName(body.name));
      case "rename": return renameCredential(callerId, attemptId, credentialName(body.name));
      case "acknowledge": return acknowledgeCredential(callerId, attemptId);
      case "revoke": return revokeCredential(callerId, attemptId);
      case "check": return revokeCredential(callerId, attemptId, true);
      default: return { status: "denied" };
    }
  });
  return reply(result, result.status === "denied" ? 403 : result.status === "review" ? 409 : result.status === "invalid-name" ? 400 : 200);
}
