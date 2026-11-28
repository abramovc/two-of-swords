"use client";
// Pinned PartnerEarnings month interaction + PreviewEarnings Merchant/account grouping.
import { Fragment, useState } from "react";
import { ChevronRight } from "lucide-react";
import { SectionHeader, focusRing } from "./pinned/term-controls";
import { MerchantNewTabLink } from "./merchant-new-tab-link";
import { formatMonth } from "@/modules/residuals/intake-contracts";
import { usd, sum } from "@/modules/residuals/results-presentation";
import { asPercent, decimalText, fromCents } from "@/modules/residuals/decimal";
import type {
  PublicationRead,
  PublishedEarningsMonth,
} from "@/modules/residuals/published-contracts";
import { cn } from "@/lib/utils";
const th =
  "px-3 py-2.5 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-[#66727F]";
const td = "px-3 py-3 text-[14px] text-[#172033] align-top";
export const ROUNDING_DISCLOSURE =
  "Approved monthly earnings use recipient-month amounts rounded once to cents. Business subtotals are unrounded informational aggregates, displayed to cents; they are not additional earnings and may differ from summed approved recipient-month cents.";
export function PartnerEarnings({
  result,
  partnerId,
}: {
  result?: PublicationRead<PublishedEarningsMonth[]> | null;
  partnerId: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section aria-labelledby="earnings" className="flex flex-col gap-5">
      <SectionHeader
        id="earnings"
        title="Earnings by month"
        description="Amounts earned from residuals. Not payments."
      />
      {!result?.ok ? (
        <p
          role="status"
          className="border-y border-[#C9D1DB] py-6 text-[14px] text-[#66727F]"
        >
          Earnings unavailable. Refresh to try again.
        </p>
      ) : !result.value.length ? (
        <p className="border-y border-[#C9D1DB] py-6 text-[14px] text-[#66727F]">
          No earnings yet.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-[#EEF2F6] border-y border-[#C9D1DB]">
          {result.value.map((m) => (
            <MonthRow
              key={m.month}
              m={m}
              partnerId={partnerId}
              expanded={open === m.month}
              onToggle={() => setOpen(open === m.month ? null : m.month)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
function MonthRow({
  m,
  partnerId,
  expanded,
  onToggle,
}: {
  m: PublishedEarningsMonth;
  partnerId: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const panelId = `earnings-${m.month}`;
  const groups = [...new Set(m.lines.map((l) => l.merchantId))].map((id) => ({
    id,
    lines: m.lines.filter((l) => l.merchantId === id),
  }));
  return (
    <li>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className={cn(
          "flex w-full items-center gap-4 px-3 py-3 text-left transition-colors hover:bg-sidebar-accent",
          focusRing,
          "focus-visible:ring-inset",
        )}
      >
        <ChevronRight
          className={cn(
            "size-4 shrink-0 text-[#66727F] transition-transform",
            expanded && "rotate-90",
          )}
          strokeWidth={1.75}
          aria-hidden
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-2 text-[15px] font-medium text-[#172033]">
            {formatMonth(m.month)}
            {m.revision > 1 && (
              <span className="rounded-[4px] border border-[#C9D1DB] px-1.5 text-[11px] font-medium text-[#66727F]">
                Revised
              </span>
            )}
          </span>
          <span className="text-[13px] text-[#66727F]">
            {groups.length} {groups.length === 1 ? "merchant" : "merchants"} ·
            Approved revision {m.revision}
          </span>
        </span>
        <span className="flex flex-col items-end">
          <span className="text-[15px] font-medium tabular-nums text-[#172033]">
            {usd(m.cents === null ? null : decimalText(fromCents(m.cents)))}
          </span>
          <span className="text-[12px] text-[#66727F]">
            {m.cents !== null && !m.earningsIncomplete
              ? "Earned"
              : m.cents !== null && m.earningsIncomplete
                ? "Known subtotal"
                : m.availability === "excluded"
                  ? "Excluded"
                  : "Not available"}
          </span>
        </span>
      </button>
      {expanded && (
        <div id={panelId} className="px-3 pb-4">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse">
              <caption className="sr-only">
                How {formatMonth(m.month)} earnings were calculated
              </caption>
              <thead className="border-b border-[#E3E8EE]">
                <tr>
                  <th scope="col" className={th}>
                    Merchant / account
                  </th>
                  <th scope="col" className={cn(th, "text-right")}>
                    Residual revenue
                  </th>
                  <th scope="col" className={cn(th, "text-right")}>
                    Rate
                  </th>
                  <th scope="col" className={cn(th, "text-right")}>
                    Earned
                  </th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <Fragment key={g.id}>
                    <tr className="border-t border-[#EEF2F6]">
                      <th
                        scope="rowgroup"
                        colSpan={3}
                        className={cn(td, "pb-1 text-left font-medium")}
                      >
                        {g.lines[0].canOpenMerchant ? (
                          <MerchantNewTabLink
                            id={g.id}
                            name={g.lines[0].merchant}
                            from={`partner:${partnerId}:earnings`}
                          />
                        ) : (
                          g.lines[0].merchant
                        )}
                      </th>
                      <td
                        className={cn(
                          td,
                          "pb-1 text-right font-medium tabular-nums",
                        )}
                      >
                        {usd(
                          sum(
                            g.lines.map((l) => (l.excluded ? null : l.amount)),
                          ),
                        )}
                        <span className="block text-[12px] font-normal text-[#66727F]">
                          Unrounded subtotal · informational
                        </span>
                        {sum(
                          g.lines.map((l) => (l.excluded ? null : l.amount)),
                        ) !== null &&
                          g.lines.some((l) => l.incomplete) && (
                            <span className="block text-[12px] font-normal text-[#66727F]">
                              Known subtotal
                            </span>
                          )}
                      </td>
                    </tr>
                    {g.lines.map((l) => (
                      <tr key={l.key}>
                        <td className={cn(td, "pt-1 pl-7")}>
                          <span className="flex flex-col">
                            <span className="text-[#3A4655]">{l.account}</span>
                            <span className="font-mono text-[12px] text-[#66727F]">
                              {l.identifier}
                            </span>
                            <span className="text-[12px] text-[#66727F]">
                              {l.kind === "fixed"
                                ? "Once per business"
                                : l.kind === "adjustment"
                                  ? "This month only"
                                  : l.basis === "payline_revenue"
                                    ? "Two of Swords residual revenue"
                                    : l.basis?.replaceAll("_", " ")}
                            </span>
                          </span>
                        </td>
                        <td className={cn(td, "pt-1 text-right tabular-nums")}>
                          {l.kind === "account" ? usd(l.revenue) : "—"}
                        </td>
                        <td className={cn(td, "pt-1 text-right tabular-nums")}>
                          {l.rate !== null
                            ? `${asPercent(l.rate)}%`
                            : l.kind === "fixed"
                              ? "Fixed"
                              : "—"}
                        </td>
                        <td className={cn(td, "pt-1 text-right tabular-nums")}>
                          {l.excluded ? "Excluded" : usd(l.amount)}
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
              <tfoot className="border-t border-[#C9D1DB]">
                <tr>
                  <th
                    scope="row"
                    colSpan={3}
                    className={cn(td, "text-left font-medium")}
                  >
                    Approved monthly earnings
                  </th>
                  <td className={cn(td, "text-right font-medium tabular-nums")}>
                    {usd(
                      m.cents === null ? null : decimalText(fromCents(m.cents)),
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          {m.corrections.map((c) => (
            <p key={c.id} className="mt-3 text-[13px] text-[#66727F]">
              {m.lines.find((l) => l.merchantId === c.merchantId)?.merchant ??
                "Merchant"}{" "}
              · Approved correction:{" "}
              <span className="sr-only">Previously </span>
              <s>{usd(c.before)}</s> → {usd(c.after)}
              {c.reason ? ` · ${c.reason}` : ""}
            </p>
          ))}
          <p className="mt-3 text-[12px] leading-relaxed text-[#66727F]">
            {ROUNDING_DISCLOSURE}
          </p>
        </div>
      )}
    </li>
  );
}
