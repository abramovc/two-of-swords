"use client";

import { ChevronRight } from "lucide-react";
import { difference as diff } from "@/modules/residuals/results-presentation";
import type { Comparison } from "@/modules/residuals/month-workspace-presentation";
import {
  eyebrowClass,
  focusRing,
} from "@/components/partners/pinned/term-controls";
import { usd } from "@/modules/residuals/results-presentation";
import type { AdminCompleteness } from "@/modules/residuals/overview-contracts";
import { cn } from "@/lib/utils";

const signedUsd = (v: string) =>
  v.startsWith("-")
    ? `−${usd(v.slice(1))}`
    : /^0(\.0+)?$/.test(v)
      ? usd("0")
      : `+${usd(v)}`;
const signedCount = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

export const linkButton = cn(
  "inline-flex items-center gap-1 rounded-sm text-[13px] font-medium text-[#0F766E] hover:text-[#0B5F58]",
  focusRing,
);

type Measure = {
  label: string;
  value: string;
  qualifier?: string;
  change: string | null;
  action?: React.ReactNode;
};

export function MonthResults({
  revenue,
  revenueQualifier,
  earnings,
  earningsQualifier,
  notAllocated,
  processorMids,
  completeness,
  current,
  comparison,
  onOpenPartners,
  links,
}: {
  revenue: string | null;
  revenueQualifier: string;
  earnings: string | null;
  earningsQualifier: string;
  notAllocated: string | null;
  processorMids: number;
  completeness: AdminCompleteness;
  /** Calculation freshness is independent of metric completeness. */
  current: boolean;
  comparison: Comparison | null;
  onOpenPartners: (() => void) | null;
  links: React.ReactNode;
}) {
  const f =
    comparison && comparison.kind !== "none" ? comparison.figures : null;
  const comparable = (metric: "revenue" | "earnings" | "processorAccounts") =>
    current &&
    comparison &&
    comparison.kind !== "none" &&
    !completeness[metric].partial &&
    !comparison.completeness[metric].partial;
  const money = (
    metric: "revenue" | "earnings",
    cur: string | null,
    prev: string | null | undefined,
  ) =>
    comparable(metric) && f && cur !== null && prev != null
      ? signedUsd(diff(cur, prev)!)
      : null;
  const measures: Measure[] = [
    {
      label: "Two of Swords residual revenue",
      value: usd(revenue),
      qualifier: revenueQualifier,
      change: money("revenue", revenue, f?.revenue),
    },
    {
      label: "Partner earnings",
      value: usd(earnings),
      qualifier: earningsQualifier,
      change: money("earnings", earnings, f?.earnings),
      action: onOpenPartners && (
        <button
          type="button"
          className={linkButton}
          onClick={onOpenPartners}
          aria-haspopup="dialog"
        >
          View by Partner
          <ChevronRight className="size-3.5" aria-hidden />
        </button>
      ),
    },
    ...(notAllocated
      ? [
          {
            label: "Not allocated",
            value: usd(notAllocated),
            qualifier: "Known revenue · allocation excluded",
            change: null,
          },
        ]
      : []),
    {
      label: "Processor MIDs",
      value: String(processorMids),
      qualifier: "Gateways counted separately",
      change:
        comparable("processorAccounts") && f && f.processorMids !== null
          ? signedCount(processorMids - f.processorMids)
          : null,
    },
  ];
  const provisional = comparison?.kind === "provisional";

  return (
    <section
      aria-labelledby="month-results-title"
      className="flex flex-col gap-4 border-t border-[#C9D1DB] pt-5"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
        <h2
          id="month-results-title"
          className="text-[16px] font-medium text-[#172033]"
        >
          Results
        </h2>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          {links}
        </div>
      </div>

      <dl className="grid grid-cols-1 gap-x-10 gap-y-5 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]">
        {measures.map((m) => (
          <div key={m.label} className="flex flex-col gap-1">
            <dt className={eyebrowClass}>{m.label}</dt>
            <dd className="flex flex-col gap-0.5">
              <span className="text-[20px] font-medium leading-tight tabular-nums text-[#172033]">
                {m.value}
              </span>
              {m.qualifier && (
                <span className="text-[12px] text-[#66727F]">
                  {m.qualifier}
                </span>
              )}
              {m.change !== null && (
                <span
                  className={cn(
                    "text-[12px] tabular-nums",
                    provisional ? "text-[#B45309]" : "text-[#3A4655]",
                  )}
                >
                  {m.change} vs {comparison!.label}
                  {provisional && (
                    <span className="sr-only"> (provisional)</span>
                  )}
                </span>
              )}
              {m.action && <span className="pt-1">{m.action}</span>}
            </dd>
          </div>
        ))}
      </dl>

      {comparison && (
        <p className="text-pretty text-[12px] leading-relaxed text-[#66727F]">
          {comparison.kind === "none" ? (
            <>No change shown: {comparison.reason}</>
          ) : comparison.kind === "provisional" ? (
            <>
              <span className="font-medium text-[#B45309]">
                Provisional comparison.
              </span>{" "}
              Changes are against {comparison.label} {comparison.basis}, which
              isn&apos;t approved.
            </>
          ) : (
            <>
              Changes are against {comparison.label}, {comparison.basis}.
            </>
          )}
        </p>
      )}
    </section>
  );
}
