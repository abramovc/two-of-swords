"use client";
// Ported table/drawer composition from UI3e0e901 residual-demo-panels (no fixture arithmetic).
import { Fragment, useState } from "react";
import { ChevronRight } from "lucide-react";
import type {
  ResidualResult,
  ResultEvidence,
} from "@/modules/residuals/results-contracts";
import {
  population,
  revenueFor,
  usd,
  sum,
  totalEarnings,
  difference,
  compare,
  accountKey,
} from "@/modules/residuals/results-presentation";
import { decimalText, fromCents, asPercent } from "@/modules/residuals/decimal";
import {
  eyebrowClass,
  focusRing,
  hintClass,
} from "@/components/partners/pinned/term-controls";
import { SheetHeader, SheetTitle, SheetDescription } from "./pinned/sheet";
import { formatMonth } from "@/modules/residuals/intake-contracts";
import { cn } from "@/lib/utils";
const signed = (v: string | null, count = false) =>
  v === null
    ? "Not available"
    : `${!v.startsWith("-") && v !== "0" ? "+" : ""}${count ? v : usd(v)}`;
export function MonthComparison({
  result: r,
  previous: p,
  onOpenPartners,
}: {
  result: ResidualResult;
  previous: ResidualResult | null;
  onOpenPartners: () => void;
}) {
  const prior = p ? formatMonth(p.month) : "Previous month",
    label =
      r.status === "draft" ? `Draft r${r.revision}` : `Approved r${r.revision}`;
  const rows = [
    {
      label: "Processor MIDs",
      prev: p ? String(population(p).mids) : null,
      cur: String(population(r).mids),
      count: true,
    },
    {
      label: "Two of Swords residual revenue",
      prev: p ? revenueFor(p, p.evidence).value : null,
      cur: revenueFor(r, r.evidence).value,
    },
    {
      label: "Partner earnings",
      prev: totalEarnings(p),
      cur: totalEarnings(r),
      partners: true,
    },
  ];
  return (
    <section
      aria-labelledby="mom-title"
      className="flex flex-col gap-3 border-t border-[#C9D1DB] pt-6"
    >
      <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between">
        <h2 id="mom-title" className="text-[17px] font-medium text-[#172033]">
          Compared with {prior}
        </h2>
        <p className="text-[12px] text-[#66727F]">
          {p
            ? `${prior} is an approved month${p.readiness.partial ? " with disclosed limitations" : ""}.`
            : "No previous approved result is available."}{" "}
          {label}{" "}
          {r.readiness.partial
            ? "is Partial and is not adjusted for missing files."
            : "includes all expected files."}
        </p>
      </div>
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-b border-[#E3E8EE] text-left">
            {[
              "Measure",
              prior + " · approved",
              label +
                (!r.current
                  ? " · preview"
                  : r.readiness.partial
                    ? " · partial"
                    : ""),
              "Difference",
            ].map((h, i) => (
              <th
                key={h}
                scope="col"
                className={cn(
                  eyebrowClass,
                  "py-2 font-medium",
                  i > 0 && "text-right",
                )}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#EEF2F6]">
          {rows.map((x) => (
            <tr key={x.label}>
              <th
                scope="row"
                className="py-2.5 text-left font-normal text-[#172033]"
              >
                {x.partners ? (
                  <span className="flex flex-wrap items-center gap-3">
                    {x.label}
                    <button
                      type="button"
                      onClick={onOpenPartners}
                      aria-haspopup="dialog"
                      className={cn(
                        "inline-flex h-7 items-center gap-1 rounded-[6px] border border-[#B7DDD8] pl-2.5 pr-1.5 text-[13px] font-medium text-[#0F766E] transition-colors hover:border-[#0F766E] hover:bg-[#F0FAF8]",
                        focusRing,
                      )}
                    >
                      View by Partner
                      <ChevronRight aria-hidden className="size-4" />
                    </button>
                  </span>
                ) : (
                  x.label
                )}
              </th>
              <td className="py-2.5 text-right tabular-nums text-[#66727F]">
                {x.count ? (x.prev ?? "Not available") : usd(x.prev)}
              </td>
              <td className="py-2.5 text-right tabular-nums text-[#172033]">
                {x.count ? x.cur : usd(x.cur)}
              </td>
              <td className="py-2.5 text-right tabular-nums text-[#66727F]">
                {signed(difference(x.cur, x.prev), x.count)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[12px] text-[#66727F]">
        Gateways are counted separately. Unknown comparisons remain unavailable.
      </p>
    </section>
  );
}
type Measure = "earnings" | "revenue" | "mids";
function partnerValue(
  r: ResidualResult | null,
  id: string,
  measure: Measure,
): string | null {
  if (!r) return null;
  const p = r.recipients.find((p) => p.payeeId === id);
  if (!p) return null;
  if (measure === "earnings")
    return r.current
      ? p.roundedCents === null
        ? null
        : decimalText(fromCents(p.roundedCents))
      : p.preciseAmount;
  const lines = r.evidence.filter((l) =>
    p.detail.lines.some(
      (d) =>
        d.contributionId === l.id ||
        (!d.contributionId && d.merchantId === l.merchantId),
    ),
  );
  return measure === "mids"
    ? String(population(r, lines).mids)
    : revenueFor(r, lines).value;
}
export function PartnerEarningsDrawer({
  result: r,
  previous: p,
}: {
  result: ResidualResult;
  previous: ResidualResult | null;
}) {
  const [measure, setMeasure] = useState<Measure>("earnings"),
    [sort, setSort] = useState<{
      key: "current" | "change";
      dir: "asc" | "desc";
    }>({ key: "current", dir: "desc" }),
    [open, setOpen] = useState<string | null>(null);
  const ids = [
    ...new Set([
      ...r.recipients.map((p) => p.payeeId),
      ...(p?.recipients.map((p) => p.payeeId) ?? []),
    ]),
  ];
  const value = (id: string) =>
    sort.key === "current"
      ? partnerValue(r, id, measure)
      : difference(partnerValue(r, id, measure), partnerValue(p, id, measure));
  const rows = ids
    .map((id) => ({
      id,
      name:
        r.partners.find((p) => p.id === id)?.name ??
        p?.partners.find((p) => p.id === id)?.name ??
        "Recorded recipient",
    }))
    .sort((a, b) => {
      const x = value(a.id),
        y = value(b.id);
      return x === null || y === null
        ? compare(x, y)
        : compare(x, y) * (sort.dir === "asc" ? 1 : -1) ||
            a.name.localeCompare(b.name);
    });
  const toggle = (key: "current" | "change") =>
    setSort((s) => ({
      key,
      dir: s.key === key && s.dir === "desc" ? "asc" : "desc",
    }));
  const label = (r: ResidualResult | null, id: string) => {
    const v = partnerValue(r, id, measure);
    if (measure !== "mids") return usd(v);
    if (!r || v === null) return "Not available";
    const rec = r.recipients.find((p) => p.payeeId === id),
      lines = r.evidence.filter((l) =>
        rec?.detail.lines.some(
          (d) =>
            d.contributionId === l.id ||
            (!d.contributionId && d.merchantId === l.merchantId),
        ),
      );
    const gw = population(r, lines).gateways;
    return `${v}${gw ? " · " + gw + " gw" : ""}`;
  };
  return (
    <div className="flex flex-col">
      <SheetHeader className="flex flex-col gap-1 border-b border-[#E5EAF0] px-5 py-4">
        <SheetTitle className="text-[17px] font-medium text-[#172033]">
          Partner earnings
        </SheetTitle>
        <SheetDescription className="text-[13px] text-[#66727F]">
          {r.status} revision {r.revision} ·{" "}
          {r.readiness.partial
            ? "Partial: known subtotal with unavailable or excluded components."
            : "All expected inputs included."}
          {!r.current && " Calculation preview."}
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-4 px-5 py-4">
        <div
          role="radiogroup"
          aria-label="Measure"
          className="inline-flex self-start rounded-[8px] border border-[#D8DEE6] p-0.5"
        >
          {(["earnings", "revenue", "mids"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={measure === m}
              onClick={() => setMeasure(m)}
              className={cn(
                "h-8 rounded-[6px] px-3 text-[13px] font-medium",
                focusRing,
                measure === m
                  ? "bg-[#E6F2F0] text-[#0F766E]"
                  : "text-[#66727F] hover:text-[#172033]",
              )}
            >
              {m === "mids"
                ? "MIDs"
                : m === "earnings"
                  ? "Earnings"
                  : "Revenue"}
            </button>
          ))}
        </div>
        <table className="w-full text-[14px]">
          <thead className="sticky top-0 z-10 bg-white">
            <tr className="border-b border-[#C9D1DB] text-left [&>th]:text-[#3A4655]">
              <th scope="col" className={cn(eyebrowClass, "py-2 font-medium")}>
                Partner
              </th>
              <th
                scope="col"
                className={cn(eyebrowClass, "py-2 text-right font-medium")}
              >
                {p ? formatMonth(p.month) : "Previous month"}
                <span className="block normal-case tracking-normal">
                  approved
                </span>
              </th>
              {(["current", "change"] as const).map((k) => (
                <th
                  key={k}
                  scope="col"
                  aria-sort={
                    sort.key === k
                      ? sort.dir === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                  className={cn(eyebrowClass, "py-2 text-right font-medium")}
                >
                  <button
                    type="button"
                    onClick={() => toggle(k)}
                    className={cn(
                      "inline-flex items-start gap-1 rounded-sm text-right uppercase hover:text-[#172033]",
                      focusRing,
                    )}
                  >
                    <span>
                      {k === "change" ? "Change" : formatMonth(r.month)}
                      {k === "current" && (
                        <span className="block normal-case tracking-normal">
                          {r.status}
                          {r.readiness.partial ? " · Partial" : ""}
                        </span>
                      )}
                    </span>
                    <span
                      aria-hidden
                      className={
                        sort.key === k ? "text-[#0F766E]" : "text-[#C5CDD6]"
                      }
                    >
                      {sort.key === k && sort.dir === "asc" ? "↑" : "↓"}
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const rec = r.recipients.find((p) => p.payeeId === row.id),
                lines = r.evidence.filter((l) =>
                  rec?.detail.lines.some(
                    (d) =>
                      d.contributionId === l.id ||
                      (!d.contributionId && d.merchantId === l.merchantId),
                  ),
                ),
                expanded = open === row.id,
                adjustment = sum(
                  (rec?.detail.adjustments ?? []).map((a) =>
                    decimalText(fromCents(a.cents)),
                  ),
                );
              return (
                <Fragment key={row.id}>
                  <tr className="border-b border-[#EEF2F6]">
                    <th
                      scope="row"
                      className="py-2.5 pr-3 text-left font-normal"
                    >
                      <button
                        type="button"
                        onClick={() => setOpen(expanded ? null : row.id)}
                        aria-expanded={expanded}
                        aria-controls={"partner-accounts-" + row.id}
                        className={cn(
                          "flex items-start gap-1.5 rounded-sm text-left",
                          focusRing,
                        )}
                      >
                        <ChevronRight
                          aria-hidden
                          className={cn(
                            "mt-0.5 size-4 shrink-0 text-[#8A95A3] transition-transform",
                            expanded && "rotate-90",
                          )}
                        />
                        <span className="flex flex-col">
                          <span className="font-medium text-[#172033]">
                            {row.name}
                          </span>
                          <span className="text-[12px] text-[#66727F]">
                            {r.partners.find((p) => p.id === row.id)?.kind ===
                            "agent"
                              ? "Agent"
                              : "Referral Partner"}{" "}
                            · {rec?.availability ?? "Not available"}
                            {adjustment !== null &&
                              ` · includes ${signed(adjustment)} adjustment`}
                          </span>
                        </span>
                      </button>
                    </th>
                    <td className="py-2.5 text-right align-top tabular-nums text-[#66727F]">
                      {label(p, row.id)}
                    </td>
                    <td className="py-2.5 text-right align-top tabular-nums text-[#172033]">
                      {label(r, row.id)}
                    </td>
                    <td className="py-2.5 text-right align-top tabular-nums text-[#66727F]">
                      {signed(
                        difference(
                          partnerValue(r, row.id, measure),
                          partnerValue(p, row.id, measure),
                        ),
                        measure === "mids",
                      )}
                    </td>
                  </tr>
                  {expanded && (
                    <tr
                      id={"partner-accounts-" + row.id}
                      className="border-b border-[#EEF2F6]"
                    >
                      <td colSpan={4} className="pb-3 pl-6">
                        <PartnerDetail
                          result={r}
                          payeeId={row.id}
                          lines={lines}
                          measure={measure}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
          {measure === "earnings" && (
            <tfoot>
              <tr className="border-t border-[#E3E8EE]">
                <th
                  scope="row"
                  className="py-2.5 text-left font-medium text-[#172033]"
                >
                  All Partners
                </th>
                <td className="py-2.5 text-right tabular-nums text-[#66727F]">
                  {usd(totalEarnings(p))}
                </td>
                <td className="py-2.5 text-right font-medium tabular-nums text-[#172033]">
                  {usd(totalEarnings(r))}
                </td>
                <td className="py-2.5 text-right tabular-nums text-[#66727F]">
                  {signed(difference(totalEarnings(r), totalEarnings(p)))}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
        {measure === "revenue" && (
          <p className={hintClass}>
            Revenue from included accounts, counted once per Partner. Shared
            accounts overlap across Partners.
          </p>
        )}
        {measure === "mids" && (
          <p className={hintClass}>
            Distinct processor accounts. Gateways are shown separately.
          </p>
        )}
      </div>
    </div>
  );
}

// Exact compact PartnerDetail composition, with fixed business amounts and
// additive adjustments kept separate from account-derived earnings (936/940).
function PartnerDetail({
  result: r,
  payeeId,
  lines,
  measure,
}: {
  result: ResidualResult;
  payeeId: string;
  lines: ResultEvidence[];
  measure: Measure;
}) {
  const p = r.recipients.find((p) => p.payeeId === payeeId);
  const unique = [...new Set(lines.map(accountKey))].map((key) =>
    lines.filter((l) => accountKey(l) === key),
  );
  const accounts =
    measure === "mids"
      ? unique.filter((g) => g[0].accountKind !== "gateway")
      : unique;
  const gateways =
    measure === "mids"
      ? unique.filter((g) => g[0].accountKind === "gateway")
      : [];
  const adjustments = sum(
    p?.detail.adjustments.map((a) => decimalText(fromCents(a.cents))) ?? [],
  );
  const earnings = p?.detail.lines ?? [];
  if (
    !accounts.length &&
    !gateways.length &&
    !(measure === "earnings" && (earnings.length || adjustments !== null))
  )
    return (
      <p className="py-1.5 text-[13px] text-[#66727F]">
        No accounts included this month.
      </p>
    );
  const item = (group: ResultEvidence[]) => {
    const l = group[0];
    return (
      <li
        key={accountKey(l)}
        className="flex items-baseline justify-between gap-3 py-1.5"
      >
        <span className="flex min-w-0 flex-col">
          <span className="text-[#172033]">
            {r.merchants.find((m) => m.id === l.merchantId)?.name ??
              "Unresolved Merchant"}
          </span>
          <span className="text-[12px] text-[#66727F]">
            {l.provider} {l.accountKind}{" "}
            <span className="break-all font-mono text-[#3A4655]">
              {l.identifier}
            </span>
          </span>
        </span>
        {measure !== "mids" && (
          <span className="shrink-0 tabular-nums text-[#172033]">
            {usd(revenueFor(r, group).value)}
          </span>
        )}
      </li>
    );
  };
  return (
    <div className="flex flex-col gap-2 text-[13px]">
      {measure === "earnings" ? (
        <ul className="flex flex-col divide-y divide-[#F1F4F7]">
          {earnings.map((d, i) => {
            const l = lines.find((l) => l.id === d.contributionId);
            const c = r.summary.contributions.find(
              (c) => c.id === d.contributionId,
            );
            return (
              <li
                key={`${d.scheduleId}-${d.contributionId}-${i}`}
                className="flex items-baseline justify-between gap-3 py-1.5"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="text-[#172033]">
                    {r.merchants.find((m) => m.id === d.merchantId)?.name ??
                      "Recorded Merchant"}
                  </span>
                  <span className="text-[12px] text-[#66727F]">
                    {l ? (
                      <>
                        {l.provider} {l.accountKind}{" "}
                        <span className="break-all font-mono text-[#3A4655]">
                          {l.identifier}
                        </span>{" "}
                        ·{" "}
                        {d.basis === "source_payout"
                          ? `Source Payouts · ${d.sourcePayout?.coordinate ?? "Unavailable"} · revenue`
                          : d.rate === null ? "Rate not available · revenue" : `${asPercent(d.rate)}% of`}{" "}
                        {c?.included ? usd(c.amount) : "excluded revenue"}
                      </>
                    ) : (
                      "Monthly amount · once per business"
                    )}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums text-[#172033]">
                  {d.excluded ? "Excluded" : usd(d.amount)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        accounts.length > 0 && (
          <ul className="flex flex-col divide-y divide-[#F1F4F7]">
            {accounts.map(item)}
          </ul>
        )
      )}
      {measure === "earnings" && adjustments !== null && (
        <p className="flex items-baseline justify-between gap-3 border-t border-[#E3E8EE] py-1.5">
          <span className="text-[#66727F]">Adjustments</span>
          <span className="tabular-nums text-[#172033]">
            {signed(adjustments)}
          </span>
        </p>
      )}
      {gateways.length > 0 && (
        <div className="flex flex-col border-t border-[#E3E8EE] pt-1.5">
          <span className={eyebrowClass}>Gateways · not counted as MIDs</span>
          <ul className="flex flex-col divide-y divide-[#F1F4F7]">
            {gateways.map(item)}
          </ul>
        </div>
      )}
    </div>
  );
}
