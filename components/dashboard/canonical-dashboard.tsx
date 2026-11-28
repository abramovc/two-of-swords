"use client";
import type {
  PublishedCompanyMonth,
  PublishedPersonalMonth,
} from "@/modules/residuals/published-contracts";
import { usd as residualUsd } from "@/modules/residuals/results-presentation";
import {
  decimal,
  roundCents,
  decimalText,
  fromCents,
} from "@/modules/residuals/decimal";
import { formatBonusCents } from "@/modules/bonuses/contracts";

import { NewApplicationButton } from "@/components/applications/new-application-button";
import { formatCalendarDate, formatOperationalTimestamp } from "@/lib/datetime";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import Link from "next/link";
import React, {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";

import type {
  AdminDashboardModel,
  AgentDashboardModel,
  AgentDashboardIncentive,
  CanonicalDashboardModel,
  DashboardApplicationGroup,
  DashboardApplicationRow,
  DashboardCompletedMonth,
  DashboardEarningsMonth,
  DashboardEstimatedMrr,
} from "@/modules/dashboard/canonical-dashboard-model";

const GROUND =
  "radial-gradient(130% 90% at 50% 20%, rgba(88,206,158,0.11) 0%, rgba(88,206,158,0) 52%)," +
  "radial-gradient(120% 70% at 50% 128%, rgba(26,66,86,0.40) 0%, rgba(26,66,86,0) 62%)," +
  "#0A1320";

const BX = {
  ground: GROUND,
  actionInk: "#07160F",
  hair: "rgba(158,186,200,0.12)",
  ink: "#F4F9F8",
  inkBody: "#DFEAEA",
  inkSoft: "rgba(230,242,242,0.82)",
  inkMeta: "rgba(230,242,242,0.66)",
  inkFaint: "rgba(230,242,242,0.46)",
  money: "#58CE9E",
  moneySoft: "#8FEBC7",
  moneyDim: "rgba(88,206,158,0.42)",
  moneyEdge: "rgba(88,206,158,0.55)",
  heroTop: "#EBFBF4",
  heroBottom: "#7FE3BE",
} as const;

const mono = "var(--font-mono), ui-monospace, SFMono-Regular, Menlo, monospace";
const APPLICATIONS_HREF = "/applications";

const moneyGradientText: CSSProperties = {
  backgroundImage: `linear-gradient(180deg, ${BX.heroTop} 0%, ${BX.heroTop} 38%, ${BX.heroBottom} 100%)`,
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
  WebkitTextFillColor: "transparent",
};

const STATUS_LABELS: Record<DashboardApplicationRow["status"], string> = {
  draft: "Draft",
  in_progress: "In progress",
  submitted: "Submitted",
  in_review: "In review",
  needs_information: "Needs information",
  pending: "Pending",
  approved: "Approved",
  declined: "Declined",
  boarded: "Boarded",
  live: "Live",
  dormant: "Dormant",
  closed: "Closed",
};

function formatCents(value: string) {
  const cents = BigInt(value);
  const dollars = cents / BigInt(100);
  const remainder = cents % BigInt(100);
  const whole = new Intl.NumberFormat("en-US").format(dollars);

  return remainder === BigInt(0)
    ? `$${whole}`
    : `$${whole}.${remainder.toString().padStart(2, "0")}`;
}

function formatScaleCents(value: number) {
  return `${value < 0 ? "−" : ""}$${Math.abs(value) / 100_000}K`;
}

function formatMonth(value: string, short = false) {
  const [year, month] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    month: short ? "short" : "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

function formatDate(value: string) {
  return formatOperationalTimestamp(value, {
    month: "short",
    day: "numeric",
  });
}

function formatEligibilityDate(value: string) {
  return formatOperationalTimestamp(value, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function useMountFade() {
  const [shown, setShown] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    setReduced(Boolean(media?.matches));
    const frame = window.requestAnimationFrame(() => setShown(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return { shown: shown || reduced, reduced };
}

function useUsableHeight(ref: RefObject<HTMLDivElement | null>) {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const scroller = ref.current?.closest("main") as HTMLElement | null;
    const measure = () =>
      setHeight(scroller ? scroller.clientHeight : window.innerHeight);
    measure();

    const observer =
      scroller && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    if (scroller) observer?.observe(scroller);
    window.addEventListener("resize", measure);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [ref]);

  return height > 0 ? Math.max(420, height) : undefined;
}

function Chapter({
  usable,
  labelId,
  srText,
  children,
}: {
  usable?: number;
  labelId: string;
  srText: string;
  children: ReactNode;
}) {
  return (
    <section
      className="flex flex-col justify-center py-16 sm:py-20"
      // Reserve the h-screen shell minus its 56px TopNav before measurement.
      style={{ minHeight: usable ?? "max(420px, calc(100vh - 56px))" }}
      aria-labelledby={labelId}
    >
      <h2 id={labelId} className="sr-only">
        {srText}
      </h2>
      {children}
    </section>
  );
}

function ChapterMarker({
  label,
  right,
  rise,
}: {
  label: ReactNode;
  right?: ReactNode;
  rise: (delay: number) => CSSProperties;
}) {
  return (
    <header
      className="flex items-baseline justify-between gap-4"
      style={rise(0)}
    >
      <span
        className="text-[12px] font-medium uppercase"
        style={{ color: BX.inkMeta, letterSpacing: "0.18em" }}
      >
        {label}
      </span>
      {right}
    </header>
  );
}

function DisclosureButton({
  label,
  open,
  onClick,
}: {
  label: string;
  open: boolean;
  onClick: () => void;
}) {
  const [hover, setHover] = useState(false);
  const active = open || hover;

  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      aria-expanded={open}
      className="inline-flex items-center gap-2 rounded text-[13px] outline-none transition-colors duration-200 focus-visible:ring-2"
      style={{
        color: active ? BX.moneySoft : BX.inkSoft,
        ["--tw-ring-color" as string]: BX.money,
      }}
    >
      <span>{label}</span>
      <ChevronDown
        className="h-4 w-4 transition-transform duration-200"
        style={{
          color: active ? BX.moneySoft : BX.inkMeta,
          transform: open ? "rotate(180deg)" : "none",
        }}
        aria-hidden
      />
    </button>
  );
}

function RecordExit({ application }: { application: DashboardApplicationRow }) {
  return (
    <Link
      href={`/applications/${application.id}`}
      aria-label={`View ${application.name} in Applications`}
      className="justify-self-start rounded text-[11px] text-[rgba(230,242,242,0.82)] outline-none transition-colors hover:text-[#8FEBC7] focus-visible:text-[#8FEBC7] focus-visible:ring-2 sm:justify-self-end"
      style={{
        ["--tw-ring-color" as string]: BX.money,
      }}
    >
      View →
    </Link>
  );
}

function ApplicationRow({
  application,
  register,
  flat = false,
}: {
  application: DashboardApplicationRow;
  register: "submitted" | "created";
  flat?: boolean;
}) {
  const evidence =
    register === "created"
      ? `Created ${formatDate(application.createdAt)}`
      : application.status === "submitted"
        ? `Submitted ${formatDate(application.statusChangedAt)}`
        : STATUS_LABELS[application.status];

  return (
    <div
      className="grid grid-cols-1 items-center gap-1 py-2.5 first:border-t-0 sm:grid-cols-[minmax(0,1fr)_190px_52px] sm:gap-3"
      style={{ borderTop: flat ? `1px solid ${BX.hair}` : undefined }}
    >
      <span
        className={`truncate ${flat ? "text-[13.5px]" : "text-[13px]"}`}
        style={{ color: BX.inkBody }}
      >
        {application.name}
      </span>
      <span className="text-[12px] tabular-nums" style={{ color: BX.inkSoft }}>
        {evidence}
      </span>
      <RecordExit application={application} />
    </div>
  );
}

function GroupedEvidence({
  groups,
  register,
  exitLabel,
}: {
  groups: DashboardApplicationGroup[];
  register: "submitted" | "created";
  exitLabel: string;
}) {
  return (
    <div className="mt-8">
      {groups.map((group) => (
        <div
          key={group.name}
          className="py-3"
          style={{ borderTop: `1px solid ${BX.hair}` }}
        >
          <div className="flex items-baseline justify-between gap-3">
            <span
              className="text-[15px] font-semibold"
              style={{ color: BX.ink, letterSpacing: "-0.01em" }}
            >
              {group.name}
            </span>
            <span
              className="text-[11px] tabular-nums"
              style={{ color: BX.inkFaint }}
            >
              {group.applications.length}{" "}
              {group.applications.length === 1 ? "Application" : "Applications"}
            </span>
          </div>
          <div
            className="ml-1 mt-2 flex flex-col pl-4 sm:pl-6"
            style={{ borderLeft: `1px solid ${BX.hair}` }}
          >
            {group.applications.map((application) => (
              <ApplicationRow
                key={application.id}
                application={application}
                register={register}
              />
            ))}
          </div>
        </div>
      ))}
      <OperationalExit label={exitLabel} />
    </div>
  );
}

function FlatEvidence({
  applications,
  register,
  exitLabel,
}: {
  applications: DashboardApplicationRow[];
  register: "submitted" | "created";
  exitLabel: string;
}) {
  return (
    <div className="mt-8">
      <div
        className="flex flex-col"
        style={{ borderTop: `1px solid ${BX.hair}` }}
      >
        {applications.map((application) => (
          <ApplicationRow
            key={application.id}
            application={application}
            register={register}
            flat
          />
        ))}
      </div>
      <OperationalExit label={exitLabel} />
    </div>
  );
}

function OperationalExit({ label }: { label: string }) {
  return (
    <Link
      href={APPLICATIONS_HREF}
      className="group mt-6 inline-flex items-center gap-1.5 rounded text-[13px] outline-none focus-visible:ring-2"
      style={{
        color: BX.inkMeta,
        ["--tw-ring-color" as string]: BX.money,
      }}
    >
      <span className="transition-colors group-hover:text-[#8FEBC7] group-focus-visible:text-[#8FEBC7]">
        {label}
      </span>
      <ChevronRight
        className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
        style={{ color: BX.moneySoft }}
        aria-hidden
      />
    </Link>
  );
}

type TrajectoryMonth =
  | DashboardCompletedMonth
  | DashboardEarningsMonth
  | PublishedCompanyMonth
  | PublishedPersonalMonth;
const trajectoryMonth = (p: TrajectoryMonth) =>
  "month" in p ? p.month : p.completedMonth;
function trajectoryAmount(period: TrajectoryMonth) {
  if ("cents" in period) return period.cents;
  if ("revenue" in period)
    return period.revenue === null ? null : roundCents(decimal(period.revenue));
  return "totalEarningsCents" in period
    ? period.totalEarningsCents
    : period.monthlyRecurringRevenueCents;
}
function trajectoryContext(period: TrajectoryMonth) {
  if ("cents" in period)
    return `Approved residual earnings · revision ${period.revision}${period.availability !== "known" ? ` · ${period.availability}` : ""}`;
  if ("revenue" in period)
    return `Approved r${period.revision}${period.partial ? " · Partial" : ""} · ${period.businesses} businesses · ${period.mids} processor MIDs · ${period.gateways} gateways`;
  if ("totalEarningsCents" in period)
    return `Manual historical total · ${period.midCount} MIDs`;
  return period.averageRevenuePerMidCents === null
    ? `Manual snapshot · ${period.midCount} MIDs · average unavailable`
    : `Manual snapshot · ${period.midCount} MIDs × ${formatCents(period.averageRevenuePerMidCents)}/MID`;
}
function trajectoryLabel(period: TrajectoryMonth) {
  if ("cents" in period)
    return `${formatMonth(period.month)}: ${residualUsd(period.cents === null ? null : decimalText(fromCents(period.cents)))} · ${trajectoryContext(period)}`;
  if ("revenue" in period)
    return `${formatMonth(period.month)}: ${residualUsd(period.revenue)} · ${trajectoryContext(period)}`;
  if ("totalEarningsCents" in period)
    return `${formatMonth(period.completedMonth)}: ${formatCents(period.totalEarningsCents)} earnings, ${period.midCount} MIDs`;
  return `${formatMonth(period.completedMonth)}: ${formatCents(period.monthlyRecurringRevenueCents)}, ${period.midCount} MIDs${period.averageRevenuePerMidCents === null ? ", average unavailable" : `, ${formatCents(period.averageRevenuePerMidCents)} per MID`}`;
}
function TrajectoryInspection({ history }: { history: TrajectoryMonth[] }) {
  const chronological = [...history].reverse();
  const count = chronological.length;
  const [selected, setSelected] = useState(chronological.length - 1);
  const [hover, setHover] = useState<number | null>(null);
  const active = hover ?? selected;
  const current =
    chronological[active] ?? chronological[chronological.length - 1];
  const currentIsLatest = active === chronological.length - 1;
  const values = chronological.map((period) =>
    trajectoryAmount(period) === null
      ? null
      : Number(BigInt(trajectoryAmount(period)!)),
  );
  const scaleStep =
    "totalEarningsCents" in current || "cents" in current ? 50_000 : 1_000_000;
  const ceiling = Math.max(
    scaleStep,
    Math.ceil(
      Math.max(...values.filter((v): v is number => v !== null), 0) / scaleStep,
    ) * scaleStep,
  );
  const floor =
    Math.floor(
      Math.min(...values.filter((v): v is number => v !== null), 0) / scaleStep,
    ) * scaleStep;
  const width = 1000;
  const top = 12;
  const bottom = 150;
  const x = (index: number) => (index / Math.max(count - 1, 1)) * width;
  const y = (value: number) =>
    top + (1 - (value - floor) / (ceiling - floor)) * (bottom - top);
  const line = values
    .map((value, index) =>
      value === null
        ? ""
        : `${index === 0 || values[index - 1] === null ? "M" : "L"}${x(index).toFixed(1)} ${y(value).toFixed(1)}`,
    )
    .join(" ");
  const area = values.some((v) => v === null)
    ? ""
    : `${line} L ${width} ${y(0)} L 0 ${y(0)} Z`;

  return (
    <div className="flex flex-col">
      <div className="mb-6 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span
          className="text-[11.5px] tabular-nums"
          style={{
            color: currentIsLatest ? BX.moneySoft : BX.inkMeta,
            fontFamily: mono,
          }}
        >
          {formatMonth(trajectoryMonth(current), true)}
        </span>
        <span
          className="text-[22px] font-semibold tabular-nums"
          style={{
            fontFamily: mono,
            ...(currentIsLatest ? moneyGradientText : { color: BX.inkBody }),
          }}
        >
          {trajectoryAmount(current) === null
            ? "Not available"
            : "cents" in current
              ? residualUsd(
                  current.cents === null
                    ? null
                    : decimalText(fromCents(current.cents)),
                )
              : "revenue" in current
                ? residualUsd(current.revenue)
                : formatCents(trajectoryAmount(current)!)}
        </span>
        <span
          className="text-[12.5px] tabular-nums"
          style={{ color: BX.inkSoft, fontFamily: mono }}
        >
          {trajectoryContext(current)}
        </span>
      </div>
      <div className="relative w-full" style={{ paddingLeft: 34 }}>
        <span
          className="absolute left-0 text-[9.5px] tabular-nums"
          style={{ top: top - 6, color: BX.inkFaint, fontFamily: mono }}
        >
          {formatScaleCents(ceiling)}
        </span>
        <span
          className="absolute left-0 text-[9.5px] tabular-nums"
          style={{ top: bottom - 6, color: BX.inkFaint, fontFamily: mono }}
        >
          {formatScaleCents(floor)}
        </span>
        <div className="relative w-full" style={{ height: bottom + 22 }}>
          <svg
            viewBox={`0 0 ${width} ${bottom + 4}`}
            preserveAspectRatio="none"
            className="absolute inset-x-0 top-0 w-full"
            style={{ height: bottom + 4 }}
            aria-hidden
          >
            <defs>
              <linearGradient
                id="dashboard-trajectory-wash"
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="rgba(88,206,158,0.10)" />
                <stop offset="100%" stopColor="rgba(88,206,158,0)" />
              </linearGradient>
            </defs>
            <line
              x1="0"
              y1={y(0)}
              x2={width}
              y2={y(0)}
              stroke="rgba(158,186,200,0.14)"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
            <path d={area} fill="url(#dashboard-trajectory-wash)" />
            <path
              d={line}
              fill="none"
              stroke={BX.money}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {chronological.map((period, index) => {
            const isActive = index === active;
            const isSelected = index === selected;
            return (
              <button
                key={trajectoryMonth(period)}
                type="button"
                onMouseEnter={() => setHover(index)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(index)}
                onBlur={() => setHover(null)}
                onClick={() => setSelected(index)}
                aria-pressed={isSelected}
                aria-label={trajectoryLabel(period)}
                className="absolute top-0 flex h-full flex-col justify-end outline-none focus-visible:ring-2"
                style={{
                  left: `${(index / Math.max(count - 1, 1)) * 100}%`,
                  transform: "translateX(-50%)",
                  width: `${100 / count}%`,
                  ["--tw-ring-color" as string]: BX.money,
                }}
              >
                <span
                  className="absolute rounded-full transition-all duration-150"
                  style={{
                    left: "50%",
                    top: values[index] === null ? bottom : y(values[index]!),
                    visibility: values[index] === null ? "hidden" : "visible",
                    width: isActive ? 10 : 6,
                    height: isActive ? 10 : 6,
                    transform: "translate(-50%,-50%)",
                    background: isActive ? BX.money : "rgba(143,235,199,0.5)",
                    boxShadow: isActive
                      ? "0 0 14px 1px rgba(88,206,158,0.7)"
                      : "none",
                    border:
                      isSelected && !isActive
                        ? `1.5px solid ${BX.moneySoft}`
                        : "none",
                  }}
                />
                <span
                  className="mb-0 text-center text-[10.5px] tabular-nums"
                  style={{
                    color: isActive ? BX.inkBody : BX.inkMeta,
                    fontFamily: mono,
                  }}
                >
                  {formatMonth(trajectoryMonth(period), true).split(" ")[0]}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function MonthlyEarningsChapter({
  history,
  usable,
  rise,
}: {
  history: (DashboardEarningsMonth | PublishedPersonalMonth)[];
  usable?: number;
  rise: (delay: number) => CSSProperties;
}) {
  const [trajectoryOpen, setTrajectoryOpen] = useState(false);
  const latest = history[0];
  if (!latest) return null;
  const isResidual = "cents" in latest;
  const amount = isResidual
    ? residualUsd(
        latest.cents === null ? null : decimalText(fromCents(latest.cents)),
      )
    : formatCents(latest.totalEarningsCents);
  return (
    <Chapter
      usable={usable}
      labelId="agent-monthly-earnings"
      srText={trajectoryLabel(latest)}
    >
      <ChapterMarker
        label={
          history.some((p) => "cents" in p)
            ? "Earnings history"
            : "Historical Monthly Earnings"
        }
        rise={rise}
        right={
          <div className="flex flex-col items-end leading-tight">
            <span className="text-[12.5px]" style={{ color: BX.inkBody }}>
              {formatMonth(trajectoryMonth(latest))}
            </span>
            <span className="text-[11px]" style={{ color: BX.inkMeta }}>
              {isResidual
                ? trajectoryContext(latest)
                : "manual earnings period · undivided historical total"}
            </span>
          </div>
        }
      />
      <div className="mt-24 flex flex-col items-center">
        <div className="relative w-fit" style={rise(140)}>
          <div
            className="font-sans text-[clamp(64px,14vw,140px)] font-semibold leading-[0.82] tabular-nums"
            style={{ letterSpacing: "-0.045em", ...moneyGradientText }}
          >
            {amount}
          </div>
          <div className="mt-6 flex items-baseline justify-center gap-1.5">
            <span
              className="text-[15px] font-semibold tabular-nums"
              style={{ color: BX.inkBody, fontFamily: mono }}
            >
              {isResidual ? "Residual earnings" : latest.midCount}
            </span>
            <span className="text-[11px]" style={{ color: BX.inkSoft }}>
              {isResidual ? "Not payments" : "MIDs"}
            </span>
          </div>
        </div>
        {history.length > 1 ? (
          <>
            <div className="mt-12" style={rise(200)}>
              <DisclosureButton
                label={
                  history.length === 6
                    ? "Six-month trajectory"
                    : "Completed-month trajectory"
                }
                open={trajectoryOpen}
                onClick={() => setTrajectoryOpen((value) => !value)}
              />
            </div>
            {trajectoryOpen ? (
              <div className="mt-10 w-full">
                <TrajectoryInspection history={history} />
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </Chapter>
  );
}

function RealizedMrrChapter({
  publication,
  completedMonths,
  usable,
  rise,
}: {
  publication?: AdminDashboardModel["publication"];
  completedMonths: DashboardCompletedMonth[];
  usable?: number;
  rise: (delay: number) => CSSProperties;
}) {
  const [trajectoryOpen, setTrajectoryOpen] = useState(false);
  const approved = publication?.ok ? publication.value.company[0] : null;
  const latest = approved
    ? {
        completedMonth: approved.month,
        monthlyRecurringRevenueCents:
          approved.revenue === null
            ? "0"
            : roundCents(decimal(approved.revenue)),
        midCount: approved.mids,
        averageRevenuePerMidCents: null,
      }
    : (completedMonths[0] ?? null);
  const history: TrajectoryMonth[] = publication?.ok
    ? [...publication.value.company, ...completedMonths]
        .sort((a, b) => trajectoryMonth(b).localeCompare(trajectoryMonth(a)))
        .slice(0, 6)
    : completedMonths;
  const amount = approved
    ? residualUsd(approved.revenue)
    : latest
      ? formatCents(latest.monthlyRecurringRevenueCents)
      : "Not available";

  return (
    <Chapter
      usable={usable}
      labelId="dashboard-mrr"
      srText={
        latest
          ? approved
            ? `Two of Swords residual revenue for ${formatMonth(approved.month)}: ${amount}. ${trajectoryContext(approved)}`
            : `Monthly recurring revenue for ${formatMonth(latest.completedMonth)}: ${formatCents(latest.monthlyRecurringRevenueCents)} from ${latest.midCount} MIDs.${latest.averageRevenuePerMidCents === null ? " Average unavailable." : ` ${formatCents(latest.averageRevenuePerMidCents)} average revenue per MID.`}`
          : "Monthly recurring revenue is unavailable because no completed-month snapshot exists."
      }
    >
      <ChapterMarker
        label={
          approved ? "Two of Swords residual revenue" : "Monthly Recurring Revenue"
        }
        rise={rise}
        right={
          latest ? (
            <div className="flex flex-col items-end leading-tight">
              <span className="text-[12.5px]" style={{ color: BX.inkBody }}>
                {formatMonth(latest.completedMonth)}
              </span>
              <span className="text-[11px]" style={{ color: BX.inkMeta }}>
                {approved
                  ? `latest approved residual month · revision ${approved.revision}`
                  : "manual completed-month snapshot"}
              </span>
            </div>
          ) : null
        }
      />
      {latest ? (
        <div className="mt-24 flex w-full flex-col items-center [container-type:inline-size] [--annotation-space:184px] sm:mt-28 sm:[--annotation-space:288px]">
          <div className="relative w-fit" style={rise(140)}>
            <div
              className="font-sans text-[clamp(64px,14vw,176px)] font-semibold leading-[0.82] tabular-nums"
              style={{
                letterSpacing: "-0.045em",
                ...moneyGradientText,
                // Keep the pinned bracket/count composition inside the available
                // content width, including unavailable text and long signed values.
                ...(approved
                  ? {
                      fontSize:
                        approved.revenue === null
                          ? "clamp(28px, 7vw, 80px)"
                          : `min(clamp(64px, 14vw, 176px), calc((100cqw - var(--annotation-space)) * 1.6 / ${amount.length}))`,
                    }
                  : {}),
              }}
            >
              {amount}
            </div>
            <div
              className="absolute left-0 bottom-0 top-0 sm:-left-8"
              aria-hidden
            >
              <div
                className="relative h-full w-px"
                style={{ background: BX.moneyDim }}
              >
                <span
                  className="absolute left-0 top-0 h-px w-3"
                  style={{ background: BX.moneyDim }}
                />
                <span
                  className="absolute bottom-0 left-0 h-px w-3"
                  style={{ background: BX.moneyDim }}
                />
              </div>
              <div className="absolute right-2 top-1/2 flex -translate-y-1/2 flex-col items-end leading-none">
                <span
                  className="text-[13px] font-semibold tabular-nums sm:text-[16px]"
                  style={{ color: BX.inkBody, fontFamily: mono }}
                  aria-label={
                    !approved && latest.averageRevenuePerMidCents === null
                      ? "Average revenue per MID unavailable"
                      : undefined
                  }
                >
                  {approved
                    ? approved.mids
                    : latest.averageRevenuePerMidCents === null
                      ? "—"
                      : formatCents(latest.averageRevenuePerMidCents)}
                </span>
                <span
                  className="mt-1 whitespace-nowrap text-[10px] sm:text-[11.5px]"
                  style={{ color: BX.inkSoft }}
                >
                  {approved ? "processor MIDs" : "/ MID"}
                </span>
              </div>
            </div>
            <div className="absolute left-0 right-0 top-full mt-4" aria-hidden>
              <div
                className="relative h-px w-full"
                style={{ background: BX.moneyDim }}
              >
                <span
                  className="absolute left-0 top-0 h-3 w-px"
                  style={{ background: BX.moneyDim }}
                />
                <span
                  className="absolute right-0 top-0 h-3 w-px"
                  style={{ background: BX.moneyDim }}
                />
              </div>
              <div className="mt-3 flex items-baseline justify-center gap-1.5">
                <span
                  className="text-[16px] font-semibold tabular-nums"
                  style={{ color: BX.inkBody, fontFamily: mono }}
                >
                  {approved ? approved.businesses : latest.midCount}
                </span>
                <span className="text-[11.5px]" style={{ color: BX.inkSoft }}>
                  {approved ? "Merchant businesses" : "MIDs"}
                </span>
              </div>
            </div>
          </div>
          {approved && (
            <p
              className="mt-20 text-center text-[12px] leading-relaxed"
              style={{ color: BX.inkMeta }}
            >
              {approved.gateways} gateway accounts · Top-line revenue before
              Partner allocations.
              <br />
              Counts include selected source evidence, including unresolved and
              excluded accounts.
              <br />
              {approved.partial
                ? `Partial · ${approved.unknownCount} unavailable amounts · ${approved.excludedCount} excluded contributions/allocations · ${approved.excludedSourceCount} excluded sources. `
                : ""}
              Not payments. Partner earnings:{" "}
              {approved.earningsCents === null
                ? "Not available"
                : residualUsd(decimalText(fromCents(approved.earningsCents)))}
              .
            </p>
          )}
          {history.length > 1 ? (
            <>
              <div className="mt-24" style={rise(200)}>
                <DisclosureButton
                  label={
                    history.length === 6
                      ? "Six-month trajectory"
                      : "Completed-month trajectory"
                  }
                  open={trajectoryOpen}
                  onClick={() => setTrajectoryOpen((current) => !current)}
                />
              </div>
              {trajectoryOpen ? (
                <div className="mt-10 w-full">
                  <TrajectoryInspection history={history} />
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      ) : (
        <UnavailableHero
          title={
            publication && !publication.ok
              ? "Residual revenue unavailable"
              : "No completed-month snapshot"
          }
          body={
            publication && !publication.ok
              ? "Published authority could not be read. Refresh to try again."
              : "Monthly Recurring Revenue will appear when an authoritative completed period is available."
          }
          rise={rise}
        />
      )}
    </Chapter>
  );
}

function EstimatedMrrChapter({
  estimate,
  usable,
  rise,
}: {
  estimate: DashboardEstimatedMrr;
  usable?: number;
  rise: (delay: number) => CSSProperties;
}) {
  const value = formatCents(estimate.estimatedMonthlyRecurringRevenueCents);
  const headline = `${estimate.isLowerBound ? "≥ " : ""}${value}`;
  const delta = BigInt(estimate.deltaCents);
  const magnitude = formatCents(
    (delta < BigInt(0) ? -delta : delta).toString(),
  );
  // The model encodes its UTC reporting calendar day as midnight ISO, not an event.
  const comparisonDate = formatCalendarDate(
    estimate.comparisonDate.slice(0, 10),
    {
      month: "short",
      day: "numeric",
    },
  );
  const change =
    delta === BigInt(0)
      ? "$0 change"
      : `${delta > BigInt(0) ? "↑" : "↓"} ${estimate.isLowerBound ? "≥" : ""}${magnitude}`;
  const spokenChange =
    delta === BigInt(0)
      ? "No change"
      : `${estimate.isLowerBound ? "At least " : ""}${magnitude} ${delta > BigInt(0) ? "more" : "less"}`;

  return (
    <Chapter
      usable={usable}
      labelId="dashboard-estimated-mrr"
      srText={`${estimate.isLowerBound ? "At least " : ""}${value} estimated monthly recurring revenue added this month. ${spokenChange} versus ${comparisonDate}.`}
    >
      <ChapterMarker
        label={<span className="normal-case">eMRR ADDED THIS MONTH</span>}
        rise={rise}
      />
      <div className="mt-24 flex flex-col items-center sm:mt-28">
        <div className="flex items-baseline" style={rise(120)}>
          <span
            className={`whitespace-nowrap font-sans font-semibold leading-[0.85] tabular-nums ${headline.length > 8 ? "text-[clamp(36px,11vw,108px)]" : "text-[clamp(60px,10vw,108px)]"}`}
            style={{ letterSpacing: "-0.04em", color: BX.money }}
          >
            {headline}
          </span>
          <span
            className="ml-3 whitespace-nowrap text-[clamp(20px,3vw,30px)] font-normal"
            style={{ color: BX.inkSoft }}
          >
            / mo
          </span>
        </div>
        <p
          className="mt-7 text-center text-[15px]"
          style={{ color: BX.inkMeta, ...rise(180) }}
        >
          <span
            className="font-medium tabular-nums"
            style={{ color: BX.inkBody, fontFamily: mono }}
          >
            {change}
          </span>
          {` vs ${comparisonDate}`}
        </p>
      </div>
    </Chapter>
  );
}

type WaitingBucket = {
  key: "payline" | "merchant" | "unavailable";
  label: string;
  count: number;
  groups?: DashboardApplicationGroup[];
  applications?: DashboardApplicationRow[];
};

function WaitingOwnership({
  total,
  buckets,
  agent = false,
}: {
  total: number;
  buckets: WaitingBucket[];
  agent?: boolean;
}) {
  const [selected, setSelected] = useState<WaitingBucket["key"] | null>(null);
  const [hover, setHover] = useState<WaitingBucket["key"] | null>(null);
  const active = hover ?? selected;
  const visibleBuckets = buckets.filter((bucket) => bucket.count > 0);
  const showBar = !agent || visibleBuckets.length > 1;

  return (
    <div>
      <span
        className="font-sans text-[68px] font-semibold leading-[0.85] tabular-nums"
        style={{ letterSpacing: "-0.03em", color: BX.money }}
      >
        {total}
      </span>
      {total === 0 ? (
        <p className="mt-5 text-[15px]" style={{ color: BX.inkSoft }}>
          No current submitted Applications.
        </p>
      ) : (
        <>
          {showBar ? (
            <div
              className="mt-7 flex h-[66px] w-full overflow-hidden rounded-lg border"
              style={{
                background: "rgba(158,186,200,0.06)",
                borderColor: BX.hair,
              }}
              aria-hidden
            >
              {visibleBuckets.map((bucket, index) => (
                <button
                  key={bucket.key}
                  type="button"
                  tabIndex={-1}
                  onMouseEnter={() => setHover(bucket.key)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() =>
                    setSelected((current) =>
                      current === bucket.key ? null : bucket.key,
                    )
                  }
                  className="h-full cursor-pointer transition-all duration-300"
                  style={{
                    width: `${(bucket.count / total) * 100}%`,
                    minWidth: 2,
                    boxShadow:
                      index > 0 ? `inset 2px 0 0 ${BX.moneyEdge}` : undefined,
                    background:
                      active === bucket.key
                        ? index === 0
                          ? "rgba(88,206,158,0.85)"
                          : "rgba(143,235,199,0.98)"
                        : active
                          ? "rgba(88,206,158,0.12)"
                          : index === 0
                            ? "rgba(88,206,158,0.44)"
                            : "rgba(143,235,199,0.72)",
                  }}
                />
              ))}
            </div>
          ) : null}
          <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
            {visibleBuckets.map((bucket, index) => {
              const emphasized = active === bucket.key;
              const receded = active !== null && !emphasized;
              const right = index === visibleBuckets.length - 1 && index > 0;
              const dotColor = emphasized
                ? BX.moneySoft
                : receded
                  ? BX.inkFaint
                  : BX.money;
              const dot = (
                <span
                  className="h-1.5 w-1.5 rounded-full transition-colors"
                  style={{ background: dotColor }}
                  aria-hidden
                />
              );
              return (
                <button
                  key={bucket.key}
                  type="button"
                  onMouseEnter={() => setHover(bucket.key)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(bucket.key)}
                  onBlur={() => setHover(null)}
                  onClick={() =>
                    setSelected((current) =>
                      current === bucket.key ? null : bucket.key,
                    )
                  }
                  aria-pressed={selected === bucket.key}
                  aria-label={`${bucket.label}: ${bucket.count} ${bucket.count === 1 ? "Application" : "Applications"}`}
                  className={`flex min-w-[160px] cursor-pointer flex-col gap-2 rounded-md px-2.5 py-2 outline-none transition-colors focus-visible:ring-2 ${right ? "items-end text-right" : "items-start text-left"}`}
                  style={{ ["--tw-ring-color" as string]: BX.money }}
                >
                  <span
                    className="flex items-center gap-2 text-[11px] font-medium uppercase transition-colors"
                    style={{
                      color: emphasized
                        ? BX.inkBody
                        : receded
                          ? BX.inkFaint
                          : BX.inkMeta,
                      letterSpacing: "0.16em",
                    }}
                  >
                    {!right ? dot : null}
                    {bucket.label}
                    {right ? dot : null}
                  </span>
                  <span
                    className="text-[40px] font-semibold leading-[0.9] tabular-nums"
                    style={{
                      color: emphasized
                        ? BX.moneySoft
                        : receded
                          ? BX.inkFaint
                          : BX.money,
                    }}
                  >
                    {bucket.count}
                  </span>
                </button>
              );
            })}
          </div>
          {visibleBuckets.map((bucket) =>
            selected === bucket.key ? (
              agent ? (
                <FlatEvidence
                  key={bucket.key}
                  applications={bucket.applications ?? []}
                  register="submitted"
                  exitLabel={`Open ${bucket.count === 1 ? "this" : `these ${bucket.count}`} in Applications`}
                />
              ) : (
                <GroupedEvidence
                  key={bucket.key}
                  groups={bucket.groups ?? []}
                  register="submitted"
                  exitLabel={`Open ${bucket.count === 1 ? "this" : `these ${bucket.count}`} in Applications`}
                />
              )
            ) : null,
          )}
        </>
      )}
    </div>
  );
}

function PreSubmittedPopulation({
  total,
  groups,
  applications,
  agent = false,
}: {
  total: number;
  groups?: DashboardApplicationGroup[];
  applications?: DashboardApplicationRow[];
  agent?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(false);
  const active = open || hover;

  if (total === 0) {
    return (
      <div>
        <span
          className="text-[68px] font-semibold leading-[0.85] tabular-nums"
          style={{ color: BX.money }}
        >
          0
        </span>
        <p className="mt-5 text-[15px]" style={{ color: BX.inkSoft }}>
          No current Applications building toward submission.
        </p>
      </div>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        aria-expanded={open}
        aria-label={`${total} Applications building toward submission. ${open ? "Hide" : "Inspect"} the population.`}
        className="flex cursor-pointer items-end gap-4 rounded-lg text-left outline-none focus-visible:ring-2"
        style={{ ["--tw-ring-color" as string]: BX.money }}
      >
        <span
          className="text-[68px] font-semibold leading-[0.85] tabular-nums transition-colors"
          style={{ color: active ? BX.moneySoft : BX.money }}
        >
          {total}
        </span>
        <span className="flex items-center gap-2 pb-2">
          <span
            className="text-[14px] transition-colors"
            style={{ color: active ? BX.moneySoft : BX.inkSoft }}
          >
            building toward submission
          </span>
          <ChevronDown
            className="h-4 w-4 transition-transform duration-200"
            style={{
              color: active ? BX.moneySoft : BX.inkMeta,
              transform: open ? "rotate(180deg)" : "none",
            }}
            aria-hidden
          />
        </span>
      </button>
      {open ? (
        agent ? (
          <FlatEvidence
            applications={applications ?? []}
            register="created"
            exitLabel={`Open ${total === 1 ? "this" : `these ${total}`} in Applications`}
          />
        ) : (
          <GroupedEvidence
            groups={groups ?? []}
            register="created"
            exitLabel={`Open ${total === 1 ? "this" : `these ${total}`} in Applications`}
          />
        )
      ) : null}
    </div>
  );
}

function PartnersChapter({
  partners,
  usable,
  rise,
}: {
  partners: AdminDashboardModel["partners"];
  usable?: number;
  rise: (delay: number) => CSSProperties;
}) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(false);
  const active = open || hover;

  return (
    <Chapter
      usable={usable}
      labelId="dashboard-partners"
      srText={`${partners.newCount} new ${partners.newCount === 1 ? "Partner" : "Partners"} this month. Separately, ${partners.creatingCount} of ${partners.activeCount} current Partners created ${partners.applicationCount} Applications this month.`}
    >
      <ChapterMarker label="Partners" rise={rise} />
      <div className="mt-14" style={rise(120)}>
        <div className="flex items-baseline gap-3">
          <span
            className="text-[34px] font-semibold tabular-nums"
            style={{ color: BX.money }}
          >
            {partners.newCount}
          </span>
          <span className="text-[19px]" style={{ color: BX.inkBody }}>
            {partners.newCount === 1 ? "new Partner" : "new Partners"}
          </span>
        </div>
        <p className="mt-2 text-[14px]" style={{ color: BX.inkSoft }}>
          <span
            className="font-semibold tabular-nums"
            style={{ color: BX.inkBody, fontFamily: mono }}
          >
            {partners.newPartnerApplicationCount}
          </span>{" "}
          Applications created
        </p>
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          onFocus={() => setHover(true)}
          onBlur={() => setHover(false)}
          aria-expanded={open}
          aria-label={`${partners.creatingCount} of ${partners.activeCount} current Partners created ${partners.applicationCount} Applications this month. ${open ? "Hide" : "Inspect"} the Partners and what they created.`}
          className="mt-14 flex cursor-pointer flex-col rounded-lg text-left outline-none transition-colors focus-visible:ring-2"
          style={{ ["--tw-ring-color" as string]: BX.money }}
        >
          <span className="flex items-baseline gap-3">
            <span
              className="text-[34px] font-semibold tabular-nums transition-colors"
              style={{ color: active ? BX.moneySoft : BX.money }}
            >
              {partners.creatingCount}
            </span>
            <span
              className="text-[19px] transition-colors"
              style={{ color: active ? BX.ink : BX.inkBody }}
            >
              of {partners.activeCount} Partners
            </span>
          </span>
          <span className="mt-2 flex items-center gap-2">
            <span
              className="text-[16px] transition-colors"
              style={{ color: active ? BX.moneySoft : BX.inkSoft }}
            >
              <span
                className="font-semibold tabular-nums"
                style={{
                  color: active ? BX.moneySoft : BX.inkBody,
                  fontFamily: mono,
                }}
              >
                {partners.applicationCount}
              </span>{" "}
              Applications created this month
            </span>
            <ChevronDown
              className="h-4 w-4 transition-transform duration-200"
              style={{
                color: active ? BX.moneySoft : BX.inkMeta,
                transform: open ? "rotate(180deg)" : "none",
              }}
              aria-hidden
            />
          </span>
        </button>
        {open ? (
          <div className="mt-8">
            {partners.activity.map((partner) => (
              <div
                key={partner.id}
                className="py-3"
                style={{ borderTop: `1px solid ${BX.hair}` }}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span
                    className="text-[15px] font-semibold"
                    style={{ color: BX.ink }}
                  >
                    {partner.name}
                  </span>
                  <span className="text-[11px]" style={{ color: BX.inkFaint }}>
                    {partner.applications.length}{" "}
                    {partner.applications.length === 1
                      ? "Application"
                      : "Applications"}
                  </span>
                </div>
                <div
                  className="ml-1 mt-2 flex flex-col pl-4 sm:pl-6"
                  style={{ borderLeft: `1px solid ${BX.hair}` }}
                >
                  {partner.applications.map((application) => (
                    <ApplicationRow
                      key={application.id}
                      application={application}
                      register="created"
                    />
                  ))}
                </div>
              </div>
            ))}
            <OperationalExit label="Open Applications" />
          </div>
        ) : null}
      </div>
    </Chapter>
  );
}

function AdminDashboard({
  model,
  usable,
  rise,
}: {
  model: AdminDashboardModel;
  usable?: number;
  rise: (delay: number) => CSSProperties;
}) {
  const completedCount = model.submitted.unavailable.reduce(
    (count, group) => count + group.applications.length,
    0,
  );

  return (
    <>
      <RealizedMrrChapter
        publication={model.publication}
        completedMonths={model.completedMonths}
        usable={usable}
        rise={rise}
      />
      <EstimatedMrrChapter
        estimate={model.estimatedMrr}
        usable={usable}
        rise={rise}
      />
      <Chapter
        usable={usable}
        labelId="dashboard-submitted"
        srText={`${model.submitted.total} submitted Applications. Waiting on Two of Swords: ${model.submitted.payline.reduce((count, group) => count + group.applications.length, 0)}. Waiting on Merchant: ${model.submitted.merchant.reduce((count, group) => count + group.applications.length, 0)}.${completedCount > 0 ? ` Completed: ${completedCount}.` : ""}`}
      >
        <ChapterMarker label="Submitted Applications" rise={rise} />
        <div className="mt-14" style={rise(120)}>
          <WaitingOwnership
            total={model.submitted.total}
            buckets={[
              {
                key: "payline",
                label: "Two of Swords",
                count: model.submitted.payline.reduce(
                  (count, group) => count + group.applications.length,
                  0,
                ),
                groups: model.submitted.payline,
              },
              {
                key: "merchant",
                label: "Merchant",
                count: model.submitted.merchant.reduce(
                  (count, group) => count + group.applications.length,
                  0,
                ),
                groups: model.submitted.merchant,
              },
              {
                key: "unavailable",
                label: "Completed",
                count: completedCount,
                groups: model.submitted.unavailable,
              },
            ]}
          />
        </div>
      </Chapter>
      <Chapter
        usable={usable}
        labelId="dashboard-pre-submitted"
        srText={`${model.preSubmitted.total} Applications building toward submission.`}
      >
        <ChapterMarker
          label="Pre-Submitted Applications"
          rise={rise}
        />
        <div className="mt-14" style={rise(120)}>
          <PreSubmittedPopulation
            total={model.preSubmitted.total}
            groups={model.preSubmitted.groups}
          />
        </div>
      </Chapter>
      <PartnersChapter partners={model.partners} usable={usable} rise={rise} />
    </>
  );
}

function UnavailableHero({
  title,
  body,
  rise,
}: {
  title: string;
  body: string;
  rise: (delay: number) => CSSProperties;
}) {
  return (
    <div className="mt-20 flex flex-col items-center text-center sm:mt-24">
      <span
        className="text-[clamp(72px,12vw,140px)] font-semibold leading-[0.82]"
        style={{ color: BX.money, ...rise(120) }}
        aria-hidden
      >
        —
      </span>
      <h3
        className="mt-8 text-[24px] font-semibold"
        style={{ color: BX.ink, ...rise(170) }}
      >
        {title}
      </h3>
      <p
        className="mt-4 max-w-[520px] text-[15px] leading-relaxed"
        style={{ color: BX.inkSoft, ...rise(220) }}
      >
        {body}
      </p>
    </div>
  );
}

function PathStep({
  number,
  title,
  description,
  status = "upcoming",
  tag,
}: {
  number: string;
  title: ReactNode;
  description: string;
  status?: "upcoming" | "active" | "done";
  tag?: string;
}) {
  return (
    <li className="flex gap-4">
      <span
        className="mt-px flex h-5 w-5 shrink-0 items-center justify-center"
        aria-hidden
      >
        {status === "done" ? (
          <Check
            className="h-4 w-4"
            strokeWidth={2.5}
            style={{ color: BX.money }}
          />
        ) : status === "active" ? (
          <span
            className="flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold"
            style={{
              background: BX.money,
              color: BX.actionInk,
              fontFamily: mono,
            }}
          >
            {number}
          </span>
        ) : (
          <span
            className="text-[12px] font-semibold"
            style={{ color: BX.money, fontFamily: mono }}
          >
            {number}
          </span>
        )}
      </span>
      <div className="flex flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2.5">
          <span
            className="text-[14px] font-medium"
            style={{
              color:
                status === "active"
                  ? BX.ink
                  : status === "done"
                    ? BX.inkMeta
                    : BX.inkBody,
            }}
          >
            {title}
          </span>
          {tag ? (
            <span
              className="text-[10px] font-semibold uppercase"
              style={{ color: BX.moneySoft, letterSpacing: "0.1em" }}
            >
              {tag}
            </span>
          ) : null}
        </span>
        <span
          className="text-[13px] leading-relaxed"
          style={{ color: BX.inkMeta }}
        >
          {description}
        </span>
      </div>
    </li>
  );
}

function CreateAction({ label }: { label: string }) {
  const [active, setActive] = useState(false);

  return (
    <NewApplicationButton
      className="group inline-flex items-center gap-2.5 rounded-lg px-6 py-3.5 text-[14px] font-semibold outline-none transition-[box-shadow,transform,background-image] duration-200 ease-out hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-offset-2"
      style={{
        backgroundImage: active
          ? `linear-gradient(135deg, ${BX.heroTop} 0%, ${BX.moneySoft} 55%, ${BX.money} 100%)`
          : `linear-gradient(135deg, ${BX.moneySoft} 0%, ${BX.money} 62%)`,
        color: BX.actionInk,
        boxShadow: active
          ? "0 1px 0 0 rgba(255,255,255,0.30) inset, 0 16px 40px -12px rgba(88,206,158,0.85)"
          : "0 1px 0 0 rgba(255,255,255,0.22) inset, 0 10px 26px -12px rgba(88,206,158,0.55)",
        ["--tw-ring-color" as string]: BX.moneySoft,
        ["--tw-ring-offset-color" as string]: BX.ground,
      }}
      onMouseEnter={() => setActive(true)}
      onMouseLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
    >
      <span>{label}</span>
      <ChevronRight
        className="h-4 w-4 transition-transform group-hover:translate-x-1 group-focus-visible:translate-x-1"
        aria-hidden
      />
    </NewApplicationButton>
  );
}

function FirstMerchantOrientation({
  submitted,
  incentive,
  usable,
  rise,
}: {
  submitted: boolean;
  incentive: Extract<AgentDashboardIncentive, { status: "eligible" }>;
  usable?: number;
  rise: (delay: number) => CSSProperties;
}) {
  const eligibleThrough = formatEligibilityDate(incentive.eligibleThrough);

  return (
    <Chapter
      usable={usable}
      labelId="agent-first-merchant"
      srText={
        submitted
          ? `$300 opportunity for your first approved Merchant. Eligible through ${eligibleThrough}. Your submitted Applications are below.`
          : `$300 opportunity for your first approved Merchant. Eligible through ${eligibleThrough}. Finish and submit your Application.`
      }
    >
      <header className="flex items-baseline gap-3" style={rise(0)}>
        <span
          className="h-1.5 w-1.5 rounded-full"
          style={{ background: BX.money }}
          aria-hidden
        />
        <span
          className="text-[12px] font-medium uppercase"
          style={{ color: BX.inkMeta, letterSpacing: "0.18em" }}
        >
          First Merchant
        </span>
      </header>
      <h3
        className="mt-14 max-w-[560px] text-balance text-[34px] font-semibold leading-[1.05]"
        style={{ color: BX.ink, letterSpacing: "-0.025em", ...rise(90) }}
      >
        {submitted
          ? "Your first Merchant is in review"
          : "Finish what you've started"}
      </h3>
      <p
        className="mt-5 max-w-[480px] text-[15px] leading-relaxed"
        style={{ color: BX.inkSoft, ...rise(150) }}
      >
        {submitted
          ? "Everything's submitted. Keep the work moving toward your first approved Merchant."
          : "You've made a start. Submit when you're ready to bring your first Merchant on board."}
      </p>
      <div
        className="mt-14 max-w-[520px] border-t pt-8"
        style={{ borderColor: BX.hair, ...rise(240) }}
      >
        <p
          className="mb-7 text-[11px] font-medium uppercase"
          style={{ color: BX.inkFaint, letterSpacing: "0.18em" }}
        >
          What happens next
        </p>
        <ol className="flex flex-col gap-6">
          <PathStep
            number="1"
            status={submitted ? "done" : "active"}
            tag={submitted ? undefined : "In progress"}
            title="Submit an Application"
            description={
              submitted
                ? "Submitted and moving forward."
                : "Finish and submit below."
            }
          />
          <PathStep
            number="2"
            status={submitted ? "active" : "upcoming"}
            tag={submitted ? "In review" : undefined}
            title={
              <>
                First approved Merchant — earn{" "}
                <span className="font-semibold" style={{ color: BX.money }}>
                  $300
                </span>
              </>
            }
            description={`A one-time reward for your first approved Merchant. Eligible through ${eligibleThrough}.`}
          />
          <PathStep
            number="3"
            title="Keep building your book"
            description="Create the next Application when you're ready for another Merchant."
          />
        </ol>
      </div>
      <p
        className="mt-10 text-[13px]"
        style={{ color: BX.inkMeta, ...rise(320) }}
      >
        {submitted
          ? "Your submitted Applications are below."
          : "Your Applications are below."}
      </p>
    </Chapter>
  );
}

function ActionOnlyAgent({
  restart,
  incentive,
  usable,
  rise,
}: {
  restart: boolean;
  incentive: AgentDashboardIncentive;
  usable?: number;
  rise: (delay: number) => CSSProperties;
}) {
  const eligibleThrough =
    incentive.status === "eligible"
      ? formatEligibilityDate(incentive.eligibleThrough)
      : null;
  const firstApplicationHeading =
    incentive.status === "achieved"
      ? "Keep building your book"
      : "Bring on your first Merchant";

  return (
    <Chapter
      usable={usable}
      labelId="agent-action"
      srText={`${restart ? "All caught up. Create another Application." : `${firstApplicationHeading}. Create your first Application.`}${eligibleThrough ? ` $300 opportunity for your first approved Merchant. Eligible through ${eligibleThrough}.` : ""}`}
    >
      <header className="flex items-baseline gap-3" style={rise(0)}>
        <span
          className="h-1.5 w-1.5 rounded-full"
          style={{ background: BX.money }}
          aria-hidden
        />
        <span
          className="text-[12px] font-medium uppercase"
          style={{ color: BX.inkMeta, letterSpacing: "0.18em" }}
        >
          {restart ? "All caught up" : "Get Started"}
        </span>
      </header>
      <h3
        className="mt-14 max-w-[580px] text-balance text-[clamp(36px,5vw,44px)] font-semibold leading-[1.03]"
        style={{ color: BX.ink, letterSpacing: "-0.03em", ...rise(90) }}
      >
        {restart
          ? "Your pipeline's clear — ready for the next"
          : firstApplicationHeading}
      </h3>
      <p
        className="mt-5 max-w-[460px] text-[15px] leading-relaxed"
        style={{ color: BX.inkSoft, ...rise(150) }}
      >
        {restart
          ? "You've cleared every current Application. Line up your next Merchant whenever you're ready."
          : incentive.status === "achieved"
            ? "Create an Application when you're ready to grow your book."
            : "Create and submit an Application to start bringing a Merchant on board."}
      </p>
      <div className="mt-9" style={rise(210)}>
        <CreateAction
          label={
            restart
              ? "Create another Application"
              : "Create your first Application"
          }
        />
      </div>
      {eligibleThrough ? (
        <div
          className="mt-16 max-w-[520px] border-t pt-8"
          style={{ borderColor: BX.hair, ...rise(300) }}
        >
          <p
            className="mb-7 text-[11px] font-medium uppercase"
            style={{ color: BX.inkFaint, letterSpacing: "0.18em" }}
          >
            What happens next
          </p>
          <ol className="flex flex-col gap-6">
            <PathStep
              number="1"
              status={restart ? "active" : "upcoming"}
              tag={restart ? "Ready" : undefined}
              title={
                restart ? "Submit another Application" : "Submit an Application"
              }
              description={
                restart
                  ? "Create and submit the next Application in your book."
                  : "Create and submit an Application for your Merchant."
              }
            />
            <PathStep
              number="2"
              title={
                <>
                  First approved Merchant — earn{" "}
                  <span className="font-semibold" style={{ color: BX.money }}>
                    $300
                  </span>
                </>
              }
              description={`A one-time reward for your first approved Merchant. Eligible through ${eligibleThrough}.`}
            />
            <PathStep
              number="3"
              title="Keep building your book"
              description="Create the next Application when you're ready for another Merchant."
            />
          </ol>
        </div>
      ) : null}
    </Chapter>
  );
}

function PersonalEarnings({ model }: { model: AgentDashboardModel }) {
  const publication = model.publication;
  if (!publication) return null;
  const residual = publication.ok ? publication.value.residual : null;
  const entitled = publication.ok && publication.value.hasResidualEntitlement;
  const bonus = model.bonus;
  return (
    <section
      aria-labelledby="your-earnings"
      className="flex flex-col gap-5 py-12"
      style={{ color: BX.inkBody }}
    >
      <h2 id="your-earnings" className="text-[17px] font-medium">
        Your earnings
      </h2>
      <p className="text-[13px]" style={{ color: BX.inkMeta }}>
        Amounts earned. Not payments.
      </p>
      {!publication.ok && (
        <p role="status">
          Residual earnings unavailable. Refresh to try again.
        </p>
      )}
      {entitled && (
        <div
          className="flex flex-wrap items-baseline justify-between gap-3 border-b pb-5"
          style={{ borderColor: BX.hair }}
        >
          <div>
            <h3 className="text-[15px] font-medium">Residual earnings</h3>
            <p className="mt-1 text-[12px]" style={{ color: BX.inkMeta }}>
              {publication.value.latestMonth
                ? `${formatMonth(publication.value.latestMonth)} · approved residuals`
                : "No residual month approved yet."}
            </p>
          </div>
          <div className="text-right">
            <p
              className="text-[24px] font-semibold tabular-nums"
              style={{ color: BX.money }}
            >
              {residualUsd(
                residual?.cents == null
                  ? null
                  : decimalText(fromCents(residual.cents)),
              )}
            </p>
            {residual && residual.availability !== "known" && (
              <p className="text-[12px]" style={{ color: BX.inkMeta }}>
                {residual.availability === "partial"
                  ? "Known residual earnings · Partial"
                  : residual.availability === "excluded"
                    ? "Excluded"
                    : "Not available"}
              </p>
            )}
          </div>
        </div>
      )}
      <div
        className="flex flex-wrap items-baseline justify-between gap-3 border-b pb-5"
        style={{ borderColor: BX.hair }}
      >
        <div>
          <h3 className="text-[15px] font-medium">Bonus</h3>
          <p className="mt-1 text-[12px]" style={{ color: BX.inkMeta }}>
            {bonus?.ok
              ? bonus.value
                ? `${formatMonth(bonus.value.month)} · bonus`
                : "No bonus published yet."
              : "Bonus unavailable. Refresh to try again."}
          </p>
        </div>
        {bonus?.ok && bonus.value && (
          <p
            className="text-[24px] font-semibold tabular-nums"
            style={{ color: BX.money }}
          >
            {formatBonusCents(bonus.value.cents)}
          </p>
        )}
      </div>
    </section>
  );
}

function AgentDashboard({
  model,
  usable,
  rise,
}: {
  model: AgentDashboardModel;
  usable?: number;
  rise: (delay: number) => CSSProperties;
}) {
  const hasMerchant = model.merchantCount > 0;
  const earningsHistory = [
    ...model.earningsMonths,
    ...(model.publication?.ok ? model.publication.value.residualHistory : []),
  ]
    .sort((a, b) => trajectoryMonth(b).localeCompare(trajectoryMonth(a)))
    .slice(0, 6);
  const hasEarningsHistory = earningsHistory.length > 0;
  const hasSubmitted = model.submitted.total > 0;
  const hasPreSubmitted = model.preSubmitted.total > 0;
  const eligibleIncentive =
    model.incentive.status === "eligible" ? model.incentive : null;

  return (
    <>
      <PersonalEarnings model={model} />
      {hasEarningsHistory ? (
        <MonthlyEarningsChapter
          history={earningsHistory}
          usable={usable}
          rise={rise}
        />
      ) : null}
      <EstimatedMrrChapter
        estimate={model.estimatedMrr}
        usable={usable}
        rise={rise}
      />
      {!hasMerchant &&
      eligibleIncentive &&
      (hasSubmitted || hasPreSubmitted) ? (
        <FirstMerchantOrientation
          submitted={hasSubmitted}
          incentive={eligibleIncentive}
          usable={usable}
          rise={rise}
        />
      ) : null}
      {hasSubmitted ? (
        <Chapter
          usable={usable}
          labelId="agent-submitted"
          srText={`${model.submitted.total} submitted Applications in your book.`}
        >
          <ChapterMarker
            label="Submitted Applications"
            rise={rise}
          />
          <div className="mt-14" style={rise(120)}>
            <WaitingOwnership
              agent
              total={model.submitted.total}
              buckets={[
                {
                  key: "payline",
                  label: "Waiting on Two of Swords",
                  count: model.submitted.payline.length,
                  applications: model.submitted.payline,
                },
                {
                  key: "merchant",
                  label: "Waiting on Merchant",
                  count: model.submitted.merchant.length,
                  applications: model.submitted.merchant,
                },
                {
                  key: "unavailable",
                  label: "Completed",
                  count: model.submitted.unavailable.length,
                  applications: model.submitted.unavailable,
                },
              ]}
            />
          </div>
        </Chapter>
      ) : null}
      {hasPreSubmitted ? (
        <Chapter
          usable={usable}
          labelId="agent-pre-submitted"
          srText={`${model.preSubmitted.total} Applications in your book building toward submission.`}
        >
          <ChapterMarker
            label="Pre-Submitted Applications"
            rise={rise}
          />
          <div className="mt-14" style={rise(120)}>
            <PreSubmittedPopulation
              agent
              total={model.preSubmitted.total}
              applications={model.preSubmitted.applications}
            />
          </div>
        </Chapter>
      ) : null}
      {!hasMerchant && !hasSubmitted && !hasPreSubmitted ? (
        <ActionOnlyAgent
          restart={model.lifecycleState === "restart"}
          incentive={model.incentive}
          usable={usable}
          rise={rise}
        />
      ) : null}
    </>
  );
}

export function CanonicalDashboard({
  readModel,
}: {
  readModel: CanonicalDashboardModel;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const usable = useUsableHeight(rootRef);
  const { shown, reduced } = useMountFade();
  const rise = (delay: number): CSSProperties =>
    reduced
      ? {}
      : {
          opacity: shown ? 1 : 0,
          transform: shown ? "translateY(0)" : "translateY(10px)",
          transition: `opacity 700ms cubic-bezier(0.22,0.61,0.36,1) ${delay}ms, transform 700ms cubic-bezier(0.22,0.61,0.36,1) ${delay}ms`,
        };

  return (
    <div ref={rootRef} className="min-h-full" style={{ background: BX.ground }}>
      <div className="mx-auto w-full max-w-[1080px] px-5 sm:px-8 lg:px-12">
        {readModel.kind === "admin" ? (
          <AdminDashboard model={readModel} usable={usable} rise={rise} />
        ) : (
          <AgentDashboard model={readModel} usable={usable} rise={rise} />
        )}
      </div>
    </div>
  );
}
