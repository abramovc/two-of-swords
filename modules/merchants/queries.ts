import { resolveMerchantOwner, type MerchantOwner } from "./owner";
import { merchantDisplayName } from "./identity";
import { mentionSelection } from "@/modules/notes/mention-sql";
import { getPublicFormDocumentMaxUploadBytes } from "@/modules/online-forms/document-storage";
import { applicationPromotionSource } from "@/modules/applications/promotion-activity-source";
import "server-only";
import { readMerchantDocuments } from "./documents";
import type { MerchantDocument } from "./document-view";
import { readMerchantNotes } from "./notes";
import { applicationNoteSource } from "@/modules/applications/note-source";
import { getApplicationSubmissionOccurrence } from "@/modules/applications/submission-occurrence";
import { publicFormCountryHistory } from "@/modules/online-forms/country";

import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  applicationNotes,
  applicationCountryObservations,
  applicationPacketSetups,
  applications,
  merchants,
  earningsPayees,
  merchantOperationalHistory,
  merchantProducts,
  paymentProcessingEconomicsProfiles,
  publicSubmissionSessions,
  users
} from "@/db/schema";
import {
  PRODUCTS,
  getProductKeyForApplicationProductType,
  type ProductKey
} from "@/lib/product-data";
import {
  getApplicationVisibilityWhere,
  isAdmin,
  type AppContext
} from "@/lib/visibility";
import {
  formatApplicationStatus,
  getApplicationStatusTone,
  type ApplicationStatusTone
} from "@/modules/applications/status";
import { merchantVisibility } from "./access";
import { merchantRevenue, type MerchantRevenue } from "./revenue";
import { MERCHANT_STATUS_LABELS, merchantWaitingLabel, type MerchantOperations } from "./operations";
import { getRuntimePackageDisplayName } from "@/modules/package-policy";

export type MerchantListApplication = {
  id: string;
  status: string;
  statusLabel: string;
  productType: string;
  product: ProductKey | null;
  processorTarget: string | null;
  updatedAt: Date;
  createdAt: Date;
  ownerName: string;
  ownerInitials: string;
};

export type MerchantListRow = MerchantRevenue & MerchantOwner & {
  originalApplicationId?: string | null;
  operations: MerchantOperations;
  id: string;
  legalName: string | null;
  dbaName: string | null;
  displayName: string;
  contact: string;
  businessEmail: string | null;
  businessPhone: string | null;
  website: string | null;
  createdAt: Date;
  updatedAt: Date;
  lastActivityAt: Date;
  ownerName: string;
  ownerInitials: string;
  applications: MerchantListApplication[];
};

export type MerchantDetailApplication = MerchantListApplication & {
  externalReference: string | null;
  packageLabel: string;
  stageLabel: string;
  statusTone: ApplicationStatusTone;
  productName: string;
  href: string;
};

export type MerchantDetailNote = {
  merchantId?: string;
  opportunityId: string | null;
  id: string;
  applicationId: string | null;
  applicationLabel: string | null;
  body: string;
  mentions?: import("@/modules/notes/mentions").NoteMention[];
  authorName: string;
  authorInitials: string;
  createdAt: Date;
};

export type MerchantDetailActivity = {
  id: string;
  kind: "merchant" | "application" | "note";
  label: string;
  meta: string;
  at: Date;
  applicationId?: string;
  applicationLabel?: string;
};

export type MerchantDetailRecord = MerchantRevenue & MerchantOwner & {
  operations: MerchantOperations;
  noteScope?: string;
  documents?: MerchantDocument[];
  documentMaxUploadBytes?: number;
  id: string;
  legalName: string | null;
  dbaName: string | null;
  displayName: string;
  contact: string;
  businessEmail: string | null;
  businessPhone: string | null;
  website: string | null;
  createdAt: Date;
  updatedAt: Date;
  lastActivityAt: Date;
  ownerName: string;
  ownerInitials: string;
  productApplicationCount: number;
  uniqueProductCount: number;
  applications: MerchantDetailApplication[];
  notes: MerchantDetailNote[];
  activity: MerchantDetailActivity[];
};

function getContact(merchant: {
  businessEmail: string | null;
  businessPhone: string | null;
  website: string | null;
}) {
  return (
    merchant.businessEmail?.trim() ||
    merchant.businessPhone?.trim() ||
    merchant.website?.trim() ||
    "Not provided"
  );
}

function getInitials(name: string) {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) {
    return "UA";
  }

  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }

  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}

function getOwnerLabel(user: { name: string | null; email: string }) {
  return user.name?.trim() || user.email.trim() || "Unassigned";
}

function getApplicationLabel(application: {
  externalReference: string | null;
  id: string;
}) {
  return application.externalReference?.trim() || application.id;
}

function getProductName(productType: string | null | undefined) {
  const productKey = getProductKeyForApplicationProductType(productType);

  return productKey ? PRODUCTS[productKey].name : productType || "Unmapped product";
}

// Product economics remain readable independently of active linked Applications.
const economicsSelection = {
  rulesVersion: paymentProcessingEconomicsProfiles.rulesVersion,
  processor: paymentProcessingEconomicsProfiles.processor,
  otherProcessorName: paymentProcessingEconomicsProfiles.otherProcessorName,
  riskType: paymentProcessingEconomicsProfiles.riskType,
  approvedMonthlyProcessingVolumeCents: paymentProcessingEconomicsProfiles.approvedMonthlyProcessingVolumeCents,
  basisPoints: paymentProcessingEconomicsProfiles.basisPoints,
};

// Keep outer Merchant names explicit inside correlated SQL. Drizzle removes
// column qualifiers for single-table selections, which would bind inner h.id.
const operationalSelection = {
  recordOrigin: merchants.recordOrigin,
  waitingKnown: sql<boolean>`exists(select 1 from merchant_operational_history where merchant_id=${merchants.id} and field='waitingOn')`,
  accountAuthorityVersion: merchants.accountAuthorityVersion,
  legacyAccountId: merchants.legacyAccountId,
  legacyAccountVersion: sql<number | null>`(select version from merchant_accounts where id = ${merchants.legacyAccountId} and organization_id = ${merchants.organizationId})`,
  status: merchants.status,
  statusReason: merchants.statusReason,
  waitingOn: merchants.waitingOn,
  ownerUserId: merchants.ownerUserId,
  assigneeUserId: merchants.assigneeUserId,
  mid: merchants.mid,
  operationalRevision: merchants.operationalRevision,
  statusSince: sql<Date | null>`(select max(h.occurred_at) from merchant_operational_history h where h.merchant_id = merchants.id and h.organization_id = merchants.organization_id and h.field = 'status')`.mapWith(value => value ? new Date(value) : null),
  waitingSince: sql<Date | null>`(select max(h.occurred_at) from merchant_operational_history h where h.merchant_id = merchants.id and h.organization_id = merchants.organization_id and h.field = 'waitingOn')`.mapWith(value => value ? new Date(value) : null),
  assigneeSince: sql<Date | null>`(select max(h.occurred_at) from merchant_operational_history h where h.merchant_id = merchants.id and h.organization_id = merchants.organization_id and h.field = 'assigneeUserId')`.mapWith(value => value ? new Date(value) : null),
};
function operationalView(merchant: { waitingKnown: boolean; accountAuthorityVersion: number; legacyAccountId: string | null; legacyAccountVersion: number | null; recordOrigin: string; status: string | null; statusReason: string | null; waitingOn: string | null; ownerUserId: string | null; assigneeUserId: string | null; mid: string | null; operationalRevision: number; statusSince: Date | null; waitingSince: Date | null; assigneeSince: Date | null }, appContext: AppContext, usersById: Map<string, { name: string | null; email: string }>): MerchantOperations {
  const assignee = merchant.assigneeUserId ? usersById.get(merchant.assigneeUserId) : null;
  return {
    recordOrigin: merchant.recordOrigin as MerchantOperations["recordOrigin"],
    waitingKnown: merchant.waitingKnown,
    accountAuthorityVersion: merchant.accountAuthorityVersion, legacyAccountId: merchant.legacyAccountId, legacyAccountVersion: merchant.legacyAccountVersion,
    status: merchant.status as MerchantOperations["status"], statusReason: merchant.statusReason,
    waitingOn: merchant.waitingOn, ownerUserId: merchant.ownerUserId, assigneeUserId: merchant.assigneeUserId,
    assigneeName: assignee ? getOwnerLabel(assignee) : merchant.assigneeUserId ? "Assignee unavailable" : "Unassigned",
    mid: merchant.mid, revision: merchant.operationalRevision,
    canEdit: isAdmin(appContext) || merchant.ownerUserId === appContext.user.id || merchant.assigneeUserId === appContext.user.id,
    canAssign: isAdmin(appContext), statusSince: merchant.statusSince, waitingSince: merchant.waitingSince, assigneeSince: merchant.assigneeSince,
  };
}

export async function listMerchantsForOrganization(organizationId: string) {
  const db = getDb();

  return db
    .select({
      id: merchants.id,
      legalName: merchants.legalName,
      displayName: merchants.displayName,
      dbaName: merchants.dbaName,
      businessPhone: merchants.businessPhone,
      businessEmail: merchants.businessEmail,
      website: merchants.website,
      createdAt: merchants.createdAt,
      updatedAt: merchants.updatedAt
    })
    .from(merchants)
    .where(eq(merchants.organizationId, organizationId))
    .orderBy(desc(merchants.updatedAt));
}

export async function listMerchantRowsForAppContext(
  appContext: AppContext
): Promise<MerchantListRow[]> {
  const db = getDb();
  const linkedApplicationRows = await db
    .select({
      id: applications.id,
      merchantId: applications.merchantId,
      status: applications.status,
      productType: applications.productType,
      processorTarget: applications.processorTarget,
      createdAt: applications.createdAt,
      updatedAt: applications.updatedAt,
      createdByUserId: applications.createdByUserId,
      ownerUserId: applications.ownerUserId
    })
    .from(applications)
    .leftJoin(
      applicationPacketSetups,
      and(
        eq(applicationPacketSetups.applicationId, applications.id),
        eq(applicationPacketSetups.organizationId, applications.organizationId)
      )
    )
    .where(
      and(
        getApplicationVisibilityWhere(appContext),
        isNotNull(applications.merchantId)
      )
    )
    .orderBy(desc(applications.updatedAt), desc(applications.createdAt));

  const merchantRows = await db
    .select({
      displayOwnerKind: merchants.displayOwnerKind,
      displayOwnerUserId: merchants.displayOwnerUserId,
      primaryPartnerId: merchants.primaryPartnerId,
      primaryPartner: { id: earningsPayees.id, name: earningsPayees.name, businessName: earningsPayees.businessName },
      ...operationalSelection,
      economics: economicsSelection,
      originalApplicationId: sql<string | null>`coalesce(
        (select case when count(distinct ep.source_application_id)=1 then min(ep.source_application_id::text) end
          from payment_processing_economics_profiles ep join merchant_products mp on mp.id=ep.merchant_product_id
            and mp.organization_id=ep.organization_id
          join applications original on original.id=ep.source_application_id and original.organization_id=ep.organization_id
            and original.merchant_id=mp.merchant_id
          where mp.merchant_id=merchants.id and mp.organization_id=merchants.organization_id
            and mp.product_type='payment_processing' and ep.rules_version='payment_processing_economics_v1'),
        (select case when count(*)=1 then min(a.id::text) end from applications a
          where a.merchant_id=merchants.id and a.organization_id=merchants.organization_id
          and not exists (select 1 from payment_processing_economics_profiles ep join merchant_products mp
            on mp.id=ep.merchant_product_id and mp.organization_id=ep.organization_id
            where mp.merchant_id=merchants.id and mp.organization_id=merchants.organization_id))
      )`,
      id: merchants.id,
      legalName: merchants.legalName,
      displayName: merchants.displayName,
      dbaName: merchants.dbaName,
      businessPhone: merchants.businessPhone,
      businessEmail: merchants.businessEmail,
      website: merchants.website,
      createdAt: merchants.createdAt,
      updatedAt: merchants.updatedAt
    })
    .from(merchants)
    .leftJoin(earningsPayees, and(
      eq(earningsPayees.id, merchants.primaryPartnerId),
      eq(earningsPayees.organizationId, merchants.organizationId),
    ))
    .leftJoin(merchantProducts, and(
      eq(merchantProducts.merchantId, merchants.id),
      eq(merchantProducts.organizationId, merchants.organizationId),
      eq(merchantProducts.productType, "payment_processing"),
    ))
    .leftJoin(paymentProcessingEconomicsProfiles, and(
      eq(paymentProcessingEconomicsProfiles.merchantProductId, merchantProducts.id),
      eq(paymentProcessingEconomicsProfiles.organizationId, merchantProducts.organizationId),
    ))
    .where(merchantVisibility(appContext))
    .orderBy(desc(merchants.updatedAt), desc(merchants.createdAt));

  const userIds = Array.from(
    new Set(
      [...merchantRows.flatMap(merchant => [merchant.ownerUserId, merchant.assigneeUserId, merchant.displayOwnerUserId]), ...linkedApplicationRows.flatMap((application) => [
        application.ownerUserId,
        application.createdByUserId
      ])].filter((userId): userId is string => Boolean(userId))
    )
  );

  const userRows =
    userIds.length > 0
      ? await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email
          })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];
  const usersById = new Map(userRows.map((user) => [user.id, user]));
  const applicationsByMerchantId = new Map<string, MerchantListApplication[]>();

  for (const application of linkedApplicationRows) {
    if (!application.merchantId) {
      continue;
    }

    const ownerUser = application.ownerUserId ? usersById.get(application.ownerUserId) : undefined;
    const ownerName = ownerUser ? getOwnerLabel(ownerUser) : application.ownerUserId ? "Owner unavailable" : "Unassigned";
    const merchantApplications =
      applicationsByMerchantId.get(application.merchantId) ?? [];

    merchantApplications.push({
      id: application.id,
      status: application.status,
      statusLabel: formatApplicationStatus(application.status),
      productType: application.productType,
      product: getProductKeyForApplicationProductType(application.productType),
      processorTarget: application.processorTarget,
      createdAt: application.createdAt,
      updatedAt: application.updatedAt,
      ownerName,
      ownerInitials: getInitials(ownerName),
    });
    applicationsByMerchantId.set(application.merchantId, merchantApplications);
  }

  const rows = merchantRows.map((merchant) => {
    const linkedApplications = applicationsByMerchantId.get(merchant.id) ?? [];
    const owner = merchant.ownerUserId ? usersById.get(merchant.ownerUserId) : null;
    const resolvedOwner = resolveMerchantOwner({ displayOwnerKind: merchant.displayOwnerKind, displayOwnerUserId: merchant.displayOwnerUserId, displayUser: merchant.displayOwnerUserId ? usersById.get(merchant.displayOwnerUserId) ?? null : null, primaryPartnerId: merchant.primaryPartnerId, partner: merchant.primaryPartner, ownerUserId: merchant.ownerUserId, user: owner ?? null });
    const lastActivityAt = linkedApplications.reduce(
      (latest, application) =>
        application.updatedAt > latest ? application.updatedAt : latest,
      merchant.updatedAt
    );

    return {
      originalApplicationId: linkedApplications.some(a => a.id === merchant.originalApplicationId) ? merchant.originalApplicationId : null,
      operations: operationalView(merchant, appContext, usersById),
      id: merchant.id,
      legalName: merchant.legalName,
      dbaName: merchant.dbaName,
      displayName: merchantDisplayName(merchant),
      contact: getContact(merchant),
      businessEmail: merchant.businessEmail,
      businessPhone: merchant.businessPhone,
      website: merchant.website,
      createdAt: merchant.createdAt,
      updatedAt: merchant.updatedAt,
      lastActivityAt,
      ...resolvedOwner,
      ...merchantRevenue(merchant.economics),
      applications: linkedApplications
    } satisfies MerchantListRow;
  });

  return rows.sort((a, b) => b.lastActivityAt.getTime() - a.lastActivityAt.getTime());
}

export async function getMerchantDetailForAppContext({
  merchantId,
  appContext
}: {
  merchantId: string;
  appContext: AppContext;
}): Promise<MerchantDetailRecord | null> {
  const db = getDb();
  const promotion = applicationPromotionSource();
  const [merchant] = await db
    .select({
      displayOwnerKind: merchants.displayOwnerKind,
      displayOwnerUserId: merchants.displayOwnerUserId,
      primaryPartnerId: merchants.primaryPartnerId,
      primaryPartner: { id: earningsPayees.id, name: earningsPayees.name, businessName: earningsPayees.businessName },
      ...operationalSelection,
      economics: economicsSelection,
      id: merchants.id,
      legalName: merchants.legalName,
      displayName: merchants.displayName,
      dbaName: merchants.dbaName,
      businessPhone: merchants.businessPhone,
      businessEmail: merchants.businessEmail,
      website: merchants.website,
      createdAt: merchants.createdAt,
      updatedAt: merchants.updatedAt
    })
    .from(merchants)
    .leftJoin(earningsPayees, and(
      eq(earningsPayees.id, merchants.primaryPartnerId),
      eq(earningsPayees.organizationId, merchants.organizationId),
    ))
    .leftJoin(merchantProducts, and(
      eq(merchantProducts.merchantId, merchants.id),
      eq(merchantProducts.organizationId, merchants.organizationId),
      eq(merchantProducts.productType, "payment_processing"),
    ))
    .leftJoin(paymentProcessingEconomicsProfiles, and(
      eq(paymentProcessingEconomicsProfiles.merchantProductId, merchantProducts.id),
      eq(paymentProcessingEconomicsProfiles.organizationId, merchantProducts.organizationId),
    ))
    .where(
      and(
        eq(merchants.id, merchantId),
        merchantVisibility(appContext)
      )
    );

  if (!merchant) {
    return null;
  }

  const linkedApplicationRows = await db
    .select({
      id: applications.id,
      promotion: { id: promotion.id, occurredAt: promotion.occurredAt },
      submission: {
        id: publicSubmissionSessions.id,
        convertedApplicationId: publicSubmissionSessions.convertedApplicationId,
        submittedAt: publicSubmissionSessions.submittedAt,
      },
      externalReference: applications.externalReference,
      status: applications.status,
      productType: applications.productType,
      processorTarget: applications.processorTarget,
      createdAt: applications.createdAt,
      updatedAt: applications.updatedAt,
      createdByUserId: applications.createdByUserId,
      ownerUserId: applications.ownerUserId,
      packetPackage: applicationPacketSetups.packetPackage,
    })
    .from(applications)
    .leftJoin(promotion, and(
      eq(promotion.applicationId, applications.id),
      eq(promotion.organizationId, applications.organizationId),
    ))
    .leftJoin(publicSubmissionSessions, and(
      eq(publicSubmissionSessions.convertedApplicationId, applications.id),
      eq(publicSubmissionSessions.organizationId, applications.organizationId),
    ))
    .leftJoin(
      applicationPacketSetups,
      and(
        eq(applicationPacketSetups.applicationId, applications.id),
        eq(applicationPacketSetups.organizationId, applications.organizationId)
      )
    )
    .where(
      and(
        getApplicationVisibilityWhere(appContext),
        eq(applications.merchantId, merchant.id)
      )
    )
    .orderBy(desc(applications.updatedAt), desc(applications.createdAt));


  const applicationIds = linkedApplicationRows.map((application) => application.id);
  // Merchant access does not confer access to its linked Applications.
  const countryRows = applicationIds.length ? await db.select({
    id: applicationCountryObservations.id,
    applicationId: applicationCountryObservations.applicationId,
    action: applicationCountryObservations.action,
    country: applicationCountryObservations.country,
    occurredAt: applicationCountryObservations.occurredAt,
    intervalEnd: applicationCountryObservations.intervalEnd,
    provenance: applicationCountryObservations.provenance,
    publicSubmissionSessionId: applicationCountryObservations.publicSubmissionSessionId,
  }).from(applicationCountryObservations).innerJoin(applications, and(
    eq(applications.id, applicationCountryObservations.applicationId),
    eq(applications.organizationId, applicationCountryObservations.organizationId),
  )).where(and(
    inArray(applications.id, applicationIds),
    eq(applications.merchantId, merchant.id),
    getApplicationVisibilityWhere(appContext),
  )) : [];
  const countryActivity: MerchantDetailActivity[] = linkedApplicationRows.flatMap(application => {
    const history = publicFormCountryHistory(
      countryRows.filter(row => row.applicationId === application.id),
      getApplicationSubmissionOccurrence(application.id, application.submission),
    );
    return [
      ...(history.summary ? [{ id: `country-summary:${application.id}`, ...history.summary }] : []),
      ...history.changes,
    ].map(event => ({
      id: event.id,
      kind: "application" as const,
      label: event.label,
      meta: "Merchant",
      at: new Date(event.occurredAt),
      applicationId: application.id,
      applicationLabel: getApplicationLabel(application),
    }));
  });
  const noteRows =
    applicationIds.length > 0
      ? await db
          .select({
            id: applicationNotes.id,
            applicationId: applications.id,
            opportunityId: applicationNotes.opportunityId,
            createdByUserId: applicationNotes.createdByUserId,
            body: applicationNotes.body,
      mentions: mentionSelection(applicationNotes.id),
            createdAt: applicationNotes.createdAt,
            updatedAt: applicationNotes.updatedAt
          })
          .from(applicationNotes)
          .innerJoin(applications, and(eq(applications.organizationId, applicationNotes.organizationId), applicationNoteSource))
          .where(
            and(
              eq(applicationNotes.organizationId, appContext.organization.id),
              inArray(applications.id, applicationIds),
              getApplicationVisibilityWhere(appContext)
            )
          )
          .orderBy(desc(applicationNotes.createdAt), desc(applicationNotes.id))
      : [];

  const userIds = Array.from(
    new Set(
      [
        merchant.ownerUserId, merchant.assigneeUserId, merchant.displayOwnerUserId,
        ...linkedApplicationRows.flatMap((application) => [
          application.ownerUserId,
          application.createdByUserId
        ]),
        ...noteRows.map((note) => note.createdByUserId)
      ].filter((userId): userId is string => Boolean(userId))
    )
  );

  const userRows =
    userIds.length > 0
      ? await db
          .select({
            id: users.id,
            name: users.name,
            email: users.email
          })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];
  const usersById = new Map(userRows.map((user) => [user.id, user]));
  const applicationsById = new Map(
    linkedApplicationRows.map((application) => [application.id, application])
  );

  const linkedApplications = linkedApplicationRows.map((application) => {
    const ownerUser = application.ownerUserId ? usersById.get(application.ownerUserId) : undefined;
    const ownerName = ownerUser ? getOwnerLabel(ownerUser) : application.ownerUserId ? "Owner unavailable" : "Unassigned";
    const product = getProductKeyForApplicationProductType(application.productType);

    return {
      id: application.id,
      externalReference: application.externalReference,
      status: application.status,
      statusLabel: formatApplicationStatus(application.status),
      statusTone: getApplicationStatusTone(application.status),
      productType: application.productType,
      product,
      productName: getProductName(application.productType),
      processorTarget: application.processorTarget,
      packageLabel: getRuntimePackageDisplayName(
        application.packetPackage,
        "Package not selected"
      ),
      stageLabel: formatApplicationStatus(application.status),
      href: `/applications/${application.id}`,
      createdAt: application.createdAt,
      updatedAt: application.updatedAt,
      ownerName,
      ownerInitials: getInitials(ownerName),
    } satisfies MerchantDetailApplication;
  });

  const notes: MerchantDetailNote[] = noteRows.map((note) => {
    const author = note.createdByUserId
      ? usersById.get(note.createdByUserId)
      : null;
    const authorName = author ? getOwnerLabel(author) : "Two of Swords";
    const application = applicationsById.get(note.applicationId);

    return {
      id: note.id,
      opportunityId: note.opportunityId,
      applicationId: note.applicationId,
      applicationLabel: application
        ? getApplicationLabel(application)
        : note.applicationId,
      body: note.body, mentions: note.mentions,
      authorName,
      authorInitials: getInitials(authorName),
      createdAt: note.createdAt
    } satisfies MerchantDetailNote;
  });
  const nativeNotes = await readMerchantNotes({ organizationId: appContext.organization.id, userId: appContext.user.id }, merchant.id, db);
  notes.push(...nativeNotes.map(note => ({
    id: note.id, merchantId: merchant.id, applicationId: null, applicationLabel: null,
    opportunityId: null, body: note.body, mentions: note.mentions, authorName: note.author,
    authorInitials: getInitials(note.author), createdAt: new Date(note.createdAt),
  })));
  notes.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));

  const lastActivityAt = linkedApplications.reduce(
    (latest, application) =>
      application.updatedAt > latest ? application.updatedAt : latest,
    merchant.updatedAt
  );
  const owner = merchant.ownerUserId ? usersById.get(merchant.ownerUserId) : null;
  const resolvedOwner = resolveMerchantOwner({ displayOwnerKind: merchant.displayOwnerKind, displayOwnerUserId: merchant.displayOwnerUserId, displayUser: merchant.displayOwnerUserId ? usersById.get(merchant.displayOwnerUserId) ?? null : null, primaryPartnerId: merchant.primaryPartnerId, partner: merchant.primaryPartner, ownerUserId: merchant.ownerUserId, user: owner ?? null });
  const uniqueProductCount = new Set(
    linkedApplications
      .map((application) => application.product)
      .filter(Boolean)
  ).size;
  const historyRows = await db.select().from(merchantOperationalHistory)
    .where(and(eq(merchantOperationalHistory.merchantId, merchant.id), eq(merchantOperationalHistory.organizationId, appContext.organization.id)))
    .orderBy(desc(merchantOperationalHistory.occurredAt), desc(merchantOperationalHistory.id));
  const historyUserIds = [...new Set(historyRows.flatMap(row => [row.actorUserId, ...(["ownerUserId", "assigneeUserId"].includes(row.field) ? [row.previousValue, row.nextValue] : [])]).filter((id): id is string => Boolean(id)))];
  const historyUsers = historyUserIds.length ? await db.select({ id: users.id, name: users.name, email: users.email }).from(users).where(inArray(users.id, historyUserIds)) : [];
  const historyPeople = new Map(historyUsers.map(user => [user.id, getOwnerLabel(user)]));
  const historyLabel = (row: typeof historyRows[number]) => {
    switch (row.field) {
      case "status": return `Status changed to ${MERCHANT_STATUS_LABELS[row.nextValue as keyof typeof MERCHANT_STATUS_LABELS]}${row.nextReason ? ` · ${row.nextReason}` : ""}`;
      case "waitingOn": return `Waiting on changed to ${merchantWaitingLabel(row.nextValue)}`;
      case "ownerUserId": return `Owner changed to ${historyPeople.get(row.nextValue ?? "") ?? "Former user"}`;
      case "assigneeUserId": return row.nextValue ? `Assigned to ${historyPeople.get(row.nextValue) ?? "Former user"}` : "Assignee cleared";
      default: return row.nextValue ? (row.previousValue ? "MID changed" : "MID added") : "MID cleared";
    }
  };
  const activity: MerchantDetailActivity[] = [
    ...countryActivity,
    ...historyRows.map(row => ({ id: `merchant-operation:${row.id}`, kind: "merchant" as const, label: historyLabel(row), meta: historyPeople.get(row.actorUserId ?? "") ?? "Former user", at: row.occurredAt })),
    {
      id: `merchant-${merchant.id}-created`,
      kind: "merchant" as const,
      label: "Merchant record created",
      meta: "Safe merchant profile",
      at: merchant.createdAt
    },
    ...linkedApplications.map((application) => {
      const promotion = applicationsById.get(application.id)?.promotion;
      return promotion ? {
        id: `application_promoted:${promotion.id}`,
        kind: "application" as const,
        label: "Promoted Application to Merchant",
        meta: "Unknown",
        at: promotion.occurredAt
      } : {
        id: `application-${application.id}`,
        kind: "application" as const,
        label: `${application.productName} application linked`,
        meta: application.statusLabel,
        at: application.updatedAt
      };
    }),
    ...notes.filter((note) => !note.opportunityId).map((note) => ({
      id: `note-${note.id}`,
      kind: "note" as const,
      label: note.merchantId ? "Merchant note added" : "Application note added",
      meta: note.applicationLabel ? `${note.authorName} · ${note.applicationLabel}` : note.authorName,
      at: note.createdAt
    }))
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  return {
    operations: operationalView(merchant, appContext, usersById),
    noteScope: `${appContext.organization.id}:${appContext.user.id}:merchant:${merchant.id}`,
    documentMaxUploadBytes: getPublicFormDocumentMaxUploadBytes(),
    documents: await readMerchantDocuments({ organizationId: appContext.organization.id, userId: appContext.user.id }, merchant.id),
    id: merchant.id,
    legalName: merchant.legalName,
    dbaName: merchant.dbaName,
    displayName: merchantDisplayName(merchant),
    contact: getContact(merchant),
    businessEmail: merchant.businessEmail,
    businessPhone: merchant.businessPhone,
    website: merchant.website,
    createdAt: merchant.createdAt,
    updatedAt: merchant.updatedAt,
    lastActivityAt,
    ...resolvedOwner,
    ...merchantRevenue(merchant.economics),
    productApplicationCount: linkedApplications.length,
    uniqueProductCount,
    applications: linkedApplications,
    notes,
    activity
  };
}

export async function getMerchantForOrganization({
  merchantId,
  organizationId
}: {
  merchantId: string;
  organizationId: string;
}) {
  const db = getDb();
  const [merchant] = await db
    .select({
      id: merchants.id,
      legalName: merchants.legalName,
      displayName: merchants.displayName,
      dbaName: merchants.dbaName,
      businessPhone: merchants.businessPhone,
      businessEmail: merchants.businessEmail,
      website: merchants.website,
      createdAt: merchants.createdAt,
      updatedAt: merchants.updatedAt
    })
    .from(merchants)
    .where(
      and(
        eq(merchants.id, merchantId),
        eq(merchants.organizationId, organizationId)
      )
    );

  if (!merchant) {
    return null;
  }

  const linkedApplications = await db
    .select({
      id: applications.id,
      status: applications.status,
      productType: applications.productType,
      processorTarget: applications.processorTarget,
      createdAt: applications.createdAt,
      updatedAt: applications.updatedAt
    })
    .from(applications)
    .where(
      and(
        eq(applications.merchantId, merchant.id),
        eq(applications.organizationId, organizationId)
      )
    )
    .orderBy(desc(applications.updatedAt), desc(applications.createdAt));

  return {
    ...merchant,
    linkedApplications
  };
}
