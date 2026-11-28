"use client";

import { formatCalendarDate, formatOperationalTimestamp, operationalDayKey } from "@/lib/datetime";
import Link from "next/link";
import {
  useId,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ArrowUpRight, ChevronDown, ChevronRight } from "lucide-react";

import { interactiveInkProps } from "@/components/software-intelligence/interactive-ink";
import { SI as lightSI, mono } from "@/components/software-intelligence/primitives";
import {
  buildCapabilityUsageGroups,
  buildExperienceFamilies,
  buildRouteUsageGroups,
  CORE_WEB_VITALS,
  EXPERIENCE_METRICS,
  usageGroupsReconcile,
  type ExperienceFamily,
  type UsageGroup,
} from "@/components/software-intelligence/view-model";
import type {
  ExperienceMetricName,
  ExperienceRouteMetric,
  JourneyEvidence,
  RecordedJourneyFamily,
  ReliabilityIssue,
  SoftwareIntelligenceReadModel,
  SoftwareIntelligenceSourceResult,
} from "@/modules/software-intelligence/contracts";

const SI = {
  ...lightSI,
  ink: "#F2F8F7",
  inkBody: "#DCEAE7",
  inkSoft: "rgba(224,240,237,0.74)",
  inkMeta: "rgba(224,240,237,0.56)",
  inkFaint: "rgba(224,240,237,0.36)",
  hair: "rgba(180,224,212,0.13)",
  hairStrong: "rgba(180,224,212,0.24)",
  teal: "#43D6C4",
  tealSoft: "rgba(67,214,196,0.14)",
  tealDeep: "#8DF0E2",
} as const;

const GROUND =
  "linear-gradient(197deg, #071F35 0%, #0A3350 52%, #0C4F4A 100%)";
const USAGE_PREVIOUS = "#4B6C82";
const POSTHOG_SOURCE_URL = process.env.NEXT_PUBLIC_SOFTWARE_INTELLIGENCE_POSTHOG_URL || "https://us.posthog.com";
const SENTRY_SOURCE_URL = process.env.NEXT_PUBLIC_SOFTWARE_INTELLIGENCE_SENTRY_URL || "https://sentry.io";
const JOURNEY_GROUP_INITIAL = 3;

type BenchmarkBand = "good" | "needs" | "poor";

const BENCHMARK = {
  good: { foreground: "#5FD07F", soft: "rgba(95,208,127,0.16)", label: "Good" },
  needs: {
    foreground: "#E7B45B",
    soft: "rgba(231,180,91,0.16)",
    label: "Needs improvement",
  },
  poor: { foreground: "#F0776A", soft: "rgba(240,119,106,0.18)", label: "Poor" },
} as const;

const EXPECTED_JOURNEY_FAMILIES = [
  { key: "applications", label: "Internally initiated Applications" },
  { key: "online_forms", label: "Online Forms" },
  { key: "document_requests", label: "Document Requests" },
  { key: "signing", label: "Signing" },
] as const;

function formatNumber(value: number | null) {
  return value === null ? "—" : value.toLocaleString("en-US");
}

function formatMetric(value: number | null, metric: ExperienceMetricName) {
  if (value === null) return "—";
  if (metric === "CLS") return value.toFixed(3);
  return value >= 1000 ? (value / 1000).toFixed(2) + "s" : Math.round(value) + "ms";
}

function formatDateTime(value: string | null) {
  if (!value) return "Unknown";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  // Keep the server report and hydrated browser display identical.
  return formatOperationalTimestamp(date, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatShortDate(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return formatOperationalTimestamp(date, {
    month: "short",
    day: "numeric",
  });
}

function formatShortTime(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return formatOperationalTimestamp(date, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDuration(seconds: number | null) {
  if (seconds === null) return "Unknown";
  if (seconds < 60) return seconds + "s";
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder === 0 ? minutes + "m" : minutes + "m " + remainder + "s";
}

function benchmarkBand(metric: ExperienceMetricName, value: number | null) {
  if (value === null) return null;
  if (metric === "LCP") return value <= 2500 ? "good" : value <= 4000 ? "needs" : "poor";
  if (metric === "INP") return value <= 200 ? "good" : value <= 500 ? "needs" : "poor";
  if (metric === "CLS") return value <= 0.1 ? "good" : value <= 0.25 ? "needs" : "poor";
  return value <= 1800 ? "good" : value <= 3000 ? "needs" : "poor";
}

function ChapterLabel({
  index,
  children,
  cue,
}: {
  index: number;
  children: ReactNode;
  cue?: string;
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-3">
      <span
        className="text-[12px] tabular-nums"
        style={{
          color: SI.tealDeep,
          fontFamily: mono,
          textShadow: "0 0 12px rgba(141,240,226,0.65)",
        }}
      >
        {"0" + index}
      </span>
      <span
        className="text-[12px] font-medium uppercase"
        style={{ color: SI.inkMeta, letterSpacing: "0.08em" }}
      >
        {children}
      </span>
      {cue ? (
        <span className="text-[11px] tabular-nums" style={{ color: SI.inkFaint, fontFamily: mono }}>
          {cue}
        </span>
      ) : null}
    </div>
  );
}

function StatusChip({ children }: { children: ReactNode }) {
  return (
    <span
      className="inline-flex items-center rounded px-1.5 py-0.5 text-[10.5px] font-medium"
      style={{ background: "rgba(255,255,255,0.06)", color: SI.inkSoft, fontFamily: mono }}
    >
      {children}
    </span>
  );
}

function SourceFooter({
  result,
  source,
  href,
  quietPartial = false,
}: {
  result: SoftwareIntelligenceSourceResult<unknown>;
  source: string;
  href?: string | null;
  quietPartial?: boolean;
}) {
  const status =
    result.availability === "unavailable"
      ? "Unavailable"
      : result.freshness === "stale"
        ? "Stale"
        : result.availability === "partial" && !quietPartial
          ? "Partial"
          : null;
  const showAsOf = (status !== null || !!result.calculation || result.refreshFailed) && result.availability !== "unavailable";
  const limitation = status === null ? null : result.limitations[0] ?? null;

  return (
    <div className="mt-5">
      {status || showAsOf || result.refreshFailed ? (
        <div className="mb-2 flex flex-col items-end gap-1 text-right">
          <div className="flex flex-wrap items-center justify-end gap-2">
            {status ? <StatusChip>{status}</StatusChip> : null}
            {result.refreshFailed ? <StatusChip>Refresh failed</StatusChip> : null}
            {showAsOf ? (
              <span
                className="text-[10.5px] tabular-nums"
                style={{ color: SI.inkFaint, fontFamily: mono }}
              >
                {(result.calculation ? "calculated " : "as of ") + formatDateTime(result.calculation?.calculatedAt ?? result.asOf ?? result.fetchedAt)}
              </span>
            ) : null}
          </div>
          {limitation ? (
            <p className="max-w-xl text-[10.5px] leading-relaxed" style={{ color: SI.inkFaint }}>
              {limitation}
            </p>
          ) : null}
          {result.refreshFailed && result.data !== null ? (
            <p className="max-w-xl text-[10.5px] leading-relaxed" style={{ color: SI.inkFaint }}>
              Latest hourly source refresh failed; showing last-known-good evidence.
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="flex items-center justify-end text-[11.5px]" style={{ color: SI.inkFaint }}>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 rounded outline-none transition-colors focus-visible:ring-2"
            style={{ color: SI.inkFaint, ["--tw-ring-color" as string]: SI.teal }}
            {...interactiveInkProps(SI.inkFaint, SI.teal)}
          >
            {source} <ArrowUpRight className="h-3 w-3" />
          </a>
        ) : (
          <span>{source}</span>
        )}
      </div>
    </div>
  );
}

function LocalState({
  title,
  detail,
}: {
  title: string;
  detail: string;
}) {
  return (
    <div
      className="mt-8 rounded-lg border border-dashed px-5 py-5"
      style={{ borderColor: SI.hairStrong, background: "rgba(255,255,255,0.03)" }}
    >
      <div className="text-[14px] font-semibold" style={{ color: SI.ink }}>
        {title}
      </div>
      <p className="mt-1 text-[12.5px] leading-relaxed" style={{ color: SI.inkMeta }}>
        {detail}
      </p>
    </div>
  );
}

function SectionUnavailable() {
  return (
    <LocalState
      title="This source is unavailable"
      detail="No value is being substituted. Other Software Intelligence sources remain independent."
    />
  );
}

function BandMark({ band }: { band: BenchmarkBand }) {
  const color = BENCHMARK[band].foreground;
  if (band === "needs") {
    return (
      <span
        aria-hidden
        className="inline-block h-0 w-0"
        style={{
          borderLeft: "5px solid transparent",
          borderRight: "5px solid transparent",
          borderBottom: "9px solid " + color,
        }}
      />
    );
  }
  if (band === "poor") {
    return <span aria-hidden className="inline-block h-[9px] w-[9px] rounded-[2px]" style={{ background: color }} />;
  }
  return <span aria-hidden className="inline-block h-[9px] w-[9px] rounded-full" style={{ background: color }} />;
}

function MetricMovement({
  metric,
  active,
}: {
  metric: ExperienceRouteMetric;
  active: boolean;
}) {
  const difference =
    metric.previousP75 === null || metric.currentP75 === null
      ? null
      : metric.currentP75 - metric.previousP75;
  const sign = difference === null ? "" : difference > 0 ? "+" : difference < 0 ? "−" : "±";
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute left-0 top-full z-20 mt-1 w-max max-w-[min(320px,80vw)] rounded-md px-2.5 py-2 text-left"
      style={{
        background: "rgba(4,24,38,0.97)",
        border: "1px solid " + SI.hairStrong,
        boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
        opacity: active ? 1 : 0,
        visibility: active ? "visible" : "hidden",
      }}
    >
      <div className="text-[11px] tabular-nums" style={{ color: SI.inkBody, fontFamily: mono }}>
        {"prev " + formatMetric(metric.previousP75, metric.metric)}
        {difference === null ? "" : " · " + sign + formatMetric(Math.abs(difference), metric.metric)}
      </div>
      <div className="mt-1 text-[10.5px] tabular-nums" style={{ color: SI.inkFaint, fontFamily: mono }}>
        {"n " + metric.currentSamples + " · prev n " + metric.previousSamples}
      </div>
    </div>
  );
}

function ExperienceEvidence({ family }: { family: ExperienceFamily }) {
  const routes = Array.from(new Set(family.routeMetrics.map((metric) => metric.route))).sort();
  return (
    <div
      id={"experience-" + family.name.replaceAll(" ", "-").toLowerCase()}
      className="animate-in fade-in border-l-2 pl-4 duration-300"
      style={{ borderColor: SI.hairStrong, marginLeft: 14 }}
    >
      <div
        className="mb-3 mt-1 text-[11px] uppercase"
        style={{ color: SI.inkMeta, letterSpacing: "0.06em" }}
      >
        Route evidence · current vs previous 7d · p90 slow-tail diagnostic
      </div>
      <div className="space-y-3 pb-3">
        {routes.length === 0 ? (
          <p className="text-[12px]" style={{ color: SI.inkFaint }}>
            No route-level observations were returned for this family.
          </p>
        ) : null}
        {routes.map((route) => {
          const rows = family.routeMetrics.filter((metric) => metric.route === route);
          return (
            <div key={route} className="rounded-lg p-3" style={{ background: "rgba(255,255,255,0.04)" }}>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-[12.5px] font-medium" style={{ color: SI.inkBody, fontFamily: mono }}>
                  {route}
                </span>
                {family.supplyingRoutes.has(route) ? (
                  <span
                    className="rounded px-1.5 py-0.5 text-[9.5px] font-medium uppercase"
                    style={{ background: SI.tealSoft, color: SI.tealDeep, letterSpacing: "0.04em" }}
                  >
                    supplies displayed value
                  </span>
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                {EXPERIENCE_METRICS.map((metricName) => {
                  const metric = rows.find((row) => row.metric === metricName);
                  const band =
                    metric && metric.quality !== "insufficient"
                      ? benchmarkBand(metricName, metric.currentP75)
                      : null;
                  return (
                    <div key={metricName}>
                      <div
                        className="text-[10px] font-semibold uppercase"
                        style={{ color: SI.inkFaint, letterSpacing: "0.05em" }}
                      >
                        {metricName + (metricName === "FCP" ? " · diag" : "")}
                      </div>
                      {metric && metric.currentP75 !== null ? (
                        <>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            {band ? <BandMark band={band} /> : null}
                            <span
                              className="text-[13px] font-semibold tabular-nums"
                              style={{ color: SI.ink, fontFamily: mono }}
                            >
                              {formatMetric(metric.currentP75, metricName)}
                            </span>
                          </div>
                          <div
                            className="mt-0.5 text-[10.5px] tabular-nums"
                            style={{ color: SI.inkFaint, fontFamily: mono }}
                          >
                            {"prev " + formatMetric(metric.previousP75, metricName) +
                              " · p90 " + formatMetric(metric.currentP90, metricName) +
                              " · n=" + metric.currentSamples}
                          </div>
                        </>
                      ) : (
                        <div className="mt-0.5 text-[11px]" style={{ color: SI.inkFaint }}>
                          {metric
                            ? metric.currentSamples > 0
                              ? "n=" + metric.currentSamples + " · below threshold"
                              : metric.context30dSamples > 0
                                ? "30d context only"
                                : "No current observation"
                            : "—"}
                        </div>
                      )}
                      {metric?.limitation ? (
                        <div className="mt-1 text-[10px] leading-snug" style={{ color: SI.inkFaint }}>
                          {metric.limitation}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ChapterExperience({
  result,
}: {
  result: SoftwareIntelligenceReadModel["experience"];
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [metricFocus, setMetricFocus] = useState<string | null>(null);
  const families = useMemo(
    () => buildExperienceFamilies(result.data?.metrics ?? []),
    [result.data?.metrics],
  );

  return (
    <>
      {!result.data ? (
        <SectionUnavailable />
      ) : result.outcome === "zero" ? (
        <LocalState
          title="No Web Vital observations in the bounded window"
          detail="This is a real observed zero, not a provider failure and not an application-health conclusion."
        />
      ) : null}
      <div className="mt-8" role="table" aria-label="Worst eligible route p75 by product family and Core Web Vital">
            <div
              className="hidden md:grid"
              style={{ gridTemplateColumns: "220px repeat(3, minmax(0,1fr))", columnGap: 24 }}
              role="row"
            >
              <div />
              {CORE_WEB_VITALS.map((metric) => (
                <div
                  key={metric}
                  className="pb-2 text-[11px] font-semibold uppercase"
                  style={{ color: SI.inkSoft, letterSpacing: "0.06em" }}
                  role="columnheader"
                >
                  {metric}
                </div>
              ))}
            </div>
            {families.map((family) => {
              const isOpen = open === family.name;
              const active = hovered === family.name || isOpen;
              const dimmed = hovered !== null && hovered !== family.name && !isOpen;
              const inspectionId = "experience-" + family.name.replaceAll(" ", "-").toLowerCase();
              return (
                <div key={family.name}>
                  <div
                    role="row"
                    onClick={() => setOpen(isOpen ? null : family.name)}
                    onMouseEnter={() => setHovered(family.name)}
                    onMouseLeave={() => setHovered(null)}
                    className="grid w-full cursor-pointer grid-cols-1 items-center border-t py-5 text-left transition-all duration-300 md:grid-cols-[220px_repeat(3,minmax(0,1fr))]"
                    style={{
                      borderColor: SI.hair,
                      columnGap: 24,
                      opacity: dimmed ? 0.4 : 1,
                      boxShadow: active ? "inset 3px 0 0 " + SI.teal : "inset 3px 0 0 transparent",
                      paddingLeft: 14,
                      background: active ? SI.tealSoft : "transparent",
                    }}
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={inspectionId}
                      onClick={(event) => {
                        event.stopPropagation();
                        setOpen(isOpen ? null : family.name);
                      }}
                      onFocus={() => setHovered(family.name)}
                      onBlur={() => setHovered(null)}
                      className="mb-3 flex items-center gap-2 rounded text-left outline-none focus-visible:ring-2 md:mb-0"
                      style={{ ["--tw-ring-color" as string]: SI.teal }}
                    >
                      <span className="text-[14.5px] font-semibold" style={{ color: SI.ink }}>
                        {family.name}
                      </span>
                      <ChevronRight
                        className="h-3.5 w-3.5 transition-transform"
                        style={{ color: SI.inkFaint, transform: isOpen ? "rotate(90deg)" : "none" }}
                        aria-hidden
                      />
                    </button>
                    {CORE_WEB_VITALS.map((metricName) => {
                      const cell = family.cells[metricName];
                      const key = family.name + "|" + metricName;
                      const hasMovement =
                        cell.kind === "value" && cell.metric.previousP75 !== null;
                      const band =
                        cell.kind === "value"
                          ? benchmarkBand(metricName, cell.metric.currentP75)
                          : null;
                      return (
                        <div
                          key={metricName}
                          role="cell"
                          tabIndex={hasMovement ? 0 : -1}
                          onMouseEnter={() => hasMovement && setMetricFocus(key)}
                          onMouseLeave={() => setMetricFocus(null)}
                          onFocus={() => {
                            if (hasMovement) {
                              setMetricFocus(key);
                              setHovered(family.name);
                            }
                          }}
                          onBlur={() => {
                            setMetricFocus(null);
                            setHovered(null);
                          }}
                          onClick={(event) => event.stopPropagation()}
                          className="relative min-w-0 rounded py-2 outline-none focus-visible:ring-2 md:py-0"
                          style={{ ["--tw-ring-color" as string]: SI.teal }}
                        >
                          <div
                            className="mb-1 text-[10px] font-semibold uppercase md:hidden"
                            style={{ color: SI.inkFaint, letterSpacing: "0.06em" }}
                          >
                            {metricName}
                          </div>
                          {cell.kind === "value" ? (
                            <>
                              <div
                                className="text-[21px] font-semibold leading-none tabular-nums"
                                style={{ color: SI.ink, fontFamily: mono }}
                              >
                                {formatMetric(cell.metric.currentP75, metricName)}
                              </div>
                              {band ? (
                                <div className="mt-1.5 flex items-center gap-1.5">
                                  <BandMark band={band} />
                                  <span
                                    className="text-[11px] font-medium"
                                    style={{ color: BENCHMARK[band].foreground }}
                                  >
                                    {BENCHMARK[band].label}
                                  </span>
                                </div>
                              ) : null}
                              {hasMovement ? (
                                <MetricMovement metric={cell.metric} active={metricFocus === key} />
                              ) : null}
                            </>
                          ) : (
                            <>
                              <div className="text-[19px] leading-none" style={{ color: SI.inkFaint, fontFamily: mono }}>—</div>
                              <div className="mt-1.5 text-[11px]" style={{ color: SI.inkFaint }}>
                                {!result.data
                                  ? "Source unavailable"
                                  : cell.kind === "insufficient"
                                  ? "Insufficient evidence"
                                  : "No current observation"}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {isOpen ? <ExperienceEvidence family={family} /> : null}
                </div>
              );
            })}
            <div className="border-t" style={{ borderColor: SI.hair }} />
      </div>
      <SourceFooter result={result} source="PostHog" href={POSTHOG_SOURCE_URL} />
    </>
  );
}

function signedCount(current: number | null, previous: number | null) {
  if (current === null || previous === null) {
    return { text: "—", direction: 0 };
  }
  const difference = current - previous;
  const direction = difference === 0 ? 0 : difference > 0 ? 1 : -1;
  const sign = difference > 0 ? "+" : difference < 0 ? "−" : "±";
  return { text: sign + formatNumber(Math.abs(difference)), direction };
}

function PairedBars({
  current,
  previous,
  scale,
  shown,
}: {
  current: number | null;
  previous: number | null;
  scale: number;
  shown: boolean;
}) {
  const line = (value: number | null, isCurrent: boolean) => (
    <div
      className="flex items-center gap-2"
      aria-label={(isCurrent ? "Current " : "Previous ") + formatNumber(value)}
    >
      <span
        className="w-[68px] shrink-0 text-[10px] uppercase"
        style={{ color: SI.inkFaint, letterSpacing: "0.04em" }}
      >
        {isCurrent ? "current" : "previous"}
      </span>
      <div className="relative h-3.5 flex-1 overflow-hidden rounded" style={{ background: "rgba(255,255,255,0.05)" }}>
        <div
          className="h-full rounded transition-all duration-700 ease-out"
          style={{
            width:
              shown && value !== null
                ? Math.max(0, (value / Math.max(1, scale)) * 100) + "%"
                : "0%",
            background: isCurrent ? SI.teal : USAGE_PREVIOUS,
            boxShadow: isCurrent ? "0 0 18px rgba(67,214,196,0.45)" : "none",
          }}
        />
      </div>
      <span
        className="w-14 shrink-0 text-right text-[13px] font-semibold tabular-nums"
        style={{ color: isCurrent ? SI.ink : SI.inkMeta, fontFamily: mono }}
      >
        {formatNumber(value)}
      </span>
    </div>
  );
  return <div className="flex flex-col gap-1.5">{line(current, true)}{line(previous, false)}</div>;
}

function PairedUsageChapter({
  index,
  title,
  headlineLabel,
  result,
  total,
  groups,
  identifiedStaff,
  childMono,
}: {
  index: number;
  title: string;
  headlineLabel: string;
  result: SoftwareIntelligenceReadModel["usageWhere"] | SoftwareIntelligenceReadModel["usageCapabilities"];
  total: { current: number | null; previous: number | null };
  groups: UsageGroup[];
  identifiedStaff: number | null;
  childMono: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const hasAuthoritativeData = result.data !== null;
  const reconciles =
    hasAuthoritativeData &&
    total.current !== null &&
    total.previous !== null &&
    usageGroupsReconcile(groups, { current: total.current, previous: total.previous });
  const visibleGroups =
    hasAuthoritativeData && !reconciles
      ? groups.map((group): UsageGroup => ({ ...group, coverage: "unavailable", limitation: undefined, current: null, previous: null, children: [] }))
      : groups;
  const scale = Math.max(
    1,
    ...visibleGroups.flatMap((group) =>
      [group.current, group.previous].filter((value): value is number => value !== null),
    ),
  );

  return (
    <section aria-label={title}>
      <ChapterLabel index={index}>{title}</ChapterLabel>
      {!hasAuthoritativeData ? (
        <SectionUnavailable />
      ) : !reconciles ? (
        <LocalState
          title="Usage rows do not reconcile"
          detail="The live headline and constituent observations disagree, so magnitudes are withheld rather than drawn misleadingly."
        />
      ) : (
        <>
          <div className="mt-7 flex flex-wrap items-baseline gap-4">
            <span
              className="text-[64px] font-semibold leading-none tracking-tight tabular-nums md:text-[92px]"
              style={{
                color: SI.ink,
                fontFamily: mono,
                textShadow: "0 0 44px rgba(67,214,196,0.30)",
              }}
            >
              {formatNumber(total.current)}
            </span>
            <div className="flex flex-col gap-1">
              <span className="text-[14px]" style={{ color: SI.inkSoft }}>{headlineLabel}</span>
              <span className="text-[12px] tabular-nums" style={{ color: SI.inkFaint, fontFamily: mono }}>
                {formatNumber(total.previous) + " previous 30d"}
              </span>
              <span className="text-[11px]" style={{ color: SI.inkMeta }}>
                {identifiedStaff === null ? "Identified users unavailable" : "≥" + formatNumber(identifiedStaff) + " identified users observed · current 30d"}
              </span>
            </div>
          </div>
          {result.outcome === "zero" ? (
            <LocalState
              title="No observations in this bounded Usage register"
              detail="The zero is retained as an observation. It is not a provider outage or a product-health conclusion."
            />
          ) : null}
        </>
      )}
      <div className="mt-9 space-y-1">
            {visibleGroups.map((group) => {
              const isOpen = open === group.name;
              const active = hovered === group.name || isOpen;
              const dimmed = hovered !== null && hovered !== group.name && !isOpen;
              const delta = group.coverage === "incomplete"
                ? { text: "—", direction: 0 }
                : signedCount(group.current, group.previous);
              const inspectionId =
                "usage-" + index + "-" + group.name.replaceAll(" ", "-").toLowerCase();
              return (
                <div key={group.name}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={inspectionId}
                    onClick={() => setOpen(isOpen ? null : group.name)}
                    onMouseEnter={() => setHovered(group.name)}
                    onMouseLeave={() => setHovered(null)}
                    onFocus={() => setHovered(group.name)}
                    onBlur={() => setHovered(null)}
                    className="grid w-full grid-cols-1 items-center border-t py-4 text-left outline-none transition-all duration-300 focus-visible:ring-2 md:grid-cols-[210px_1fr]"
                    style={{
                      borderColor: SI.hair,
                      columnGap: 20,
                      opacity: dimmed ? 0.45 : 1,
                      boxShadow: active ? "inset 3px 0 0 " + SI.teal : "inset 3px 0 0 transparent",
                      paddingLeft: 14,
                      background: active ? SI.tealSoft : "transparent",
                      ["--tw-ring-color" as string]: SI.teal,
                    }}
                  >
                    <div className="mb-3 flex items-center gap-2 md:mb-0 md:pr-3">
                      <ChevronRight
                        className="h-3.5 w-3.5 shrink-0 transition-transform"
                        style={{ color: SI.inkFaint, transform: isOpen ? "rotate(90deg)" : "none" }}
                        aria-hidden
                      />
                      <span className="text-[14px] font-medium" style={{ color: SI.ink }}>{group.name}</span>
                      <span
                        className="ml-auto flex shrink-0 items-center gap-0.5 text-[11px] tabular-nums transition-opacity duration-150"
                        style={{ color: SI.inkMeta, fontFamily: mono, opacity: active ? 1 : 0 }}
                        aria-hidden={!active}
                      >
                        <span>{delta.direction > 0 ? "▲" : delta.direction < 0 ? "▼" : "—"}</span>
                        <span>{delta.text}</span>
                      </span>
                    </div>
                    <div>
                      {group.coverage === "unmeasured" ? (
                        <span className="text-[13px]" style={{ color: SI.inkMeta }}>Unmeasured</span>
                      ) : (
                        <PairedBars current={group.current} previous={group.previous} scale={scale} shown={true} />
                      )}
                    </div>
                  </button>
                  {isOpen ? (
                    <div
                      id={inspectionId}
                      className="mb-2 ml-3 border-l-2 pl-4 sm:ml-6"
                      style={{ borderColor: SI.hairStrong }}
                    >
                      <div className="space-y-2 py-2">
                        {group.limitation ? (
                          <p className="text-[12px]" style={{ color: SI.inkMeta }}>{group.limitation}</p>
                        ) : null}
                        {group.children.length === 0 ? (
                          <p className="text-[12px]" style={{ color: SI.inkFaint }}>
                            {group.coverage === "unmeasured"
                              ? "Activity is not measured for this family."
                              : group.current === null
                              ? "No authoritative family detail is available."
                              : "No observations were returned for this family in either bounded window."}
                          </p>
                        ) : null}
                        {group.children.map((child) => (
                          <div
                            key={child.key}
                            className="grid grid-cols-[minmax(0,1fr)_56px_56px] items-center gap-3 sm:grid-cols-[minmax(0,1fr)_74px_74px_118px]"
                          >
                            <span
                              className="min-w-0 truncate text-[12.5px]"
                              style={{ color: SI.inkSoft, fontFamily: childMono ? mono : undefined }}
                            >
                              {child.label}
                            </span>
                            <span className="text-right text-[12.5px] font-semibold tabular-nums" style={{ color: SI.inkBody, fontFamily: mono }}>
                              {formatNumber(child.current)}
                            </span>
                            <span className="text-right text-[12px] tabular-nums" style={{ color: SI.inkFaint, fontFamily: mono }}>
                              {formatNumber(child.previous)}
                            </span>
                            <span className="hidden text-right text-[11px] sm:block" style={{ color: SI.inkMeta }}>
                              {child.identifiedStaff === null ? "users unavailable" : "≥" + formatNumber(child.identifiedStaff) + " users"}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
            <div className="border-t" style={{ borderColor: SI.hair }} />
      </div>
      <SourceFooter
        result={result}
        source="PostHog"
        href={POSTHOG_SOURCE_URL}
        quietPartial
      />
    </section>
  );
}

function ChapterUsage(props: {
  mode: "where";
  result: SoftwareIntelligenceReadModel["usageWhere"];
} | {
  mode: "capabilities";
  result: SoftwareIntelligenceReadModel["usageCapabilities"];
}) {
  const { result, mode } = props;
  const groups = useMemo(
    () => props.mode === "where"
      ? buildRouteUsageGroups(props.result.data?.routes ?? [], props.result.data !== null)
      : buildCapabilityUsageGroups(props.result.data?.capabilities ?? [], props.result.data !== null),
    [props.mode, props.result.data],
  );
  const total = props.mode === "where"
    ? props.result.data?.authenticatedRoutePageviews ?? { current: null, previous: null }
    : props.result.data?.approvedCapabilityEvents ?? { current: null, previous: null };
  const identifiedStaff = props.mode === "where"
    ? props.result.data?.identifiedRouteStaff ?? null : props.result.data?.identifiedCapabilityStaff ?? null;

  return (
    <PairedUsageChapter
      index={mode === "where" ? 2 : 3}
      title={mode === "where" ? "Internal Usage — Where" : "Internal Usage — Capabilities"}
      headlineLabel={mode === "where" ? "Pageviews on included internal routes" : "Capability event occurrences"}
      result={result}
      total={total}
      groups={groups}
      identifiedStaff={identifiedStaff}
      childMono={mode === "where"}
    />
  );
}

type RibbonGeometry = {
  width: number;
  height: number;
  center: number;
  maximumThickness: number;
  last: number;
  neckWidth: number;
  left: number[];
  right: number[];
  middle: (index: number) => number;
  neck: (index: number) => number;
  top: (count: number) => number;
  bottom: (count: number) => number;
  thickness: (count: number) => number;
  path: string;
  deepest: number;
};

function ribbonGeometry(counts: number[]): RibbonGeometry {
  const width = 1000;
  const height = 300;
  const center = 150;
  const maximumThickness = 150;
  const paddingLeft = 72;
  const paddingRight = 72;
  const denominator = Math.max(1, counts[0] ?? 0);
  const safeCounts = counts.length > 0 ? counts : [0];
  const last = safeCounts.length - 1;
  const thickness = (count: number) => (Math.max(0, count) / denominator) * maximumThickness;
  const top = (count: number) => center - thickness(count) / 2;
  const bottom = (count: number) => center + thickness(count) / 2;
  const span = width - paddingLeft - paddingRight;
  const neckRatio = 0.62;
  const plateauWidth =
    span / (safeCounts.length + Math.max(0, safeCounts.length - 1) * neckRatio);
  const neckWidth = plateauWidth * neckRatio;
  const left: number[] = [];
  const right: number[] = [];
  let cursor = paddingLeft;
  for (let index = 0; index < safeCounts.length; index += 1) {
    left.push(cursor);
    right.push(cursor + plateauWidth);
    cursor += plateauWidth + neckWidth;
  }
  const middle = (index: number) => (left[index] + right[index]) / 2;
  const neck = (index: number) => (right[index] + left[index + 1]) / 2;

  let path = "M " + left[0].toFixed(1) + " " + top(safeCounts[0]).toFixed(1);
  for (let index = 0; index < safeCounts.length; index += 1) {
    path += " L " + right[index].toFixed(1) + " " + top(safeCounts[index]).toFixed(1);
    if (index < last) {
      const control = (right[index] + left[index + 1]) / 2;
      path +=
        " C " +
        control.toFixed(1) +
        " " +
        top(safeCounts[index]).toFixed(1) +
        " " +
        control.toFixed(1) +
        " " +
        top(safeCounts[index + 1]).toFixed(1) +
        " " +
        left[index + 1].toFixed(1) +
        " " +
        top(safeCounts[index + 1]).toFixed(1);
    }
  }
  path += " L " + right[last].toFixed(1) + " " + bottom(safeCounts[last]).toFixed(1);
  for (let index = last; index >= 0; index -= 1) {
    path += " L " + left[index].toFixed(1) + " " + bottom(safeCounts[index]).toFixed(1);
    if (index > 0) {
      const control = (left[index] + right[index - 1]) / 2;
      path +=
        " C " +
        control.toFixed(1) +
        " " +
        bottom(safeCounts[index]).toFixed(1) +
        " " +
        control.toFixed(1) +
        " " +
        bottom(safeCounts[index - 1]).toFixed(1) +
        " " +
        right[index - 1].toFixed(1) +
        " " +
        bottom(safeCounts[index - 1]).toFixed(1);
    }
  }
  path += " Z";

  return {
    width,
    height,
    center,
    maximumThickness,
    last,
    neckWidth,
    left,
    right,
    middle,
    neck,
    top,
    bottom,
    thickness,
    path,
    deepest: center + maximumThickness / 2,
  };
}

function ribbonTone(position: number) {
  const deep = [0x11, 0x8b, 0x88];
  const mint = [0x9c, 0xf6, 0xe7];
  const bounded = Math.min(1, Math.max(0, position));
  return (
    "#" +
    deep
      .map((channel, index) =>
        Math.round(channel + (mint[index] - channel) * bounded)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

function ribbonStops(geometry: RibbonGeometry) {
  const count = geometry.left.length;
  const first = geometry.left[0];
  const total = geometry.right[geometry.last] - first || 1;
  const offset = (value: number) => (value - first) / total;
  const spacing = count > 1 ? 1 / (count - 1) : 1;
  const spread = 0.7 * spacing;
  const seam = 0.006;
  const stops: Array<{ offset: number; color: string }> = [];
  for (let index = 0; index < count; index += 1) {
    const center = count > 1 ? index / (count - 1) : 0.5;
    const leftOffset =
      index === 0
        ? 0
        : offset((geometry.right[index - 1] + geometry.left[index]) / 2) + seam;
    const rightOffset =
      index === geometry.last
        ? 1
        : offset((geometry.right[index] + geometry.left[index + 1]) / 2) - seam;
    stops.push({ offset: leftOffset, color: ribbonTone(center - spread) });
    stops.push({ offset: rightOffset, color: ribbonTone(center + spread) });
  }
  return stops;
}

function evidenceGroups(evidence: JourneyEvidence[]) {
  const grouped = new Map<string, JourneyEvidence[]>();
  for (const item of evidence) {
    const label = item.initiatedBy?.trim() || "Recorded evidence";
    grouped.set(label, [...(grouped.get(label) ?? []), item]);
  }
  return Array.from(grouped, ([label, items]) => ({
    label,
    items: [...items].sort((left, right) => right.occurredAt.localeCompare(left.occurredAt)),
  })).sort((left, right) => left.label.localeCompare(right.label));
}

function JourneyEvidenceRow({ evidence }: { evidence: JourneyEvidence }) {
  const destination =
    evidence.destination && evidence.destination.startsWith("/") ? evidence.destination : null;
  return (
    <div className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[minmax(0,1fr)_128px_120px_52px] sm:items-center sm:gap-3">
      <div className="min-w-0">
        <div className="truncate text-[13px]" style={{ color: SI.inkBody }}>{evidence.label}</div>
        {evidence.applicationId ? (
          <div className="truncate text-[10px] tabular-nums" style={{ color: SI.inkFaint, fontFamily: mono }}>
            {evidence.applicationId}
          </div>
        ) : null}
      </div>
      <span className="truncate text-[12px]" style={{ color: SI.inkSoft }}>{evidence.status}</span>
      <span className="text-[12px] tabular-nums" style={{ color: SI.inkMeta }}>
        {formatShortDate(evidence.occurredAt)}
      </span>
      {destination ? (
        <Link
          href={destination}
          aria-label={"View " + evidence.label}
          className="w-fit rounded text-[11px] outline-none transition-colors focus-visible:ring-2 sm:justify-self-end"
          style={{ color: SI.inkMeta, ["--tw-ring-color" as string]: SI.teal }}
          {...interactiveInkProps(SI.inkMeta, SI.teal)}
        >
          View →
        </Link>
      ) : (
        <span />
      )}
    </div>
  );
}

function journeyDateColumnLabel(family: RecordedJourneyFamily) {
  if (family.key === "online_forms") return "Started";
  if (family.key === "document_requests") return "Activated";
  if (family.key === "signing") return "Completed";
  return "Created";
}

export function JourneyEvidenceGroup({
  group,
  showHeading,
  initiallyExpanded = false,
}: {
  group: ReturnType<typeof evidenceGroups>[number];
  showHeading: boolean;
  initiallyExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  const visible = showHeading
    ? expanded
      ? group.items
      : group.items.slice(0, JOURNEY_GROUP_INITIAL)
    : group.items;
  const hidden = showHeading ? group.items.length - JOURNEY_GROUP_INITIAL : 0;

  return (
    <div className="py-3" style={{ borderTop: "1px solid " + SI.hair }}>
      {showHeading ? (
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[13px] font-semibold" style={{ color: SI.ink }}>{group.label}</span>
          <span className="text-[11px] tabular-nums" style={{ color: SI.inkFaint }}>
            {group.items.length + (group.items.length === 1 ? " record" : " records")}
          </span>
        </div>
      ) : null}
      <div className={showHeading ? "mt-1.5 flex flex-col" : "flex flex-col"}>
        {visible.map((item) => <JourneyEvidenceRow key={item.id} evidence={item} />)}
      </div>
      {hidden > 0 ? (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className="mt-1 rounded text-[11px] outline-none transition-colors focus-visible:ring-2"
          style={{ color: SI.inkMeta, ["--tw-ring-color" as string]: SI.teal }}
          {...interactiveInkProps(SI.inkMeta, SI.teal)}
        >
          {expanded ? "Show less" : "Show " + hidden + " more"}
        </button>
      ) : null}
    </div>
  );
}

export function JourneyInspection({
  family,
  residualKey,
  onClose,
}: {
  family: RecordedJourneyFamily;
  residualKey: string;
  onClose: () => void;
}) {
  const residual =
    family.residuals.find((item) => item.key === residualKey) ??
    family.fallout.find((item) => item.key === residualKey);
  const rows = family.evidence.filter((item) => item.residualKey === residualKey);
  const groups = evidenceGroups(rows);
  const hasNamedInitiator = rows.some((row) => Boolean(row.initiatedBy?.trim()));

  return (
    <div
      id={"journey-" + family.key + "-" + residualKey}
      className="mt-8 rounded-lg border p-4"
      style={{ borderColor: SI.hairStrong, background: "rgba(255,255,255,0.03)" }}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[15px] font-semibold text-balance" style={{ color: SI.ink }}>
            <span className="tabular-nums" style={{ fontFamily: mono }}>
              {formatNumber(residual?.current ?? 0)}
            </span>{" "}
            {residual?.label ?? "Recorded evidence"}
          </div>
          <div className="mt-1 text-[12px]" style={{ color: SI.inkMeta }}>
            {(hasNamedInitiator ? "Grouped by initiating user · " : "") +
              "bounded to " +
              family.evidenceLimit +
              " family records"}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded px-2 py-1 text-[11px] uppercase outline-none transition-colors focus-visible:ring-2"
          style={{
            color: SI.inkMeta,
            letterSpacing: "0.06em",
            ["--tw-ring-color" as string]: SI.teal,
          }}
          {...interactiveInkProps(SI.inkMeta, SI.ink)}
        >
          Close
        </button>
      </div>

      {rows.length === 0 ? (
        <p className="mt-4 text-[12.5px] leading-relaxed" style={{ color: SI.inkMeta }}>
          No row for this residual was included in the bounded family evidence sample. The residual count remains authoritative.
        </p>
      ) : (
        <div>
          <div
            className="mt-3 hidden grid-cols-[minmax(0,1fr)_128px_120px_52px] items-center gap-3 text-[10px] font-medium uppercase sm:grid"
            style={{ color: SI.inkFaint, letterSpacing: "0.06em" }}
          >
            <span>Business / Application</span>
            <span>Current status</span>
            <span>{journeyDateColumnLabel(family)}</span>
            <span aria-hidden />
          </div>
          <div className="mt-3 sm:mt-0">
            {groups.map((group) => (
              <JourneyEvidenceGroup
                key={group.label}
                group={group}
                showHeading={hasNamedInitiator}
              />
            ))}
          </div>
        </div>
      )}

      <div className="mt-3 border-t pt-3 text-right text-[11px]" style={{ borderColor: SI.hair, color: SI.inkFaint }}>
        {family.evidenceTruncated
          ? "Additional family evidence exists beyond this bounded sample."
          : "Complete bounded family evidence returned."}
      </div>
    </div>
  );
}

function JourneyRibbon({
  family,
  expectedLabel,
  result,
}: {
  family: RecordedJourneyFamily | null;
  expectedLabel: string;
  result: SoftwareIntelligenceReadModel["journeys"];
}) {
  const [active, setActive] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const uniqueId = useId().replaceAll(":", "");

  if (!family) {
    return (
      <section
        aria-label={"Journeys — " + expectedLabel}
      >
        <ChapterLabel index={4}>Journeys</ChapterLabel>
        <h2 className="mt-3 text-[20px] font-semibold" style={{ color: SI.ink }}>{expectedLabel}</h2>
        <LocalState
          title="This durable family was not returned"
          detail="The limitation remains local to this Journey family. No count is being substituted."
        />
        <SourceFooter result={result} source="Tennickels DB" />
      </section>
    );
  }

  const counts = family.stages.map((stage) => stage.current);
  const geometry = ribbonGeometry(counts);
  const stops = ribbonStops(geometry);
  const residuals = family.residuals.slice(0, Math.max(0, family.stages.length - 1));
  const emphasis = active ?? selected;
  const zeroJourney = family.stages.every((stage) => stage.current === 0);

  return (
    <section
      aria-label={"Journeys — " + family.label}
    >
      <ChapterLabel index={4} cue="30d · durable records">Journeys</ChapterLabel>
      <h2 className="mt-3 text-[20px] font-semibold" style={{ color: SI.ink }}>{family.label}</h2>
      <p className="sr-only">
        {family.stages
          .map((stage) => stage.label + " " + stage.current)
          .join(", ") +
          ". Current residuals: " +
          family.residuals.map((residual) => residual.label + " " + residual.current).join(", ") +
          ". Horizontal spacing encodes order, not elapsed time."}
      </p>

      {zeroJourney ? (
        <LocalState
          title="No durable records entered this cohort"
          detail="Every displayed zero is an observed current-period count, not missing source data."
        />
      ) : null}

      <div
        className="relative mt-6 w-full min-w-0"
        style={{ aspectRatio: geometry.width + " / " + geometry.height }}
      >
        <svg
          viewBox={"0 0 " + geometry.width + " " + geometry.height}
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id={uniqueId + "Ribbon"}
              gradientUnits="userSpaceOnUse"
              x1={geometry.left[0]}
              y1="0"
              x2={geometry.right[geometry.last]}
              y2="0"
            >
              {stops.map((stop, index) => (
                <stop key={index} offset={stop.offset} stopColor={stop.color} />
              ))}
            </linearGradient>
            <clipPath id={uniqueId + "Clip"}><path d={geometry.path} /></clipPath>
            <filter id={uniqueId + "Glow"} x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="14" />
            </filter>
          </defs>
          <path
            d={geometry.path}
            fill={"url(#" + uniqueId + "Ribbon)"}
            pointerEvents="none"
            style={{ opacity: 0.96, filter: "drop-shadow(0 0 12px rgba(67,214,196,0.28))" }}
          />
          {counts[geometry.last] === 0 ? (
            <circle
              cx={geometry.right[geometry.last]}
              cy={geometry.center}
              r={3}
              fill={SI.tealDeep}
              style={{ opacity: 0.7 }}
            />
          ) : null}
          <g clipPath={"url(#" + uniqueId + "Clip)"} pointerEvents="none">
            {emphasis !== null ? (() => {
              const index = residuals.findIndex((residual) => residual.key === emphasis);
              if (index < 0) return null;
              return (
                <rect
                  x={geometry.neck(index) - geometry.neckWidth * 0.75}
                  y={geometry.top(counts[0]) - 12}
                  width={geometry.neckWidth * 1.5}
                  height={geometry.thickness(counts[0]) + 24}
                  fill={SI.tealDeep}
                  filter={"url(#" + uniqueId + "Glow)"}
                  style={{ opacity: selected === emphasis ? 0.34 : 0.22 }}
                />
              );
            })() : null}
          </g>
          {residuals.map((residual, index) =>
            residual.current > 0 ? (
              <rect
                key={residual.key}
                x={geometry.neck(index) - geometry.neckWidth / 2}
                y={geometry.top(counts[index])}
                width={geometry.neckWidth}
                height={geometry.bottom(counts[index]) - geometry.top(counts[index])}
                fill="transparent"
                style={{ cursor: "pointer" }}
                onMouseEnter={() => setActive(residual.key)}
                onMouseLeave={() => setActive(null)}
                onClick={() => setSelected(selected === residual.key ? null : residual.key)}
              />
            ) : null,
          )}
        </svg>

        {family.stages.map((stage, index) => (
          <div
            key={stage.key}
            className="pointer-events-none absolute flex w-[112px] -translate-x-1/2 -translate-y-1/2 flex-col items-center px-1 text-center sm:w-[132px]"
            style={{
              left: (geometry.middle(index) / geometry.width) * 100 + "%",
              top: (34 / geometry.height) * 100 + "%",
            }}
          >
            <span
              className="text-[17px] font-semibold leading-none tabular-nums sm:text-[20px]"
              style={{ color: SI.teal, fontFamily: mono }}
            >
              {formatNumber(stage.current)}
            </span>
            <span
              className="mt-1 text-[9px] font-medium uppercase leading-tight text-balance sm:text-[10.5px]"
              style={{ color: SI.inkSoft, letterSpacing: "0.04em" }}
            >
              {stage.label}
            </span>
          </div>
        ))}

        {residuals.map((residual, index) => {
          if (residual.current === 0) return null;
          const isSelected = selected === residual.key;
          const isActive = active === residual.key;
          const receded = emphasis !== null && emphasis !== residual.key;
          const controlId = "journey-" + family.key + "-" + residual.key;
          return (
            <button
              key={residual.key}
              type="button"
              aria-label={
                formatNumber(residual.current) +
                " " +
                residual.label +
                ". Inspect recorded evidence."
              }
              aria-expanded={isSelected}
              aria-controls={controlId}
              onMouseEnter={() => setActive(residual.key)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(residual.key)}
              onBlur={() => setActive(null)}
              onClick={() => setSelected(isSelected ? null : residual.key)}
              className="absolute flex w-[110px] -translate-x-1/2 flex-col items-center px-1 text-center outline-none transition-opacity duration-150 focus-visible:ring-2 sm:w-[128px]"
              style={{
                left: (geometry.neck(index) / geometry.width) * 100 + "%",
                top: ((geometry.deepest + 22) / geometry.height) * 100 + "%",
                opacity: receded ? 0.6 : 1,
                ["--tw-ring-color" as string]: SI.teal,
              }}
            >
              <span
                className="text-[14px] font-semibold leading-none tabular-nums"
                style={{ color: isActive || isSelected ? SI.tealDeep : SI.inkBody, fontFamily: mono }}
              >
                {formatNumber(residual.current)}
              </span>
              <span
                className="mt-0.5 line-clamp-2 text-[9.5px] leading-tight sm:text-[11px]"
                style={{ color: isActive || isSelected ? SI.inkSoft : SI.inkFaint }}
              >
                {residual.label}
              </span>
              <span className="mt-1 h-0.5 w-6 rounded-full" style={{ background: isSelected ? SI.teal : "transparent" }} />
              <ChevronDown
                className="mt-0.5 h-3 w-3 transition-transform"
                style={{
                  color: isActive || isSelected ? SI.teal : SI.inkFaint,
                  transform: isSelected ? "rotate(180deg)" : "none",
                }}
                aria-hidden
              />
            </button>
          );
        })}

        {family.fallout.length > 0 ? (
          <div
            className="pointer-events-none absolute left-1/2 flex -translate-x-1/2 flex-wrap items-baseline justify-center gap-x-6 gap-y-1"
            style={{ top: ((geometry.deepest + 20) / geometry.height) * 100 + "%" }}
          >
            {family.fallout.map((fallout) => {
              const adverse = fallout.current > 0;
              return (
                <div key={fallout.key} className="flex items-baseline gap-1.5" style={{ opacity: adverse ? 1 : 0.42 }}>
                  <span
                    className="text-[14px] font-semibold leading-none tabular-nums"
                    style={{ color: adverse ? BENCHMARK.poor.foreground : SI.inkFaint, fontFamily: mono }}
                  >
                    {formatNumber(fallout.current)}
                  </span>
                  <span className="text-[10px] leading-none sm:text-[11px]" style={{ color: adverse ? BENCHMARK.poor.foreground : SI.inkFaint }}>
                    {fallout.label}
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>

      {selected ? (
        <JourneyInspection family={family} residualKey={selected} onClose={() => setSelected(null)} />
      ) : null}

      <SourceFooter result={result} source="Tennickels DB" />
    </section>
  );
}

const RELIABILITY_STATE_LABEL = {
  new: "New",
  ongoing: "Ongoing",
  regressed: "Regressed",
  escalating: "Escalating",
} as const;

function ReliabilityState({ issue }: { issue: ReliabilityIssue }) {
  const config = {
    new: {
      color: SI.tealDeep,
      glyph: <span className="inline-block h-2 w-2 rounded-full border" style={{ borderColor: SI.teal }} />,
    },
    ongoing: {
      color: SI.inkSoft,
      glyph: <span className="inline-block h-0.5 w-[9px] rounded-full" style={{ background: SI.inkMeta }} />,
    },
    regressed: {
      color: BENCHMARK.poor.foreground,
      glyph: <span className="inline-block h-2 w-2 rounded-[2px]" style={{ background: BENCHMARK.poor.foreground }} />,
    },
    escalating: {
      color: BENCHMARK.needs.foreground,
      glyph: (
        <span
          className="inline-block h-0 w-0"
          style={{
            borderLeft: "5px solid transparent",
            borderRight: "5px solid transparent",
            borderBottom: "9px solid " + BENCHMARK.needs.foreground,
          }}
        />
      ),
    },
  }[issue.state];
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className="inline-flex w-2.5 items-center justify-center">{config.glyph}</span>
      <span className="text-[11px] font-medium" style={{ color: config.color }}>
        {RELIABILITY_STATE_LABEL[issue.state]}
      </span>
    </span>
  );
}

function ReliabilityTrack({
  issue,
  scale,
  active,
  shown,
}: {
  issue: ReliabilityIssue;
  scale: number;
  active: boolean;
  shown: boolean;
}) {
  const values = [
    { label: "previous", value: issue.previousOccurrences, current: false },
    { label: "current", value: issue.currentOccurrences, current: true },
  ];
  return (
    <div className="grid min-h-[58px] grid-cols-2 items-center">
      {values.map((item) => (
        <div key={item.label} className="relative flex h-full items-center px-3">
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 w-px"
            style={{ background: item.current ? SI.hairStrong : "transparent" }}
          />
          <div className="w-full">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[9px] uppercase" style={{ color: item.current ? SI.tealDeep : SI.inkFaint, letterSpacing: "0.05em" }}>
                {item.label}
              </span>
              <span className="text-[11px] tabular-nums" style={{ color: SI.inkSoft, fontFamily: mono }}>
                {formatNumber(item.value)}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full" style={{ background: "rgba(255,255,255,0.05)" }}>
              {item.value !== null ? (
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: shown ? Math.max(item.value > 0 ? 3 : 0, (item.value / Math.max(1, scale)) * 100) + "%" : "0%",
                    background: item.current ? SI.teal : "rgba(67,214,196,0.38)",
                    boxShadow: active && item.current ? "0 0 10px rgba(141,240,226,0.5)" : "none",
                  }}
                />
              ) : null}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function ReliabilityEvidence({ issue }: { issue: ReliabilityIssue }) {
  const fields = [
    { label: "First seen", value: formatDateTime(issue.firstSeen) },
    { label: "Last seen", value: formatDateTime(issue.lastSeen) },
    {
      label: "Occurrences",
      value:
        formatNumber(issue.currentOccurrences) +
        " current · " +
        formatNumber(issue.previousOccurrences) +
        " previous",
    },
    {
      label: "Affected users",
      value: issue.affectedUsers === null ? "Unattributable" : "≥" + formatNumber(issue.affectedUsers) + " identified",
    },
    { label: "Capture surface", value: issue.surface ?? "Unavailable" },
    { label: "Source environment", value: "vercel-production" },
    { label: "Status", value: issue.status },
    { label: "Substatus", value: issue.substatus ?? "Unavailable" },
  ];
  return (
    <div
      id={"reliability-" + issue.id}
      className="mb-2 rounded-lg border p-4 md:ml-[272px]"
      style={{ borderColor: SI.hairStrong, background: "rgba(255,255,255,0.03)" }}
    >
      <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-4">
        {fields.map((field) => (
          <div key={field.label}>
            <div className="text-[10px] font-medium uppercase" style={{ color: SI.inkFaint, letterSpacing: "0.06em" }}>
              {field.label}
            </div>
            <div className="mt-0.5 text-[12.5px]" style={{ color: SI.inkBody }}>{field.value}</div>
          </div>
        ))}
      </div>
      {issue.providerUrl ? (
        <div className="mt-4 flex justify-end">
          <a
            href={issue.providerUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 rounded text-[12px] outline-none transition-colors focus-visible:ring-2"
            style={{ color: SI.inkMeta, ["--tw-ring-color" as string]: SI.teal }}
            {...interactiveInkProps(SI.inkMeta, SI.teal)}
          >
            Open in Sentry <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      ) : null}
    </div>
  );
}

function ChapterReliability({
  result,
}: {
  result: SoftwareIntelligenceReadModel["reliability"];
}) {
  const [active, setActive] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const issues = result.data?.issues ?? [];
  const scale = Math.max(
    1,
    ...issues.flatMap((issue) => [
      issue.currentOccurrences ?? 0,
      issue.previousOccurrences ?? 0,
    ]),
  );

  return (
    <section
      aria-label="Reliability — aggregate Sentry issue activity across the last 14 days"
    >
      <ChapterLabel index={5} cue="14d">Reliability</ChapterLabel>
      {!result.data ? (
        <SectionUnavailable />
      ) : (
        <>
          <p className="sr-only">
            Historical Production Sentry issue activity. Each rail compares aggregate previous and current seven-day occurrence counts. No daily occurrence timing or error rate is available.
          </p>
          <div className="mt-6 hidden items-end md:grid md:grid-cols-[272px_1fr]">
            <div />
            <div className="grid grid-cols-2">
              <span className="px-3 text-[10px] uppercase" style={{ color: SI.inkFaint, letterSpacing: "0.06em" }}>Previous 7d</span>
              <span className="border-l px-3 text-[10px] uppercase" style={{ borderColor: SI.hairStrong, color: SI.tealDeep, letterSpacing: "0.06em" }}>Current 7d</span>
            </div>
          </div>
          {result.outcome === "zero" ? (
            <LocalState
              title="No unresolved issue groups were observed in the bounded Sentry window"
              detail="Issue absence is not evidence of application health."
            />
          ) : (
            <div className="mt-2">
              {issues.map((issue) => {
                const isOpen = open === issue.id;
                const emphasized = active === issue.id || isOpen;
                const anyEmphasized = active !== null || open !== null;
                return (
                  <div key={issue.id}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={"reliability-" + issue.id}
                      aria-label={
                        issue.id +
                        ": " +
                        issue.title +
                        ". " +
                        formatNumber(issue.currentOccurrences) +
                        " current and " +
                        formatNumber(issue.previousOccurrences) +
                        " previous occurrences. Toggle evidence."
                      }
                      onMouseEnter={() => setActive(issue.id)}
                      onMouseLeave={() => setActive(null)}
                      onFocus={() => setActive(issue.id)}
                      onBlur={() => setActive(null)}
                      onClick={() => setOpen(isOpen ? null : issue.id)}
                      className="grid w-full grid-cols-1 rounded-md text-left outline-none transition-opacity duration-150 focus-visible:ring-2 md:grid-cols-[272px_1fr]"
                      style={{
                        opacity: anyEmphasized && !emphasized ? 0.45 : 1,
                        background: emphasized ? SI.tealSoft : "transparent",
                        ["--tw-ring-color" as string]: SI.teal,
                      }}
                    >
                      <div className="min-w-0 px-3 py-3 md:pr-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] tabular-nums" style={{ color: emphasized ? SI.tealDeep : SI.inkMeta, fontFamily: mono }}>
                            {issue.id}
                          </span>
                          <ReliabilityState issue={issue} />
                        </div>
                        <div className="mt-1 line-clamp-2 text-pretty text-[13px] font-medium leading-snug" style={{ color: emphasized ? SI.ink : SI.inkBody }}>
                          {issue.title}
                        </div>
                        <span
                          aria-hidden
                          className="mt-1 block h-0.5 rounded-full"
                          style={{ width: isOpen ? 22 : 0, background: SI.tealDeep }}
                        />
                      </div>
                      <ReliabilityTrack issue={issue} scale={scale} active={emphasized} shown={true} />
                    </button>
                    {isOpen ? <ReliabilityEvidence issue={issue} /> : null}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
      <SourceFooter result={result} source="Sentry" href={SENTRY_SOURCE_URL} />
    </section>
  );
}

function ProductionField({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <div className="text-[10px] font-medium uppercase" style={{ color: SI.inkFaint, letterSpacing: "0.06em" }}>{label}</div>
      <div className="mt-0.5 text-[12.5px]" style={{ color: SI.inkBody }}>{value}</div>
    </div>
  );
}

function ProductionExpansion({
  deployment,
}: {
  deployment: NonNullable<SoftwareIntelligenceReadModel["productionChanges"]["data"]>["deployments"][number];
}) {
  return (
    <div
      id={"deployment-" + deployment.deploymentId}
      className="mb-1 mt-2 rounded-lg border p-4"
      style={{ borderColor: SI.hairStrong, background: "rgba(255,255,255,0.03)" }}
    >
      <div className="text-[10px] font-medium uppercase" style={{ color: SI.inkFaint, letterSpacing: "0.06em" }}>Deployment</div>
      <div className="mt-1 text-pretty text-[13.5px] font-medium" style={{ color: SI.ink }}>{deployment.title}</div>
      <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 border-t pt-3 sm:grid-cols-3 lg:grid-cols-4" style={{ borderColor: SI.hair }}>
        <ProductionField label="Lifecycle" value={deployment.state + (deployment.current ? " · current" : "")} />
        <ProductionField label="Commit" value={<span className="tabular-nums" style={{ fontFamily: mono }}>{deployment.shortSha ?? "Unavailable"}</span>} />
        <ProductionField label="Branch" value={<span className="tabular-nums" style={{ fontFamily: mono }}>{deployment.branch ?? "Unavailable"}</span>} />
        <ProductionField label="Created" value={formatDateTime(deployment.createdAt)} />
        <ProductionField label="Building" value={formatDateTime(deployment.buildingAt)} />
        <ProductionField label="Ready" value={formatDateTime(deployment.readyAt)} />
        <ProductionField label="Build duration" value={formatDuration(deployment.durationSeconds)} />
        <ProductionField label="Deployments" value={formatNumber(deployment.redeployCount)} />
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-3">
        <a
          href={deployment.deploymentUrl}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex items-center gap-1 rounded text-[12px] outline-none transition-colors focus-visible:ring-2"
          style={{ color: SI.inkMeta, ["--tw-ring-color" as string]: SI.teal }}
          {...interactiveInkProps(SI.inkMeta, SI.teal)}
        >
          Open deployment <ArrowUpRight className="h-3.5 w-3.5" />
        </a>
        {deployment.inspectorUrl ? (
          <a
            href={deployment.inspectorUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 rounded text-[12px] outline-none transition-colors focus-visible:ring-2"
            style={{ color: SI.inkMeta, ["--tw-ring-color" as string]: SI.teal }}
            {...interactiveInkProps(SI.inkMeta, SI.teal)}
          >
            Open in Vercel <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        ) : null}
      </div>
    </div>
  );
}

function ProductionCadence({
  result,
}: {
  result: SoftwareIntelligenceReadModel["productionChanges"];
}) {
  const data = result.data;
  if (!data) return null;
  const end = new Date(result.fetchedAt);
  end.setUTCHours(0, 0, 0, 0);
  const cadenceByDate = new Map(data.cadence.map((day) => [day.date, day]));
  const days = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(end);
    date.setUTCDate(end.getUTCDate() - (29 - index));
    const key = date.toISOString().slice(0, 10);
    return cadenceByDate.get(key) ?? { date: key, deployments: 0, ready: 0, failed: 0 };
  });
  const maximum = Math.max(1, ...days.map((day) => day.deployments));
  return (
    <div className="mt-14">
      <div className="text-[10px] font-medium uppercase" style={{ color: SI.inkFaint, letterSpacing: "0.06em" }}>
        Production cadence · 30 days
      </div>
      <div className="mt-4 grid h-12 grid-cols-[repeat(30,minmax(2px,1fr))] items-end gap-[2px]" aria-label="Daily Production deployment cadence">
        {days.map((day) => (
          <span
            key={day.date}
            className="group relative min-h-px rounded-t"
            style={{
              height: Math.max(day.deployments > 0 ? 4 : 1, (day.deployments / maximum) * 48),
              background:
                day.failed > 0
                  ? BENCHMARK.poor.foreground
                  : day.deployments > 0
                    ? "rgba(67,214,196,0.58)"
                    : SI.hair,
            }}
            title={
              day.date +
              " · " +
              day.deployments +
              " deployments · " +
              day.ready +
              " READY · " +
              day.failed +
              " error/canceled"
            }
          />
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[10px] tabular-nums" style={{ color: SI.inkFaint, fontFamily: mono }}>
        <span>{formatCalendarDate(days[0].date, { month: "short", day: "numeric" })}</span>
        <span>{formatCalendarDate(days[14].date, { month: "short", day: "numeric" })}</span>
        <span>{formatCalendarDate(days[29].date, { month: "short", day: "numeric" })}</span>
      </div>
      <div className="mt-1 text-[11px]" style={{ color: SI.inkFaint }}>
        {formatNumber(data.deploymentCount) +
          " Production deployments · " +
          formatNumber(data.readyCount) +
          " READY · " +
          formatNumber(data.failedCount) +
          " error/canceled"}
      </div>
    </div>
  );
}

function ChapterProductionChanges({
  result,
}: {
  result: SoftwareIntelligenceReadModel["productionChanges"];
}) {
  const [active, setActive] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const deployments = result.data?.deployments ?? [];
  const visible = showAll ? deployments : deployments.slice(0, 7);
  const currentInspectorUrl =
    deployments.find(
      (deployment) => deployment.deploymentId === result.data?.currentDeploymentId,
    )?.inspectorUrl ?? null;

  return (
    <section
      aria-label="Production Changes — ordered Vercel deployment history"
    >
      <ChapterLabel index={6}>Production Changes</ChapterLabel>
      {!result.data ? (
        <SectionUnavailable />
      ) : (
        <>
          <p className="sr-only">
            Ordered Vercel Production deployment history, newest first. Node position is ordinal deployment order, not elapsed time. READY is a deployment lifecycle state, not application health.
          </p>
          {result.outcome === "zero" ? (
            <LocalState
              title="No Production deployments were observed in the bounded window"
              detail="The zero is retained as a Vercel observation. It does not imply application health or inactivity outside the window."
            />
          ) : (
            <div className="mt-8" role="list">
              {visible.map((deployment, index) => {
                const isOpen = open === deployment.deploymentId;
                const emphasized = active === deployment.deploymentId || isOpen;
                const anyEmphasized = active !== null || open !== null;
                const dateChanged =
                  index === 0 ||
                  operationalDayKey(visible[index - 1].createdAt) !== operationalDayKey(deployment.createdAt);
                return (
                  <div
                    key={deployment.deploymentId}
                    className="grid grid-cols-[62px_24px_minmax(0,1fr)] sm:grid-cols-[84px_28px_minmax(0,1fr)]"
                    role="listitem"
                  >
                    <div className="py-5 pr-2 text-right sm:pr-3" style={{ opacity: anyEmphasized && !emphasized ? 0.42 : 1 }}>
                      {dateChanged ? (
                        <div className="text-[10px] font-medium uppercase" style={{ color: SI.inkFaint, letterSpacing: "0.04em" }}>
                          {formatShortDate(deployment.createdAt)}
                        </div>
                      ) : null}
                      <div className="mt-0.5 text-[10px] tabular-nums sm:text-[11px]" style={{ color: SI.inkMeta, fontFamily: mono }}>
                        {formatShortTime(deployment.createdAt)}
                      </div>
                    </div>
                    <div className="relative">
                      {index > 0 ? <span aria-hidden className="absolute left-1/2 top-0 h-7 -translate-x-1/2" style={{ width: 1, background: SI.hairStrong }} /> : null}
                      {index < visible.length - 1 ? <span aria-hidden className="absolute bottom-0 left-1/2 top-7 -translate-x-1/2" style={{ width: 1, background: SI.hairStrong }} /> : null}
                      <span
                        aria-hidden
                        className="absolute left-1/2 top-[22px] -translate-x-1/2 rounded-full"
                        style={
                          deployment.current
                            ? {
                                width: 12,
                                height: 12,
                                background: SI.teal,
                                border: "1.5px solid " + SI.tealDeep,
                                boxShadow: "0 0 0 3px rgba(67,214,196,0.22), 0 0 12px rgba(141,240,226,0.55)",
                              }
                            : {
                                width: 10,
                                height: 10,
                                background: emphasized ? SI.teal : "rgba(67,214,196,0.5)",
                              }
                        }
                      />
                    </div>
                    <div className="relative pb-2">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={"deployment-" + deployment.deploymentId}
                        onMouseEnter={() => setActive(deployment.deploymentId)}
                        onMouseLeave={() => setActive(null)}
                        onFocus={() => setActive(deployment.deploymentId)}
                        onBlur={() => setActive(null)}
                        onClick={() => setOpen(isOpen ? null : deployment.deploymentId)}
                        className="block w-full rounded-md pb-2 pt-5 text-left outline-none transition-opacity duration-150 focus-visible:ring-2 sm:pr-4"
                        style={{
                          opacity: anyEmphasized && !emphasized ? 0.42 : 1,
                          ["--tw-ring-color" as string]: SI.teal,
                        }}
                      >
                        <div
                          className="text-pretty text-[14px] leading-snug sm:text-[15px]"
                          style={{
                            color: emphasized || deployment.current ? SI.ink : SI.inkBody,
                            fontWeight: deployment.current ? 600 : 500,
                          }}
                        >
                          {deployment.title}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          {deployment.current ? <span className="text-[11px] font-medium" style={{ color: SI.tealDeep }}>Current</span> : null}
                          <span className="text-[10px] tabular-nums" style={{ color: SI.inkMeta, fontFamily: mono }}>
                            {deployment.shortSha ?? "SHA unavailable"}
                          </span>
                          <span className="text-[10px]" style={{ color: SI.inkFaint }}>{deployment.state}</span>
                          {deployment.redeployCount > 1 ? (
                            <span className="rounded px-1.5 py-0.5 text-[10px]" style={{ background: "rgba(255,255,255,0.05)", color: SI.inkMeta }}>
                              {"×" + deployment.redeployCount + " deployments"}
                            </span>
                          ) : null}
                        </div>
                      </button>
                      {isOpen ? <ProductionExpansion deployment={deployment} /> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {deployments.length > 7 ? (
            <div className="grid grid-cols-[62px_24px_minmax(0,1fr)] sm:grid-cols-[84px_28px_minmax(0,1fr)]">
              <div />
              <div />
              <button
                type="button"
                onClick={() => setShowAll((value) => !value)}
                aria-expanded={showAll}
                className="mt-1 w-fit rounded pr-4 text-left text-[12px] outline-none transition-colors focus-visible:ring-2"
                style={{ color: SI.inkMeta, ["--tw-ring-color" as string]: SI.teal }}
                {...interactiveInkProps(SI.inkMeta, SI.teal)}
              >
                {showAll ? "Hide additional deployments" : "Show " + (deployments.length - 7) + " additional deployments"}
              </button>
            </div>
          ) : null}
          <ProductionCadence result={result} />
        </>
      )}
      <SourceFooter result={result} source="Vercel" href={currentInspectorUrl} />
    </section>
  );
}

function ChapterFrame({
  children,
  divided = false,
  anchored = false,
}: {
  children: ReactNode;
  divided?: boolean;
  anchored?: boolean;
}) {
  return (
    <div
      className={`flex flex-col py-16 ${anchored ? "justify-start" : "justify-center"}`}
      style={{
        // Match the workspace's h-screen minus its 56px header before hydration.
        minHeight: "max(360px, calc(100vh - 56px))",
        borderTop: divided ? "1px solid " + SI.hair : undefined,
      }}
    >
      {children}
    </div>
  );
}

export function SoftwareIntelligence({
  readModel,
}: {
  readModel: SoftwareIntelligenceReadModel;
}) {
  return (
    <div className="min-h-full" style={{ background: GROUND }}>
      <div className="mx-auto w-full max-w-[1080px] px-4 sm:px-6 lg:px-10">
        <div className="flex justify-end pt-6">
          <span
            className="cursor-default text-[11px] tabular-nums"
            style={{ color: SI.inkFaint, fontFamily: mono }}
            title="Each chapter reports its own source, freshness, availability, and limitations."
          >
            {readModel.reportLimitation ?? ("Hourly report · generated " + formatDateTime(readModel.generatedAt))}
          </span>
        </div>

        <ChapterFrame anchored>
          <section aria-label="Experience">
            <ChapterLabel index={1} cue="7d · p75">Experience</ChapterLabel>
            <ChapterExperience result={readModel.experience} />
          </section>
        </ChapterFrame>
        <ChapterFrame divided>
          <ChapterUsage result={readModel.usageWhere} mode="where" />
        </ChapterFrame>
        <ChapterFrame divided>
          <ChapterUsage result={readModel.usageCapabilities} mode="capabilities" />
        </ChapterFrame>
        {EXPECTED_JOURNEY_FAMILIES.map((expected) => (
          <ChapterFrame key={expected.key} divided>
            <JourneyRibbon
              family={readModel.journeys.data?.families.find((family) => family.key === expected.key) ?? null}
              expectedLabel={expected.label}
              result={readModel.journeys}
            />
          </ChapterFrame>
        ))}
        <ChapterFrame divided>
          <ChapterReliability result={readModel.reliability} />
        </ChapterFrame>
        <ChapterFrame divided>
          <ChapterProductionChanges result={readModel.productionChanges} />
        </ChapterFrame>
      </div>
    </div>
  );
}
