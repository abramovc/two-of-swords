"use client";

import Link from "next/link";
import { windowSources } from "@/modules/residuals/overview-format";
import { Fragment, useState, type ReactNode } from "react";
import { monthHref, formatMonth } from "@/modules/residuals/intake-contracts";
import type {
  StandardOverviewMonth as MonthEarnings,
  OverviewSource as SourceEarnings,
} from "@/modules/residuals/overview-contracts";
import {
  OverviewAmount,
  OverviewMom,
  OverviewEarnings,
} from "./overview-values";
import {
  eyebrowClass,
  focusRing,
} from "@/components/partners/pinned/term-controls";
import { cn } from "@/lib/utils";

const labelCell =
  "sticky left-0 z-10 bg-white py-2.5 pr-4 pl-3 text-left font-normal";
const valueCell =
  "px-3 py-2.5 text-right align-top tabular-nums whitespace-nowrap";
const tableClass =
  "w-full min-w-[56rem] table-fixed border-collapse text-[14px] text-[#172033]";

/** Standard /residuals: the Admin six-month statement shape, limited to the viewer's own published earnings. */
export function ResidualStandardStatement({
  months,
}: {
  months: MonthEarnings[];
}) {
  const hasEarnings = months.some((m) => m.published && m.hasRecipient);

  if (!hasEarnings) {
    return (
      <div className="flex flex-col gap-1 border-y border-[#E3E8EE] px-3 py-6">
        <p className="text-[14px] font-medium text-[#172033]">
          No published earnings yet
        </p>
        <p className="text-[13px] leading-relaxed text-[#66727F]">
          Earnings appear here once a month with earnings for you is published.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      <SummaryTable months={months} />
      <SourceTable months={months} />
    </div>
  );
}

function Columns({ months }: { months: MonthEarnings[] }) {
  return (
    <colgroup>
      <col className="w-40 sm:w-52" />
      {months.map((m) => (
        <col key={m.id} />
      ))}
    </colgroup>
  );
}

function MonthHeads({ months }: { months: MonthEarnings[] }) {
  return (
    <>
      {months.map((m) => (
        <th
          key={m.id}
          scope="col"
          className="px-3 pt-3 pb-2.5 text-right align-bottom font-normal whitespace-nowrap"
        >
          <span className="flex flex-col items-end gap-0.5">
            <Link
              href={monthHref(m.id)}
              className={cn(
                "rounded-sm text-[14px] font-medium text-[#172033] underline decoration-[#C9D1DB] underline-offset-4 hover:decoration-[#0F766E]",
                focusRing,
              )}
            >
              {formatMonth(m.id)}
            </Link>
            <span
              className={cn(
                "text-[12px]",
                m.published ? "text-[#0F766E]" : "text-[#66727F]",
              )}
            >
              {m.published ? "Published" : "Not published"}
            </span>
          </span>
        </th>
      ))}
    </>
  );
}

function Muted({ children }: { children: ReactNode }) {
  return <span className="text-[#66727F]">{children}</span>;
}

const prevPublished = (months: MonthEarnings[], i: number) =>
  i > 0 && months[i - 1].published ? months[i - 1] : undefined;
const count = (value: number | null) =>
  value === null ? <Muted>—</Muted> : value.toLocaleString("en-US");

function SummaryTable({ months }: { months: MonthEarnings[] }) {
  return (
    <section aria-labelledby="statement-title" className="flex flex-col gap-3">
      <h2
        id="statement-title"
        className="text-[15px] font-medium text-[#172033]"
      >
        Last 6 months
      </h2>
      <div className="overflow-x-auto border-y border-[#E3E8EE]">
        <table className={tableClass}>
          <caption className="sr-only">
            Your published earnings by month, {formatMonth(months[0].id)} to{" "}
            {formatMonth(months[5].id)}
          </caption>
          <Columns months={months} />
          <thead className="border-b border-[#E3E8EE]">
            <tr>
              <th scope="col" className={cn(labelCell, "align-bottom")}>
                <span className={eyebrowClass}>Month</span>
              </th>
              <MonthHeads months={months} />
            </tr>
          </thead>
          <tbody>
            <tr className="font-semibold">
              <th
                scope="row"
                className={cn(labelCell, "align-top font-semibold")}
              >
                Your earnings
              </th>
              {months.map((m, i) => (
                <td key={m.id} className={valueCell}>
                  {!m.published ? (
                    <Muted>—</Muted>
                  ) : (
                    <>
                      <OverviewEarnings
                        value={m.earnings}
                        unknownCount={m.unknownCount}
                        excludedCount={m.excludedCount}
                      />
                      <OverviewMom
                        now={m.earnings}
                        before={prevPublished(months, i)?.earnings}
                        partial={
                          m.earningsIncomplete ||
                          prevPublished(months, i)?.earningsIncomplete
                        }
                      />
                    </>
                  )}
                </td>
              ))}
            </tr>
            <tr className="border-t border-[#E3E8EE]">
              <th scope="rowgroup" className={cn(labelCell, "pt-5 pb-1.5")}>
                <span className={eyebrowClass}>Your merchants</span>
              </th>
              {months.map((m) => (
                <td key={m.id} />
              ))}
            </tr>
            <tr>
              <th
                scope="row"
                className={cn(labelCell, "align-top text-[#3A4655]")}
              >
                Merchants
              </th>
              {months.map((m, i) => (
                <td key={m.id} className={valueCell}>
                  {!m.published ? (
                    <Muted>—</Muted>
                  ) : (
                    <>
                      {count(m.merchants)}
                      <OverviewMom
                        now={m.merchants?.toString() ?? null}
                        before={prevPublished(months, i)?.merchants?.toString()}
                      />
                    </>
                  )}
                </td>
              ))}
            </tr>
            <tr>
              <th
                scope="row"
                className={cn(labelCell, "align-top text-[#3A4655]")}
              >
                Accounts
              </th>
              {months.map((m) => (
                <td key={m.id} className={valueCell}>
                  {!m.published ? <Muted>—</Muted> : count(m.accounts)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

type Measure = "earnings" | "revenue" | "accounts";
const MEASURES: { id: Measure; label: string }[] = [
  { id: "earnings", label: "Earnings" },
  { id: "revenue", label: "Revenue" },
  { id: "accounts", label: "Accounts" },
];

function SourceTable({ months }: { months: MonthEarnings[] }) {
  const [measure, setMeasure] = useState<Measure>("earnings");
  const sources = windowSources(months);
  const groups = [
    { kind: "processor" as const, label: "Processors" },
    { kind: "gateway" as const, label: "Gateways" },
  ].filter((g) => sources.some((s) => s.kind === g.kind));
  const measureLabel = MEASURES.find((m) => m.id === measure)!.label;

  const cell = (row: SourceEarnings) =>
    measure === "accounts" ? (
      count(row.accounts)
    ) : measure === "earnings" ? (
      <OverviewEarnings
        value={row.earnings}
        unknownCount={row.unknownCount}
        excludedCount={row.excludedCount}
      />
    ) : (
      <OverviewAmount value={row.revenue} />
    );
  const totals: { label: string; render: (m: MonthEarnings) => ReactNode }[] =
    measure === "accounts"
      ? [
          {
            label: "Total processor accounts",
            render: (m) => count(m.processorAccounts),
          },
          {
            label: "Total gateway accounts",
            render: (m) => count(m.gatewayAccounts),
          },
        ]
      : [
          {
            label: "Total",
            render: (m) =>
              measure === "earnings" ? (
                <OverviewEarnings
                  value={m.earnings}
                  unknownCount={m.unknownCount}
                  excludedCount={m.excludedCount}
                />
              ) : (
                <OverviewAmount value={m.revenue} />
              ),
          },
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
            Your published {measureLabel.toLowerCase()} by processor and
            gateway, {formatMonth(months[0].id)} to {formatMonth(months[5].id)}
          </caption>
          <Columns months={months} />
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
                <tr className="border-t border-[#E3E8EE]">
                  <th scope="rowgroup" className={cn(labelCell, "pt-5 pb-1.5")}>
                    <span className={eyebrowClass}>{g.label}</span>
                  </th>
                  {months.map((m) => (
                    <td key={m.id} />
                  ))}
                </tr>
                {sources
                  .filter((s) => s.kind === g.kind)
                  .map((s) => (
                    <tr key={s.id} className="border-t border-[#EEF2F6]">
                      <th
                        scope="row"
                        className={cn(labelCell, "align-top font-medium")}
                      >
                        {s.name}
                      </th>
                      {months.map((m) => {
                        const row = m.sources.find((x) => x.id === s.id);
                        return (
                          <td key={m.id} className={valueCell}>
                            {!m.published || !row ? (
                              <Muted>—</Muted>
                            ) : (
                              cell(row)
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
              </Fragment>
            ))}
            {measure === "earnings" &&
              months.some((m) => m.hasMonthlyAmounts) && (
                <tr className="border-t border-[#EEF2F6]">
                  <th scope="row" className={cn(labelCell, "font-medium")}>
                    Monthly amounts &amp; adjustments
                  </th>
                  {months.map((m) => (
                    <td key={m.id} className={valueCell}>
                      {m.hasMonthlyAmounts ? (
                        <OverviewAmount value={m.monthlyAmounts} />
                      ) : (
                        <Muted>—</Muted>
                      )}
                    </td>
                  ))}
                </tr>
              )}
            {totals.map((t) => (
              <tr
                key={t.label}
                className="border-t border-[#E3E8EE] font-semibold"
              >
                <th scope="row" className={cn(labelCell, "font-semibold")}>
                  {t.label}
                </th>
                {months.map((m) => (
                  <td key={m.id} className={valueCell}>
                    {m.published ? t.render(m) : <Muted>—</Muted>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[12px] leading-relaxed text-[#66727F]">
        Source earnings are informational amounts before recipient-month
        rounding. Monthly amounts and adjustments are shown separately; Total is
        your saved monthly earnings.
      </p>
    </section>
  );
}
