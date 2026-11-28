import { signingWriteAuthoritySql } from "./signing-write-authority";
import "server-only";

import { and, eq, isNull, sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import {
  applicationPacketSetups,
  applicationPricing,
  applicationRecipients,
  applications,
  applicationSigningCeremonies,
  applicationSigningInputSnapshots,
  individualPacketCompletionLinks,
  publicSubmissionSessions,
} from "@/db/schema";
import { getApplicationDirectVisibilityWhere, type AppContext } from "@/lib/visibility";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";
import { isFullStandardSetupLifecycleEligible } from "@/modules/applications/full-standard-setup-eligibility";
import { getFullStandardSetupReadiness } from "@/modules/applications/full-standard-setup";

export async function getFullStandardSetupReadModel({
  applicationId,
  appContext,
}: {
  applicationId: string;
  appContext: AppContext;
}) {
  const db = getDb();
  const [application] = await db
    .select({
      applicationId: applications.id,
      signingWriteAuthority: signingWriteAuthoritySql(sql`applications.id`),
      draftData: applications.draftData,
      archivedAt: applications.archivedAt,
      status: applications.status,
      merchantId: applications.merchantId,
      packetSetupId: applicationPacketSetups.id,
      packetPackage: applicationPacketSetups.packetPackage,
      signatureRequired: applicationPacketSetups.signatureRequired,
      primarySignerRecipientId: applicationPacketSetups.primarySignerRecipientId,
      signerIsOwner: applicationPacketSetups.signerIsOwner,
      configuredOwnerCount: applicationPacketSetups.configuredOwnerCount,
      ownerOneInitializedAt: applicationPacketSetups.ownerOneInitializedAt,
      pricingMode: applicationPricing.pricingMode,
      selectedPricingTemplateKey: applicationPricing.selectedPricingTemplateKey,
      pricingData: applicationPricing.pricingData,
      modifiedFromTemplate: applicationPricing.modifiedFromTemplate,
      hasIndividualPacketCompletionLink: sql<boolean>`exists (
        select 1
        from ${individualPacketCompletionLinks}
        where ${individualPacketCompletionLinks.applicationId} = ${applications.id}
          and ${individualPacketCompletionLinks.organizationId} = ${applications.organizationId}
      )`,
      hasPublicSubmissionSession: sql<boolean>`exists (
        select 1
        from ${publicSubmissionSessions}
        left join ${individualPacketCompletionLinks}
          on ${publicSubmissionSessions.individualPacketCompletionLinkId} = ${individualPacketCompletionLinks.id}
         and ${individualPacketCompletionLinks.organizationId} = ${publicSubmissionSessions.organizationId}
        where ${publicSubmissionSessions.organizationId} = ${applications.organizationId}
          and (
            ${publicSubmissionSessions.convertedApplicationId} = ${applications.id}
            or ${individualPacketCompletionLinks.applicationId} = ${applications.id}
          )
      )`,
      hasPublicPacketProgress: sql<boolean>`
        exists (
          select 1
          from ${applicationSigningCeremonies}
          where ${applicationSigningCeremonies.applicationId} = ${applications.id}
            and ${applicationSigningCeremonies.organizationId} = ${applications.organizationId}
        )
        or exists (
          select 1
          from ${applicationSigningInputSnapshots}
          where ${applicationSigningInputSnapshots.applicationId} = ${applications.id}
            and ${applicationSigningInputSnapshots.organizationId} = ${applications.organizationId}
        )
      `,
    })
    .from(applications)
    .leftJoin(
      applicationPacketSetups,
      and(
        eq(applicationPacketSetups.applicationId, applications.id),
        eq(applicationPacketSetups.organizationId, applications.organizationId),
      ),
    )
    .leftJoin(
      applicationPricing,
      and(
        eq(applicationPricing.applicationId, applications.id),
        eq(applicationPricing.organizationId, applications.organizationId),
      ),
    )
    .where(
      and(
        eq(applications.id, applicationId),
        isNull(applications.archivedAt),
        getApplicationDirectVisibilityWhere(appContext),
      ),
    );

  if (!application) {
    return null;
  }

  const eligible = isFullStandardSetupLifecycleEligible({
    archivedAt: application.archivedAt,
    status: application.status,
    merchantId: application.merchantId,
    packetPackage: application.packetPackage,
    signatureRequired: application.signatureRequired,
    draftData: application.draftData,
    pricing: application.pricingData
      ? {
          pricingMode: application.pricingMode,
          selectedPricingTemplateKey: application.selectedPricingTemplateKey,
          pricingData: application.pricingData,
          modifiedFromTemplate: application.modifiedFromTemplate ?? false,
        }
      : null,
    hasIndividualPacketCompletionLink: application.hasIndividualPacketCompletionLink,
    hasPublicSubmissionSession: application.hasPublicSubmissionSession,
    hasPublicPacketProgress: application.hasPublicPacketProgress,
  });

  if (!eligible) {
    return null;
  }

  const [primarySigner] = application.primarySignerRecipientId
    ? await db
        .select({
          firstName: applicationRecipients.firstName,
          lastName: applicationRecipients.lastName,
          email: applicationRecipients.email,
        })
        .from(applicationRecipients)
        .where(
          and(
            eq(applicationRecipients.id, application.primarySignerRecipientId),
            eq(applicationRecipients.applicationId, applicationId),
            eq(applicationRecipients.organizationId, appContext.organization.id),
          ),
        )
    : [];

  const primarySignerScopeInvalid = Boolean(
    application.primarySignerRecipientId && !primarySigner,
  );
  const readiness = getFullStandardSetupReadiness({
    hasPacketSetup: application.packetSetupId !== null,
    packetPackage: application.packetPackage,
    signatureRequired: application.signatureRequired,
    primarySignerRecipientId: application.primarySignerRecipientId,
    primarySigner: primarySigner ?? null,
    primarySignerScopeInvalid,
    signerIsOwner: application.signerIsOwner,
    configuredOwnerCount: application.configuredOwnerCount,
    ownerOneInitializedAt: application.ownerOneInitializedAt,
  });

  return {
    signingWriteAuthority: application.signingWriteAuthority,
    form: {
      legalBusinessName: getFiservDraftData(application.draftData).business.legalName,
      primaryOwnerFirstName: primarySigner?.firstName ?? "",
      primaryOwnerLastName: primarySigner?.lastName ?? "",
      primaryOwnerEmail: primarySigner?.email ?? "",
    },
    setup: application.packetSetupId
      ? {
          packetPackage: application.packetPackage,
          signatureRequired: application.signatureRequired,
          signerIsOwner: application.signerIsOwner,
          configuredOwnerCount: application.configuredOwnerCount,
          ownerOneInitialized: application.ownerOneInitializedAt !== null,
        }
      : null,
    primarySigner: primarySigner ?? null,
    readiness,
  };
}
