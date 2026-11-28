// Next's non-multipart fetch-action transport is JSON. Validate only syntax,
// before its decoder runs; action authorization remains in the existing writers.
// Keep this equal to Next's unchanged default Server Action body limit.
export const ACTION_BODY_LIMIT = 1024 * 1024;

export type ActionBodyRejection = "action-json" | "action-size" | "action-stream";

export async function inspectActionBody(request: Request): Promise<ActionBodyRejection | null> {
  if (request.method !== "POST" || !request.headers.has("next-action")) return null;
  // FormData / progressive enhancement remain owned by Next's multipart decoder.
  if (request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) return null;

  const reader = request.clone().body?.getReader();
  if (!reader) return "action-json";
  let size = 0;
  const decoder = new TextDecoder();
  let body = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > ACTION_BODY_LIMIT) return "action-size";
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
  } catch {
    return "action-stream";
  } finally {
    // Do not await cancellation of one tee branch: the original request remains
    // available to Next and awaiting both branches here can deadlock.
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  try {
    JSON.parse(body);
    return null;
  } catch {
    return "action-json";
  }
}
