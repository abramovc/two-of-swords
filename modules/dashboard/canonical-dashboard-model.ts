import type { PublicationRead, PublishedDashboard } from "@/modules/residuals/published-contracts";
import type { readLatestPublishedBonus } from "@/modules/bonuses/queries";
export const PRE_SUBMITTED_APPLICATION_STATUSES = [
  "draft",
  "in_progress"
] as const;

export const SUBMITTED_APPLICATION_STATUSES = [
  "submitted",
  "in_review",
  "needs_information",
  "pending"
] as const;

export const COMPLETED_APPLICATION_STATUSES = [
  "declined",
  "boarded",
  "live",
  "dormant",
  "closed"
] as const;

export type DashboardApplicationStatus =
  | "approved"
  | (typeof PRE_SUBMITTED_APPLICATION_STATUSES)[number]
  | (typeof SUBMITTED_APPLICATION_STATUSES)[number]
  | (typeof COMPLETED_APPLICATION_STATUSES)[number];

export type DashboardApplicationRow = {
  id: string;
  name: string;
  status: DashboardApplicationStatus;
  waitingOn: "payline" | "merchant" | null;
  assigneeName: string;
  createdAt: string;
  statusChangedAt: string;
};

export type DashboardApplicationGroup = {
  name: string;
  applications: DashboardApplicationRow[];
};

export type DashboardEstimatedMrr = {
  estimatedMonthlyRecurringRevenueCents: string;
  isLowerBound: boolean;
  comparisonDate: string;
  deltaCents: string;
};

export type DashboardCompletedMonth = {
  completedMonth: string;
  monthlyRecurringRevenueCents: string;
  midCount: number;
  averageRevenuePerMidCents: string | null;
};

export type DashboardEarningsMonth = {
  completedMonth: string;
  totalEarningsCents: string;
  midCount: number;
};

export type DashboardPartner = {
  id: string;
  name: string;
  createdAt: string;
  applications: DashboardApplicationRow[];
};

export type AdminDashboardModel = {
  kind: "admin";
  publication?: PublicationRead<PublishedDashboard>;
  completedMonths: DashboardCompletedMonth[];
  estimatedMrr: DashboardEstimatedMrr;
  submitted: {
    total: number;
    payline: DashboardApplicationGroup[];
    merchant: DashboardApplicationGroup[];
    unavailable: DashboardApplicationGroup[];
  };
  preSubmitted: {
    total: number;
    groups: DashboardApplicationGroup[];
  };
  partners: {
    monthLabel: string;
    activeCount: number;
    newCount: number;
    newPartnerApplicationCount: number;
    creatingCount: number;
    applicationCount: number;
    activity: DashboardPartner[];
  };
};

export type AgentDashboardLifecycleState =
  | "established"
  | "residual-pending"
  | "submitted-work"
  | "pre-submitted-work"
  | "restart"
  | "no-applications";

export type AgentDashboardIncentive =
  | {
      status: "eligible";
      eligibleThrough: string;
    }
  | {
      status: "expired" | "unavailable" | "achieved";
      eligibleThrough: null;
    };

export type AgentDashboardApprovedMilestoneAuthority =
  | "reached"
  | "not-reached"
  | "unavailable";

export type AgentDashboardModel = {
  kind: "agent";
  publication?: PublicationRead<PublishedDashboard>;
  bonus?: Awaited<ReturnType<typeof readLatestPublishedBonus>>;
  earningsMonths: DashboardEarningsMonth[];
  lifecycleState: AgentDashboardLifecycleState;
  completedMonths: DashboardCompletedMonth[];
  incentive: AgentDashboardIncentive;
  approvedMilestoneAuthority: AgentDashboardApprovedMilestoneAuthority;
  merchantCount: number;
  estimatedMrr: DashboardEstimatedMrr;
  submitted: {
    total: number;
    payline: DashboardApplicationRow[];
    merchant: DashboardApplicationRow[];
    unavailable: DashboardApplicationRow[];
  };
  preSubmitted: {
    total: number;
    applications: DashboardApplicationRow[];
  };
  hasLifetimeCreatedApplication: boolean;
};

export type CanonicalDashboardModel =
  | AdminDashboardModel
  | AgentDashboardModel;

export type RawDashboardApplication = {
  id: string;
  merchantId: string | null;
  externalReference: string | null;
  merchantDbaName: string | null;
  merchantDisplayName?: string | null;
  merchantLegalName: string | null;
  draftData: Record<string, unknown>;
  publicSubmissionAutosaveData: Record<string, unknown> | null;
  status: DashboardApplicationStatus;
  waitingOn: "payline" | "merchant" | null;
  assigneeName: string | null;
  assigneeEmail: string | null;
  createdAt: Date | string;
  statusChangedAt: Date | string;
};

export type RawDashboardEconomicsProfile = {
  merchantId: string;
  promotedAt: Date | string;
  estimatedMonthlyRecurringRevenueCents: bigint;
};

export type RawDashboardPartner = {
  id: string;
  name: string | null;
  email: string;
  createdAt: Date | string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function recordString(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" ? value.trim() : "";
}

export function dashboardApplicationName(application: RawDashboardApplication) {
  const business = isRecord(application.draftData.business)
    ? application.draftData.business
    : {};
  const publicBusiness = isRecord(
    application.publicSubmissionAutosaveData?.business
  )
    ? application.publicSubmissionAutosaveData.business
    : {};
  const externalReference = application.externalReference?.trim();

  return (
    application.merchantDisplayName?.trim() ||
    application.merchantDbaName?.trim() ||
    application.merchantLegalName?.trim() ||
    recordString(business, "dba") ||
    recordString(business, "dbaName") ||
    recordString(business, "legalName") ||
    recordString(publicBusiness, "dba") ||
    recordString(publicBusiness, "dbaName") ||
    recordString(publicBusiness, "legalName") ||
    (externalReference && !externalReference.startsWith("public-session:")
      ? externalReference
      : "") ||
    "Application"
  );
}

function toApplication(row: RawDashboardApplication): DashboardApplicationRow {
  return {
    id: row.id,
    name: dashboardApplicationName(row),
    status: row.status,
    waitingOn: row.waitingOn,
    assigneeName: row.assigneeName?.trim() || row.assigneeEmail || "Unassigned",
    createdAt: new Date(row.createdAt).toISOString(),
    statusChangedAt: new Date(row.statusChangedAt).toISOString()
  };
}

function sortApplications(
  applications: DashboardApplicationRow[],
  field: "createdAt" | "statusChangedAt"
) {
  return [...applications].sort((left, right) => {
    const byDate = left[field].localeCompare(right[field]);
    return byDate || left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
  });
}

function groupByAssignee(
  applications: DashboardApplicationRow[],
  field: "createdAt" | "statusChangedAt"
): DashboardApplicationGroup[] {
  const groups = new Map<string, DashboardApplicationRow[]>();

  for (const application of applications) {
    const existing = groups.get(application.assigneeName) ?? [];
    existing.push(application);
    groups.set(application.assigneeName, existing);
  }

  return Array.from(groups, ([name, rows]) => ({
    name,
    applications: sortApplications(rows, field)
  })).sort((left, right) => left.name.localeCompare(right.name));
}

/** Calendar-day comparison, matching the Dashboard's UTC convention. */
export function priorMonthComparisonDate(now: Date) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = Math.min(now.getUTCDate(), new Date(Date.UTC(year, month, 0)).getUTCDate());
  return new Date(Date.UTC(year, month - 1, day));
}

export function buildEstimatedMrr({
  merchantIds,
  profiles,
  now,
  hasUnprofiledSeptemberPromotions = false
}: {
  merchantIds: string[];
  profiles: RawDashboardEconomicsProfile[];
  now: Date;
  hasUnprofiledSeptemberPromotions?: boolean;
}): DashboardEstimatedMrr {
  const merchantIdSet = new Set(merchantIds);
  const comparisonDate = priorMonthComparisonDate(now);
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const priorStart = Date.UTC(comparisonDate.getUTCFullYear(), comparisonDate.getUTCMonth(), 1);
  const priorEnd = comparisonDate.getTime() + 24 * 60 * 60 * 1000;
  const launchStart = Date.UTC(2026, 8, 1);
  // dashboard launch baseline deliberately establishes August 2026 as zero. It is not a
  // reconstructed historical value and must not become a general fallback.
  const augustLaunchBaseline = priorStart === Date.UTC(2026, 7, 1);
  const seen = new Set<string>();
  let current = BigInt(0);
  let prior = BigInt(0);

  for (const profile of profiles) {
    if (!merchantIdSet.has(profile.merchantId) || seen.has(profile.merchantId)) continue;
    seen.add(profile.merchantId);
    const promotedAt = new Date(profile.promotedAt).getTime();
    if (promotedAt < launchStart) continue;
    if (promotedAt >= monthStart && promotedAt <= now.getTime()) {
      current += profile.estimatedMonthlyRecurringRevenueCents;
    }
    if (!augustLaunchBaseline && promotedAt >= priorStart && promotedAt < priorEnd) {
      prior += profile.estimatedMonthlyRecurringRevenueCents;
    }
  }

  return {
    estimatedMonthlyRecurringRevenueCents: current.toString(),
    isLowerBound: monthStart === launchStart && current > BigInt(0) && hasUnprofiledSeptemberPromotions,
    comparisonDate: comparisonDate.toISOString(),
    deltaCents: (current - prior).toString()
  };
}

function splitApplications(rows: RawDashboardApplication[]) {
  const applications = rows
    .filter((application) => application.merchantId === null)
    .map(toApplication);
  const submitted = applications.filter((application) =>
    SUBMITTED_APPLICATION_STATUSES.includes(
      application.status as (typeof SUBMITTED_APPLICATION_STATUSES)[number]
    )
  );
  const preSubmitted = applications.filter((application) =>
    PRE_SUBMITTED_APPLICATION_STATUSES.includes(
      application.status as (typeof PRE_SUBMITTED_APPLICATION_STATUSES)[number]
    )
  );

  return { submitted, preSubmitted };
}

export function buildAdminDashboardModel({
  completedMonths,
  merchantIds,
  profiles,
  hasUnprofiledSeptemberPromotions = false,
  applications,
  partners,
  partnerApplications,
  now
}: {
  completedMonths: DashboardCompletedMonth[];
  merchantIds: string[];
  profiles: RawDashboardEconomicsProfile[];
  hasUnprofiledSeptemberPromotions?: boolean;
  applications: RawDashboardApplication[];
  partners: RawDashboardPartner[];
  partnerApplications: Array<RawDashboardApplication & { createdByUserId: string }>;
  now: Date;
}): AdminDashboardModel {
  const { submitted, preSubmitted } = splitApplications(applications);
  const payline = submitted.filter((application) => application.waitingOn === "payline");
  const merchant = submitted.filter((application) => application.waitingOn === "merchant");
  const unavailable = submitted.filter((application) => application.waitingOn === null);
  const partnerApplicationsByUser = new Map<string, DashboardApplicationRow[]>();

  for (const application of partnerApplications) {
    const rows = partnerApplicationsByUser.get(application.createdByUserId) ?? [];
    rows.push(toApplication(application));
    partnerApplicationsByUser.set(application.createdByUserId, rows);
  }

  const activity = partners
    .map((partner) => ({
      id: partner.id,
      name: partner.name?.trim() || partner.email,
      createdAt: new Date(partner.createdAt).toISOString(),
      applications: sortApplications(
        partnerApplicationsByUser.get(partner.id) ?? [],
        "createdAt"
      )
    }))
    .filter((partner) => partner.applications.length > 0)
    .sort((left, right) => left.name.localeCompare(right.name));
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const newPartnerIds = new Set(
    partners
      .filter((partner) => new Date(partner.createdAt).getTime() >= monthStart)
      .map((partner) => partner.id)
  );

  return {
    kind: "admin",
    completedMonths: completedMonths.slice(0, 6),
    estimatedMrr: buildEstimatedMrr({ merchantIds, profiles, now, hasUnprofiledSeptemberPromotions }),
    submitted: {
      total: submitted.length,
      payline: groupByAssignee(payline, "statusChangedAt"),
      merchant: groupByAssignee(merchant, "statusChangedAt"),
      unavailable: groupByAssignee(unavailable, "statusChangedAt")
    },
    preSubmitted: {
      total: preSubmitted.length,
      groups: groupByAssignee(preSubmitted, "createdAt")
    },
    partners: {
      monthLabel: new Intl.DateTimeFormat("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC"
      }).format(now),
      activeCount: partners.length,
      newCount: newPartnerIds.size,
      newPartnerApplicationCount: partnerApplications.filter((application) =>
        newPartnerIds.has(application.createdByUserId)
      ).length,
      creatingCount: activity.length,
      applicationCount: partnerApplications.length,
      activity
    }
  };
}

export function buildAgentDashboardModel({
  merchantIds,
  profiles,
  hasUnprofiledSeptemberPromotions = false,
  applications,
  hasLifetimeCreatedApplication,
  approvedMilestoneAuthority = "not-reached",
  clerkAccountCreatedAt = null,
  completedMonths = [],
  earningsMonths = [],
  now = new Date()
}: {
  merchantIds: string[];
  profiles: RawDashboardEconomicsProfile[];
  hasUnprofiledSeptemberPromotions?: boolean;
  applications: RawDashboardApplication[];
  hasLifetimeCreatedApplication: boolean;
  approvedMilestoneAuthority?: AgentDashboardApprovedMilestoneAuthority;
  clerkAccountCreatedAt?: Date | string | null;
  completedMonths?: DashboardCompletedMonth[];
  earningsMonths?: DashboardEarningsMonth[];
  now?: Date;
}): AgentDashboardModel {
  const { submitted, preSubmitted } = splitApplications(applications);
  const merchantCount = new Set(merchantIds).size;
  const lifecycleState: AgentDashboardLifecycleState =
    merchantCount > 0 && completedMonths.length > 0
      ? "established"
      : merchantCount > 0
      ? "residual-pending"
      : submitted.length > 0
        ? "submitted-work"
        : preSubmitted.length > 0
          ? "pre-submitted-work"
          : hasLifetimeCreatedApplication
            ? "restart"
            : "no-applications";
  const incentive = buildAgentDashboardIncentive({
    merchantCount,
    approvedMilestoneAuthority,
    clerkAccountCreatedAt,
    now
  });

  return {
    kind: "agent",
    // Earnings publication is independent of all lifecycle/incentive authorities.
    earningsMonths: [...earningsMonths]
      .sort((a, b) => b.completedMonth.localeCompare(a.completedMonth))
      .slice(0, 6),
    lifecycleState,
    completedMonths: completedMonths.slice(0, 6),
    incentive,
    approvedMilestoneAuthority,
    merchantCount,
    estimatedMrr: buildEstimatedMrr({ merchantIds, profiles, now, hasUnprofiledSeptemberPromotions }),
    submitted: {
      total: submitted.length,
      payline: sortApplications(
        submitted.filter((application) => application.waitingOn === "payline"),
        "statusChangedAt"
      ),
      merchant: sortApplications(
        submitted.filter((application) => application.waitingOn === "merchant"),
        "statusChangedAt"
      ),
      unavailable: sortApplications(
        submitted.filter((application) => application.waitingOn === null),
        "statusChangedAt"
      )
    },
    preSubmitted: {
      total: preSubmitted.length,
      applications: sortApplications(preSubmitted, "createdAt")
    },
    hasLifetimeCreatedApplication
  };
}

const FIRST_MERCHANT_INCENTIVE_WINDOW_DAYS = 14;

export function buildAgentDashboardIncentive({
  merchantCount,
  approvedMilestoneAuthority,
  clerkAccountCreatedAt,
  now
}: {
  merchantCount: number;
  approvedMilestoneAuthority: AgentDashboardApprovedMilestoneAuthority;
  clerkAccountCreatedAt: Date | string | null;
  now: Date;
}): AgentDashboardIncentive {
  if (merchantCount > 0 || approvedMilestoneAuthority === "reached") {
    return { status: "achieved", eligibleThrough: null };
  }

  if (approvedMilestoneAuthority === "unavailable") {
    return { status: "unavailable", eligibleThrough: null };
  }

  if (!clerkAccountCreatedAt) {
    return { status: "unavailable", eligibleThrough: null };
  }

  const createdAt = new Date(clerkAccountCreatedAt);

  if (Number.isNaN(createdAt.getTime())) {
    return { status: "unavailable", eligibleThrough: null };
  }

  const eligibleThrough = new Date(createdAt);
  eligibleThrough.setUTCDate(
    eligibleThrough.getUTCDate() + FIRST_MERCHANT_INCENTIVE_WINDOW_DAYS
  );

  return now.getTime() < eligibleThrough.getTime()
    ? { status: "eligible", eligibleThrough: eligibleThrough.toISOString() }
    : { status: "expired", eligibleThrough: null };
}
