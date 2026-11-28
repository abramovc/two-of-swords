import { deploymentHost } from "../deployment-config";
import "server-only";

import type {
  ExperienceMetricName,
  ExperienceRouteMetric,
  SoftwareIntelligenceExperience,
  SoftwareIntelligenceUsageWhere,
  SoftwareIntelligenceUsageCapabilities,
  PostHogCalculation,
  UsageCapability,
  UsageRoute,
} from "@/modules/software-intelligence/contracts";
import {
  HOGQL_ROUTE_FAMILY_EXPRESSION,
  hogqlRouteFamilyExpression,
  isInternalUsageRoute,
  normalizeSoftwareIntelligenceRoute,
} from "@/modules/software-intelligence/normalization/routes";
import {
  createCachedSourceReader,
  readUncachedSource,
  SoftwareIntelligenceSourceError,
  type SuccessfulSourceRead,
} from "@/modules/software-intelligence/source-state.server";

const POSTHOG_PROJECT_ID = /^\d+$/.test(process.env.SOFTWARE_INTELLIGENCE_POSTHOG_PROJECT_ID ?? "") ? process.env.SOFTWARE_INTELLIGENCE_POSTHOG_PROJECT_ID! : "";
const POSTHOG_HOST = deploymentHost();
const POSTHOG_QUERY_URL = `https://us.posthog.com/api/projects/${POSTHOG_PROJECT_ID}/query/`;
const MINIMUM_SAMPLES = 10;
const QUERY_TIMEOUT_MS = 8_000;
const SCHEDULED_USAGE_QUERY_TIMEOUT_MS = 20_000;
const MAX_RESULT_ROWS = 100;

const APPROVED_CAPABILITY_EVENTS = {
  workflow_application_created: "Application created",
  workflow_application_opened: "Application opened",
  workflow_application_edit_started: "Application edit started",
  workflow_application_save_attempted: "Application save attempted",
  workflow_application_save_blocked: "Application save blocked",
  workflow_application_save_succeeded: "Application save succeeded",
  workflow_online_form_created: "Online Form created",
  workflow_online_form_opened: "Online Form opened",
  workflow_online_form_utm_saved: "Online Form UTM saved",
  workflow_completion_link_copied: "Completion link copied",
  workflow_pricing_saved: "Pricing saved",
  workflow_supporting_document_uploaded: "Document upload",
  workflow_status_changed: "Application status changed",
  assistant_opened: "Assistant opened",
  assistant_closed: "Assistant closed",
  assistant_message_sent: "Assistant message sent",
  assistant_response_received: "Assistant response received",
  assistant_response_failed: "Assistant response failed",
  assistant_action_card_clicked: "Assistant action clicked",
  assistant_feedback_submitted: "Assistant feedback submitted",
  assistant_tool_called: "Assistant tool called",
  assistant_tool_failed: "Assistant tool failed",
  assistant_fallback_shown: "Assistant fallback shown",
} as const;

type QueryResult = {
  columns?: unknown;
  results?: unknown;
  last_refresh?: unknown;
  is_cached?: unknown;
  cache_target_age?: unknown;
  next_allowed_client_refresh?: unknown;
  query_status?: unknown;
  error?: unknown;
  hasMore?: unknown;
};

type PostHogQuery = (query: string) => Promise<QueryResult>;

function numberValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return null;
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

function invalidResult(): never {
  throw new SoftwareIntelligenceSourceError("PostHog returned incomplete or invalid aggregate evidence.");
}

function dateValue(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || !Number.isFinite(Date.parse(value))) invalidResult();
  return new Date(value).toISOString();
}

function calculation(result: QueryResult): PostHogCalculation {
  if (result.is_cached !== undefined && typeof result.is_cached !== "boolean") invalidResult();
  return {
    calculatedAt: dateValue(result.last_refresh),
    isCached: result.is_cached === true,
    cacheTargetAge: result.cache_target_age == null ? null : dateValue(result.cache_target_age),
    nextAllowedClientRefresh: result.next_allowed_client_refresh == null ? null : dateValue(result.next_allowed_client_refresh),
  };
}

function resultRows(result: QueryResult, columns: string[]) {
  if (!result || typeof result !== "object" || result.error || result.hasMore === true) invalidResult();
  if (result.hasMore != null && typeof result.hasMore !== "boolean") invalidResult();
  if (result.query_status != null) {
    const status = result.query_status as { complete?: unknown; error?: unknown; cancelled?: unknown };
    if (typeof status !== "object" || status.complete !== true || status.error || status.cancelled) invalidResult();
  }
  if (!Array.isArray(result.columns) || result.columns.length !== columns.length ||
      result.columns.some((column, index) => column !== columns[index]) ||
      !Array.isArray(result.results) || result.results.length >= MAX_RESULT_ROWS) invalidResult();
  // Reaching the query limit cannot establish a complete aggregate, even if a
  // provider omits its truncation flag. Never silently filter malformed rows.
  return result.results.map((row): unknown[] => {
    if (!Array.isArray(row) || row.length !== columns.length) invalidResult();
    return row;
  });
}

function countValue(value: unknown): number {
  const count = numberValue(value);
  if (count === null || !Number.isSafeInteger(count) || count < 0) invalidResult();
  return count;
}

function percentileValue(value: unknown, samples: number): number | null {
  const number = numberValue(value);
  if (samples === 0) {
    if (value == null || value === "nan" || value === "NaN" || number === 0 ||
        (typeof value === "number" && Number.isNaN(value))) return null;
    invalidResult();
  }
  if (number === null || number < 0) invalidResult();
  return number;
}

async function queryPostHog(query: string, timeoutMs = QUERY_TIMEOUT_MS): Promise<QueryResult> {
  const token = process.env.POSTHOG_SOFTWARE_INTELLIGENCE_TOKEN;
  if (!token || !POSTHOG_PROJECT_ID || !POSTHOG_HOST) {
    throw new SoftwareIntelligenceSourceError(
      "Missing POSTHOG_SOFTWARE_INTELLIGENCE_TOKEN.",
    );
  }

  let response: Response;
  try {
    response = await fetch(POSTHOG_QUERY_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: { kind: "HogQLQuery", query },
        refresh: "blocking",
        name: query === POSTHOG_EXPERIENCE_HOGQL ? "software-intelligence-experience-v2"
          : query === POSTHOG_USAGE_ROUTES_HOGQL ? "software-intelligence-usage-where"
          : "software-intelligence-usage-capabilities",
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new SoftwareIntelligenceSourceError("PostHog aggregate query failed.");
  }

  if (!response.ok) {
    throw new SoftwareIntelligenceSourceError(
      `PostHog aggregate query failed (${response.status}).`,
    );
  }

  return (await response.json()) as QueryResult;
}

const EXPERIENCE_METRICS: ExperienceMetricName[] = ["LCP", "INP", "CLS", "FCP"];
const EXPERIENCE_FIELDS = ["current_p75", "previous_p75", "current_p90", "current_samples",
  "previous_samples", "context_30d_p75", "context_30d_samples", "latest_at"];
const EXPERIENCE_COLUMNS = ["route", ...EXPERIENCE_METRICS.flatMap((metric) =>
  EXPERIENCE_FIELDS.map((field) => `${metric}_${field}`))];
const USAGE_COLUMNS = ["route", "current_count", "previous_count", "identified_staff", "latest_at"];
const CAPABILITY_COLUMNS = ["event", ...USAGE_COLUMNS.slice(1), "workflow_context"];

// JSON extraction also permits the exact query to run against synthetic event rows.
// Numeric strings remain compatible; booleans, objects, null and malformed values
// become null. The shared finite/nonnegative filter below also rejects NaN/Infinity.
function metricNumberProperty(...keys: string[]) {
  return `toFloat(replaceRegexpAll(JSONExtractRaw(properties, ${keys.map((key) => `'${key}'`).join(", ")}), '^"|"$', ''))`;
}

function metricReport(metric: ExperienceMetricName) {
  const event = `$web_vitals_${metric}_event`;
  // HogQL's JSONExtractString coerces nonstrings. Guard the JSON type first;
  // whitespace admission below does not trim or otherwise rewrite valid IDs.
  return `tuple('${metric}', ${metricNumberProperty(`$web_vitals_${metric}_value`)},
    if(JSONType(properties, '${event}', 'id') = 'String',
      JSONExtractString(properties, '${event}', 'id'), ''),
    JSONExtractString(properties, '${event}', '$current_url'),
    ${metricNumberProperty(event, "timestamp")})`;
}

// Choose usable route evidence before classification: an unknown metric path
// must remain unclassified, not borrow the enclosing event's recognized route.
function metricPath(url: string) {
  return `multiIf(
    match(${url}, '(?i)^https?://[^/?#[:space:]]+([/?#]|$)'),
      coalesce(nullIf(extract(${url}, '(?i)^https?://[^/?#]+(/[^?#]*)'), ''), '/'),
    match(${url}, '^/([^/]|$)'), extract(${url}, '^([^?#]*)'),
    NULL)`;
}

function metricSelect(metric: ExperienceMetricName) {
  const present = `metric_name = '${metric}'`;
  const current = `${present} AND timestamp >= cutoff - INTERVAL 7 DAY`;
  const previous = `${present} AND timestamp < cutoff - INTERVAL 7 DAY AND timestamp >= cutoff - INTERVAL 14 DAY`;
  return `quantileIf(0.75)(metric_value, ${current}) AS ${metric}_current_p75,
  quantileIf(0.75)(metric_value, ${previous}) AS ${metric}_previous_p75,
  quantileIf(0.90)(metric_value, ${current}) AS ${metric}_current_p90,
  countIf(${current}) AS ${metric}_current_samples,
  countIf(${previous}) AS ${metric}_previous_samples,
  quantileIf(0.75)(metric_value, ${present}) AS ${metric}_context_30d_p75,
  countIf(${present}) AS ${metric}_context_30d_samples,
  maxIf(timestamp, ${present}) AS ${metric}_latest_at`;
}

// One bounded events scan. Select the latest valid report as a tuple before
// route/window aggregation so value, route, counts and percentiles cannot drift.
// Measurement definition and historical limits: docs/qa/web-vitals-measurement.md.
export const POSTHOG_EXPERIENCE_HOGQL = `WITH now() AS cutoff
SELECT
  ${hogqlRouteFamilyExpression("metric_pathname")} AS route,
  ${EXPERIENCE_METRICS.map(metricSelect).join(",\n  ")}
FROM (
  SELECT metric_name, tupleElement(latest, 1) AS metric_value,
    tupleElement(latest, 2) AS metric_pathname, tupleElement(latest, 3) AS timestamp
  FROM (
    SELECT metric_name, observation_id,
      argMax(tuple(metric_value, metric_pathname, timestamp),
        tuple(report_timestamp, timestamp, toString(uuid))) AS latest
    FROM (
      SELECT uuid, timestamp, tupleElement(report, 1) AS metric_name,
        tupleElement(report, 2) AS metric_value,
        if(match(tupleElement(report, 3), '[^[:space:]\\\\p{Z}\\\\x{FEFF}]'), concat('metric:', tupleElement(report, 3)),
          concat('event:', toString(uuid))) AS observation_id,
        coalesce(${metricPath("tupleElement(report, 4)")},
          ${metricPath("event_pathname")}, ${metricPath("event_url")}, '') AS metric_pathname,
        if(isFinite(tupleElement(report, 5)) AND tupleElement(report, 5) > 0
            AND tupleElement(report, 5) <= toUnixTimestamp(cutoff) * 1000,
          tupleElement(report, 5), toFloat(toString(toUnixTimestamp64Milli(timestamp)))) AS report_timestamp
      FROM (
        SELECT uuid, timestamp,
          JSONExtractString(properties, '$pathname') AS event_pathname,
          JSONExtractString(properties, '$current_url') AS event_url,
          arrayJoin([${EXPERIENCE_METRICS.map(metricReport).join(",\n          ")}]) AS report
        FROM events
        WHERE event = '$web_vitals'
          AND JSONExtractString(properties, '$host') = '${POSTHOG_HOST}'
          AND timestamp >= cutoff - INTERVAL 30 DAY
          AND timestamp <= cutoff
      )
    )
    WHERE isFinite(metric_value) AND metric_value >= 0
    GROUP BY metric_name, observation_id
  )
)
GROUP BY route
ORDER BY route
LIMIT ${MAX_RESULT_ROWS}`;

export const POSTHOG_USAGE_ROUTES_HOGQL = `SELECT
  ${HOGQL_ROUTE_FAMILY_EXPRESSION} AS route,
  countIf(timestamp >= now() - INTERVAL 30 DAY) AS current_count,
  countIf(timestamp < now() - INTERVAL 30 DAY) AS previous_count,
  uniqIf(person_id, timestamp >= now() - INTERVAL 30 DAY AND properties.$is_identified = true) AS identified_staff,
  max(timestamp) AS latest_at
FROM events
WHERE event = '$pageview'
  AND properties.$host = '${POSTHOG_HOST}'
  AND timestamp >= now() - INTERVAL 60 DAY
GROUP BY route
ORDER BY current_count DESC, route
LIMIT 100`;

const approvedEventList = Object.keys(APPROVED_CAPABILITY_EVENTS)
  .map((event) => `'${event}'`)
  .join(", ");

export const POSTHOG_USAGE_CAPABILITIES_HOGQL = `SELECT
  event,
  countIf(timestamp >= now() - INTERVAL 30 DAY) AS current_count,
  countIf(timestamp < now() - INTERVAL 30 DAY) AS previous_count,
  uniqIf(person_id, timestamp >= now() - INTERVAL 30 DAY AND properties.$is_identified = true) AS identified_staff,
  max(timestamp) AS latest_at,
  multiIf(
    event NOT IN ('workflow_completion_link_copied', 'workflow_pricing_saved'), '',
    properties.workflow_area IN ('internal_application', 'online_form'), toString(properties.workflow_area),
    properties.workflow_area IS NOT NULL AND properties.workflow_area NOT IN ('', 'unknown'), 'unclassified',
    properties.route IN ('/applications/[id]', '/applications/:id'), 'internal_application',
    properties.route IN ('/online-forms/[id]', '/online-forms/:id'), 'online_form',
    'unclassified'
  ) AS workflow_context
FROM events
WHERE event IN (${approvedEventList})
  AND properties.$host = '${POSTHOG_HOST}'
  AND timestamp >= now() - INTERVAL 60 DAY
GROUP BY event, workflow_context
ORDER BY current_count DESC, event, workflow_context
LIMIT 100`;

function normalizeExperience(result: QueryResult): SuccessfulSourceRead<SoftwareIntelligenceExperience> {
  const rows = resultRows(result, EXPERIENCE_COLUMNS);
  const metadata = calculation(result);
  let latestAt: string | null = null;
  const metrics: ExperienceRouteMetric[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!stringValue(row[0])) invalidResult();
    const route = normalizeSoftwareIntelligenceRoute(row[0]);
    if (route !== row[0]) invalidResult();
    if (seen.has(route)) invalidResult();
    seen.add(route);
    for (const [index, metric] of EXPERIENCE_METRICS.entries()) {
      const offset = 1 + index * EXPERIENCE_FIELDS.length;
      const currentSamples = countValue(row[offset + 3]);
      const previousSamples = countValue(row[offset + 4]);
      const context30dSamples = countValue(row[offset + 6]);
      if (currentSamples + previousSamples > context30dSamples) invalidResult();
      const currentP75 = percentileValue(row[offset], currentSamples);
      const previousP75 = percentileValue(row[offset + 1], previousSamples);
      const currentP90 = percentileValue(row[offset + 2], currentSamples);
      const context30dP75 = percentileValue(row[offset + 5], context30dSamples);
      // maxIf emits an epoch timestamp for absent metrics. It is not evidence.
      if (context30dSamples === 0) continue;
      const latest = dateValue(row[offset + 7]);
      if (!latestAt || latest > latestAt) latestAt = latest;
      const quality = currentSamples < MINIMUM_SAMPLES ? "insufficient"
        : previousSamples < MINIMUM_SAMPLES ? "partial" : "complete";
      metrics.push({
        route, metric, currentSamples, previousSamples, context30dSamples,
        currentP75: currentSamples >= MINIMUM_SAMPLES ? currentP75 : null,
        previousP75, currentP90, context30dP75, quality,
        limitation: quality === "insufficient" ? `Current sample count is below ${MINIMUM_SAMPLES}.`
          : quality === "partial" ? `Previous sample count is below ${MINIMUM_SAMPLES}.` : null,
      });
    }
  }
  metrics.sort((a, b) => a.route.localeCompare(b.route) || a.metric.localeCompare(b.metric));
  return {
    data: {
      source: "posthog", environment: "production", host: POSTHOG_HOST,
      comparisonWindow: "current_7d_vs_previous_7d", contextWindow: "30d", minimumSamples: 10, metrics,
    },
    availability: "complete", outcome: metrics.length > 0 ? "data" : "zero",
    asOf: latestAt, calculation: metadata,
    limitations: [
      "PostHog ingestion completeness is provider-dependent.",
      "Web Vitals use the latest valid report per metric ID and its metric URL; missing IDs use separate event observations. Historical missing route or identity evidence cannot be reconstructed, and earlier report-based totals are not directly comparable.",
    ],
  };
}

const usageIdentity = {
  source: "posthog", environment: "production", host: POSTHOG_HOST,
  comparisonWindow: "current_30d_vs_previous_30d", identifiedCountsAreLowerBounds: true,
} as const;
const usageLimitations = ["Identified-user counts are current-window lower bounds from client telemetry, not a verified staff census; they are not additive across rows. Totals include anonymous observations."];

function usageCounts(row: unknown[]) {
  const current = countValue(row[1]);
  const previous = countValue(row[2]);
  const identifiedStaff = countValue(row[3]);
  if (current + previous === 0 || (current === 0 && identifiedStaff > 0)) invalidResult();
  return { current, previous, identifiedStaff };
}

function sumUsage(rows: Array<{ current: number; previous: number }>) {
  return rows.reduce((total, row) => ({ current: total.current + row.current, previous: total.previous + row.previous }),
    { current: 0, previous: 0 });
}

function normalizeUsageWhere(result: QueryResult): SuccessfulSourceRead<SoftwareIntelligenceUsageWhere> {
  const rows = resultRows(result, USAGE_COLUMNS);
  const metadata = calculation(result);
  let latestAt: string | null = null;
  const routes: UsageRoute[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!stringValue(row[0])) invalidResult();
    const counts = usageCounts(row);
    const latest = dateValue(row[4]);
    const route = normalizeSoftwareIntelligenceRoute(row[0]);
    // The query returns canonical families, not raw paths. Validate before
    // excluding legitimate public/unclassified observations from Usage.
    if (route !== row[0]) invalidResult();
    if (seen.has(route)) invalidResult();
    seen.add(route);
    if (!isInternalUsageRoute(route)) continue;
    if (!latestAt || latest > latestAt) latestAt = latest;
    routes.push({ route, ...counts });
  }
  return {
    data: { ...usageIdentity, authenticatedRoutePageviews: sumUsage(routes),
      identifiedRouteStaff: routes.length ? Math.max(...routes.map((row) => row.identifiedStaff!)) : null, routes },
    availability: "partial", outcome: routes.length ? "data" : "zero", asOf: latestAt,
    calculation: metadata, limitations: usageLimitations,
  };
}

function normalizeUsageCapabilities(result: QueryResult): SuccessfulSourceRead<SoftwareIntelligenceUsageCapabilities> {
  const rows = resultRows(result, CAPABILITY_COLUMNS);
  const metadata = calculation(result);
  let latestAt: string | null = null;
  const capabilities: UsageCapability[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const event = stringValue(row[0]);
    if (!event || !Object.hasOwn(APPROVED_CAPABILITY_EVENTS, event)) invalidResult();
    if (!["", "internal_application", "online_form", "unclassified"].includes(row[5] as string)) invalidResult();
    const key = `${event}:${row[5]}`;
    if (seen.has(key)) invalidResult();
    seen.add(key);
    const counts = usageCounts(row);
    const latest = dateValue(row[4]);
    if (!latestAt || latest > latestAt) latestAt = latest;
    capabilities.push({ event, ...counts,
      workflowContext: row[5] === "internal_application" || row[5] === "online_form" ? row[5] : null,
      label: APPROVED_CAPABILITY_EVENTS[event as keyof typeof APPROVED_CAPABILITY_EVENTS],
    });
  }
  return {
    data: { ...usageIdentity, approvedCapabilityEvents: sumUsage(capabilities),
      identifiedCapabilityStaff: capabilities.length ? Math.max(...capabilities.map((row) => row.identifiedStaff!)) : null, capabilities },
    availability: "partial", outcome: capabilities.length ? "data" : "zero", asOf: latestAt,
    calculation: metadata, limitations: usageLimitations,
  };
}

const experienceCache = createCachedSourceReader<SoftwareIntelligenceExperience>({
  source: "experience",
  ttlMs: 15 * 60_000,
  maxStaleMs: 24 * 60 * 60_000,
  defaultFailureLimitation: "PostHog Experience refresh failed.",
});

const usageWhereCache = createCachedSourceReader<SoftwareIntelligenceUsageWhere>({
  source: "usageWhere", ttlMs: 15 * 60_000, maxStaleMs: 24 * 60 * 60_000,
  defaultFailureLimitation: "PostHog Usage — Where refresh failed.",
});
const usageCapabilitiesCache = createCachedSourceReader<SoftwareIntelligenceUsageCapabilities>({
  source: "usageCapabilities", ttlMs: 15 * 60_000, maxStaleMs: 24 * 60 * 60_000,
  defaultFailureLimitation: "PostHog Usage — Capabilities refresh failed.",
});

type ReadOptions = { query?: PostHogQuery; uncached?: boolean };
export async function readPostHogExperience({ query = queryPostHog, uncached = false }: ReadOptions = {}) {
  return (uncached ? readUncachedSource : experienceCache.read)(async () => normalizeExperience(await query(POSTHOG_EXPERIENCE_HOGQL)));
}
export async function readPostHogUsageWhere({ query, uncached = false }: ReadOptions = {}) {
  const runQuery = query ?? ((text: string) => queryPostHog(text, uncached ? SCHEDULED_USAGE_QUERY_TIMEOUT_MS : QUERY_TIMEOUT_MS));
  return (uncached ? readUncachedSource : usageWhereCache.read)(async () => normalizeUsageWhere(await runQuery(POSTHOG_USAGE_ROUTES_HOGQL)));
}
export async function readPostHogUsageCapabilities({ query, uncached = false }: ReadOptions = {}) {
  const runQuery = query ?? ((text: string) => queryPostHog(text, uncached ? SCHEDULED_USAGE_QUERY_TIMEOUT_MS : QUERY_TIMEOUT_MS));
  return (uncached ? readUncachedSource : usageCapabilitiesCache.read)(async () => normalizeUsageCapabilities(await runQuery(POSTHOG_USAGE_CAPABILITIES_HOGQL)));
}

export const postHogAdapterTestSupport = {
  normalizeExperience, normalizeUsageWhere, normalizeUsageCapabilities,
  clearCaches() {
    experienceCache.clear();
    usageWhereCache.clear();
    usageCapabilitiesCache.clear();
  },
};
