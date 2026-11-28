import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

// A fixed vocabulary and numeric durations only. Never accept identifiers, URLs,
// request/response bodies, provider objects or errors as measurement labels.
const phases = ["gateway_auth", "gateway_final", "clerk_user", "context_read", "eligibility_http",
  "credentials_http", "db_connect", "db_begin", "db_work", "db_finish", "db_close",
  "overview_sql", "overview_provider", "overview_recheck"] as const;
type Phase = typeof phases[number];
type Measurements = Map<Phase, number>;
const measurements = new AsyncLocalStorage<Measurements>();

export function recordCredentialPhase(phase: Phase, duration: number) {
  const current = measurements.getStore();
  if (current && Number.isFinite(duration) && duration >= 0)
    current.set(phase, (current.get(phase) ?? 0) + duration);
}

export async function credentialPhase<T>(phase: Phase, run: () => Promise<T>): Promise<T> {
  if (!measurements.getStore()) return run();
  const start = performance.now();
  try { return await run(); }
  finally { recordCredentialPhase(phase, performance.now() - start); }
}

// Internal replies are authenticated by the existing fixed-origin HTTPS service
// boundary. Only allowlisted, bounded numeric timings cross that boundary.
export function collectCredentialPhases(header: string | null) {
  if (!header || header.length > 2048) return;
  for (const item of header.split(",")) {
    const match = /^\s*([a-z_]+);dur=(\d+(?:\.\d+)?)\s*$/.exec(item);
    if (match && phases.includes(match[1] as Phase) && Number(match[2]) <= 120000)
      recordCredentialPhase(match[1] as Phase, Number(match[2]));
  }
}

export function withCredentialTiming(run: () => Promise<Response>): Promise<Response> {
  return measurements.run(new Map(), async () => {
    const start = performance.now();
    const response = await run();
    const entries = [...measurements.getStore()!].map(([phase, ms]) => `${phase};dur=${ms.toFixed(2)}`);
    // Phases overlap/nest: their sum is not total request time.
    entries.push(`total;dur=${(performance.now() - start).toFixed(2)}`);
    response.headers.set("Server-Timing", entries.join(", "));
    return response;
  });
}
