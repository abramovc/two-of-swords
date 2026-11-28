import "server-only";
import { intakeMachineFromAuth, MAX_INTAKE_BYTES } from "./api-intake";
import { createOrRecoverApiOpportunity } from "./api-create";

type VerifiedAuth = Parameters<typeof intakeMachineFromAuth>[0];
const response = (body: unknown, status: number) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Dependencies are injectable for focused route-boundary proof, not callers. */
export async function handleOpportunityIntake(request: Request, {
  authenticate, create = createOrRecoverApiOpportunity, onCreated,
}: { authenticate: () => Promise<VerifiedAuth>; create?: typeof createOrRecoverApiOpportunity; onCreated?: (machine: NonNullable<ReturnType<typeof intakeMachineFromAuth>>, opportunityId: string) => void }) {
  let verified: VerifiedAuth;
  try { verified = await authenticate(); } catch { return response({ error: "authentication_unavailable" }, 503); }
  if (!verified.isAuthenticated) return response({ error: "unauthorized" }, 401);
  const machine = intakeMachineFromAuth(verified);
  if (!machine) return response({ error: "forbidden" }, 403);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return response({ error: "unsupported_media_type" }, 415);
  }
  if (Number(request.headers.get("content-length")) > MAX_INTAKE_BYTES) return response({ error: "payload_too_large" }, 413);
  const reader = request.body?.getReader();
  if (!reader) return response({ error: "invalid" }, 400);
  let input: unknown;
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_INTAKE_BYTES) {
        await reader.cancel();
        return response({ error: "payload_too_large" }, 413);
      }
      chunks.push(value);
    }
    input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch { return response({ error: "invalid" }, 400); }
  finally { reader.releaseLock(); }
  try {
    const result = await create({ machine, input });
    if (result.ok) {
      try { onCreated?.(machine, result.opportunityId); } catch { /* Creation remains successful. */ }
      return response({ submissionId: result.submissionId, opportunityId: result.opportunityId,
        disposition: result.disposition }, result.disposition === "created" ? 201 : 200);
    }
    return response({ error: result.error }, { invalid: 400, denied: 403, conflict: 409, unconfirmed: 503 }[result.error]);
  } catch {
    // No raw payload, key, Clerk error or database error enters the response/logs.
    return response({ error: "unconfirmed" }, 503);
  }
}
