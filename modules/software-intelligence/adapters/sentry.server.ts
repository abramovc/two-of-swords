import "server-only";

import type {
  ReliabilityIssue,
  ReliabilityIssueState,
  SoftwareIntelligenceReliability,
  SoftwareIntelligenceSourceResult,
} from "@/modules/software-intelligence/contracts";
import {
  createCachedSourceReader,
  readUncachedSource,
  SoftwareIntelligenceSourceError,
  type SuccessfulSourceRead,
} from "@/modules/software-intelligence/source-state.server";

const SENTRY_ORGANIZATION = encodeURIComponent(process.env.SENTRY_ORG?.trim() ?? "");
const SENTRY_PROJECT = encodeURIComponent(process.env.SENTRY_PROJECT?.trim() ?? "");
const SENTRY_ENVIRONMENT = "vercel-production";
const SENTRY_ISSUE_LIMIT = 20;
const SENTRY_TIMEOUT_MS = 8_000;
const SENTRY_API = "https://sentry.io/api/0";

type SentryIssuePayload = {
  id?: unknown;
  shortId?: unknown;
  title?: unknown;
  status?: unknown;
  substatus?: unknown;
  firstSeen?: unknown;
  lastSeen?: unknown;
  userCount?: unknown;
  permalink?: unknown;
  platform?: unknown;
  metadata?: unknown;
  stats?: unknown;
};

type SentryEventPayload = {
  platform?: unknown;
  type?: unknown;
  metadata?: unknown;
};

type SentryGet = (path: string) => Promise<unknown>;

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function count(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return null;
}

function safeIssueTitle(value: unknown) {
  const title = text(value) ?? "Unresolved Sentry issue";
  return title
    .replace(/https?:\/\/\S+/gi, "[url]")
    .replace(/\/forms\/(packet|continue|documents)\/[^/?#\s]+/gi, "/forms/$1/:token")
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, "[identifier]")
    .replace(/\b[0-9a-f]{32,}\b/gi, "[identifier]")
    .slice(0, 240);
}

function safeProviderUrl(value: unknown) {
  const candidate = text(value);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" && url.hostname.endsWith("sentry.io")
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function issueState(issue: SentryIssuePayload, now: Date): ReliabilityIssueState {
  const substatus = text(issue.substatus)?.toLowerCase();
  if (substatus === "regressed") return "regressed";
  if (substatus === "escalating") return "escalating";
  if (substatus === "new") return "new";
  if (substatus === "ongoing") return "ongoing";

  const firstSeen = text(issue.firstSeen);
  if (firstSeen) {
    const firstSeenMs = Date.parse(firstSeen);
    if (Number.isFinite(firstSeenMs) && now.getTime() - firstSeenMs <= 7 * 86_400_000) {
      return "new";
    }
  }
  return "ongoing";
}

function occurrenceCounts(stats: unknown, now: Date) {
  if (!stats || typeof stats !== "object") {
    return { current: null, previous: null };
  }
  const record = stats as Record<string, unknown>;
  const series = record["14d"] ?? record["24h"];
  if (!Array.isArray(series)) {
    return { current: null, previous: null };
  }

  const boundary = now.getTime() / 1000 - 7 * 86_400;
  let current = 0;
  let previous = 0;
  let usable = false;
  for (const point of series) {
    if (!Array.isArray(point) || point.length < 2) continue;
    const timestamp = count(point[0]);
    const value = count(point[1]);
    if (timestamp === null || value === null) continue;
    usable = true;
    if (timestamp >= boundary) current += value;
    else previous += value;
  }
  return usable ? { current, previous } : { current: null, previous: null };
}

function surfaceFromPayload(payload: SentryIssuePayload | SentryEventPayload) {
  const platform = text(payload.platform);
  if (platform) return platform;
  if (payload.metadata && typeof payload.metadata === "object") {
    return text((payload.metadata as Record<string, unknown>).type);
  }
  return null;
}

async function sentryGet(path: string) {
  const token = process.env.SENTRY_SOFTWARE_INTELLIGENCE_TOKEN;
  if (!token || !SENTRY_ORGANIZATION || !SENTRY_PROJECT) {
    throw new SoftwareIntelligenceSourceError(
      "Missing SENTRY_SOFTWARE_INTELLIGENCE_TOKEN.",
    );
  }

  let response: Response;
  try {
    response = await fetch(`${SENTRY_API}${path}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(SENTRY_TIMEOUT_MS),
    });
  } catch {
    throw new SoftwareIntelligenceSourceError("Sentry Reliability read failed.");
  }

  if (!response.ok) {
    throw new SoftwareIntelligenceSourceError(
      `Sentry Reliability read failed (${response.status}).`,
    );
  }
  return response.json() as Promise<unknown>;
}

export const SENTRY_ISSUES_PATH =
  `/projects/${SENTRY_ORGANIZATION}/${SENTRY_PROJECT}/issues/` +
  `?environment=${SENTRY_ENVIRONMENT}` +
  "&query=is%3Aunresolved%20lastSeen%3A-14d" +
  "&statsPeriod=14d&groupStatsPeriod=14d" +
  `&limit=${SENTRY_ISSUE_LIMIT}`;

function relevantIssueRows(payload: unknown, now: Date) {
  if (!Array.isArray(payload)) {
    throw new SoftwareIntelligenceSourceError(
      "Sentry returned an unsupported issue result shape.",
    );
  }

  const windowStart = now.getTime() - 14 * 86_400_000;
  return payload
    .filter((raw): raw is SentryIssuePayload => {
      if (!raw || typeof raw !== "object") return false;
      const lastSeen = text((raw as SentryIssuePayload).lastSeen);
      if (!lastSeen) return false;
      const lastSeenAt = Date.parse(lastSeen);
      return Number.isFinite(lastSeenAt) && lastSeenAt >= windowStart;
    })
    .slice(0, SENTRY_ISSUE_LIMIT);
}

function normalizeIssues(
  payload: unknown,
  eventPayload: SentryEventPayload | null,
  now: Date,
): SuccessfulSourceRead<SoftwareIntelligenceReliability> {
  const issues: ReliabilityIssue[] = [];
  let asOf: string | null = null;
  let missingOccurrenceStats = false;
  for (const issue of relevantIssueRows(payload, now)) {
    const id = text(issue.shortId) ?? text(issue.id);
    const firstSeen = text(issue.firstSeen);
    const lastSeen = text(issue.lastSeen);
    if (!id || !firstSeen || !lastSeen) continue;
    const occurrences = occurrenceCounts(issue.stats, now);
    missingOccurrenceStats ||= occurrences.current === null;
    if (!asOf || lastSeen > asOf) asOf = lastSeen;

    issues.push({
      id,
      title: safeIssueTitle(issue.title),
      state: issueState(issue, now),
      status: text(issue.status) ?? "unresolved",
      substatus: text(issue.substatus),
      firstSeen,
      lastSeen,
      currentOccurrences: occurrences.current,
      previousOccurrences: occurrences.previous,
      affectedUsers: count(issue.userCount),
      affectedUsersAreLowerBound: true,
      surface:
        issues.length === 0 && eventPayload
          ? surfaceFromPayload(eventPayload) ?? surfaceFromPayload(issue)
          : surfaceFromPayload(issue),
      providerUrl: safeProviderUrl(issue.permalink),
    });
  }

  return {
    data: {
      source: "sentry",
      environment: SENTRY_ENVIRONMENT,
      window: "14d_split_7d",
      issueLimit: SENTRY_ISSUE_LIMIT,
      issues,
    },
    availability: missingOccurrenceStats ? "partial" : "complete",
    outcome: issues.length > 0 ? "data" : "zero",
    asOf,
    limitations: [
      "Affected-user counts are lower bounds based on Sentry attribution.",
      ...(missingOccurrenceStats
        ? ["Current/prior occurrence series was unavailable for one or more issues."]
        : []),
      "Issue absence is not evidence of application health.",
    ],
  };
}

const reliabilityCache = createCachedSourceReader<SoftwareIntelligenceReliability>({
  source: "reliability",
  ttlMs: 10 * 60_000,
  maxStaleMs: 60 * 60_000,
  defaultFailureLimitation: "Sentry Reliability refresh failed.",
});

export async function readSentryReliability({
  get = sentryGet,
  now = new Date(),
  uncached = false,
}: {
  get?: SentryGet;
  now?: Date;
  uncached?: boolean;
} = {}): Promise<SoftwareIntelligenceSourceResult<SoftwareIntelligenceReliability>> {
  return (uncached ? readUncachedSource : reliabilityCache.read)(async () => {
    const issuePayload = await get(SENTRY_ISSUES_PATH);
    const firstIssue = relevantIssueRows(issuePayload, now)[0];
    const issueId = firstIssue ? text(firstIssue.id) : null;
    let eventPayload: SentryEventPayload | null = null;
    const limitations: string[] = [];
    if (issueId) {
      try {
        const eventResult = await get(
          `/issues/${encodeURIComponent(issueId)}/events/?environment=${SENTRY_ENVIRONMENT}&full=false&limit=1`,
        );
        eventPayload = Array.isArray(eventResult)
          ? ((eventResult[0] as SentryEventPayload | undefined) ?? null)
          : null;
      } catch {
        limitations.push("Latest issue-event detail was unavailable.");
      }
    }

    const normalized = normalizeIssues(issuePayload, eventPayload, now);
    if (limitations.length > 0) {
      normalized.availability = "partial";
      normalized.limitations = [...(normalized.limitations ?? []), ...limitations];
    }
    return normalized;
  }, now);
}

export const sentryAdapterTestSupport = {
  normalizeIssues,
  safeIssueTitle,
  clearCache: () => reliabilityCache.clear(),
};
