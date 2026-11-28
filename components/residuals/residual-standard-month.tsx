"use client";

import { MonthMerchantLink, MonthReturnScope } from "./month-return";
import { defaultMonthView, type MonthReturnView } from "@/modules/residuals/merchant-return";
import { Fragment, useMemo, useState, type ReactNode, type Dispatch, type SetStateAction } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Search } from "lucide-react";
import {
  type StandardMonth as MonthEarnings,
  type StandardCalculationLine as EarningsLine,
  type StandardMonthView,
  standardMerchantRows,
} from "@/modules/residuals/standard-month";
import { formatMonth } from "@/modules/residuals/intake-contracts";
import { formatUsd as money } from "@/modules/residuals/decimal";
import { difference } from "@/modules/residuals/results-presentation";
import { monthChange } from "@/modules/residuals/overview-format";
import {
  DetailHeader,
  pageMain,
} from "@/components/partners/pinned/page-shell";
import { OverviewEarnings } from "./overview-values";
import {
  eyebrowClass,
  focusRing,
  secondaryButton,
} from "@/components/partners/pinned/term-controls";
import { cn } from "@/lib/utils";

const PAGE = 50;
const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "America/Phoenix",
});

/** Port of the pinned Standard month; only server-scoped frozen facts are supplied. */
export function ResidualStandardMonth({
  month,
  previous: prior,
  initialView,
}: StandardMonthView & { initialView?: MonthReturnView }) {
  const [view, setView] = useState<MonthReturnView>(() => initialView ?? {
    ...defaultMonthView("results", "published", month.publication?.revision ?? 1),
    sort: { key: "earnings", dir: "desc" },
  });
  const previous = prior.publication ? prior : null;
  const pub = month.publication;
  const label = formatMonth(month.id);
  const action = pub && month.totals.hasRecipient && (
    <div className="flex flex-col items-start gap-1.5 sm:items-end">
      <a
        href={`/residuals/${month.id.slice(0, 7)}/statement?revision=${pub.revision}`}
        className={secondaryButton}
        download
        aria-describedby="statement-description"
      >
        Download monthly statement
      </a>
      <p
        id="statement-description"
        className="max-w-64 text-[12px] leading-relaxed text-[#66727F] sm:text-right"
      >
        ZIP with your earnings summary and source details by processor and
        gateway.
      </p>
    </div>
  );

  return (
    <MonthReturnScope month={month.id.slice(0, 7)} view={{ ...view, revision: pub?.revision ?? 1 }}>
    <main className={pageMain}>
      <DetailHeader
        backHref="/residuals"
        backLabel="Residuals"
        eyebrow="Residual month"
        title={label}
        meta={
          <span
            className={cn(
              "text-[13px]",
              pub ? "text-[#0F766E]" : "text-[#66727F]",
            )}
          >
            {pub
              ? `Published ${dateFmt.format(new Date(pub.at))}`
              : "Not published"}
          </span>
        }
        action={action || undefined}
      />

      {!pub ? (
        <p className="border-t border-[#C9D1DB] pt-6 text-[14px] text-[#66727F]">
          Results for {label} haven&apos;t been published yet.
        </p>
      ) : !month.totals.hasRecipient ? (
        <p className="border-t border-[#C9D1DB] pt-6 text-[14px] text-[#66727F]">
          You have no earnings in {label}.
        </p>
      ) : (
        <>
          <section
            aria-labelledby="month-kpis"
            className="flex flex-col gap-4 border-t border-[#C9D1DB] pt-6"
          >
            <h2 id="month-kpis" className="sr-only">
              Totals
            </h2>
            <dl className="flex flex-wrap gap-x-12 gap-y-4">
              <Kpi
                label="Your earnings"
                value={
                  <OverviewEarnings
                    value={month.totals.earnings}
                    unknownCount={month.totals.unknownCount}
                    excludedCount={month.totals.excludedCount}
                    partial={month.totals.earningsIncomplete}
                  />
                }
              />
              <Kpi label="Merchants" value={String(month.merchants.length)} />
              <Kpi
                label="Accounts"
                value={String(month.totals.accounts ?? 0)}
              />
            </dl>
          </section>

          <Comparison
            month={month}
            previous={previous}
            previousLabel={formatMonth(prior.id)}
          />
          <MerchantTable month={month} view={view} onViewChange={setView} />
        </>
      )}
    </main>
    </MonthReturnScope>
  );
}

function Kpi({
  label,
  value,
  note,
}: {
  label: string;
  value: ReactNode;
  note?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <dt className={eyebrowClass}>{label}</dt>
      <dd className="flex flex-col gap-0.5">
        <span className="text-[20px] font-medium leading-tight tabular-nums text-[#172033]">
          {value}
        </span>
        {note && <span className="text-[12px] text-[#66727F]">{note}</span>}
      </dd>
    </div>
  );
}

function Muted({ children }: { children: ReactNode }) {
  return <span className="text-[#66727F]">{children}</span>;
}

function Comparison({
  month,
  previous,
  previousLabel,
}: {
  month: MonthEarnings;
  previous: MonthEarnings | null;
  previousLabel: string | null;
}) {
  const label = formatMonth(month.id);
  const partial = month.totals.earningsIncomplete || !!previous?.totals.earningsIncomplete;
  const rows: {
    measure: string;
    now: string | null;
    before: string | null;
    format: (n: string) => string;
    partial?: boolean;
    beforeIncomplete?: boolean;
    nowIncomplete?: boolean;
  }[] = [
    {
      measure: "Your earnings",
      now: month.totals.earnings,
      before: previous?.totals.earnings ?? null,
      format: money,
      partial,
      beforeIncomplete: previous?.totals.earningsIncomplete,
      nowIncomplete: month.totals.earningsIncomplete,
    },
    {
      measure: "Merchants",
      now: String(month.totals.merchants ?? 0),
      before: previous?.totals.merchants?.toString() ?? null,
      format: String,
    },
    {
      measure: "Accounts",
      now: month.totals.accounts?.toString() ?? null,
      before: previous?.totals.accounts?.toString() ?? null,
      format: String,
    },
  ];
  return (
    <section
      aria-labelledby="month-compare"
      className="flex flex-col gap-3 border-t border-[#C9D1DB] pt-6"
    >
      <h2 id="month-compare" className="text-[17px] font-medium text-[#172033]">
        Compared with previous month
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem] border-collapse text-[14px] text-[#172033]">
          <thead>
            <tr className="border-b border-[#C9D1DB]">
              <th scope="col" className={`${eyebrowClass} py-2.5 text-left`}>
                Measure
              </th>
              <th
                scope="col"
                className={`${eyebrowClass} px-3 py-2.5 text-right`}
              >
                {previousLabel ?? "Previous month"}
              </th>
              <th
                scope="col"
                className={`${eyebrowClass} px-3 py-2.5 text-right`}
              >
                {label}
              </th>
              <th
                scope="col"
                className={`${eyebrowClass} py-2.5 pl-3 text-right`}
              >
                Difference
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const diff = r.partial ? null : difference(r.now, r.before);
              const change = r.partial ? null : monthChange(r.now, r.before);
              return (
                <tr key={r.measure} className="border-t border-[#E3E8EE]">
                  <th scope="row" className="py-2.5 text-left font-normal">
                    {r.measure}
                  </th>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {r.before === null ? (
                      <Muted>Not available</Muted>
                    ) : (
                      <>
                        {r.format(r.before)}
                        {r.beforeIncomplete && <span className="block text-[12px] text-[#66727F]">Known subtotal</span>}
                      </>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {r.now === null ? (
                      <Muted>Not available</Muted>
                    ) : (
                      <>
                        {r.format(r.now)}
                        {r.nowIncomplete && <span className="block text-[12px] text-[#66727F]">Known subtotal</span>}
                      </>
                    )}
                  </td>
                  <td className="py-2.5 pl-3 text-right tabular-nums whitespace-nowrap">
                    {r.partial ? null : diff === null ? (
                      <Muted>Not available</Muted>
                    ) : (
                      <>
                        {diff !== "0" && !diff.startsWith("-") ? "+" : ""}
                        {r.format(diff)}
                        {change !== null && (
                          <span className="ml-2 text-[12px] text-[#66727F]">
                            {change.text.replace(" MoM", "")}
                          </span>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type SortKey = "name" | "accounts" | "earnings";

function MerchantTable({ month, view, onViewChange }: {
  month: MonthEarnings; view: MonthReturnView; onViewChange: Dispatch<SetStateAction<MonthReturnView>>;
}) {
  const { query, limit: shown } = view;
  const sort = view.sort as { key: SortKey; dir: "asc" | "desc" };
  const setQuery = (query: string) => onViewChange(v => ({ ...v, query }));
  const setShown = (value: SetStateAction<number>) => onViewChange(v => ({ ...v, limit: typeof value === "function" ? value(v.limit) : value }));
  const setSort = (update: (s: typeof sort) => typeof sort) => onViewChange(v => ({ ...v, sort: update(v.sort as typeof sort) }));
  const [open, setOpen] = useState<Set<string>>(new Set());

  const rows = useMemo(
    () => standardMerchantRows(month.merchants, query, sort),
    [month.merchants, query, sort],
  );

  const visible = rows.slice(0, shown);
  const toggleSort = (key: SortKey) =>
    setSort((s) =>
      s.key === key
        ? { key, dir: s.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "name" ? "asc" : "desc" },
    );
  const toggleOpen = (id: string) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <section
      aria-labelledby="month-merchants"
      className="flex flex-col gap-3 border-t border-[#C9D1DB] pt-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h2
          id="month-merchants"
          className="text-[17px] font-medium text-[#172033]"
        >
          Merchants
        </h2>
        <label className="relative flex w-full items-center sm:w-72">
          <span className="sr-only">Search merchants</span>
          <Search
            className="pointer-events-none absolute left-2.5 size-4 text-[#66727F]"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShown(PAGE);
            }}
            placeholder="Merchant, MID or account ID"
            className={cn(
              "h-9 w-full rounded-[8px] border border-[#C9D1DB] bg-white pr-3 pl-8 text-[14px] text-[#172033] placeholder:text-[#9AA5B1]",
              focusRing,
            )}
          />
        </label>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] border-collapse text-[14px] text-[#172033]">
          <thead>
            <tr className="border-b border-[#C9D1DB]">
              <SortHead
                label="Merchant"
                k="name"
                sort={sort}
                onSort={toggleSort}
                align="left"
              />
              <SortHead
                label="Accounts"
                k="accounts"
                sort={sort}
                onSort={toggleSort}
              />
              <SortHead
                label="Your earnings"
                k="earnings"
                sort={sort}
                onSort={toggleSort}
              />
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={3} className="py-6 text-[14px] text-[#66727F]">
                  No merchants match &ldquo;{query}&rdquo;.
                </td>
              </tr>
            )}
            {visible.map((m) => {
              const isOpen = open.has(m.id);
              return (
                <Fragment key={m.id}>
                  <tr className="border-t border-[#E3E8EE] transition-colors hover:bg-sidebar-accent">
                    <th scope="row" className="py-0 text-left font-normal">
                      <span className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-label={`${isOpen ? "Hide" : "Show"} calculation for ${m.name}`}
                          onClick={() => toggleOpen(m.id)}
                          className={cn(
                            "-ml-1 inline-flex size-7 shrink-0 items-center justify-center rounded-sm text-[#66727F] hover:text-[#0F766E]",
                            focusRing,
                          )}
                        >
                          <ChevronRight
                            className={cn(
                              "size-4 transition-transform",
                              isOpen && "rotate-90",
                            )}
                            aria-hidden
                          />
                        </button>
                        {m.canOpenMerchant ? (
                          <MonthMerchantLink
                            id={m.id}
                            className={cn(
                              "rounded-sm py-2.5 underline-offset-4 hover:underline",
                              focusRing,
                            )}
                          >
                            {m.name}
                          </MonthMerchantLink>
                        ) : (
                          <span className="py-2.5">{m.name}</span>
                        )}
                      </span>
                    </th>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {m.accounts}
                    </td>
                    <td className="py-2.5 pl-3 text-right tabular-nums whitespace-nowrap">
                      <OverviewEarnings
                        value={m.earnings}
                        unknownCount={m.unknown}
                        excludedCount={m.excluded}
                        partial={m.earningsIncomplete}
                      />
                    </td>
                  </tr>
                  {isOpen && (
                    <tr>
                      <td colSpan={3} className="pb-3 pl-7">
                        <ul className="flex flex-col divide-y divide-[#EEF2F6] border-l border-[#E3E8EE] pl-4">
                          {m.lines.map((l) => (
                            <CalculationLine key={l.key} line={l} />
                          ))}
                        </ul>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="text-[12px] leading-relaxed text-[#66727F]">
        Merchant subtotals and calculation lines are informational amounts
        before recipient-month rounding. Your earnings is the saved monthly
        total.
      </p>
      <div className="flex items-center justify-between gap-4 text-[13px] text-[#66727F]">
        <span>
          Showing {visible.length} of {rows.length} merchants
        </span>
        {rows.length > shown && (
          <button
            type="button"
            className={secondaryButton}
            onClick={() => setShown((n) => n + PAGE)}
          >
            Load more
          </button>
        )}
      </div>
    </section>
  );
}

function SortHead({
  label,
  k,
  sort,
  onSort,
  align = "right",
}: {
  label: string;
  k: SortKey;
  sort: { key: SortKey; dir: "asc" | "desc" };
  onSort: (k: SortKey) => void;
  align?: "left" | "right";
}) {
  const active = sort.key === k;
  const Icon = sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      aria-sort={
        active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"
      }
      className={cn(
        "py-1.5",
        align === "left" ? "text-left" : "px-3 text-right last:pr-0",
      )}
    >
      <button
        type="button"
        onClick={() => onSort(k)}
        aria-label={`Sort ${label}: ${k === "name" ? (active && sort.dir === "asc" ? "Z to A" : "A to Z") : active && sort.dir === "desc" ? "Low to high" : "High to low"}`}
        className={cn(
          eyebrowClass,
          "inline-flex items-center gap-1 rounded-sm py-1 hover:text-[#0F766E]",
          active && "text-[#172033]",
          focusRing,
        )}
      >
        {label}
        <Icon className={cn("size-3", !active && "invisible")} aria-hidden />
      </button>
    </th>
  );
}

function CalculationLine({ line }: { line: EarningsLine }) {
  const basis =
    line.basis === null
      ? "Two of Swords revenue not supplied"
      : `Two of Swords revenue ${money(line.basis)}`;
  return (
    <li className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-baseline sm:gap-6">
      <span className="flex min-w-0 flex-col sm:w-64">
        <span className="text-[13px] text-[#172033]">
          {line.account}
          {line.identifier && <> · {line.identifier}</>}
        </span>
        <span className="text-[12px] text-[#66727F]">{line.earningType}</span>
      </span>
      <span className="flex-1 text-[13px] text-[#3A4655] tabular-nums">
        {line.kind === "rate" ? (
          <>
            {basis} ×{" "}
            {line.rate === null ? "Rate not available" : `${line.rate}%`}
          </>
        ) : line.kind === "supplied" ? (
          <>
            Supplied payout{" "}
            {line.sourcePayout === null ? (
              <Muted>not supplied</Muted>
            ) : (
              money(line.sourcePayout)
            )}
            <span className="text-[#66727F]"> · {basis}</span>
          </>
        ) : line.kind === "no-residual" ? (
          "Explicit no residual"
        ) : line.kind === "fixed" ? (
          "Business monthly amount · once this month"
        ) : (
          "This month only · signed adjustment"
        )}
      </span>
      <span className="text-[13px] font-medium tabular-nums text-[#172033] sm:text-right">
        {line.excluded ? (
          <Muted>Excluded</Muted>
        ) : line.amount === null ? (
          <Muted>Not supplied</Muted>
        ) : (
          money(line.amount)
        )}
      </span>
    </li>
  );
}

export function ResidualStandardMonthUnavailable({ month }: { month: string }) {
  return (
    <main className={pageMain}>
      <DetailHeader
        backHref="/residuals"
        backLabel="Residuals"
        eyebrow="Residual month"
        title={formatMonth(month)}
      />
      <p
        role="status"
        className="border-t border-[#C9D1DB] pt-6 text-[14px] text-[#66727F]"
      >
        Published earnings are unavailable. Try again later.
      </p>
    </main>
  );
}
