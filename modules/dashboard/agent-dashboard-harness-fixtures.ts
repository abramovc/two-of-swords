import {
  buildAgentDashboardModel,
  buildAdminDashboardModel,
  type AgentDashboardApprovedMilestoneAuthority,
  type AgentDashboardModel,
  type DashboardApplicationStatus,
  type DashboardCompletedMonth,
  type DashboardEarningsMonth,
  type RawDashboardApplication,
  type RawDashboardEconomicsProfile
} from "@/modules/dashboard/canonical-dashboard-model";

const NOW = new Date("2026-09-06T18:00:00.000Z");
const ELIGIBLE_ACCOUNT_CREATED_AT = "2026-09-01T16:30:00.000Z";
const EXPIRED_ACCOUNT_CREATED_AT = "2026-08-01T16:30:00.000Z";

function application(
  sequence: number,
  status: DashboardApplicationStatus,
  waitingOn: "payline" | "merchant" | null,
  name: string,
  merchantId: string | null = null
): RawDashboardApplication {
  const id = sequence.toString(16).padStart(12, "0");

  return {
    id: `00000000-0000-4000-8000-${id}`,
    merchantId,
    externalReference: `QA-${sequence.toString().padStart(4, "0")}`,
    merchantDbaName: name,
    merchantLegalName: null,
    draftData: {},
    publicSubmissionAutosaveData: null,
    status,
    waitingOn,
    assigneeName: "Synthetic QA Agent",
    assigneeEmail: "synthetic-agent@example.invalid",
    createdAt: new Date(Date.UTC(2026, 8, Math.min(sequence, 5), 16)).toISOString(),
    statusChangedAt: new Date(
      Date.UTC(2026, 8, Math.min(sequence + 1, 6), 16)
    ).toISOString()
  };
}

function completedMonth(
  completedMonthValue: string,
  revenueCents: bigint,
  mids: number
): DashboardCompletedMonth {
  return {
    completedMonth: completedMonthValue,
    monthlyRecurringRevenueCents: revenueCents.toString(),
    midCount: mids,
    averageRevenuePerMidCents:
      mids > 0 ? (revenueCents / BigInt(mids)).toString() : null
  };
}

function profile(
  merchantId: string,
  estimatedMonthlyRecurringRevenueCents: bigint
): RawDashboardEconomicsProfile {
  return { merchantId, estimatedMonthlyRecurringRevenueCents, promotedAt: "2026-09-05T16:00:00.000Z" };
}

function agentModel({
  merchantIds = [],
  profiles = [],
  hasUnprofiledSeptemberPromotions = false,
  applications = [],
  hasLifetimeCreatedApplication,
  clerkAccountCreatedAt,
  completedMonths = [],
  earningsMonths = [],
  approvedMilestoneAuthority = "not-reached"
}: {
  merchantIds?: string[];
  profiles?: RawDashboardEconomicsProfile[];
  hasUnprofiledSeptemberPromotions?: boolean;
  applications?: RawDashboardApplication[];
  hasLifetimeCreatedApplication: boolean;
  clerkAccountCreatedAt: string | null;
  completedMonths?: DashboardCompletedMonth[];
  earningsMonths?: DashboardEarningsMonth[];
  approvedMilestoneAuthority?: AgentDashboardApprovedMilestoneAuthority;
}): AgentDashboardModel {
  return buildAgentDashboardModel({
    merchantIds,
    profiles,
    hasUnprofiledSeptemberPromotions,
    applications,
    hasLifetimeCreatedApplication,
    clerkAccountCreatedAt,
    completedMonths,
    earningsMonths,
    approvedMilestoneAuthority,
    now: NOW
  });
}

export type AgentDashboardHarnessScenario = {
  id: string;
  label: string;
  note: string;
  model: AgentDashboardModel;
};

export const AGENT_DASHBOARD_HARNESS_SCENARIOS: AgentDashboardHarnessScenario[] = [
  {
    id: "earnings-without-merchants",
    label: "Earnings · no current Merchants",
    note: "Independent published earnings and MIDs, including zeros; no current Merchants or inferred incentive achievement.",
    model: agentModel({
      hasLifetimeCreatedApplication: true,
      clerkAccountCreatedAt: EXPIRED_ACCOUNT_CREATED_AT,
      earningsMonths: [
        { completedMonth: "2026-08-01", totalEarningsCents: "245075", midCount: 7 },
        { completedMonth: "2026-07-01", totalEarningsCents: "185025", midCount: 5 },
        { completedMonth: "2026-06-01", totalEarningsCents: "145050", midCount: 0 },
        { completedMonth: "2026-05-01", totalEarningsCents: "0", midCount: 3 },
        { completedMonth: "2026-04-01", totalEarningsCents: "0", midCount: 0 },
        { completedMonth: "2026-03-01", totalEarningsCents: "0", midCount: 0 }
      ]
    })
  },
  {
    id: "earnings-zero",
    label: "Earnings · published zero",
    note: "A published zero month is visible. Missing months are not synthesized.",
    model: agentModel({
      hasLifetimeCreatedApplication: false,
      clerkAccountCreatedAt: EXPIRED_ACCOUNT_CREATED_AT,
      earningsMonths: [{ completedMonth: "2026-08-01", totalEarningsCents: "0", midCount: 0 }]
    })
  },
  {
    id: "established-complete",
    label: "Established · complete eMRR",
    note: "Designed Established state with six synthetic completed periods. Production cannot enter this posture yet.",
    model: agentModel({
      merchantIds: ["merchant-established-1", "merchant-established-2"],
      profiles: [
        profile("merchant-established-1", BigInt(128_450)),
        profile("merchant-established-2", BigInt(94_125))
      ],
      applications: [
        application(1, "submitted", "payline", "Alder & Fig Cafe"),
        application(2, "in_review", "merchant", "Summit Gear Co."),
        application(16, "draft", "payline", "Juniper Market")
      ],
      hasLifetimeCreatedApplication: true,
      clerkAccountCreatedAt: EXPIRED_ACCOUNT_CREATED_AT,
      completedMonths: [
        completedMonth("2026-08-01", BigInt(218_000), 9),
        completedMonth("2026-07-01", BigInt(204_000), 8),
        completedMonth("2026-06-01", BigInt(196_000), 8),
        completedMonth("2026-05-01", BigInt(181_000), 7),
        completedMonth("2026-04-01", BigInt(172_000), 6),
        completedMonth("2026-03-01", BigInt(154_000), 6)
      ],
      earningsMonths: [
        { completedMonth: "2026-08-01", totalEarningsCents: "218000", midCount: 9 },
        { completedMonth: "2026-07-01", totalEarningsCents: "204000", midCount: 8 },
        { completedMonth: "2026-06-01", totalEarningsCents: "196000", midCount: 8 },
        { completedMonth: "2026-05-01", totalEarningsCents: "181000", midCount: 7 },
        { completedMonth: "2026-04-01", totalEarningsCents: "172000", midCount: 6 },
        { completedMonth: "2026-03-01", totalEarningsCents: "154000", midCount: 6 }
      ]
    })
  },
  {
    id: "residual-pending-partial",
    label: "Residual pending · partial eMRR",
    note: "No published earnings; September eMRR added retains a lower bound for a known launch-month coverage gap.",
    model: agentModel({
      merchantIds: ["merchant-partial-1", "merchant-partial-2"],
      hasUnprofiledSeptemberPromotions: true,
      profiles: [profile("merchant-partial-1", BigInt(125_050))],
      applications: [
        application(3, "needs_information", "merchant", "Harborview Bakery"),
        application(4, "pending", "payline", "Cascade Fitness")
      ],
      hasLifetimeCreatedApplication: true,
      approvedMilestoneAuthority: "reached",
      clerkAccountCreatedAt: ELIGIBLE_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "residual-pending-unavailable",
    label: "Residual pending · no qualifying promotions",
    note: "A lifetime Merchant without a qualifying monthly Economics promotion does not turn the monthly zero into unavailable.",
    model: agentModel({
      merchantIds: ["merchant-unavailable-1"],
      applications: [],
      hasLifetimeCreatedApplication: true,
      clerkAccountCreatedAt: EXPIRED_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "archived-source-merchant-survival",
    label: "Residual pending · archived-source survival",
    note: "No current Application rows; the durable Merchant and complete eMRR survive source-Application archival.",
    model: agentModel({
      merchantIds: ["merchant-archived-source"],
      profiles: [profile("merchant-archived-source", BigInt(245_075))],
      applications: [],
      hasLifetimeCreatedApplication: true,
      clerkAccountCreatedAt: EXPIRED_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "submitted-eligible-mixed",
    label: "Submitted work · eligible · mixed",
    note: "Eligible First Merchant orientation followed by Submitted and Pre-Submitted chapters, including every responsibility population.",
    model: agentModel({
      applications: [
        application(5, "submitted", "payline", "Golden Spoon Catering"),
        application(6, "in_review", "merchant", "Riverside Cyclery"),
        application(7, "needs_information", null, "Maple Court Dentistry"),
        application(17, "pending", "payline", "Sequoia Studio"),
        application(8, "draft", "merchant", "Cedarwood Coffee")
      ],
      hasLifetimeCreatedApplication: true,
      clerkAccountCreatedAt: ELIGIBLE_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "submitted-expired",
    label: "Submitted work · expired",
    note: "Normal operational Submitted chapter with no incentive onboarding.",
    model: agentModel({
      applications: [
        application(9, "submitted", "payline", "Beacon Hill Books")
      ],
      hasLifetimeCreatedApplication: true,
      clerkAccountCreatedAt: EXPIRED_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "submitted-unavailable",
    label: "Submitted work · incentive unavailable",
    note: "Normal operational Submitted chapter when Clerk creation authority is unavailable to the model.",
    model: agentModel({
      applications: [
        application(10, "pending", "merchant", "Ironwood Barber Co.")
      ],
      hasLifetimeCreatedApplication: true,
      clerkAccountCreatedAt: null
    })
  },
  {
    id: "restart-approved-achieved",
    label: "Restart · approved milestone",
    note: "Approved-only Owner-book work is excluded; Creator history selects Restart and approval suppresses the outstanding incentive journey.",
    model: agentModel({
      applications: [
        application(11, "approved", "payline", "Northgate Auto Spa")
      ],
      hasLifetimeCreatedApplication: true,
      approvedMilestoneAuthority: "reached",
      clerkAccountCreatedAt: ELIGIBLE_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "no-applications-approved-achieved",
    label: "No Applications · approved Owner/non-Creator",
    note: "Approved Owner-book evidence with no Creator history: no current work, neutral copy, first-Application action, and no outstanding incentive.",
    model: agentModel({
      applications: [application(18, "approved", null, "Aspen Design")],
      hasLifetimeCreatedApplication: false,
      approvedMilestoneAuthority: "reached",
      clerkAccountCreatedAt: ELIGIBLE_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "submitted-approved-mixed",
    label: "Submitted work · achieved · mixed",
    note: "Approval remains milestone evidence; only the separate Pending and Draft Applications remain in the numbered work chapters.",
    model: agentModel({
      applications: [
        application(19, "approved", "payline", "Birchwood Services"),
        application(20, "pending", "payline", "Pinecrest Supply"),
        application(21, "draft", null, "Oakdale Studio")
      ],
      hasLifetimeCreatedApplication: true,
      approvedMilestoneAuthority: "reached",
      clerkAccountCreatedAt: ELIGIBLE_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "pre-submitted-approved-achieved",
    label: "Pre-Submitted work · approved milestone",
    note: "An excluded approved Application preserves the milestone; the remaining In progress Application renders as numbered chapter 03.",
    model: agentModel({
      applications: [
        application(22, "approved", "payline", "Elm Street Books"),
        application(23, "in_progress", "merchant", "Cypress Kitchen")
      ],
      hasLifetimeCreatedApplication: true,
      approvedMilestoneAuthority: "reached",
      clerkAccountCreatedAt: ELIGIBLE_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "residual-pending-linked-exclusion",
    label: "Residual pending · linked work excluded",
    note: "Linked Pending/Draft Applications leave current work while their Merchant/eMRR survive. A separate unlinked Draft follows economics as chapter 03.",
    model: agentModel({
      merchantIds: ["merchant-linked-source"],
      profiles: [profile("merchant-linked-source", BigInt(125_050))],
      applications: [
        application(24, "pending", "payline", "Linked Harbor Supply", "merchant-linked-source"),
        application(25, "draft", "merchant", "Linked Valley Supply", "merchant-linked-source"),
        application(26, "draft", "payline", "Meadowbrook Supply")
      ],
      hasLifetimeCreatedApplication: true,
      clerkAccountCreatedAt: EXPIRED_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "pre-submitted-eligible",
    label: "Pre-Submitted work · eligible",
    note: "Unnumbered First Merchant orientation followed by Pre-Submitted work as numbered chapter 03.",
    model: agentModel({
      applications: [
        application(12, "draft", "merchant", "Willowbrook Florist"),
        application(13, "in_progress", "payline", "Bluejay Print Shop")
      ],
      hasLifetimeCreatedApplication: true,
      clerkAccountCreatedAt: ELIGIBLE_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "pre-submitted-expired",
    label: "Pre-Submitted work · expired",
    note: "Pre-Submitted work as numbered chapter 03 with no incentive onboarding.",
    model: agentModel({
      applications: [
        application(14, "in_progress", "merchant", "Copper Kettle Diner")
      ],
      hasLifetimeCreatedApplication: true,
      clerkAccountCreatedAt: EXPIRED_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "pre-submitted-unavailable",
    label: "Pre-Submitted work · incentive unavailable",
    note: "Pre-Submitted work as numbered chapter 03 without an inferred eligibility claim.",
    model: agentModel({
      applications: [
        application(15, "draft", null, "Northstar Freight")
      ],
      hasLifetimeCreatedApplication: true,
      clerkAccountCreatedAt: null
    })
  },
  {
    id: "restart-archive-only",
    label: "Restart · archive-only history",
    note: "Creator-based lifetime history remains while every archived row stays out of current chapters and evidence.",
    model: agentModel({
      hasLifetimeCreatedApplication: true,
      clerkAccountCreatedAt: EXPIRED_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "restart-eligible",
    label: "Restart · eligible",
    note: "Returning-user CTA plus the still-active $300 opportunity and absolute eligibility date.",
    model: agentModel({
      hasLifetimeCreatedApplication: true,
      clerkAccountCreatedAt: ELIGIBLE_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "restart-unavailable",
    label: "Restart · incentive unavailable",
    note: "Returning-user posture without an inferred incentive claim.",
    model: agentModel({
      hasLifetimeCreatedApplication: true,
      clerkAccountCreatedAt: null
    })
  },
  {
    id: "no-applications-eligible",
    label: "No Applications · eligible",
    note: "Pinned first-time treatment: goal and Create action first, $300 journey second.",
    model: agentModel({
      hasLifetimeCreatedApplication: false,
      clerkAccountCreatedAt: ELIGIBLE_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "no-applications-expired",
    label: "No Applications · expired",
    note: "True first-time CTA with no expired incentive or onboarding journey.",
    model: agentModel({
      hasLifetimeCreatedApplication: false,
      clerkAccountCreatedAt: EXPIRED_ACCOUNT_CREATED_AT
    })
  },
  {
    id: "no-applications-unavailable",
    label: "No Applications · incentive unavailable",
    note: "True first-time CTA with no inferred incentive or onboarding journey.",
    model: agentModel({
      hasLifetimeCreatedApplication: false,
      clerkAccountCreatedAt: null
    })
  }
];

// Chapter 02 proof states use synthetic cents/dates only and stay behind the
// existing authenticated Development-only harness gate.
export const CHAPTER02_DASHBOARD_HARNESS_SCENARIOS = [
  {
    id: "emrr-admin-september",
    label: "eMRR · Admin September lower bound",
    note: "Synthetic Admin September launch: known amount, lower bound, explicit August zero.",
    model: buildAdminDashboardModel({
      completedMonths: [], merchantIds: ["synthetic-emrr-admin"],
      profiles: [{ merchantId: "synthetic-emrr-admin", promotedAt: "2026-09-03T12:00:00Z", estimatedMonthlyRecurringRevenueCents: BigInt(960000) }],
      hasUnprofiledSeptemberPromotions: true,
      applications: [], partners: [], partnerApplications: [], now: new Date("2026-09-04T12:00:00Z")
    })
  },
  ...[84000, -84000, 0].map(delta => ({
    id: `emrr-agent-${delta > 0 ? "positive" : delta < 0 ? "negative" : "equal"}`,
    label: `eMRR · Standard ${delta > 0 ? "positive" : delta < 0 ? "negative" : "equal"}`,
    note: "Synthetic post-launch same-day comparison; known amounts, no residual or compensation data.",
    model: buildAgentDashboardModel({
      merchantIds: ["synthetic-emrr-prior", "synthetic-emrr-current"],
      profiles: [
        { merchantId: "synthetic-emrr-prior", promotedAt: "2026-10-04T23:00:00Z", estimatedMonthlyRecurringRevenueCents: BigInt(960000 - delta) },
        { merchantId: "synthetic-emrr-current", promotedAt: "2026-11-04T12:00:00Z", estimatedMonthlyRecurringRevenueCents: BigInt(960000) }
      ],
      applications: [], hasLifetimeCreatedApplication: true, now: new Date("2026-11-04T12:00:00Z")
    })
  }))
];
