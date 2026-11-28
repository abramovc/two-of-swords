import { currentUser } from "@clerk/nextjs/server";

import { getReadOnlyCurrentAppContext } from "@/lib/read-only-app-context";
import { searchGlobalSearch } from "@/modules/global-search/queries";
import {
  GLOBAL_SEARCH_MAX_QUERY_LENGTH,
  GLOBAL_SEARCH_MIN_QUERY_LENGTH
} from "@/modules/global-search/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_REQUEST_BYTES = 1_024;
const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  "X-Content-Type-Options": "nosniff"
};

function jsonError(message: string, status: number) {
  return Response.json(
    { error: message },
    {
      status,
      headers: NO_STORE_HEADERS
    }
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readBoundedRequestBody(request: Request) {
  if (!request.body) {
    return "";
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;

  while (true) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    byteLength += value.byteLength;

    if (byteLength > MAX_REQUEST_BYTES) {
      try {
        await reader.cancel();
      } catch {
        // The bounded rejection is authoritative even if stream cancellation fails.
      }
      return null;
    }

    chunks.push(value);
  }

  const body = new Uint8Array(byteLength);
  let offset = 0;

  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder("utf-8", { fatal: true }).decode(body);
}

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? "0");

  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    return jsonError("Global Search request is too large.", 413);
  }

  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  ) {
    return jsonError("Global Search request must be JSON.", 415);
  }

  const clerkUser = await currentUser();

  if (!clerkUser) {
    return jsonError("Unauthorized.", 401);
  }

  const appContext = await getReadOnlyCurrentAppContext();

  if (!appContext || appContext.membership.status !== "active") {
    return jsonError("Forbidden.", 403);
  }

  let rawBody: string;

  try {
    const boundedBody = await readBoundedRequestBody(request);

    if (boundedBody === null) {
      return jsonError("Global Search request is too large.", 413);
    }

    rawBody = boundedBody;
  } catch {
    return jsonError("Global Search request is not valid.", 400);
  }

  let payload: unknown;

  try {
    payload = JSON.parse(rawBody);
  } catch {
    return jsonError("Global Search request is not valid.", 400);
  }

  if (
    !isPlainObject(payload) ||
    Object.keys(payload).length !== 1 ||
    !("query" in payload) ||
    typeof payload.query !== "string"
  ) {
    return jsonError("Global Search request is not valid.", 400);
  }

  const query = payload.query.trim();

  if (
    query.length < GLOBAL_SEARCH_MIN_QUERY_LENGTH ||
    query.length > GLOBAL_SEARCH_MAX_QUERY_LENGTH
  ) {
    return jsonError("Global Search query length is not valid.", 400);
  }

  try {
    const results = await searchGlobalSearch({ appContext, query });

    return Response.json(
      { results },
      {
        headers: NO_STORE_HEADERS
      }
    );
  } catch {
    return jsonError("Global Search is temporarily unavailable.", 503);
  }
}
