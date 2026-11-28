import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { MonthResults } from "../../components/residuals/residual-month-results";
import { OverviewAmount, OverviewMom, OverviewEarnings } from "../../components/residuals/overview-values";
import type { AdminCompleteness } from "../../modules/residuals/overview-contracts";

const complete = Object.fromEntries([
  "revenue", "earnings", "profit", "merchants", "accounts", "processorAccounts",
  "gatewayAccounts", "revenuePerMerchant", "revenueBands", "monthlyAmounts",
].map((key) => [key, { partial: false, reasons: [] }])) as unknown as AdminCompleteness;
const payoutGap: AdminCompleteness = { ...complete, earnings: { partial: true, reasons: ["setup"] }, profit: { partial: true, reasons: ["setup"] } };
function month(current: AdminCompleteness, prior: AdminCompleteness, fresh = true) {
  return renderToStaticMarkup(<MonthResults
    revenue="120" revenueQualifier="Known" earnings="60" earningsQualifier=""
    notAllocated={null} processorMids={2} completeness={current} current={fresh}
    comparison={{ kind: "approved", label: "May 2026", basis: "approved r1", completeness: prior,
      figures: { revenue: "100", earnings: "50", processorMids: 1 } }}
    onOpenPartners={null} links={null}
  />);
}
const ready = month(complete, complete);
assert.match(ready, /\+\$20\.00 vs May 2026/);
assert.match(ready, /\+\$10\.00 vs May 2026/);
assert.match(ready, /\+1 vs May 2026/);
for (const html of [month(payoutGap, complete), month(complete, payoutGap)]) {
  assert.match(html, /\+\$20\.00 vs May 2026/, "known revenue comparison survives payout-only gap");
  assert.doesNotMatch(html, /\+\$10\.00 vs May 2026/, "either incomplete earnings value suppresses earnings comparison");
  assert.match(html, /\+1 vs May 2026/, "count comparison remains independent");
}
assert.doesNotMatch(month(complete, complete, false), / vs May 2026/);
assert.doesNotMatch(ready, /Partial|Completeness/);
assert.equal(renderToStaticMarkup(<OverviewAmount value="100"/>), "$100.00", "996 overview adds nothing beneath available money");
assert.match(renderToStaticMarkup(<OverviewAmount value={null}/>), /Not available/);
assert.equal(renderToStaticMarkup(<OverviewEarnings value="50" unknownCount={3} excludedCount={0}/>), "$50.00", "996 overview earnings add no qualification");
assert.match(renderToStaticMarkup(<OverviewEarnings value="50" unknownCount={3} excludedCount={0} partial/>), /Known subtotal/, "996 preserves the shared renderer's existing month-page behavior");
assert.match(renderToStaticMarkup(<OverviewEarnings value={null} unknownCount={3} excludedCount={0}/>), /Not supplied/);
assert.match(renderToStaticMarkup(<OverviewMom now="120" before="100"/>), /20.0% MoM/);
assert.equal(renderToStaticMarkup(<OverviewMom now="120" before="100" partial/>), "");
console.log("PASS 995 rendered components: metric-specific current/prior comparison suppression, stale suppression, no Completeness/Partial, 996 bare overview amounts, unchanged month qualifications and truthful unavailable state");
