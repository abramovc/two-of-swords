import "server-only";

import type {
  PostHogCalculation,
  SoftwareIntelligenceAvailability,
  SoftwareIntelligenceOutcome,
  SoftwareIntelligenceSourceResult,
} from "@/modules/software-intelligence/contracts";

export class SoftwareIntelligenceSourceError extends Error {
  constructor(readonly safeLimitation: string) {
    super(safeLimitation);
    this.name = "SoftwareIntelligenceSourceError";
  }
}

export type SuccessfulSourceRead<T> = {
  data: T;
  availability: Exclude<SoftwareIntelligenceAvailability, "unavailable">;
  outcome: Exclude<SoftwareIntelligenceOutcome, "unknown">;
  asOf: string | null;
  limitations?: string[];
  calculation?: PostHogCalculation;
};

export function unavailableSourceResult<T>(
  fetchedAt: string,
  limitation: string,
): SoftwareIntelligenceSourceResult<T> {
  return {
    data: null,
    availability: "unavailable",
    freshness: "unknown",
    outcome: "unknown",
    asOf: null,
    fetchedAt,
    limitations: [limitation],
  };
}

/** Hourly writer entry point: no process-local cache or fallback authority. */
export async function readUncachedSource<T>(
  loader: () => Promise<SuccessfulSourceRead<T>>,
): Promise<SoftwareIntelligenceSourceResult<T>> {
  try {
    const loaded = await loader();
    return {
      ...loaded,
      freshness: "fresh",
      fetchedAt: new Date().toISOString(),
      limitations: loaded.limitations ?? [],
    };
  } catch (error) {
    return unavailableSourceResult(new Date().toISOString(),
      error instanceof SoftwareIntelligenceSourceError
        ? error.safeLimitation : "Source refresh failed.");
  }
}

export type SoftwareIntelligenceSourceName =
  | "experience" | "usageWhere" | "usageCapabilities" | "journeys" | "reliability" | "productionChanges";

export type SoftwareIntelligenceSourceTiming = {
  source: SoftwareIntelligenceSourceName;
  durationMs: number | null;
  cachePath: "fresh_hit" | "failure_cache_hit" | "in_flight_join" | "cold_refresh" | "expired_refresh";
  refreshAttempted: boolean;
  refreshResult: "success" | "failure" | "not_attempted";
  refreshDurationMs: number | null;
  availability: SoftwareIntelligenceSourceResult<unknown>["availability"];
  freshness: SoftwareIntelligenceSourceResult<unknown>["freshness"];
  /** Age of the entry encountered at read start, not the refreshed entry. */
  cacheAgeMs: number | null;
};

function logSourceTiming(timing: SoftwareIntelligenceSourceTiming) {
  console.info("Software Intelligence source timing", JSON.stringify(timing));
}

export function createCachedSourceReader<T>({
  source,
  onTiming = logSourceTiming,
  clock = () => performance.now(),
  wallClock = () => Date.now(),
  ttlMs,
  maxStaleMs,
  failureTtlMs = 60_000,
  defaultFailureLimitation,
}: {
  source: SoftwareIntelligenceSourceName;
  onTiming?: (timing: SoftwareIntelligenceSourceTiming) => void | Promise<void>;
  clock?: () => number;
  wallClock?: () => number;
  ttlMs: number;
  maxStaleMs: number;
  failureTtlMs?: number;
  defaultFailureLimitation: string;
}) {
  let cached: SoftwareIntelligenceSourceResult<T> | null = null;
  let cachedAtMs = 0;
  let failureLimitation: string | null = null;
  let failureAtMs: number | null = null;
  let retryAfterMs = 0;
  let inFlight: Promise<SoftwareIntelligenceSourceResult<T>> | null = null;

  function timestamp() {
    try {
      const value = clock();
      return Number.isFinite(value) ? value : null;
    } catch {
      return null;
    }
  }

  function durationSince(started: number | null) {
    const ended = timestamp();
    return started === null || ended === null ? null : Math.max(0, ended - started);
  }

  function evidenceTime(result: SoftwareIntelligenceSourceResult<T>) {
    return result.calculation ? Date.parse(result.calculation.calculatedAt) : cachedAtMs;
  }

  function availableAt(nowMs: number): SoftwareIntelligenceSourceResult<T> | null {
    if (!cached) return null;
    const evidenceAt = evidenceTime(cached);
    if (!Number.isFinite(evidenceAt) || evidenceAt > nowMs || nowMs - evidenceAt >= maxStaleMs) return null;
    const providerFreshUntil = cached.calculation?.cacheTargetAge
      ? Date.parse(cached.calculation.cacheTargetAge) : Infinity;
    const fresh = !failureLimitation && nowMs - evidenceAt <= ttlMs && nowMs < providerFreshUntil;
    return {
      ...cached,
      freshness: fresh ? "fresh" : "stale",
      limitations: failureLimitation
        ? Array.from(new Set([failureLimitation, ...cached.limitations])) : cached.limitations,
    };
  }

  async function readCached(
    loader: () => Promise<SuccessfulSourceRead<T>>,
    now?: Date,
  ): Promise<SoftwareIntelligenceSourceResult<T>> {
    // An explicit date pins old deterministic callers; the injected wall clock
    // allows tests to advance through an awaited refresh just like real time.
    const time = () => now?.getTime() ?? wallClock();
    const nowMs = time();
    const available = availableAt(nowMs);
    if (available?.freshness === "fresh") return available;
    if (nowMs < retryAfterMs) {
      return available ?? unavailableSourceResult<T>(new Date(nowMs).toISOString(),
        failureLimitation ?? "PostHog evidence is outside the allowed age window.");
    }
    if (inFlight) return inFlight;

    inFlight = (async () => {
      try {
        const loaded = await loader();
        const completedAt = time();
        const evidenceAt = loaded.calculation ? Date.parse(loaded.calculation.calculatedAt) : completedAt;
        if (!Number.isFinite(evidenceAt) || evidenceAt > completedAt || completedAt - evidenceAt >= maxStaleMs) {
          throw new SoftwareIntelligenceSourceError("Source evidence is outside the allowed age window.");
        }
        if (cached?.calculation && evidenceAt < evidenceTime(cached)) {
          throw new SoftwareIntelligenceSourceError("PostHog returned an older calculation; retaining newer evidence.");
        }
        cached = {
          data: loaded.data, availability: loaded.availability, freshness: "fresh", outcome: loaded.outcome,
          asOf: loaded.asOf, fetchedAt: new Date(completedAt).toISOString(),
          limitations: loaded.limitations ?? [],
          ...(loaded.calculation ? { calculation: loaded.calculation } : {}),
        };
        cachedAtMs = completedAt;
        failureLimitation = null;
        failureAtMs = null;
        const result = availableAt(completedAt)!;
        // A successful but old provider cache hit must not renew evidence age
        // or cause every normal request to immediately repeat the same read.
        // Subsequent requests still use PostHog's cache-aware blocking mode;
        // they do not force calculation ahead of its refresh policy.
        retryAfterMs = result.freshness === "stale" ? completedAt + failureTtlMs : 0;
        return result;
      } catch (error) {
        const completedAt = time();
        failureLimitation = error instanceof SoftwareIntelligenceSourceError
          ? error.safeLimitation : defaultFailureLimitation;
        failureAtMs = completedAt;
        retryAfterMs = completedAt + failureTtlMs;
        // Re-evaluate age after the wait, including the exact maximum-age edge.
        const fallback = availableAt(completedAt);
        if (fallback) return fallback;
        cached = null;
        cachedAtMs = 0;
        return unavailableSourceResult<T>(new Date(completedAt).toISOString(), failureLimitation);
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }

  async function read(
    loader: () => Promise<SuccessfulSourceRead<T>>,
    now?: Date,
  ): Promise<SoftwareIntelligenceSourceResult<T>> {
    const started = timestamp();
    const nowMs = now?.getTime() ?? wallClock();
    const cacheAgeMs = cached ? Math.max(0, nowMs - evidenceTime(cached))
      : failureAtMs === null ? null : Math.max(0, nowMs - failureAtMs);
    const available = availableAt(nowMs);
    const cachePath: SoftwareIntelligenceSourceTiming["cachePath"] =
      available?.freshness === "fresh" ? "fresh_hit"
      : nowMs < retryAfterMs ? "failure_cache_hit"
      : inFlight ? "in_flight_join"
      : cached || failureLimitation ? "expired_refresh" : "cold_refresh";
    let refreshAttempted = false;
    let refreshResult: SoftwareIntelligenceSourceTiming["refreshResult"] = "not_attempted";
    let refreshDurationMs: number | null = null;
    const result = await readCached(async () => {
      refreshAttempted = true;
      const refreshStarted = timestamp();
      try {
        const loaded = await loader();
        refreshResult = "success";
        return loaded;
      } catch (error) {
        refreshResult = "failure";
        throw error;
      } finally {
        refreshDurationMs = durationSince(refreshStarted);
      }
    }, now);
    if (refreshAttempted && failureLimitation) refreshResult = "failure";

    // Explicit fields only: never spread a result, error, configuration, or cache key.
    // Observability is best effort and cannot change the returned source state.
    try {
      void Promise.resolve(onTiming({
        source,
        durationMs: durationSince(started),
        cachePath,
        refreshAttempted,
        refreshResult,
        refreshDurationMs,
        availability: result.availability,
        freshness: result.freshness,
        cacheAgeMs,
      })).catch(() => {});
    } catch {
      // A synchronous logging failure is also non-fatal.
    }
    return result;
  }

  function clear() {
    cached = null;
    cachedAtMs = 0;
    failureLimitation = null;
    failureAtMs = null;
    retryAfterMs = 0;
    inFlight = null;
  }

  return { read, clear };
}
