export const GLOBAL_SEARCH_MIN_QUERY_LENGTH = 2;
export const GLOBAL_SEARCH_MAX_QUERY_LENGTH = 100;
export const GLOBAL_SEARCH_RESULT_LIMIT_PER_TYPE = 5;

export const GLOBAL_SEARCH_TYPE_ORDER = [
  "application",
  "merchant",
  "document",
  "form",
  "opportunity",
  "partner"
] as const;

export const GLOBAL_SEARCH_RESULT_LIMIT =
  GLOBAL_SEARCH_RESULT_LIMIT_PER_TYPE * GLOBAL_SEARCH_TYPE_ORDER.length;

export type GlobalSearchType = (typeof GLOBAL_SEARCH_TYPE_ORDER)[number];

export type GlobalSearchResult = {
  id: string;
  type: GlobalSearchType;
  title: string;
  meta: string;
  destination: string;
};

export type GlobalSearchResponse = {
  results: GlobalSearchResult[];
};

export function isGlobalSearchResponse(value: unknown): value is GlobalSearchResponse {
  if (!value || typeof value !== "object" || !("results" in value)) {
    return false;
  }

  const results = (value as { results?: unknown }).results;

  return (
    Array.isArray(results) &&
    results.length <= GLOBAL_SEARCH_RESULT_LIMIT &&
    results.every((result) => {
      if (!result || typeof result !== "object") {
        return false;
      }

      const candidate = result as Record<string, unknown>;

      return (
        Object.keys(candidate).length === 5 &&
        typeof candidate.id === "string" &&
        typeof candidate.type === "string" &&
        GLOBAL_SEARCH_TYPE_ORDER.includes(candidate.type as GlobalSearchType) &&
        typeof candidate.title === "string" &&
        typeof candidate.meta === "string" &&
        typeof candidate.destination === "string"
      );
    })
  );
}
