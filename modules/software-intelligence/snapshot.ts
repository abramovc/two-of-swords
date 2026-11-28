import { deploymentHost, deploymentProjectId } from "./deployment-config";
import type { SoftwareIntelligenceReadModel, SoftwareIntelligenceSourceResult } from "./contracts";

export const SOURCE_NAMES = ["experience", "usageWhere", "usageCapabilities", "journeys", "reliability", "productionChanges"] as const;
export type SourceName = typeof SOURCE_NAMES[number];
export type SnapshotIdentity = { environment: "production" | "preview" | "development"; organizationId: string };
export type Snapshot = SnapshotIdentity & {
  formatVersion: 1;
  report: SoftwareIntelligenceReadModel;
  refresh: Record<SourceName, { attemptedAt: string; succeeded: boolean }>;
};
export const HOUR_MS = 3_600_000;
export const MAX_EVIDENCE_AGE_MS = 24 * HOUR_MS;

// Small, closed wire-format checks. Reject unknown fields rather than passing
// arbitrary persisted JSON into client props. No provider payload is persisted.
type Check = (value: unknown) => boolean;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text: Check = (v) => typeof v === "string" && v.length <= 2000;
const number: Check = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
const count: Check = (v) => number(v) && Number.isInteger(v);
const boolean: Check = (v) => typeof v === "boolean";
const oneOf = (...values: unknown[]): Check => (v) => values.includes(v);
const nullable = (check: Check): Check => (v) => v === null || check(v);
const optional = (check: Check): Check => (v) => v === undefined || check(v);
const array = (check: Check): Check => (v) => Array.isArray(v) && v.length <= 1000 && v.every(check);
const shape = (fields: Record<string, Check>): Check => (v) => record(v)
  && Object.keys(v).every((key) => Object.hasOwn(fields, key))
  && Object.entries(fields).every(([key, check]) => check(v[key]));
const timestamp: Check = (v) => typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) && Number.isFinite(Date.parse(v));
const httpsUrl: Check = (v) => {
  if (!text(v)) return false;
  try { const url = new URL(v as string); return url.protocol === "https:" && !url.username && !url.password; }
  catch { return false; }
};
const counts = { current: count, previous: count };
const usageIdentity = {
  source: oneOf("posthog"), environment: oneOf("production"), host: (v: unknown) => Boolean(deploymentHost()) && v === deploymentHost(),
  comparisonWindow: oneOf("current_30d_vs_previous_30d"), identifiedCountsAreLowerBounds: oneOf(true),
};
const residual = shape({ key: text, label: text, ...counts });
const payloadChecks: Record<SourceName, Check> = {
  experience: shape({
    source: oneOf("posthog"), environment: oneOf("production"), host: (v: unknown) => Boolean(deploymentHost()) && v === deploymentHost(),
    comparisonWindow: oneOf("current_7d_vs_previous_7d"), contextWindow: oneOf("30d"), minimumSamples: oneOf(10),
    metrics: array(shape({ route: text, metric: oneOf("LCP", "INP", "CLS", "FCP"),
      currentP75: nullable(number), previousP75: nullable(number), currentP90: nullable(number),
      currentSamples: count, previousSamples: count, context30dP75: nullable(number), context30dSamples: count,
      quality: oneOf("complete", "partial", "insufficient"), limitation: nullable(text) })),
  }),
  usageWhere: shape({ ...usageIdentity, authenticatedRoutePageviews: shape(counts), identifiedRouteStaff: nullable(count),
    routes: array(shape({ route: text, ...counts, identifiedStaff: nullable(count) })) }),
  usageCapabilities: shape({ ...usageIdentity, approvedCapabilityEvents: shape(counts), identifiedCapabilityStaff: nullable(count),
    capabilities: array(shape({ event: text, label: text, ...counts, identifiedStaff: nullable(count),
      workflowContext: optional(oneOf("internal_application", "online_form", null)) })) }),
  journeys: shape({ source: oneOf("runtime"), environment: oneOf("production"), unit: oneOf("durable_records"),
    families: array(shape({ key: oneOf("applications", "online_forms", "document_requests", "signing"), label: text,
      cohortWindow: oneOf("30d"), stages: array(residual), residuals: array(residual), fallout: array(residual),
      evidenceLimit: count, evidenceTruncated: boolean,
      evidence: array(shape({ id: text, residualKey: text, applicationId: nullable(text), label: text, status: text,
        occurredAt: timestamp, initiatedBy: nullable(text), destination: nullable(text) })) })) }),
  reliability: shape({ source: oneOf("sentry"), environment: oneOf("vercel-production"), window: oneOf("14d_split_7d"),
    issueLimit: count, issues: array(shape({ id: text, title: text, state: oneOf("new", "ongoing", "regressed", "escalating"),
      status: text, substatus: nullable(text), firstSeen: timestamp, lastSeen: timestamp,
      currentOccurrences: nullable(count), previousOccurrences: nullable(count), affectedUsers: nullable(count),
      affectedUsersAreLowerBound: oneOf(true), surface: nullable(text), providerUrl: nullable(httpsUrl) })) }),
  productionChanges: shape({ source: oneOf("vercel"), environment: oneOf("production"), window: oneOf("30d"),
    projectId: (v: unknown) => Boolean(deploymentProjectId()) && v === deploymentProjectId(), deploymentCount: count, readyCount: count, failedCount: count,
    currentDeploymentId: nullable(text),
    cadence: array(shape({ date: (v) => typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v), deployments: count, ready: count, failed: count })),
    deployments: array(shape({ deploymentId: text, state: oneOf("READY", "BUILDING", "ERROR", "CANCELED", "QUEUED", "INITIALIZING", "UNKNOWN"),
      createdAt: timestamp, buildingAt: nullable(timestamp), readyAt: nullable(timestamp), durationSeconds: nullable(number),
      gitSha: nullable(text), shortSha: nullable(text), branch: nullable(text), title: text, deploymentUrl: httpsUrl,
      inspectorUrl: nullable(httpsUrl), current: boolean, redeployCount: count })) }),
};

export function unavailable(fetchedAt: string, limitation: string): SoftwareIntelligenceSourceResult<never> {
  return { data: null, availability: "unavailable", freshness: "unknown", outcome: "unknown", asOf: null, fetchedAt, limitations: [limitation] };
}

export function validSource<K extends SourceName>(name: K, value: unknown): value is SoftwareIntelligenceReadModel[K] {
  if (!shape({ data: nullable(payloadChecks[name]), availability: oneOf("complete", "partial", "unavailable"),
    freshness: oneOf("fresh", "stale", "unknown"), outcome: oneOf("data", "zero", "unknown"), asOf: nullable(timestamp),
    fetchedAt: timestamp, limitations: array(text), refreshFailed: optional(boolean), calculation: optional(shape({ calculatedAt: timestamp, isCached: boolean,
      cacheTargetAge: nullable(timestamp), nextAllowedClientRefresh: nullable(timestamp) })) })(value)) return false;
  const source = value as SoftwareIntelligenceReadModel[K];
  return source.availability === "unavailable"
    ? source.data === null && source.outcome === "unknown"
    : source.data !== null && source.outcome !== "unknown"
      && (name.startsWith("usage") || name === "experience" ? !!source.calculation : !source.calculation);
}

export function evidenceTime(source: SoftwareIntelligenceSourceResult<unknown>) {
  return Date.parse(source.calculation?.calculatedAt ?? source.fetchedAt);
}

export function ageSource<T>(source: SoftwareIntelligenceSourceResult<T>, now: Date): SoftwareIntelligenceSourceResult<T> {
  const age = now.getTime() - evidenceTime(source);
  if (source.data === null) return source;
  if (!Number.isFinite(age) || age < 0 || age >= MAX_EVIDENCE_AGE_MS) {
    return { ...source, data: null, availability: "unavailable", freshness: "unknown", outcome: "unknown",
      limitations: [...new Set([...source.limitations, "Source evidence is outside the allowed 24-hour age window."])] };
  }
  return { ...source, freshness: age < HOUR_MS ? "fresh" : "stale" };
}

export function unavailableReport(now: Date, limitation: string): SoftwareIntelligenceReadModel {
  const result = unavailable(now.toISOString(), limitation);
  return { generatedAt: now.toISOString(), reportLimitation: limitation, experience: result, usageWhere: result,
    usageCapabilities: result, journeys: result, reliability: result, productionChanges: result };
}

/** Wrong identities/newer formats must never be overwritten by this writer. */
export function incompatibleSnapshot(value: unknown, identity: SnapshotIdentity) {
  return record(value) && ((value.formatVersion !== undefined && value.formatVersion !== 1)
    || (value.environment !== undefined && value.environment !== identity.environment)
    || (value.organizationId !== undefined && value.organizationId !== identity.organizationId));
}

export function parseSnapshot(value: unknown, identity: SnapshotIdentity, now: Date): Snapshot | null {
  if (!record(value) || value.formatVersion !== 1 || value.environment !== identity.environment
    || value.organizationId !== identity.organizationId || !record(value.report) || !record(value.refresh)
    || !timestamp(value.report.generatedAt) || Date.parse(value.report.generatedAt as string) > now.getTime()) return null;
  const report = unavailableReport(now, "Snapshot source is malformed.");
  report.generatedAt = value.report.generatedAt as string;
  delete report.reportLimitation;
  const refresh = {} as Snapshot["refresh"];
  for (const name of SOURCE_NAMES) {
    const source = value.report[name];
    const attempt = value.refresh[name];
    if (validSource(name, source) && shape({ attemptedAt: timestamp, succeeded: boolean })(attempt)
      && Date.parse((attempt as { attemptedAt: string }).attemptedAt) <= Date.parse(report.generatedAt)
      && Date.parse(source.fetchedAt) <= Date.parse(report.generatedAt)
      && evidenceTime(source) <= Date.parse(report.generatedAt)) {
      // Each field is validated with its own payload check before this assignment.
      Object.assign(report, { [name]: { ...ageSource<unknown>(source, now), refreshFailed: !(attempt as { succeeded: boolean }).succeeded } });
      refresh[name] = attempt as Snapshot["refresh"][SourceName];
    } else {
      refresh[name] = { attemptedAt: report.generatedAt, succeeded: false };
    }
  }
  return { ...identity, formatVersion: 1, report, refresh };
}
