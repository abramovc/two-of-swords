"use client";
import Link from "next/link";
import { adminCompleteness } from "@/modules/residuals/overview-projection";
import { difference } from "@/modules/residuals/results-presentation";
import type { ResidualResult } from "@/modules/residuals/results-contracts";
import { totalEarnings, usd } from "@/modules/residuals/results-presentation";
import { DrawerList, DrawerSection } from "./residual-month-shared";
import { SheetHeader, SheetTitle, SheetDescription } from "./pinned/sheet";
import {
  partnerTotals,
  historyLabel,
} from "@/modules/residuals/month-workspace-presentation";
import { formatMonth } from "@/modules/residuals/intake-contracts";
/** UI3e0e901 ComparisonsDrawer.953 does not infer final-report comparison values. */
export function ComparisonsDrawer({ result: r }: { result: ResidualResult }) {
  const earnings = totalEarnings(r);
  const incomplete = adminCompleteness(r).earnings.partial;
  return (
    <>
      <SheetHeader className="border-b border-[#E5EAF0] px-5 py-4">
        <SheetTitle className="text-[17px] font-medium text-[#172033]">
          Compare with final reports
        </SheetTitle>
        <SheetDescription className="text-[13px] text-[#66727F]">
          Informational. Calculated allocations compared with supplied final
          reports; this doesn’t affect approval.
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-7 px-5 py-5">
        <DrawerSection title="Allocations">
          <DrawerList>
            {[
              ["Partner earnings", earnings],
              ["Internal reporting allocations", null],
              ["All known allocations", null],
            ].map(([label, value]) => (
              <li
                key={label}
                className="flex items-baseline justify-between gap-4 py-2 text-[13px] tabular-nums"
              >
                <span className="text-[#3A4655]">{label}</span>
                <span className="text-right text-[#172033]">
                  {usd(value)}
                  {label === "Partner earnings" &&
                    value !== null &&
                    incomplete && (
                      <span className="block text-[12px] text-[#66727F]">
                        Known subtotal
                      </span>
                    )}
                </span>
              </li>
            ))}
          </DrawerList>
          <p className="text-[12px] leading-relaxed text-[#66727F]">
            Internal allocations are Two of Swords reporting buckets, not Partner
            compensation. The combined allocation comparison is unavailable.
          </p>
        </DrawerSection>
        <DrawerSection
          title="Differences from final reports"
          note="No supported final-report comparisons are available. Attached reports never establish a combined payout total."
        >
          <DrawerList>
            {r.recipients.map((p) => (
              <li
                key={p.payeeId}
                className="flex items-baseline justify-between gap-4 py-2.5 text-[13px]"
              >
                <span className="flex flex-col">
                  <span className="text-[#172033]">{p.name}</span>
                  <span className="text-[12px] text-[#66727F]">
                    Reported comparison not available
                  </span>
                </span>
                <span className="tabular-nums text-[#172033]">
                  Not available
                </span>
              </li>
            ))}
          </DrawerList>
          <p className="text-[12px] leading-relaxed text-[#66727F]">
            Calculated minus reported. Final reports never replace calculated
            earnings.
          </p>
          {r.sources
            .filter((s) => s.role === "comparison" && s.artifactId)
            .map((s) => (
              <p key={s.id} className="break-all text-[12px] text-[#66727F]">
                Attached: {s.filename} · {s.reportScope}
              </p>
            ))}
        </DrawerSection>
      </div>
    </>
  );
}

function DrawerHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <SheetHeader className="border-b border-[#E5EAF0] px-5 py-4">
      <SheetTitle className="text-[17px] font-medium text-[#172033]">
        {title}
      </SheetTitle>
      <SheetDescription className="text-[13px] text-[#66727F]">
        {description}
      </SheetDescription>
    </SheetHeader>
  );
}
export function HistoryDrawer({
  result: r,
  history,
}: {
  result: ResidualResult;
  history: ResidualResult["history"];
}) {
  return (
    <>
      <DrawerHeader
        title="History"
        description={`Changes recorded for ${formatMonth(r.month)}, ${r.status === "draft" ? "Draft" : "Published"} r${r.revision}, newest first.`}
      />
      <div className="flex flex-col gap-7 px-5 py-5">
        {!history.length ? (
          <p className="text-[13px] text-[#66727F]">
            No changes recorded for this revision.
          </p>
        ) : (
          <DrawerList>
            {[...history].reverse().map((h) => (
              <li key={h.id} className="flex flex-col gap-0.5 py-2 text-[13px]">
                <span className="text-[#172033]">
                  {historyLabel(h)}
                  {h.reason ? ` · ${h.reason}` : ""}
                </span>
                <span className="text-[12px] text-[#66727F]">
                  {h.actor} · {new Date(h.at).toLocaleString()}
                </span>
              </li>
            ))}
          </DrawerList>
        )}
      </div>
    </>
  );
}
export function PartnerTotalsDrawer({ result: r }: { result: ResidualResult }) {
  const rows = partnerTotals(r);
  const profit = difference(r.summary.knownRevenueCount ? r.summary.knownRevenue : null, totalEarnings(r));
  const incomplete = adminCompleteness(r).profit.partial;
  return (
    <>
      <DrawerHeader
        title="Partner earnings by Partner"
        description={`${r.status === "draft" ? "Draft" : "Published"} r${r.revision} · all allocated recipients${r.current ? "" : " · provisional preview, calculation required"}.`}
      />
      <div className="flex flex-col gap-3 px-5 py-5">
        <p className="text-[14px] text-[#172033]">
          Profit: {usd(profit)}
          {profit !== null && incomplete && (
            <span className="block text-[12px] text-[#66727F]">
              Known subtotal
            </span>
          )}
        </p>
        <Link
          href="/residuals"
          className="text-[13px] text-[#0F766E] underline"
        >
          Review profit and month comparisons
        </Link>
        {!rows.length ? (
          <p className="text-[13px] text-[#66727F]">
            No Partner earnings are supplied for this month.
          </p>
        ) : (
          <DrawerList>
            {rows.map((p) => (
              <li
                key={p.id}
                className="flex items-baseline justify-between gap-4 py-2.5 text-[14px]"
              >
                <span className="min-w-0 text-[#172033]">
                  {p.name}
                  {p.incomplete && p.value !== null && (
                    <span className="block text-[12px] text-[#66727F]">
                      Known subtotal
                    </span>
                  )}
                </span>
                <span className="tabular-nums text-[#172033]">
                  {usd(p.value)}
                </span>
              </li>
            ))}
          </DrawerList>
        )}
      </div>
    </>
  );
}
