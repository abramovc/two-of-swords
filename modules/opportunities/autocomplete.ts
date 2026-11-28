import "server-only";
import { autocompleteAllowed, middeskConfiguration } from "./activation";
import type { BusinessCorrelation } from "./correlation";
import { readBusinessCorrelation } from "./correlation";

const object = (value: unknown): Record<string, unknown> | null => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
export const autocompleteQuery = (value: unknown): string | null => typeof value === "string" && value.trim().length >= 3 && value.trim().length <= 2000 ? value.trim() : null;
export class AutocompletePausedError extends Error {
  constructor() { super("Business registry search is paused."); }
}

/** Native Autocomplete only; no Smart Populate, Business or Order calls. */
export async function autocompleteBusinesses(query: string, request: typeof fetch = fetch, actor?: { organizationId: string; userId: string }): Promise<BusinessCorrelation[]> {
  if (!autocompleteAllowed(actor, query)) {
    if (actor) throw new AutocompletePausedError();
    throw new Error("Autocomplete unavailable");
  }
  const configuration = middeskConfiguration("autocomplete");
  if (!configuration || !autocompleteQuery(query)) throw new Error("Autocomplete unavailable");
  const { key, endpoint } = configuration;
  const response = await request(`${endpoint}/identities/autocomplete`, {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6000),
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name: query })
  });
  if (!response.ok || !response.body) throw new Error("Autocomplete unavailable");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = []; let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 128 * 1024) throw new Error("Autocomplete unavailable");
      chunks.push(part.value);
    }
  } finally { await reader.cancel(); }
  // Nothing from the raw response leaves this boundary except the allowlist.
  const data = object(JSON.parse(Buffer.concat(chunks).toString("utf8")))?.data;
  if (!Array.isArray(data) || data.length > 100) throw new Error("Autocomplete unavailable");
  const candidates = data.slice(0, 10).map((value) => {
    const item = object(value);
    const names = Array.isArray(item?.names) ? item.names.map(object) : [];
    const address = Array.isArray(item?.addresses) ? object(item.addresses[0]) : null;
    return readBusinessCorrelation({ candidateReference: item?.id, selectedCandidate: {
      name: names.find((n) => n?.type === "legal")?.name ?? names[0]?.name,
      ...(typeof address?.full_address === "string" ? { address: address.full_address } : {}),
      ...(typeof address?.city === "string" ? { city: address.city } : {}),
      ...(typeof address?.state === "string" ? { state: address.state } : {}),
      ...(typeof address?.postal_code === "string" ? { postalCode: address.postal_code } : {}),
      ...(typeof item?.entity_type === "string" ? { entityType: item.entity_type } : {})
    } });
  });
  if (candidates.some((c) => !c)) throw new Error("Autocomplete unavailable");
  return [...new Map(candidates.map((c) => [c!.candidateReference, c!])).values()];
}
