import assert from "node:assert/strict";
import { merchantRevenue } from "@/modules/merchants/revenue";
import { merchantDetailPageContext } from "@/modules/merchants/detail-presentation";
import { merchantListPageContext } from "@/modules/merchants/list-presentation";
import type { MerchantDetailRecord } from "@/modules/merchants/queries";
import { DEFAULT_LIST_DATE_RANGE } from "@/lib/list-date-range";

// Synthetic inputs; calculator rules and saved-profile semantics are contractual.
const profile = {
  rulesVersion: "payment_processing_economics_v1",
  processor: "nexio",
  riskType: "high",
  approvedMonthlyProcessingVolumeCents: BigInt(1_250_000),
  basisPoints: 150,
};
const revenue = merchantRevenue(profile);
assert.equal(revenue.estimatedMonthlyRecurringRevenueCents, "8820");
assert.equal(revenue.revenueDisplay, "$88.20/mo");
assert.equal(revenue.revenueKind, "est");
assert.equal(revenue.revenueBasis, "From $12,500.00 approved monthly volume at promotion.");
for (const input of [null, { ...profile, basisPoints: 6 }, { ...profile, rulesVersion: "v2" }]) {
  const unavailable = merchantRevenue(input);
  assert.equal(unavailable.revenueDisplay, "Not available");
  assert.equal(unavailable.estimatedMonthlyRecurringRevenueCents, null);
  assert.equal(unavailable.revenueKind, "none");
}
const zero = merchantRevenue({ ...profile, approvedMonthlyProcessingVolumeCents: BigInt(1), basisPoints: 7 });
assert.equal(zero.revenueDisplay, "$0.00/mo");
assert.equal(zero.revenueKind, "est");
assert.equal(zero.estimatedMonthlyRecurringRevenueCents, "0");
const tie = merchantRevenue({ ...profile, processor: "fiserv", riskType: "low", approvedMonthlyProcessingVolumeCents: BigInt(50_000), basisPoints: 1 });
assert.equal(tie.revenueDisplay, "$0.04/mo", "half-up cent rounding stays in the shared calculator");
const huge = merchantRevenue({ ...profile, processor: "fiserv", riskType: "low", approvedMonthlyProcessingVolumeCents: BigInt("900719925474099300"), basisPoints: 10000 });
assert.equal(huge.revenueDisplay, "$6,305,039,478,318,695.10/mo", "no lossy Number conversion or compact thousands");

const at = new Date("2026-11-02T12:00:00Z");
const merchant: MerchantDetailRecord = {
  ownerFilterId: null,
  ownerSearchText: "Owner",
  ...revenue,
  id: "synthetic", legalName: "Synthetic", dbaName: null, displayName: "Synthetic",
  contact: "Not provided", businessEmail: null, businessPhone: null, website: null,
  createdAt: at, updatedAt: at, lastActivityAt: at, ownerName: "Unassigned", ownerInitials: "U",
  operations: { status: "boarding", statusReason: null, waitingOn: "payline", ownerUserId: null, assigneeUserId: null, assigneeName: "Unassigned", mid: null, revision: 0, canEdit: false, canAssign: false, statusSince: null, waitingSince: null, assigneeSince: null },
  productApplicationCount: 0, uniqueProductCount: 0, applications: [], notes: [], activity: [],
};
for (const amount of [revenue, zero, merchantRevenue(null)]) {
  const row = { ...merchant, ...amount };
  for (const context of [
    merchantDetailPageContext(row, false, false),
    merchantListPageContext([row], [row], { quick: null, query: "", date: DEFAULT_LIST_DATE_RANGE, filters: [] }),
  ]) {
    const serialized = JSON.stringify(context);
    assert.ok(serialized.includes(amount.revenueDisplay));
    assert.ok(serialized.includes(amount.revenueBasis));
    assert.ok(!serialized.includes("$0.00") || amount.revenueKind === "est");
  }
}
console.log("PASS Merchant saved-profile presentation: exact cents, invalid/missing, valid zero, half-up, large amounts and list/detail assistant parity.");
