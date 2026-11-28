import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup as renderMarkup } from "react-dom/server";
// NewApplicationButton uses the real App Router context; static rendering needs its boundary.
const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch: async () => {} };
const renderToStaticMarkup = (node: ReactNode) => renderMarkup(createElement(AppRouterContext.Provider, { value: router }, node));

import { CanonicalDashboard } from "@/components/dashboard/canonical-dashboard";
import {
  buildAdminDashboardModel,
  buildAgentDashboardIncentive,
  buildAgentDashboardModel,
  buildEstimatedMrr,
  priorMonthComparisonDate,
  COMPLETED_APPLICATION_STATUSES,
  dashboardApplicationName,
  SUBMITTED_APPLICATION_STATUSES,
  type DashboardApplicationStatus,
  type DashboardCompletedMonth,
  type RawDashboardApplication
} from "@/modules/dashboard/canonical-dashboard-model";
import { AGENT_DASHBOARD_HARNESS_SCENARIOS } from "@/modules/dashboard/agent-dashboard-harness-fixtures";

const NOW = new Date("2026-09-06T18:00:00.000Z");

function application(
  id: string,
  status: DashboardApplicationStatus,
  overrides: Partial<RawDashboardApplication> = {}
): RawDashboardApplication {
  return {
    id,
    merchantId: null,
    externalReference: `APP-${id}`,
    merchantDbaName: null,
    merchantLegalName: null,
    draftData: { business: { legalName: `Business ${id}` } },
    publicSubmissionAutosaveData: null,
    status,
    waitingOn: "payline",
    assigneeName: "Alex Agent",
    assigneeEmail: "alex@example.com",
    createdAt: "2026-09-02T18:00:00.000Z",
    statusChangedAt: "2026-09-04T18:00:00.000Z",
    ...overrides
  };
}

function completedMonth(
  completedMonthValue: string,
  revenue: bigint,
  mids: number,
  average: bigint | null
): DashboardCompletedMonth {
  return {
    completedMonth: completedMonthValue,
    monthlyRecurringRevenueCents: revenue.toString(),
    midCount: mids,
    averageRevenuePerMidCents: average?.toString() ?? null
  };
}

function assertInOrder(text: string, values: string[]) {
  let previous = -1;
  for (const value of values) {
    const next = text.indexOf(value, previous + 1);
    assert.notEqual(next, -1, `Missing ${value}`);
    assert.ok(next > previous, `${value} is out of order`);
    previous = next;
  }
}

function dataChapterIds(html: string) {
  // Headings no longer carry decorative numbers. Keep proving the same ordered
  // sections, independently of their conditional visible title or period stamp.
  for (const [header] of html.matchAll(/<header\b[^>]*>[\s\S]*?<\/header>/g)) {
    assert.doesNotMatch(header, /<span\b[^>]*>\d{2}<\/span>/, "No decorative heading prefix");
  }
  return Array.from(html.matchAll(/<section\b[^>]*aria-labelledby="([^"]+)"/g))
    .map(([, id]) => id)
    .filter((id) => !["your-earnings", "agent-first-merchant", "agent-action"].includes(id));
}

function assertInitialChapterGeometry(html: string) {
  const chapters = html.match(/<section\b[^>]*aria-labelledby="[^"]+"[^>]*>/g) ?? [];
  assert.ok(chapters.length > 0, "Must exercise rendered Dashboard chapters");
  for (const chapter of chapters) {
    // Reserve the shell's usable height in SSR, before useUsableHeight runs.
    assert.match(chapter, /style="min-height:max\(420px, calc\(100vh - 56px\)\)"/);
    // Keep intrinsic content growth and the approved spacing/centering.
    assert.match(chapter, /class="flex flex-col justify-center py-16 sm:py-20"/);
  }
}

assert.deepEqual(SUBMITTED_APPLICATION_STATUSES, [
  "submitted", "in_review", "needs_information", "pending"
]);
assert.deepEqual(COMPLETED_APPLICATION_STATUSES, [
  "declined", "boarded", "live", "dormant", "closed"
]);

// All status/link/responsibility combinations pass through the same two builders.
const statuses: DashboardApplicationStatus[] = [
  "draft", "in_progress", "submitted", "in_review", "needs_information",
  "pending", "approved", "declined", "boarded", "live", "dormant", "closed"
];
const populationRows = statuses.flatMap((status) =>
  [null, "linked-merchant"].flatMap((merchantId) =>
    (["payline", "merchant", null] as const).map((waitingOn) =>
      application(`${status}-${merchantId ?? "unlinked"}-${waitingOn ?? "none"}`, status, {
        merchantId, waitingOn
      })
    )
  )
);
const populationAdmin = buildAdminDashboardModel({
  applications: populationRows,
  completedMonths: [], merchantIds: ["linked-merchant"], profiles: [],
  partners: [], partnerApplications: [], now: NOW
});
const populationAgent = buildAgentDashboardModel({
  applications: populationRows,
  merchantIds: ["linked-merchant"], profiles: [],
  hasLifetimeCreatedApplication: true, now: NOW
});
const expectedSubmittedIds = ["submitted", "in_review", "needs_information", "pending"]
  .flatMap((status) => ["payline", "merchant", "none"].map((waiting) => `${status}-unlinked-${waiting}`))
  .sort();
const expectedPreSubmittedIds = ["draft", "in_progress"]
  .flatMap((status) => ["payline", "merchant", "none"].map((waiting) => `${status}-unlinked-${waiting}`))
  .sort();
const adminSubmittedRows = [
  ...populationAdmin.submitted.payline,
  ...populationAdmin.submitted.merchant,
  ...populationAdmin.submitted.unavailable
].flatMap((group) => group.applications);
const agentSubmittedRows = [
  ...populationAgent.submitted.payline,
  ...populationAgent.submitted.merchant,
  ...populationAgent.submitted.unavailable
];
for (const rows of [adminSubmittedRows, agentSubmittedRows]) {
  assert.deepEqual(rows.map((row) => row.id).sort(), expectedSubmittedIds);
}
for (const rows of [
  populationAdmin.preSubmitted.groups.flatMap((group) => group.applications),
  populationAgent.preSubmitted.applications
]) {
  assert.deepEqual(rows.map((row) => row.id).sort(), expectedPreSubmittedIds);
}
for (const model of [populationAdmin, populationAgent]) {
  assert.equal(model.submitted.total, 12);
  assert.equal(model.preSubmitted.total, 6);
}
assert.equal(populationAgent.submitted.unavailable.length, 4);
assert.ok(populationAgent.submitted.unavailable.every((row) => row.waitingOn === null));

const estimate = buildEstimatedMrr({
  merchantIds: ["merchant-1", "merchant-2"],
  profiles: [{ merchantId: "merchant-1", promotedAt: "2026-09-05T16:00:00.000Z", estimatedMonthlyRecurringRevenueCents: BigInt(125_050) }],
  hasUnprofiledSeptemberPromotions: true,
  now: NOW
});
assert.deepEqual(estimate, {
  estimatedMonthlyRecurringRevenueCents: "125050",
  isLowerBound: true,
  comparisonDate: "2026-08-06T00:00:00.000Z",
  deltaCents: "125050"
});
for (const merchantIds of [[], ["older-merchant"]]) {
  assert.deepEqual(buildEstimatedMrr({ merchantIds, profiles: [], now: NOW }), {
    estimatedMonthlyRecurringRevenueCents: "0", isLowerBound: false,
    comparisonDate: "2026-08-06T00:00:00.000Z", deltaCents: "0"
  });
}

assert.equal(
  dashboardApplicationName(
    application("public-name", "submitted", {
      draftData: {},
      publicSubmissionAutosaveData: {
        business: { legalName: "Authoritative Public Business" }
      }
    })
  ),
  "Authoritative Public Business"
);
assert.equal(
  dashboardApplicationName(
    application("reference-name", "submitted", {
      draftData: {},
      publicSubmissionAutosaveData: null,
      externalReference: "APP-2042"
    })
  ),
  "APP-2042"
);

const admin = buildAdminDashboardModel({
  hasUnprofiledSeptemberPromotions: true,
  completedMonths: [
    completedMonth("2026-07-01", BigInt(4_060_100), 96, BigInt(42_293)),
    completedMonth("2026-06-01", BigInt(3_616_100), 87, BigInt(41_564)),
    completedMonth("2026-05-01", BigInt(2_584_200), 82, BigInt(31_515)),
    completedMonth("2026-04-01", BigInt(3_529_600), 77, BigInt(45_839)),
    completedMonth("2026-03-01", BigInt(3_780_200), 72, BigInt(52_503)),
    completedMonth("2026-02-01", BigInt(5_947_400), 71, BigInt(83_766))
  ],
  merchantIds: ["merchant-1", "merchant-2"],
  profiles: [
    {
      merchantId: "merchant-1",
      estimatedMonthlyRecurringRevenueCents: BigInt(125_050), promotedAt: "2026-09-05T16:00:00.000Z"
    }
  ],
  applications: [
    application("submitted", "submitted"),
    application("review", "in_review", { waitingOn: "merchant" }),
    application("completed", "pending", { waitingOn: null }),
    application("excluded-approved", "approved"),
    application("draft", "draft"),
    application("terminal", "live")
  ],
  partners: [
    {
      id: "partner-1",
      name: "Zed Partner",
      email: "zed@example.com",
      createdAt: "2026-09-01T00:00:00.000Z"
    }
  ],
  partnerApplications: [
    {
      ...application("partner-app", "closed"),
      createdByUserId: "partner-1"
    },
    {
      ...application("partner-approved", "approved"),
      createdByUserId: "partner-1"
    },
    {
      ...application("partner-linked", "pending", { merchantId: "merchant-1" }),
      createdByUserId: "partner-1"
    }
  ],
  now: NOW
});

assert.equal(admin.submitted.total, 3);
assert.equal(admin.preSubmitted.total, 1);
assert.equal(admin.partners.applicationCount, 3);
assert.equal(admin.partners.newPartnerApplicationCount, 3);
assert.deepEqual(admin.partners.activity[0].applications.map((row) => row.id).sort(), [
  "partner-app", "partner-approved", "partner-linked"
]);

const adminHtml = renderToStaticMarkup(
  createElement(CanonicalDashboard, { readModel: admin })
);
assertInitialChapterGeometry(adminHtml);
assertInOrder(adminHtml, [
  "Monthly Recurring Revenue",
  "eMRR ADDED THIS MONTH",
  "Submitted Applications",
  "Pre-Submitted Applications",
  "Partners"
]);
assert.match(adminHtml, /\$40,601/);
assert.match(adminHtml, /Six-month trajectory/);
assert.match(adminHtml, /versus Aug 6\./, "Reporting comparison day must not shift to Aug 5 in Phoenix.");
assert.match(adminHtml, /≥ \$1,250\.50/);
assert.match(adminHtml, /↑ ≥\$1,250\.50/);
assert.doesNotMatch(adminHtml, /Merchants profiled|authoritative lower bound/);
assert.match(adminHtml, /aria-label="Completed: 1 Application"/);
assert.match(adminHtml, /Completed: 1\./);
assert.doesNotMatch(adminHtml, /Responsibility unavailable/);
assert.deepEqual(dataChapterIds(adminHtml), ["dashboard-mrr", "dashboard-estimated-mrr", "dashboard-submitted", "dashboard-pre-submitted", "dashboard-partners"]);
assert.doesNotMatch(adminHtml, /fixture=/);
assert.doesNotMatch(adminHtml, /table-concept/);
assert.doesNotMatch(adminHtml, /Business terminal/);

const missingAdmin = buildAdminDashboardModel({
  completedMonths: [],
  merchantIds: ["merchant-1"],
  profiles: [],
  applications: [],
  partners: [],
  partnerApplications: [],
  now: NOW
});
const missingHtml = renderToStaticMarkup(
  createElement(CanonicalDashboard, { readModel: missingAdmin })
);
assert.match(missingHtml, /No completed-month snapshot/);
assert.match(missingHtml, /\$0 change/);
assert.doesNotMatch(missingHtml, /\$0.*Economics v1 profiles unavailable/);
assert.doesNotMatch(missingHtml, /Completed:|>Completed<|Responsibility unavailable/);

const zeroAdmin = buildAdminDashboardModel({
  completedMonths: [completedMonth("2026-08-01", BigInt(0), 0, null)],
  merchantIds: [],
  profiles: [],
  applications: [],
  partners: [],
  partnerApplications: [],
  now: NOW
});
const zeroHtml = renderToStaticMarkup(
  createElement(CanonicalDashboard, { readModel: zeroAdmin })
);
assert.match(zeroHtml, /\$0/);
assert.match(zeroHtml, /Average unavailable/);
assert.doesNotMatch(zeroHtml, /No completed-month snapshot/);

assert.deepEqual(
  buildAgentDashboardIncentive({
    merchantCount: 0,
    approvedMilestoneAuthority: "not-reached",
    clerkAccountCreatedAt: "2026-09-01T16:30:00.000Z",
    now: NOW
  }),
  {
    status: "eligible",
    eligibleThrough: "2026-09-15T16:30:00.000Z"
  }
);
assert.deepEqual(
  buildAgentDashboardIncentive({
    merchantCount: 0,
    approvedMilestoneAuthority: "not-reached",
    clerkAccountCreatedAt: "2026-08-01T16:30:00.000Z",
    now: NOW
  }),
  { status: "expired", eligibleThrough: null }
);
assert.deepEqual(
  buildAgentDashboardIncentive({
    merchantCount: 0,
    approvedMilestoneAuthority: "not-reached",
    clerkAccountCreatedAt: null,
    now: NOW
  }),
  { status: "unavailable", eligibleThrough: null }
);
assert.deepEqual(
  buildAgentDashboardIncentive({
    merchantCount: 1,
    approvedMilestoneAuthority: "not-reached",
    clerkAccountCreatedAt: "2026-09-01T16:30:00.000Z",
    now: NOW
  }),
  { status: "achieved", eligibleThrough: null }
);
assert.deepEqual(
  buildAgentDashboardIncentive({
    merchantCount: 0,
    approvedMilestoneAuthority: "unavailable",
    clerkAccountCreatedAt: "2026-09-01T16:30:00.000Z",
    now: NOW
  }),
  { status: "unavailable", eligibleThrough: null }
);
assert.deepEqual(
  buildAgentDashboardIncentive({
    merchantCount: 0,
    approvedMilestoneAuthority: "reached",
    clerkAccountCreatedAt: "2026-09-01T16:30:00.000Z",
    now: NOW
  }),
  { status: "achieved", eligibleThrough: null }
);

const merchantWithCompleteEconomics = buildAgentDashboardModel({
  merchantIds: ["merchant-1"],
  profiles: [
    {
      merchantId: "merchant-1",
      estimatedMonthlyRecurringRevenueCents: BigInt(125_050), promotedAt: "2026-09-05T16:00:00.000Z"
    }
  ],
  applications: [application("merchant-agent", "approved", { merchantId: "merchant-1" })],
  hasLifetimeCreatedApplication: true,
  approvedMilestoneAuthority: "reached",
  clerkAccountCreatedAt: "2026-09-01T16:30:00.000Z",
  now: NOW
});
assert.equal(merchantWithCompleteEconomics.lifecycleState, "residual-pending");
assert.equal(merchantWithCompleteEconomics.incentive.status, "achieved");
assert.equal(merchantWithCompleteEconomics.submitted.total, 0);
assert.equal(
  merchantWithCompleteEconomics.approvedMilestoneAuthority,
  "reached"
);
assert.equal(merchantWithCompleteEconomics.estimatedMrr.isLowerBound, false);
assert.doesNotMatch(
  renderToStaticMarkup(
    createElement(CanonicalDashboard, { readModel: merchantWithCompleteEconomics })
  ),
  /Monthly Earnings|>Monthly Recurring Revenue</
);
assert.doesNotMatch(
  renderToStaticMarkup(
    createElement(CanonicalDashboard, { readModel: merchantWithCompleteEconomics })
  ),
  /\$300|Eligible through/
);

// An archived source Application is absent from every Application-derived
// input. Its promoted Merchant and Economics profile remain durable and keep
// the source owner in the residual-pending lifecycle.
const archivedSourceWithDurableMerchant = buildAgentDashboardModel({
  merchantIds: ["merchant-from-archived-source"],
  profiles: [
    {
      merchantId: "merchant-from-archived-source",
      estimatedMonthlyRecurringRevenueCents: BigInt(245_075), promotedAt: "2026-09-05T16:00:00.000Z"
    }
  ],
  applications: [],
  hasLifetimeCreatedApplication: true,
  clerkAccountCreatedAt: "2026-08-01T16:30:00.000Z",
  now: NOW
});
assert.equal(archivedSourceWithDurableMerchant.submitted.total, 0);
assert.equal(archivedSourceWithDurableMerchant.preSubmitted.total, 0);
assert.equal(archivedSourceWithDurableMerchant.hasLifetimeCreatedApplication, true);
assert.equal(archivedSourceWithDurableMerchant.merchantCount, 1);
assert.deepEqual(archivedSourceWithDurableMerchant.estimatedMrr, {
  estimatedMonthlyRecurringRevenueCents: "245075",
  isLowerBound: false,
  comparisonDate: "2026-08-06T00:00:00.000Z",
  deltaCents: "245075"
});
assert.equal(
  archivedSourceWithDurableMerchant.lifecycleState,
  "residual-pending"
);
assert.equal(
  archivedSourceWithDurableMerchant.approvedMilestoneAuthority,
  "not-reached"
);
const archivedSourceHtml = renderToStaticMarkup(
  createElement(CanonicalDashboard, {
    readModel: archivedSourceWithDurableMerchant
  })
);
assert.match(archivedSourceHtml, /\$2,450\.75/);
assert.doesNotMatch(archivedSourceHtml, /Monthly Earnings|>Monthly Recurring Revenue</);
assert.doesNotMatch(
  archivedSourceHtml,
  /Your first Merchant is approved|First approved Merchant/
);
assert.doesNotMatch(archivedSourceHtml, /Create (your first|another) Application/);

const established = buildAgentDashboardModel({
  earningsMonths: [
    { completedMonth: "2026-08-01", totalEarningsCents: "125000", midCount: 5 },
    { completedMonth: "2026-07-01", totalEarningsCents: "0", midCount: 4 }
  ],
  merchantIds: ["merchant-established"],
  profiles: [
    {
      merchantId: "merchant-established",
      estimatedMonthlyRecurringRevenueCents: BigInt(84_500), promotedAt: "2026-09-05T16:00:00.000Z"
    }
  ],
  applications: [],
  hasLifetimeCreatedApplication: true,
  clerkAccountCreatedAt: "2026-08-01T16:30:00.000Z",
  completedMonths: [
    completedMonth("2026-08-01", BigInt(125_000), 5, BigInt(25_000)),
    completedMonth("2026-07-01", BigInt(100_000), 4, BigInt(25_000))
  ],
  now: NOW
});
assert.equal(established.lifecycleState, "established");
const establishedHtml = renderToStaticMarkup(
  createElement(CanonicalDashboard, { readModel: established })
);
assert.match(establishedHtml, /\$1,250/);
assert.match(establishedHtml, /Completed-month trajectory/);
assert.doesNotMatch(establishedHtml, /\$300|Eligible through/);

const submittedEligible = buildAgentDashboardModel({
  merchantIds: [],
  profiles: [],
  applications: [
    application("eligible-payline", "submitted", { waitingOn: "payline" }),
    application("eligible-merchant", "in_review", { waitingOn: "merchant" }),
    application("eligible-unavailable", "needs_information", { waitingOn: null }),
    application("eligible-draft", "draft")
  ],
  hasLifetimeCreatedApplication: true,
  clerkAccountCreatedAt: "2026-09-01T16:30:00.000Z",
  now: NOW
});
assert.equal(submittedEligible.lifecycleState, "submitted-work");
assert.equal(submittedEligible.incentive.status, "eligible");
const submittedEligibleHtml = renderToStaticMarkup(
  createElement(CanonicalDashboard, { readModel: submittedEligible })
);
assertInOrder(submittedEligibleHtml, [
  "First Merchant",
  "Submitted Applications",
  "Pre-Submitted Applications"
]);
assert.match(submittedEligibleHtml, /\$300/);
assert.match(submittedEligibleHtml, /Eligible through Sep 15, 2026/);
assert.match(submittedEligibleHtml, /Waiting on Two of Swords/);
assert.match(submittedEligibleHtml, /Waiting on Merchant/);
assert.match(submittedEligibleHtml, /aria-label="Completed: 1 Application"/);
assert.doesNotMatch(submittedEligibleHtml, /Responsibility unavailable/);

for (const incentiveCase of [
  { label: "expired", clerkAccountCreatedAt: "2026-08-01T16:30:00.000Z" },
  { label: "unavailable", clerkAccountCreatedAt: null }
]) {
  const model = buildAgentDashboardModel({
    merchantIds: [],
    profiles: [],
    applications: [application(`submitted-${incentiveCase.label}`, "pending")],
    hasLifetimeCreatedApplication: true,
    clerkAccountCreatedAt: incentiveCase.clerkAccountCreatedAt,
    now: NOW
  });
  const html = renderToStaticMarkup(
    createElement(CanonicalDashboard, { readModel: model })
  );
  assert.equal(model.lifecycleState, "submitted-work");
  assert.equal(model.incentive.status, incentiveCase.label);
  assert.match(html, /Submitted Applications/);
  assert.doesNotMatch(html, /First Merchant|\$300|Eligible through|What happens next/);
}

const preSubmittedEligible = buildAgentDashboardModel({
  merchantIds: [],
  profiles: [],
  applications: [application("pre-eligible", "in_progress")],
  hasLifetimeCreatedApplication: true,
  clerkAccountCreatedAt: "2026-09-01T16:30:00.000Z",
  now: NOW
});
assert.equal(preSubmittedEligible.lifecycleState, "pre-submitted-work");
const preSubmittedEligibleHtml = renderToStaticMarkup(
  createElement(CanonicalDashboard, { readModel: preSubmittedEligible })
);
assert.match(preSubmittedEligibleHtml, /\$300/);
assert.match(preSubmittedEligibleHtml, /Eligible through Sep 15, 2026/);
assert.match(preSubmittedEligibleHtml, /Pre-Submitted Applications/);
assert.doesNotMatch(preSubmittedEligibleHtml, /aria-labelledby="agent-submitted"/);

for (const clerkAccountCreatedAt of [
  "2026-08-01T16:30:00.000Z",
  null
]) {
  const model = buildAgentDashboardModel({
    merchantIds: [],
    profiles: [],
    applications: [application("pre-normal", "draft")],
    hasLifetimeCreatedApplication: true,
    clerkAccountCreatedAt,
    now: NOW
  });
  const html = renderToStaticMarkup(
    createElement(CanonicalDashboard, { readModel: model })
  );
  assert.equal(model.lifecycleState, "pre-submitted-work");
  assert.match(html, /Pre-Submitted Applications/);
  assert.doesNotMatch(html, /First Merchant|\$300|Eligible through|What happens next/);
}

const approvedMilestone = buildAgentDashboardModel({
  merchantIds: [],
  profiles: [],
  applications: [application("approved-milestone", "approved")],
  hasLifetimeCreatedApplication: true,
  approvedMilestoneAuthority: "reached",
  clerkAccountCreatedAt: "2026-09-01T16:30:00.000Z",
  now: NOW
});
assert.equal(approvedMilestone.lifecycleState, "restart");
assert.equal(approvedMilestone.submitted.total, 0);
assert.equal(approvedMilestone.incentive.status, "achieved");
assert.doesNotMatch(
  renderToStaticMarkup(
    createElement(CanonicalDashboard, { readModel: approvedMilestone })
  ),
  /\$300|Eligible through|First Merchant/
);

for (const hasLifetimeCreatedApplication of [true, false]) {
  for (const remainingStatus of [null, "pending", "in_progress"] as const) {
    const model = buildAgentDashboardModel({
      merchantIds: [], profiles: [],
      applications: [
        application("approved-owner", "approved"),
        ...(remainingStatus ? [application("remaining-work", remainingStatus)] : [])
      ],
      hasLifetimeCreatedApplication,
      approvedMilestoneAuthority: "reached",
      clerkAccountCreatedAt: "2026-09-01T16:30:00.000Z",
      now: NOW
    });
    assert.equal(model.lifecycleState, remainingStatus === "pending"
      ? "submitted-work"
      : remainingStatus === "in_progress"
        ? "pre-submitted-work"
        : hasLifetimeCreatedApplication ? "restart" : "no-applications");
    assert.equal(model.incentive.status, "achieved");
    assert.equal(model.submitted.total, remainingStatus === "pending" ? 1 : 0);
    assert.equal(model.preSubmitted.total, remainingStatus === "in_progress" ? 1 : 0);
    const html = renderToStaticMarkup(createElement(CanonicalDashboard, { readModel: model }));
    assert.doesNotMatch(html, /\$300|Eligible through|Bring on your first Merchant|approved-owner/);
    if (!remainingStatus) {
      assert.match(html, hasLifetimeCreatedApplication ? /Create another Application/ : /Create your first Application/);
      if (!hasLifetimeCreatedApplication) {
        assert.match(html, /id="agent-action"[^>]*>Keep building your book\. Create your first Application\./);
        assert.match(html, /<h3[^>]*>Keep building your book<\/h3>/);
      }
    }
  }
}

const approvedHistoryUnavailable = buildAgentDashboardModel({
  merchantIds: [],
  profiles: [],
  applications: [],
  hasLifetimeCreatedApplication: true,
  approvedMilestoneAuthority: "unavailable",
  clerkAccountCreatedAt: "2026-09-01T16:30:00.000Z",
  now: NOW
});
assert.equal(approvedHistoryUnavailable.lifecycleState, "restart");
assert.equal(approvedHistoryUnavailable.incentive.status, "unavailable");
assert.doesNotMatch(
  renderToStaticMarkup(
    createElement(CanonicalDashboard, { readModel: approvedHistoryUnavailable })
  ),
  /\$300|Eligible through|What happens next/
);

const archiveOnlyRestart = buildAgentDashboardModel({
  merchantIds: [],
  profiles: [],
  applications: [],
  hasLifetimeCreatedApplication: true,
  clerkAccountCreatedAt: "2026-08-01T16:30:00.000Z",
  now: NOW
});
assert.equal(archiveOnlyRestart.lifecycleState, "restart");
const archiveOnlyRestartHtml = renderToStaticMarkup(
  createElement(CanonicalDashboard, { readModel: archiveOnlyRestart })
);
assert.match(archiveOnlyRestartHtml, /Create another Application/);
assert.doesNotMatch(
  archiveOnlyRestartHtml,
  /aria-labelledby="agent-(submitted|pre-submitted)"|\$300/
);

const eligibleRestart = buildAgentDashboardModel({
  merchantIds: [],
  profiles: [],
  applications: [],
  hasLifetimeCreatedApplication: true,
  clerkAccountCreatedAt: "2026-09-01T16:30:00.000Z",
  now: NOW
});
assert.equal(eligibleRestart.lifecycleState, "restart");
const eligibleRestartHtml = renderToStaticMarkup(
  createElement(CanonicalDashboard, { readModel: eligibleRestart })
);
assert.match(eligibleRestartHtml, /Create another Application/);
assert.doesNotMatch(eligibleRestartHtml, /Create your first Application/);
assert.match(eligibleRestartHtml, /\$300/);
assert.match(eligibleRestartHtml, /Eligible through Sep 15, 2026/);

for (const testCase of [
  {
    status: "eligible",
    clerkAccountCreatedAt: "2026-09-01T16:30:00.000Z",
    advertises: true
  },
  {
    status: "expired",
    clerkAccountCreatedAt: "2026-08-01T16:30:00.000Z",
    advertises: false
  },
  { status: "unavailable", clerkAccountCreatedAt: null, advertises: false }
]) {
  const model = buildAgentDashboardModel({
    merchantIds: [],
    profiles: [],
    applications: [],
    hasLifetimeCreatedApplication: false,
    clerkAccountCreatedAt: testCase.clerkAccountCreatedAt,
    now: NOW
  });
  const html = renderToStaticMarkup(
    createElement(CanonicalDashboard, { readModel: model })
  );
  assert.equal(model.lifecycleState, "no-applications");
  assert.equal(model.incentive.status, testCase.status);
  assert.match(html, /Create your first Application/);
  if (testCase.advertises) {
    assert.match(html, /\$300/);
    assert.match(html, /Eligible through Sep 15, 2026/);
  } else {
    assert.doesNotMatch(html, /\$300|Eligible through|What happens next/);
  }
}

const expectedHarnessChapters: Record<string, string[]> = {
  "established-complete": ["agent-monthly-earnings", "dashboard-estimated-mrr", "agent-submitted", "agent-pre-submitted"],
  "earnings-without-merchants": ["agent-monthly-earnings", "dashboard-estimated-mrr"],
  "earnings-zero": ["agent-monthly-earnings", "dashboard-estimated-mrr"],
  "residual-pending-partial": ["dashboard-estimated-mrr", "agent-submitted"],
  "residual-pending-unavailable": ["dashboard-estimated-mrr"],
  "archived-source-merchant-survival": ["dashboard-estimated-mrr"],
  "submitted-eligible-mixed": ["dashboard-estimated-mrr", "agent-submitted", "agent-pre-submitted"],
  "submitted-expired": ["dashboard-estimated-mrr", "agent-submitted"],
  "submitted-unavailable": ["dashboard-estimated-mrr", "agent-submitted"],
  "restart-approved-achieved": ["dashboard-estimated-mrr"],
  "no-applications-approved-achieved": ["dashboard-estimated-mrr"],
  "submitted-approved-mixed": ["dashboard-estimated-mrr", "agent-submitted", "agent-pre-submitted"],
  "pre-submitted-approved-achieved": ["dashboard-estimated-mrr", "agent-pre-submitted"],
  "residual-pending-linked-exclusion": ["dashboard-estimated-mrr", "agent-pre-submitted"],
  "pre-submitted-eligible": ["dashboard-estimated-mrr", "agent-pre-submitted"],
  "pre-submitted-expired": ["dashboard-estimated-mrr", "agent-pre-submitted"],
  "pre-submitted-unavailable": ["dashboard-estimated-mrr", "agent-pre-submitted"],
  "restart-archive-only": ["dashboard-estimated-mrr"],
  "restart-eligible": ["dashboard-estimated-mrr"],
  "restart-unavailable": ["dashboard-estimated-mrr"],
  "no-applications-eligible": ["dashboard-estimated-mrr"],
  "no-applications-expired": ["dashboard-estimated-mrr"],
  "no-applications-unavailable": ["dashboard-estimated-mrr"]
};
assert.equal(AGENT_DASHBOARD_HARNESS_SCENARIOS.length, Object.keys(expectedHarnessChapters).length);
for (const scenario of AGENT_DASHBOARD_HARNESS_SCENARIOS) {
  assert.equal(scenario.model.kind, "agent");
  assert.doesNotMatch(JSON.stringify(scenario.model), /\$400|30–90|fixture=/);
  const html = renderToStaticMarkup(createElement(CanonicalDashboard, { readModel: scenario.model }));
  assertInitialChapterGeometry(html);
  assert.deepEqual(dataChapterIds(html), expectedHarnessChapters[scenario.id], scenario.id);
  assert.doesNotMatch(html, /Responsibility unavailable|Current status/);
  if (scenario.model.submitted.unavailable.length === 0) {
    assert.doesNotMatch(html, /aria-label="Completed:|>Completed</);
  }
}
// Published earnings are a presentation fact, independent of every lifecycle input.
for (const scenario of AGENT_DASHBOARD_HARNESS_SCENARIOS) {
  const withoutHistory = { ...scenario.model, earningsMonths: [] };
  const withHistory = { ...withoutHistory, earningsMonths: [
    { completedMonth: "2026-08-01", totalEarningsCents: "0", midCount: 3 }
  ] };
  const publishedHtml = renderToStaticMarkup(createElement(CanonicalDashboard, { readModel: withHistory }));
  const missingHtml = renderToStaticMarkup(createElement(CanonicalDashboard, {
    readModel: { ...withoutHistory, earningsMonths: [] }
  }));
  assert.match(publishedHtml, /Monthly Earnings/);
  assert.match(publishedHtml, /earnings period/);
  assert.match(publishedHtml, /3 MIDs/);
  assert.doesNotMatch(publishedHtml, />Monthly Recurring Revenue<|latest completed residual period|average revenue|per MID/);
  assert.doesNotMatch(missingHtml, /Monthly Earnings/);
}
const historyOnly = AGENT_DASHBOARD_HARNESS_SCENARIOS.find(s => s.id === "earnings-without-merchants")!.model;
for (const merchantIds of [[], ["synthetic-merchant"]]) {
  const inputs = {
    merchantIds,
    profiles: [{ merchantId: "synthetic-merchant", estimatedMonthlyRecurringRevenueCents: BigInt(55500), promotedAt: "2026-09-05T16:00:00.000Z" }],
    applications: [application("earnings-invariant-submitted", "submitted"), application("earnings-invariant-draft", "draft")],
    hasLifetimeCreatedApplication: true,
    clerkAccountCreatedAt: "2026-09-01T16:30:00.000Z",
    now: NOW
  };
  const unpublished = buildAgentDashboardModel(inputs);
  const published = buildAgentDashboardModel({ ...inputs, earningsMonths: historyOnly.earningsMonths });
  assert.deepEqual({ ...published, earningsMonths: [] }, unpublished,
    "Adding authoritative history must leave all lifecycle, incentive, eMRR and Application facts unchanged.");
}
assert.equal(historyOnly.merchantCount, 0);
assert.equal(historyOnly.lifecycleState, "restart");
assert.equal(historyOnly.incentive.status, "expired");
assert.equal(historyOnly.earningsMonths.length, 6);
assert.equal(historyOnly.earningsMonths[0].completedMonth, "2026-08-01");
const historyOnlyHtml = renderToStaticMarkup(createElement(CanonicalDashboard, { readModel: historyOnly }));
assert.match(historyOnlyHtml, /Six-month trajectory/);
assert.match(historyOnlyHtml, /\$2,450\.75/);
assert.match(historyOnlyHtml, /7 MIDs/);
const missingMonth = buildAgentDashboardModel({
  merchantIds: [], profiles: [], applications: [], hasLifetimeCreatedApplication: false,
  clerkAccountCreatedAt: null, now: NOW,
  earningsMonths: [
    { completedMonth: "2026-06-01", totalEarningsCents: "0", midCount: 4 },
    { completedMonth: "2026-08-01", totalEarningsCents: "1000", midCount: 0 }
  ]
});
assert.deepEqual(missingMonth.earningsMonths.map(m => m.completedMonth), ["2026-08-01", "2026-06-01"]);
assert.equal(missingMonth.lifecycleState, "no-applications");
assert.equal(missingMonth.incentive.status, "unavailable");
const earningsZeroHtml = renderToStaticMarkup(createElement(CanonicalDashboard, {
  readModel: AGENT_DASHBOARD_HARNESS_SCENARIOS.find(s => s.id === "earnings-zero")!.model
}));
assert.match(earningsZeroHtml, /Monthly Earnings/);
assert.match(earningsZeroHtml, /\$0/);
assert.match(earningsZeroHtml, /0 MIDs/);
assert.doesNotMatch(earningsZeroHtml, /trajectory/);

const linkedHarness = AGENT_DASHBOARD_HARNESS_SCENARIOS.find(
  (scenario) => scenario.id === "residual-pending-linked-exclusion"
)!.model;
assert.equal(linkedHarness.submitted.total, 0);
assert.equal(linkedHarness.preSubmitted.total, 1);
assert.equal(linkedHarness.preSubmitted.applications[0].name, "Meadowbrook Supply");
assert.equal(linkedHarness.merchantCount, 1);
assert.equal(linkedHarness.estimatedMrr.estimatedMonthlyRecurringRevenueCents, "125050");
assert.deepEqual(
  new Set(
    AGENT_DASHBOARD_HARNESS_SCENARIOS.map(
      (scenario) => scenario.model.lifecycleState
    )
  ),
  new Set([
    "established",
    "residual-pending",
    "submitted-work",
    "pre-submitted-work",
    "restart",
    "no-applications"
  ])
);
assert.deepEqual(
  new Set(
    AGENT_DASHBOARD_HARNESS_SCENARIOS.map(
      (scenario) => scenario.model.incentive.status
    )
  ),
  new Set(["eligible", "expired", "unavailable", "achieved"])
);

const readModelSource = readFileSync(
  path.join(
    process.cwd(),
    "modules/dashboard/canonical-dashboard-read-model.server.ts"
  ),
  "utf8"
);
const dashboardSource = readFileSync(
  path.join(process.cwd(), "components/dashboard/canonical-dashboard.tsx"),
  "utf8"
);
const appContextSource = readFileSync(
  path.join(process.cwd(), "lib/app-context.ts"),
  "utf8"
);
const canonicalPageSource = readFileSync(
  path.join(process.cwd(), "components/dashboard/internal-dashboard-page.tsx"),
  "utf8"
);
const harnessPageSource = readFileSync(
  path.join(process.cwd(), "app/dashboard/dev-tools/agent-states/page.tsx"),
  "utf8"
);
const harnessFixtureSource = readFileSync(
  path.join(
    process.cwd(),
    "modules/dashboard/agent-dashboard-harness-fixtures.ts"
  ),
  "utf8"
);
const recordExitSource = dashboardSource.slice(
  dashboardSource.indexOf("function RecordExit"),
  dashboardSource.indexOf("function ApplicationRow")
);
function readFunctionSource(functionName: string, nextFunctionName: string) {
  const start = readModelSource.indexOf(`async function ${functionName}`);
  const end = readModelSource.indexOf(`async function ${nextFunctionName}`, start);
  assert.notEqual(start, -1, `Missing ${functionName}`);
  assert.notEqual(end, -1, `Missing ${nextFunctionName}`);
  return readModelSource.slice(start, end);
}

const currentApplicationsSource = readFunctionSource(
  "readCurrentApplications",
  "readMerchantIds"
);
const merchantIdsSource = readFunctionSource(
  "readMerchantIds",
  "readEconomicsProfiles"
);
const economicsProfilesSource = readFunctionSource(
  "readEconomicsProfiles",
  "readSeptemberCoverage"
);
const partnersSource = readFunctionSource("readPartners", "readLifetimeCreatedApplication");
const lifetimeCreatedSource = readFunctionSource(
  "readLifetimeCreatedApplication",
  "readApprovedMilestoneAuthority"
);
const approvedMilestoneSource = readFunctionSource(
  "readApprovedMilestoneAuthority",
  "getCanonicalDashboardReadModel"
);
assert.match(dashboardSource, /href={`\/applications\/\$\{application\.id\}`}/);
assert.match(
  dashboardSource,
  /className="absolute left-0 bottom-0 top-0 sm:-left-8"/
);
assert.doesNotMatch(
  dashboardSource,
  /className="absolute -left-5 bottom-0 top-0 sm:-left-8"/
);
assert.match(recordExitSource, /hover:text-\[#8FEBC7\]/);
assert.match(recordExitSource, /focus-visible:text-\[#8FEBC7\]/);
assert.doesNotMatch(recordExitSource, /color: BX\.inkSoft/);
assert.match(dashboardSource, /const currentIsLatest = active === chronological\.length - 1/);
assert.match(dashboardSource, /const showBar = !agent \|\| visibleBuckets\.length > 1/);
assert.match(dashboardSource, /First approved Merchant/);
assert.match(dashboardSource, /onFocus=\{\(\) => setActive\(true\)\}/);
assert.match(readModelSource, /publicSubmissionAutosaveData/);
assert.match(readModelSource, /publicSubmissionSessions\.autosaveData/);
assert.doesNotMatch(dashboardSource, /\/agent|fixture=|table-concept/);
assert.doesNotMatch(dashboardSource, /\$400|30[–-]90/);
assert.match(
  readModelSource,
  /eq\(applications\.organizationId, appContext\.organization\.id\),\s*isNull\(applications\.archivedAt\),\s*isNull\(applications\.merchantId\),\s*inArray\(applications\.status, CURRENT_DASHBOARD_STATUSES\)/
);
assert.match(
  readModelSource,
  /eq\(applications\.createdByUserId, appContext\.user\.id\)/
);
assert.doesNotMatch(lifetimeCreatedSource, /applications\.archivedAt/);
assert.doesNotMatch(lifetimeCreatedSource, /applications\.(merchantId|status|ownerUserId)/);
assert.match(lifetimeCreatedSource, /eq\(applications\.createdByUserId, appContext\.user\.id\)/);
assert.match(currentApplicationsSource, /eq\(applications\.ownerUserId, appContext\.user\.id\)/);
assert.doesNotMatch(currentApplicationsSource, /applications\.createdByUserId/);
assert.match(partnersSource, /applications\.createdByUserId/);
assert.match(partnersSource, /isNull\(applications\.archivedAt\)/);
assert.match(partnersSource, /gte\(applications\.createdAt, monthStartUtc\(now\)\)/);
assert.doesNotMatch(partnersSource, /isNull\(applications\.merchantId\)|applications\.status/);
assert.match(
  approvedMilestoneSource,
  /eq\(applications\.ownerUserId, appContext\.user\.id\)/
);
assert.match(
  approvedMilestoneSource,
  /row\.status === "approved"/
);
assert.match(approvedMilestoneSource, /COMPLETED_APPLICATION_STATUSES/);
assert.match(approvedMilestoneSource, /return "unavailable" as const/);
assert.doesNotMatch(
  approvedMilestoneSource,
  /applications\.merchantId|applicationNotes|eq\(applications\.statusChangedAt/
);
assert.match(
  readModelSource,
  /dashboardProfileSourceApplications\.ownerUserId/
);
assert.doesNotMatch(
  readModelSource,
  /isNull\(dashboardProfileSourceApplications\.archivedAt\)/
);
assert.match(currentApplicationsSource, /isNull\(applications\.archivedAt\)/);
assert.doesNotMatch(merchantIdsSource, /applications\.archivedAt/);
assert.doesNotMatch(merchantIdsSource, /isNull\(applications\.merchantId\)|CURRENT_DASHBOARD_STATUSES/);
assert.match(merchantIdsSource, /eq\(applications\.ownerUserId, appContext\.user\.id\)/);
assert.doesNotMatch(economicsProfilesSource, /dashboardProfileSourceApplications\.archivedAt/);
assert.doesNotMatch(economicsProfilesSource, /CURRENT_DASHBOARD_STATUSES|isNull\(.*merchantId\)/);
assert.doesNotMatch(readModelSource, /monthlyVolume\s*\*|0\.005/);
assert.match(readModelSource, /clerkAccountCreatedAt: appContext\.user\.clerkAccountCreatedAt \?\? null/);
assert.match(readModelSource, /completedMonths: \[\]/);
assert.match(appContextSource, /new Date\(clerkUser\.createdAt\)\.toISOString\(\)/);
assert.doesNotMatch(canonicalPageSource, /searchParams|fixture/);
assert.match(harnessPageSource, /process\.env\.NODE_ENV !== "development"/);
assert.match(harnessPageSource, /process\.env\.VERCEL_ENV === "preview"/);
assert.match(harnessPageSource, /process\.env\.VERCEL_ENV === "production"/);
assert.match(harnessPageSource, /isAdmin\(appContext\)/);
assert.doesNotMatch(harnessFixtureSource, /getDb|server-only|clerkClient|currentUser/);

console.log("Canonical Dashboard QA passed.");

// dashboard launch baseline: promotion cohorts, launch rule, date edges and one Merchant once.
const datedProfile = (merchantId: string, promotedAt: string, cents: bigint) => ({
  merchantId, promotedAt, estimatedMonthlyRecurringRevenueCents: cents
});
const monthProfiles = [
  datedProfile("august-ignored", "2026-08-10T12:00:00Z", BigInt(999999)),
  datedProfile("start", "2026-09-01T00:00:00Z", BigInt(10001)),
  datedProfile("today", "2026-09-10T12:00:00Z", BigInt(25050)),
  datedProfile("today", "2026-09-10T12:00:00Z", BigInt(25050)),
  datedProfile("future", "2026-09-10T12:00:00.001Z", BigInt(90000)),
  datedProfile("later", "2026-09-30T12:00:00Z", BigInt(80000)),
  datedProfile("outside-scope", "2026-09-05T12:00:00Z", BigInt(70000))
];
const launch = buildEstimatedMrr({
  merchantIds: ["august-ignored", "start", "today", "today", "future", "later"],
  profiles: monthProfiles, now: new Date("2026-09-10T12:00:00Z"),
  hasUnprofiledSeptemberPromotions: true
});
assert.deepEqual(launch, {
  estimatedMonthlyRecurringRevenueCents: "35051", deltaCents: "35051",
  comparisonDate: "2026-08-10T00:00:00.000Z", isLowerBound: true
});
for (const [date, prior] of [
  ["2027-01-01", "2026-12-01"], ["2027-03-29", "2027-02-28"],
  ["2027-03-30", "2027-02-28"], ["2027-03-31", "2027-02-28"],
  ["2028-03-31", "2028-02-29"], ["2027-05-31", "2027-04-30"]
]) {
  assert.equal(priorMonthComparisonDate(new Date(date)).toISOString().slice(0, 10), prior);
}
const octoberProfiles = [
  datedProfile("september", "2026-09-10T23:59:59.999Z", BigInt(35051)),
  datedProfile("excluded", "2026-09-11T00:00:00Z", BigInt(99999)),
  datedProfile("october", "2026-10-01T00:00:00Z", BigInt(10000))
];
const october = buildEstimatedMrr({
  merchantIds: octoberProfiles.map(p => p.merchantId), profiles: octoberProfiles,
  now: new Date("2026-10-10T12:00:00Z"), hasUnprofiledSeptemberPromotions: true
});
assert.equal(october.estimatedMonthlyRecurringRevenueCents, "10000");
assert.equal(october.deltaCents, "-25051");
assert.equal(october.isLowerBound, false, "September's transition must not mark October's current cohort partial");
for (const [now, priorDay, currentDay] of [
  ["2027-01-01T12:00:00Z", "2026-12-01", "2027-01-01"],
  ["2027-03-31T12:00:00Z", "2027-02-28", "2027-03-01"],
  ["2028-03-31T12:00:00Z", "2028-02-29", "2028-03-01"],
  ["2027-05-31T12:00:00Z", "2027-04-30", "2027-05-01"]
]) {
  const profiles = [
    datedProfile("prior", `${priorDay}T23:59:59.999Z`, BigInt(12345)),
    datedProfile("current", `${currentDay}T00:00:00Z`, BigInt(12345))
  ];
  const equal = buildEstimatedMrr({ merchantIds: ["prior", "current"], profiles, now: new Date(now) });
  assert.equal(equal.estimatedMonthlyRecurringRevenueCents, "12345");
  assert.equal(equal.deltaCents, "0", "Clamped cutoff includes the prior final day, without overlapping this month");
}
const zeroWithOlderBook = buildAgentDashboardModel({
  merchantIds: ["september"], profiles: [octoberProfiles[0]], applications: [],
  hasLifetimeCreatedApplication: true, now: new Date("2026-10-10T12:00:00Z")
});
assert.equal(zeroWithOlderBook.estimatedMrr.estimatedMonthlyRecurringRevenueCents, "0");
assert.equal(zeroWithOlderBook.estimatedMrr.deltaCents, "-35051");
assert.equal(zeroWithOlderBook.merchantCount, 1);
assert.equal(zeroWithOlderBook.lifecycleState, "residual-pending");
assert.equal(zeroWithOlderBook.incentive.status, "achieved");
for (const [estimate, expected, spoken] of [
  [launch, "↑ ≥$350.51", "At least $350.51 more versus Aug 10"],
  [{ ...launch, isLowerBound: false }, "↑ $350.51", "$350.51 more versus Aug 10"],
  [october, "↓ $250.51", "$250.51 less versus Sep 10"],
  [{ ...october, deltaCents: "0" }, "$0 change", "No change versus Sep 10"]
] as const) {
  for (const model of [admin, historyOnly, zeroWithOlderBook]) {
    const html = renderToStaticMarkup(createElement(CanonicalDashboard, {
      readModel: { ...model, estimatedMrr: estimate }
    }));
    assert.ok(html.includes(expected));
    assert.ok(html.includes(spoken));
    assert.doesNotMatch(html, /Merchants? profiled|authoritative lower bound|Economics v1 profiles unavailable/);
    assert.match(html, /normal-case">eMRR ADDED THIS MONTH/);
    // Comparing the complete Chapter 01 DOM prevents a monthly-eMRR change
    // from silently modifying Admin realized economics or Standard earnings.
    const chapter01 = (markup: string) => markup.match(/<section[^>]*aria-labelledby="(?:dashboard-mrr|agent-monthly-earnings)"[\s\S]*?<\/section>/)?.[0];
    if (model === admin || model === historyOnly) assert.ok(chapter01(html), "Existing Chapter 01 must actually be compared");
    assert.equal(chapter01(html), chapter01(renderToStaticMarkup(createElement(CanonicalDashboard, { readModel: model }))));
  }
}
const coverageSource = readModelSource.slice(readModelSource.indexOf("async function readSeptemberCoverage"), readModelSource.indexOf("async function readPartners"));
assert.match(coverageSource, /eq\(applications\.organizationId, appContext\.organization\.id\)/);
assert.match(coverageSource, /eq\(applications\.ownerUserId, appContext\.user\.id\)/);
assert.doesNotMatch(coverageSource, /archivedAt|createdByUserId|assigneeUserId/);
assert.doesNotMatch(coverageSource, /merchants\.legalName/, "Renaming a Merchant must not erase launch coverage evidence");
assert.match(economicsProfilesSource, /promotedAt: paymentProcessingEconomicsProfiles\.createdAt/);
assert.match(economicsProfilesSource, /eq\([\s]*paymentProcessingEconomicsProfiles\.organizationId,[\s]*appContext\.organization\.id/);
assert.doesNotMatch(economicsProfilesSource, /applicationNotes|createdByUserId|assigneeUserId/);
console.log("10N-685 focused cohort and comparison QA passed.");

// 946: recipient cents and independent months reach the actual Dashboard component.
const publication946 = {
  latestMonth: "2026-09-01", company: [], residualHistory: [], hasResidualEntitlement: true,
  residual: { month: "2026-09-01", revisionId: "approved-r2", revision: 2, cents: "-12345", availability: "partial" as const },
  manualCompany: [], manualEarnings: []
};
const personal946 = {
  ...historyOnly, earningsMonths: [], publication: { ok: true as const, value: publication946 },
  bonus: { ok: true as const, value: { id: "bonus-r1", month: "2026-10-01", revision: 1, cents: "0", publishedAt: "2026-10-02T00:00:00Z" } }
};
const personalHtml946 = renderToStaticMarkup(createElement(CanonicalDashboard, { readModel: personal946 }));
const personalBlock946 = personalHtml946.match(/<section aria-labelledby="your-earnings"[\s\S]*?<\/section>/)![0];
assertInOrder(personalBlock946, ["Residual earnings", "September 2026", "−$123.45", "Partial", "Bonus", "October 2026", "$0.00"]);
assert.doesNotMatch(personalBlock946, /Total|Known earnings/);
const bonusOnly946 = renderToStaticMarkup(createElement(CanonicalDashboard, { readModel: { ...personal946,
  publication: { ok: true, value: { ...publication946, hasResidualEntitlement: false, residual: null, latestMonth: null } }
} }));
assert.doesNotMatch(bonusOnly946, />Residual earnings</);
assert.match(bonusOnly946, /October 2026/);
const unavailable946 = renderToStaticMarkup(createElement(CanonicalDashboard, { readModel: { ...personal946,
  publication: { ok: true, value: { ...publication946, residual: { ...publication946.residual, cents: null, availability: "unavailable" } } },
  bonus: { ok: true, value: null }
} }));
assert.match(unavailable946, /Not available/);
assert.match(unavailable946, /No bonus published yet/);
assert.doesNotMatch(unavailable946.match(/<section aria-labelledby="your-earnings"[\s\S]*?<\/section>/)![0], /\$0\.00/);
const company946 = renderToStaticMarkup(createElement(CanonicalDashboard, { readModel: { ...admin,
  publication: { ok: true, value: { ...publication946, hasResidualEntitlement: false, residual: null,
    company: [{ month: "2026-09-01", revisionId: "approved-r2", revision: 2, revenue: "-10.005", earningsCents: "-12345", businesses: 3, mids: 4, gateways: 2, partial: true, unknownCount: 1, excludedCount: 2, excludedSourceCount: 1 }] }
  }
} }));
assert.deepEqual(dataChapterIds(company946), dataChapterIds(adminHtml));
assert.match(company946, /Two of Swords residual revenue/);
assert.match(company946, /−\$10\.01/);
assert.match(company946, /Merchant businesses/);
assert.match(company946, /processor MIDs/);
assert.match(company946, /2 gateway accounts/);
assert.match(company946, /revision 2/);
assert.match(company946, /1 excluded sources/);
console.log("946 actual Dashboard render: signed authoritative cents, separate months, explicit zero versus missing, bonus-only entitlement, company population and partial state passed.");

const history946 = renderToStaticMarkup(createElement(CanonicalDashboard, { readModel: { ...personal946,
  publication: { ok: true, value: { ...publication946, residualHistory: [publication946.residual] } },
  earningsMonths: [{ completedMonth: "2026-08-01", totalEarningsCents: "77777", midCount: 3 }]
} }));
assert.deepEqual(dataChapterIds(history946), ["agent-monthly-earnings", "dashboard-estimated-mrr"]);
assert.match(history946, /Earnings history/);
assert.match(history946, /Approved residual earnings · revision 2 · partial/);
assert.match(history946, /Completed-month trajectory/);
