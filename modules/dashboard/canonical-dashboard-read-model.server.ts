import "server-only";
import { auth } from "@clerk/nextjs/server";
import { withPartnerDb } from "@/modules/partners/database";
import { readPublishedDashboard } from "@/modules/residuals/published-queries";
import { readLatestPublishedBonus } from "@/modules/bonuses/queries";

import { and, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { getDb } from "@/db/client";
import {
  applications,
  applicationNotes,
  individualPacketCompletionLinks,
  merchantProducts,
  merchants,
  organizationMemberships,
  paymentProcessingEconomicsProfiles,
  publicSubmissionSessions,
  users
} from "@/db/schema";
import type { AppContext } from "@/lib/visibility";
import {
  buildAdminDashboardModel,
  buildAgentDashboardModel,
  COMPLETED_APPLICATION_STATUSES,
  PRE_SUBMITTED_APPLICATION_STATUSES,
  SUBMITTED_APPLICATION_STATUSES,
  type CanonicalDashboardModel,
  type RawDashboardApplication,
  type RawDashboardEconomicsProfile,
  type RawDashboardPartner
} from "@/modules/dashboard/canonical-dashboard-model";
import { calculatePaymentProcessingEconomics } from "@/modules/merchants/payment-processing-economics-v1";

const dashboardApplicationAssignees = alias(
  users,
  "dashboard_application_assignees"
);
const dashboardProfileSourceApplications = alias(
  applications,
  "dashboard_profile_source_applications"
);
const dashboardPartnerMemberships = alias(
  organizationMemberships,
  "dashboard_partner_memberships"
);

const CURRENT_DASHBOARD_STATUSES = [
  ...PRE_SUBMITTED_APPLICATION_STATUSES,
  ...SUBMITTED_APPLICATION_STATUSES
] as const;

function monthStartUtc(now: Date) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

function applicationProjection() {
  return {
    id: applications.id,
    merchantId: applications.merchantId,
    externalReference: applications.externalReference,
    merchantDbaName: merchants.dbaName,
    merchantDisplayName: merchants.displayName,
    merchantLegalName: merchants.legalName,
    draftData: applications.draftData,
    publicSubmissionAutosaveData: sql<Record<string, unknown> | null>`(
      select ${publicSubmissionSessions.autosaveData}
      from ${publicSubmissionSessions}
      left join ${individualPacketCompletionLinks}
        on ${publicSubmissionSessions.individualPacketCompletionLinkId} = ${individualPacketCompletionLinks.id}
       and ${individualPacketCompletionLinks.organizationId} = ${publicSubmissionSessions.organizationId}
      where ${publicSubmissionSessions.organizationId} = ${applications.organizationId}
        and (
          ${publicSubmissionSessions.convertedApplicationId} = ${applications.id}
          or ${individualPacketCompletionLinks.applicationId} = ${applications.id}
        )
      order by
        case when ${publicSubmissionSessions.convertedApplicationId} = ${applications.id} then 0 else 1 end,
        ${publicSubmissionSessions.createdAt} desc
      limit 1
    )`,
    status: applications.status,
    waitingOn: applications.waitingOn,
    assigneeName: dashboardApplicationAssignees.name,
    assigneeEmail: dashboardApplicationAssignees.email,
    createdAt: applications.createdAt,
    statusChangedAt: applications.statusChangedAt
  };
}

async function readCurrentApplications(appContext: AppContext) {
  const rows = await getDb()
    .select(applicationProjection())
    .from(applications)
    .leftJoin(
      merchants,
      and(
        eq(merchants.id, applications.merchantId),
        eq(merchants.organizationId, applications.organizationId)
      )
    )
    .leftJoin(
      dashboardApplicationAssignees,
      eq(dashboardApplicationAssignees.id, applications.assigneeUserId)
    )
    .where(
      and(
        eq(applications.organizationId, appContext.organization.id),
        isNull(applications.archivedAt),
        isNull(applications.merchantId),
        inArray(applications.status, CURRENT_DASHBOARD_STATUSES),
        appContext.membership.role === "standard"
          ? eq(applications.ownerUserId, appContext.user.id)
          : undefined
      )
    );

  return rows as RawDashboardApplication[];
}

async function readMerchantIds(appContext: AppContext) {
  if (appContext.membership.role === "admin") {
    const rows = await getDb()
      .select({ id: merchants.id })
      .from(merchants)
      .where(eq(merchants.organizationId, appContext.organization.id));

    return rows.map((row) => row.id);
  }

  // Promotion makes the Merchant durable. The source Application remains the
  // attribution authority even if it is later archived; archive only removes
  // that Application from Application-derived Dashboard populations.
  const rows = await getDb()
    .selectDistinct({ id: merchants.id })
    .from(applications)
    .innerJoin(
      merchants,
      and(
        eq(merchants.id, applications.merchantId),
        eq(merchants.organizationId, applications.organizationId)
      )
    )
    .where(
      and(
        eq(applications.organizationId, appContext.organization.id),
        eq(applications.ownerUserId, appContext.user.id)
      )
    );

  return rows.map((row) => row.id);
}

async function readEconomicsProfiles(
  appContext: AppContext
): Promise<RawDashboardEconomicsProfile[]> {
  // The source Application is attribution provenance, not a Dashboard
  // Application population. Economics remains durable if that source is later
  // archived; only Application-derived state and counts exclude archived rows.
  const rows = await getDb()
    .select({
      merchantId: merchantProducts.merchantId,
      // The supported writer persists this in the same transaction and with
      // the same timestamp as Merchant creation and the Application link.
      promotedAt: paymentProcessingEconomicsProfiles.createdAt,
      rulesVersion: paymentProcessingEconomicsProfiles.rulesVersion,
      processor: paymentProcessingEconomicsProfiles.processor,
      otherProcessorName:
        paymentProcessingEconomicsProfiles.otherProcessorName,
      riskType: paymentProcessingEconomicsProfiles.riskType,
      approvedMonthlyProcessingVolumeCents:
        paymentProcessingEconomicsProfiles.approvedMonthlyProcessingVolumeCents,
      basisPoints: paymentProcessingEconomicsProfiles.basisPoints
    })
    .from(paymentProcessingEconomicsProfiles)
    .innerJoin(
      merchantProducts,
      and(
        eq(
          merchantProducts.id,
          paymentProcessingEconomicsProfiles.merchantProductId
        ),
        eq(
          merchantProducts.organizationId,
          paymentProcessingEconomicsProfiles.organizationId
        )
      )
    )
    .innerJoin(
      dashboardProfileSourceApplications,
      and(
        eq(
          dashboardProfileSourceApplications.id,
          paymentProcessingEconomicsProfiles.sourceApplicationId
        ),
        eq(
          dashboardProfileSourceApplications.organizationId,
          paymentProcessingEconomicsProfiles.organizationId
        )
      )
    )
    .where(
      and(
        eq(
          paymentProcessingEconomicsProfiles.organizationId,
          appContext.organization.id
        ),
        appContext.membership.role === "standard"
          ? eq(
              dashboardProfileSourceApplications.ownerUserId,
              appContext.user.id
            )
          : undefined
      )
    );

  return rows.flatMap((row) => {
    const calculation = calculatePaymentProcessingEconomics(row);

    return calculation.ok
      ? [
          {
            merchantId: row.merchantId,
            promotedAt: row.promotedAt,
            estimatedMonthlyRecurringRevenueCents:
              calculation.economics.estimatedMonthlyRecurringRevenueCents
          }
        ]
      : [];
  });
}

async function readSeptemberCoverage(appContext: AppContext, now: Date) {
  if (now.getUTCFullYear() !== 2026 || now.getUTCMonth() !== 8) return false;

  // Only detect a known gap in this launch month. Never reconstruct a legacy
  // amount or use Merchant creation as a general promotion timestamp. Legacy
  // promotion notes are evidence of missing coverage, not the v1 cohort clock.
  // Match the historical action wording, not today's editable Merchant name.
  const [row] = await getDb()
    .select({ id: applications.id })
    .from(applications)
    .innerJoin(merchants, and(
      eq(merchants.id, applications.merchantId),
      eq(merchants.organizationId, applications.organizationId)
    ))
    .where(and(
      eq(applications.organizationId, appContext.organization.id),
      appContext.membership.role === "standard"
        ? eq(applications.ownerUserId, appContext.user.id)
        : undefined,
      sql`not exists (
        select 1 from ${merchantProducts}
        join ${paymentProcessingEconomicsProfiles}
          on ${paymentProcessingEconomicsProfiles.merchantProductId} = ${merchantProducts.id}
         and ${paymentProcessingEconomicsProfiles.organizationId} = ${merchantProducts.organizationId}
        where ${merchantProducts.merchantId} = ${merchants.id}
          and ${merchantProducts.organizationId} = ${merchants.organizationId}
      )`,
      sql`exists (
        select 1 from ${applicationNotes}
        where ${applicationNotes.applicationId} = ${applications.id}
          and ${applicationNotes.organizationId} = ${applications.organizationId}
          and ${applicationNotes.createdAt} >= ${new Date(Date.UTC(2026, 8, 1))}
          and ${applicationNotes.createdAt} <= ${now}
          and (${applicationNotes.body} like 'Promoted application to merchant %.'
            or ${applicationNotes.body} like 'Linked application to merchant %.')
      )`
    ))
    .limit(1);
  return Boolean(row);
}

async function readPartners(appContext: AppContext, now: Date) {
  if (appContext.membership.role !== "admin") {
    return {
      partners: [] as RawDashboardPartner[],
      applications: [] as Array<
        RawDashboardApplication & { createdByUserId: string }
      >
    };
  }

  const [partnerRows, applicationRows] = await Promise.all([
    getDb()
      .select({
        id: organizationMemberships.userId,
        name: users.name,
        email: users.email,
        createdAt: organizationMemberships.createdAt
      })
      .from(organizationMemberships)
      .innerJoin(users, eq(users.id, organizationMemberships.userId))
      .where(
        and(
          eq(
            organizationMemberships.organizationId,
            appContext.organization.id
          ),
          eq(organizationMemberships.role, "standard"),
          eq(organizationMemberships.status, "active")
        )
      ),
    getDb()
      .select({
        ...applicationProjection(),
        createdByUserId: applications.createdByUserId
      })
      .from(applications)
      .innerJoin(
        dashboardPartnerMemberships,
        and(
          eq(
            dashboardPartnerMemberships.organizationId,
            applications.organizationId
          ),
          eq(
            dashboardPartnerMemberships.userId,
            applications.createdByUserId
          ),
          eq(dashboardPartnerMemberships.role, "standard"),
          eq(dashboardPartnerMemberships.status, "active")
        )
      )
      .leftJoin(
        merchants,
        and(
          eq(merchants.id, applications.merchantId),
          eq(merchants.organizationId, applications.organizationId)
        )
      )
      .leftJoin(
        dashboardApplicationAssignees,
        eq(dashboardApplicationAssignees.id, applications.assigneeUserId)
      )
      .where(
        and(
          eq(applications.organizationId, appContext.organization.id),
          isNull(applications.archivedAt),
          gte(applications.createdAt, monthStartUtc(now))
        )
      )
  ]);

  return {
    partners: partnerRows,
    applications: applicationRows as Array<
      RawDashboardApplication & { createdByUserId: string }
    >
  };
}

async function readLifetimeCreatedApplication(appContext: AppContext) {
  if (appContext.membership.role !== "standard") return false;

  const [row] = await getDb()
    .select({ id: applications.id })
    .from(applications)
    .where(
      and(
        eq(applications.organizationId, appContext.organization.id),
        eq(applications.createdByUserId, appContext.user.id)
      )
    )
    .limit(1);

  return Boolean(row);
}

async function readApprovedMilestoneAuthority(appContext: AppContext) {
  if (appContext.membership.role !== "standard") return "not-reached" as const;

  // Current `approved` is authoritative, including when the row is archived.
  // The repository has no durable status-transition history that can prove a
  // past `approved` transition after an Application advances beyond it. Later
  // or terminal rows therefore make the milestone unavailable rather than
  // proving either outcome. Do not substitute Merchant promotion or
  // statusChangedAt.
  const rows = await getDb()
    .select({ status: applications.status })
    .from(applications)
    .where(
      and(
        eq(applications.organizationId, appContext.organization.id),
        eq(applications.ownerUserId, appContext.user.id),
        inArray(applications.status, [
          "approved",
          ...COMPLETED_APPLICATION_STATUSES
        ])
      )
    );

  if (rows.some((row) => row.status === "approved")) return "reached" as const;
  if (rows.length > 0) return "unavailable" as const;
  return "not-reached" as const;
}

export async function getCanonicalDashboardReadModel(
  appContext: AppContext,
  now = new Date(),
): Promise<CanonicalDashboardModel> {
  const { userId: clerkUserId } = await auth();
  if (!clerkUserId) throw new Error("Authenticated identity required");
  const actor = {
    organizationId: appContext.organization.id,
    userId: appContext.user.id,
    clerkUserId,
  };
  const [
    currentApplications,
    merchantIds,
    profiles,
    hasUnprofiledSeptemberPromotions,
    publication,
    bonus,
    partnerData,
    hasLifetimeCreatedApplication,
    approvedMilestoneAuthority,
  ] = await Promise.all([
    readCurrentApplications(appContext),
    readMerchantIds(appContext),
    readEconomicsProfiles(appContext),
    readSeptemberCoverage(appContext, now),
    withPartnerDb((db) => readPublishedDashboard(db, actor)),
    appContext.membership.role === "standard"
      ? withPartnerDb((db) => readLatestPublishedBonus(db, actor))
      : Promise.resolve(null),
    readPartners(appContext, now),
    readLifetimeCreatedApplication(appContext),
    readApprovedMilestoneAuthority(appContext),
  ]);

  if (appContext.membership.role === "standard") {
    const model = buildAgentDashboardModel({
      merchantIds,
      profiles,
      hasUnprofiledSeptemberPromotions,
      applications: currentApplications,
      hasLifetimeCreatedApplication,
      approvedMilestoneAuthority,
      clerkAccountCreatedAt: appContext.user.clerkAccountCreatedAt ?? null,
      // No authoritative Agent-attributable completed-period source exists.
      // Established stays implemented in the model and development harness,
      // but Production remains unable to enter it.
      completedMonths: [],
      earningsMonths: publication.ok ? publication.value.manualEarnings : [],
      now,
    });
    return { ...model, publication, ...(bonus ? { bonus } : {}) };
  }

  const model = buildAdminDashboardModel({
    completedMonths: publication.ok ? publication.value.manualCompany : [],
    merchantIds,
    profiles,
    hasUnprofiledSeptemberPromotions,
    applications: currentApplications,
    partners: partnerData.partners,
    partnerApplications: partnerData.applications,
    now,
  });
  return { ...model, publication };
}

export const canonicalDashboardReadModelTestSupport = {
  CURRENT_DASHBOARD_STATUSES,
  monthStartUtc
};
