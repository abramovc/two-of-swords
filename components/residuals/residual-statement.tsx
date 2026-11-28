"use client";

import Link from "next/link";
import { windowSources } from "@/modules/residuals/overview-format";
import { Fragment, useState, type ReactNode } from "react";
import { Info } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatMonth, monthHref } from "@/modules/residuals/intake-contracts";
import type { AdminOverviewMonth as MonthTotals } from "@/modules/residuals/overview-contracts";
import { OverviewAmount, OverviewMom } from "./overview-values";
import {
  eyebrowClass,
  focusRing,
} from "@/components/partners/pinned/term-controls";
import { cn } from "@/lib/utils";

type Measure = "revenue" | "earnings" | "profit" | "accounts";
type SourceKind = "processor" | "gateway";
const labelCell =
  "sticky left-0 z-10 bg-white py-2.5 pr-4 pl-3 text-left font-normal";
const labelColumn = "w-40 sm:w-52";
const valueCell =
  "px-3 py-2.5 text-right align-top tabular-nums whitespace-nowrap";
const draftTint = (m: MonthTotals) =>
  m.status === "draft" ? "bg-[#F4FAF9]" : "";

const tableClass =
  "w-full min-w-[56rem] table-fixed border-collapse text-[14px] text-[#172033]";

export const PROFIT_TIP =
  "Profit is Revenue minus Partner earnings. Partner earnings already include signed monthly adjustments.";

/** Both tables share these widths so month columns, values and the draft tint line up. */
function StatementColumns({ months }: { months: MonthTotals[] }) {
  return (
    <colgroup>
      <col className={labelColumn} />
      {months.map((m) => (
        <col key={m.id} />
      ))}
    </colgroup>
  );
}

export function InfoTip({ label, text }: { label: string; text: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className={cn(
            "inline-flex size-4 items-center justify-center rounded-sm text-[#9AA5B1] hover:text-[#0F766E]",
            focusRing,
          )}
        >
          <Info className="size-3.5" aria-hidden />
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        className="max-w-64 text-left text-[12px] leading-relaxed"
      >
        {text}
      </TooltipContent>
    </Tooltip>
  );
}

const MEASURES: { id: Measure; label: string }[] = [
  { id: "revenue", label: "Revenue" },
  { id: "earnings", label: "Partner earnings" },
  { id: "profit", label: "Profit" },
  { id: "accounts", label: "Accounts" },
];

export function ResidualStatement({ months }: { months: MonthTotals[] }) {
  return (
    <div className="flex flex-col gap-10">
      <SummaryTable months={months} />
      <SourceTable months={months} />
    </div>
  );
}

export function StatusLine({ month: m }: { month: MonthTotals }) {
  if (m.status === "approved")
    return <span className="text-[#0F766E]">Approved</span>;
  if (m.status === "reopened")
    return (
      <span
        className="text-[#B45309]"
        title="Figures are from the published revision. A newer draft is in progress."
      >
        Changes in progress
      </span>
    );
  if (m.status === "not-started")
    return <span className="text-[#66727F]">Not started</span>;
  return <span className="text-[#B45309]">Draft</span>;
}

function MonthHeads({ months }: { months: MonthTotals[] }) {
  return (
    <>
      {months.map((m) => {
        const label = formatMonth(m.id);
        return (
          <th
            key={m.id}
            scope="col"
            className={cn(
              "px-3 pt-3 pb-2.5 text-right align-bottom font-normal whitespace-nowrap",
              draftTint(m),
            )}
          >
            <span className="flex flex-col items-end gap-0.5">
              {m.status !== "not-started" ? (
                <Link
                  href={monthHref(m.id)}
                  className={cn(
                    "rounded-sm text-[14px] font-medium text-[#172033] underline decoration-[#C9D1DB] underline-offset-4 hover:decoration-[#0F766E]",
                    focusRing,
                  )}
                >
                  {label}
                </Link>
              ) : (
                <span className="text-[14px] font-medium text-[#172033]">
                  {label}
                </span>
              )}
              <span className="text-[12px] whitespace-nowrap">
                <StatusLine month={m} />
              </span>
              {m.status !== "not-started" && (
                <span className="whitespace-normal text-[12px] text-[#66727F]">
                  {m.received} of {m.expected} files
                </span>
              )}
            </span>
          </th>
        );
      })}
    </>
  );
}

type SummaryLine = {
  label: string;
  value: (t: MonthTotals, index: number, months: MonthTotals[]) => ReactNode;
  strong?: boolean;
  tip?: string;
};

const amount = (value: string | null, m: MonthTotals) => (
  <OverviewAmount
    value={value}
    unavailable={
      m.status === "draft" && !m.current
        ? "Recalculation required"
        : "Not available"
    }
  />
);
const MONEY_LINES: SummaryLine[] = [
  { label: "Revenue", value: (t) => amount(t.revenue, t) },
  {
    label: "Partner earnings",
    value: (t) => amount(t.earnings, t),
  },
  {
    label: "Profit",
    strong: true,
    tip: PROFIT_TIP,
    value: (t, i, months) => (
      <>
        {amount(t.profit, t)}
        <OverviewMom
          now={t.profit}
          before={months[i - 1]?.profit}
          partial={
            t.completeness.profit.partial ||
            months[i - 1]?.completeness.profit.partial
          }
          provisional={
            t.status === "draft" || months[i - 1]?.status === "draft"
          }
        />
      </>
    ),
  },
];
const count = (n: number | null) =>
  n === null ? <Muted>Not available</Muted> : n.toLocaleString("en-US");
const revenueBandCount = (n: number | null) => <>{count(n)}</>;
const MERCHANT_LINES: SummaryLine[] = [
  {
    label: "Merchants",
    value: (t, i, months) => (
      <>
        {count(t.merchants)}

        <OverviewMom
          now={t.merchants?.toString() ?? null}
          before={months[i - 1]?.merchants?.toString()}
          partial={
            t.completeness.merchants.partial ||
            months[i - 1]?.completeness.merchants.partial
          }
          provisional={
            t.status === "draft" || months[i - 1]?.status === "draft"
          }
        />
      </>
    ),
  },
  { label: "Gateway accounts", value: (t) => <>{count(t.gatewayAccounts)}</> },
  {
    label: "Revenue per merchant",
    value: (t) => amount(t.revenuePerMerchant, t),
  },
  { label: "Merchants above $0", value: (t) => revenueBandCount(t.above) },
  { label: "Merchants at $0", value: (t) => revenueBandCount(t.zero) },
  { label: "Merchants below $0", value: (t) => revenueBandCount(t.below) },
];

function Muted({ children }: { children: ReactNode }) {
  return <span className="text-[#66727F]">{children}</span>;
}

function SummaryTable({ months }: { months: MonthTotals[] }) {
  return (
    <section aria-labelledby="statement-title" className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2
          id="statement-title"
          className="text-[15px] font-medium text-[#172033]"
        >
          Last 6 months
        </h2>
        <p className="text-[13px] leading-relaxed text-[#66727F]">
          Draft figures are provisional.
        </p>
      </div>
      <div className="overflow-x-auto border-y border-[#E3E8EE]">
        <table className={tableClass}>
          <caption className="sr-only">
            Residual totals by month, {formatMonth(months[0].id)} to{" "}
            {formatMonth(months[5].id)}
          </caption>
          <StatementColumns months={months} />
          <thead className="border-b border-[#E3E8EE]">
            <tr>
              <th scope="col" className={cn(labelCell, "align-bottom")}>
                <span className={eyebrowClass}>Month</span>
              </th>
              <MonthHeads months={months} />
            </tr>
          </thead>
          <tbody>
            {MONEY_LINES.map((line) => (
              <SummaryRow key={line.label} line={line} months={months} />
            ))}
            <GroupRow label="Merchants" months={months} />
            {MERCHANT_LINES.map((line) => (
              <SummaryRow key={line.label} line={line} months={months} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function SummaryRow({
  line,
  months,
}: {
  line: SummaryLine;
  months: MonthTotals[];
}) {
  return (
    <tr
      className={cn(line.strong && "border-t border-[#E3E8EE] font-semibold")}
    >
      <th
        scope="row"
        className={cn(
          labelCell,
          "align-top",
          line.strong ? "font-semibold" : "text-[#3A4655]",
        )}
      >
        {line.tip ? (
          <span className="inline-flex items-center gap-1">
            {line.label}
            <InfoTip label={`About ${line.label}`} text={line.tip} />
          </span>
        ) : (
          line.label
        )}
      </th>
      {months.map((t, i) => (
        <td key={months[i].id} className={cn(valueCell, draftTint(months[i]))}>
          {line.value(t, i, months)}
        </td>
      ))}
    </tr>
  );
}

function GroupRow({ label, months }: { label: string; months: MonthTotals[] }) {
  return (
    <tr className="border-t border-[#E3E8EE]">
      <th scope="rowgroup" className={cn(labelCell, "pt-5 pb-1.5")}>
        <span className={eyebrowClass}>{label}</span>
      </th>
      {months.map((m) => (
        <td key={m.id} className={draftTint(m)} />
      ))}
    </tr>
  );
}

function SourceTable({ months }: { months: MonthTotals[] }) {
  const [measure, setMeasure] = useState<Measure>("revenue");
  const rows = windowSources(months);
  const isAccounts = measure === "accounts";
  const totals: { label: string; value: (m: MonthTotals) => ReactNode }[] =
    isAccounts
      ? [
          {
            label: "Total processor accounts",
            value: (m) => <>{count(m.processorAccounts)}</>,
          },
          {
            label: "Total gateway accounts",
            value: (m) => <>{count(m.gatewayAccounts)}</>,
          },
        ]
      : [{ label: "Total", value: (m) => amount(m[measure], m) }];
  const groups: { kind: SourceKind; label: string }[] = [
    { kind: "processor", label: "Processors" },
    { kind: "gateway", label: "Gateways" },
  ];

  return (
    <section aria-labelledby="sources-title" className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h2
          id="sources-title"
          className="text-[15px] font-medium text-[#172033]"
        >
          By processor and gateway
        </h2>
        <div
          role="group"
          aria-label="Measure"
          className="flex self-start rounded-[8px] border border-[#C9D1DB] p-0.5 sm:self-auto"
        >
          {MEASURES.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={measure === m.id}
              onClick={() => setMeasure(m.id)}
              className={cn(
                "rounded-[6px] px-3 py-1.5 text-[13px] font-medium transition-colors",
                measure === m.id
                  ? "bg-[#E6F2F0] text-[#0F766E]"
                  : "text-[#3A4655] hover:text-[#0F766E]",
                focusRing,
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto border-y border-[#E3E8EE]">
        <table className={tableClass}>
          <caption className="sr-only">
            {MEASURES.find((m) => m.id === measure)?.label} by processor and
            gateway, {formatMonth(months[0].id)} to {formatMonth(months[5].id)}
          </caption>
          <StatementColumns months={months} />
          <thead className="border-b border-[#E3E8EE]">
            <tr>
              <th scope="col" className={cn(labelCell, "align-bottom")}>
                <span className={eyebrowClass}>Source</span>
              </th>
              <MonthHeads months={months} />
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g.kind}>
                <GroupRow label={g.label} months={months} />
                {rows
                  .filter((r) => r.kind === g.kind)
                  .map((r) => (
                    <tr key={r.id} className="border-t border-[#EEF2F6]">
                      <th scope="row" className={cn(labelCell, "font-medium")}>
                        {r.name}
                      </th>
                      {months.map((m) => {
                        const row = m.sources.find((s) => s.id === r.id);
                        return (
                          <td
                            key={m.id}
                            className={cn(valueCell, draftTint(m))}
                          >
                            {!row ? (
                              <Muted>—</Muted>
                            ) : row.unavailable ? (
                              <span className="text-[12px] text-[#66727F]">
                                {row.unavailable}
                              </span>
                            ) : isAccounts ? (
                              <>{count(row.accounts)}</>
                            ) : (
                              <OverviewAmount value={row[measure] ?? null} />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
              </Fragment>
            ))}
            {!isAccounts &&
              measure !== "revenue" &&
              months.some((m) => m.hasMonthlyAmounts) && (
                <tr className="border-t border-[#EEF2F6]">
                  <th scope="row" className={cn(labelCell, "font-medium")}>
                    Monthly amounts &amp; adjustments
                  </th>
                  {months.map((m) => (
                    <td key={m.id} className={cn(valueCell, draftTint(m))}>
                      {m.hasMonthlyAmounts ? (
                        <OverviewAmount
                          value={
                            m.monthlyAmounts === null
                              ? null
                              : measure === "profit"
                                ? m.monthlyAmounts.startsWith("-")
                                  ? m.monthlyAmounts.slice(1)
                                  : `-${m.monthlyAmounts}`
                                : m.monthlyAmounts
                          }
                        />
                      ) : (
                        <Muted>—</Muted>
                      )}
                    </td>
                  ))}
                </tr>
              )}
            {totals.map((t, ti) => (
              <tr
                key={t.label}
                className={cn(
                  "font-semibold",
                  ti === 0
                    ? "border-t border-[#E3E8EE]"
                    : "border-t border-[#EEF2F6]",
                )}
              >
                <th scope="row" className={cn(labelCell, "font-semibold")}>
                  {t.label}
                </th>
                {months.map((m) => (
                  <td key={m.id} className={cn(valueCell, draftTint(m))}>
                    {t.value(m)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[12px] leading-relaxed text-[#66727F]">
        Source earnings are informational amounts before recipient-month
        rounding. Monthly amounts and adjustments are shown separately; Total
        uses saved recipient-month earnings.
      </p>
    </section>
  );
}
