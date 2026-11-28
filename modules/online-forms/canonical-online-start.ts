import { insertCountryObservation, type PublicFormCountry } from "./country-observation";
import "server-only";
import { DEFAULT_FISERV_SETUP } from "@/modules/applications/fiserv-setup";
import { APPLICATION_DOCUMENT_OWNERSHIP_VERSION } from "@/modules/applications/document-ownership";

import { randomUUID } from "node:crypto";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { and, eq, or, sql } from "drizzle-orm";
import * as schema from "@/db/schema";
import { applicationStartReference } from "@/modules/applications/application-start-operation";
import { getApplicationResponsibilityDefaults } from "@/modules/applications/responsibility";
import { validateFiservPricingPayload } from "@/modules/pricing/fiserv-v2-pricing-contract";
import { initializeOnlineFormApplicationDocumentRequests } from "./document-request-rows";
import { isCanonicalOnlineEntry } from "./canonical-online-entry";
import { isUnfinishedPacketSession } from "./individual-packet-lineage";
import { isOnlineStartRateLimited, OnlineStartRateLimited } from "./start-rate-limit";
import {
  generatePublicCompletionLinkToken,
  generatePublicSessionToken,
  getPublicSessionTokenExpiry,
  hashPublicSessionToken,
} from "./session-tokens";

const {
  applications,
  applicationPacketSetups,
  applicationPricing,
  applicationRecipients,
  onlineApplicationForms,
  individualPacketCompletionLinks,
  publicSubmissionSessions,
  organizationMemberships,
} = schema;

class StartUnavailable extends Error {}

/** One intentional Start; no email lookup and no browser-selected Application. */
export async function startCanonicalOnlineApplication(input: {
  countryObservation?: PublicFormCountry;
  slug: string;
  operationId: string;
  email: string;
  utmParams: Record<string, unknown>;
  referrer: string | null;
  landingPageUrl: string | null;
  embedOrigin: string | null;
}) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  pool.on("error", () => undefined);
  try {
    return await drizzle(pool, { schema }).transaction(async (db) => {
      // Publication updates take this same row lock. After waiting, READ
      // COMMITTED observes the winner; no initial unlocked eligibility survives.
      const [form] = await db
        .select()
        .from(onlineApplicationForms)
        .where(eq(onlineApplicationForms.slug, input.slug))
        .for("update");
      if (!form?.slug || !isCanonicalOnlineEntry(form)) throw new StartUnavailable();
      const externalReference = applicationStartReference(
        input.operationId,
        `online:${form.id}`,
      );
      const [existing] = await db
        .select()
        .from(applications)
        .where(
          and(
            eq(applications.organizationId, form.organizationId),
            eq(applications.externalReference, externalReference),
          ),
        )
        .for("update");
      if (existing) {
        if (existing.archivedAt || existing.status === "submitted")
          throw new StartUnavailable();
        const links = await db
          .select()
          .from(individualPacketCompletionLinks)
          .where(
            and(
              eq(individualPacketCompletionLinks.applicationId, existing.id),
              eq(
                individualPacketCompletionLinks.organizationId,
                existing.organizationId,
              ),
            ),
          )
          .for("update");
        const [link] = links;
        const now = new Date();
        if (
          links.length !== 1 ||
          !link.publicPath ||
          !/^\/forms\/packet\/[A-Za-z0-9_-]{43}$/.test(link.publicPath) ||
          hashPublicSessionToken(
            link.publicPath.slice("/forms/packet/".length),
          ) !== link.tokenHash ||
          link.setupSnapshot.applicationAccessContractVersion !== 1 ||
          link.status !== "active" ||
          link.revokedAt ||
          (link.tokenExpiresAt && link.tokenExpiresAt <= now) ||
          link.setupSnapshot.sourceMetadata?.onlineApplicationFormId !== form.id
        )
          throw new StartUnavailable();
        const sessions = await db
          .select({ session: publicSubmissionSessions })
          .from(publicSubmissionSessions)
          .leftJoin(
            individualPacketCompletionLinks,
            eq(
              individualPacketCompletionLinks.id,
              publicSubmissionSessions.individualPacketCompletionLinkId,
            ),
          )
          .where(
            or(
              eq(publicSubmissionSessions.convertedApplicationId, existing.id),
              eq(individualPacketCompletionLinks.applicationId, existing.id),
            ),
          );
        if (
          sessions.length !== 1 ||
          sessions[0].session.organizationId !== existing.organizationId ||
          sessions[0].session.individualPacketCompletionLinkId !== link.id ||
          sessions[0].session.sourceType !== "individual_packet" ||
          sessions[0].session.onlineApplicationFormId ||
          !isUnfinishedPacketSession(sessions[0].session, now)
        )
          throw new StartUnavailable();
        // Receipt recovery returns the committed grant; it never issues access,
        // extends expiry, rotates another browser's token, or selects a new app.
        return {
          publicPath: link.publicPath,
          sessionToken: null,
          tokenExpiresAt: link.tokenExpiresAt,
        };
      }
      if (
        form.status !== "published" ||
        !form.name.trim() || !form.publicTitle?.trim() ||
        form.archivedAt ||
        form.signatureRequired !== false
      )
        throw new StartUnavailable();
      const [creator] = await db
        .select()
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, form.organizationId),
            eq(organizationMemberships.userId, form.createdByUserId),
            eq(organizationMemberships.status, "active"),
          ),
        )
        .for("share");
      if (!creator) throw new StartUnavailable();
      if (
        form.pricingMode !== "custom" ||
        form.selectedPricingTemplateKey !== null ||
        form.modifiedFromTemplate
      )
        throw new StartUnavailable();
      const pricingData = { ...form.pricingData };
      for (const key of [
        "fiservPricingModeLabel",
        "coreFieldKeys",
        "advancedFieldKeys",
        "fieldUnits",
        "fieldLabels",
      ]) {
        delete pricingData[key];
      }
      const pricing = validateFiservPricingPayload({
        pricingMode: "custom",
        selectedPricingTemplateKey: null,
        pricingData: pricingData as Record<string, string | null>,
        modifiedFromTemplate: false,
      }).pricing;
      if (!pricing || pricing.pricingData.pricingContract !== "fiserv_v3")
        throw new StartUnavailable();
      // Recovery above never consumes allowance. Keep this check under the
      // existing source lock and before every creation write.
      if (await isOnlineStartRateLimited(form.id)) throw new OnlineStartRateLimited();
      const now = new Date(),
        applicationId = randomUUID(),
        recipientId = randomUUID(),
        linkId = randomUUID(),
        sessionId = randomUUID();
      const token = generatePublicCompletionLinkToken();
      const sessionToken = generatePublicSessionToken();
      const publicPath = `/forms/packet/${token}`;
      const tokenExpiresAt = getPublicSessionTokenExpiry(now);
      const provenance = {
        kind: "online_form",
        formId: form.id,
        formVersion: form.version,
        sourceCreatorUserId: form.createdByUserId,
        sourceAssignedAgentUserId: form.assignedAgentUserId,
      };
      await db.insert(applications).values({
        id: applicationId,
        organizationId: form.organizationId,
        createdByUserId: form.createdByUserId,
        ...getApplicationResponsibilityDefaults(form.createdByUserId),
        processorTarget: "fiserv",
        status: "in_progress",
        externalReference,
        draftData: {
          fiservApplicationFieldContractVersion: 3,
          documentRequestOwnershipVersion: APPLICATION_DOCUMENT_OWNERSHIP_VERSION,
          applicationEntry: provenance,
          ...(pricing.pricingData.pricingRevision ? { fiservSetup: structuredClone(DEFAULT_FISERV_SETUP) } : {}),
          business: { email: input.email },
        },
      });
      await db.insert(applicationRecipients).values({
        id: recipientId,
        organizationId: form.organizationId,
        applicationId,
        firstName: "",
        lastName: "",
        email: input.email,
      });
      await db.insert(applicationPacketSetups).values({
        organizationId: form.organizationId,
        applicationId,
        packetPackage: "fiserv",
        signatureRequired: false,
        primarySignerRecipientId: recipientId,
        signerIsOwner: true,
        configuredOwnerCount: 1,
        ownerOneInitializedAt: now,
      });
      await db.insert(applicationPricing).values({
        organizationId: form.organizationId,
        applicationId,
        ...pricing,
      });
      const snapshot: schema.IndividualPacketSetupSnapshot = {
        applicationAccessContractVersion: 1,
        sourceType: "individual_packet",
        sourceLabel: form.publicTitle || form.name,
        productType: form.productType,
        packetPackage: "fiserv",
        processorTarget: "fiserv",
        signatureRequired: false,
        fiservApplicationFieldContractVersion: 3,
        sourceMetadata: {
          createdFrom: "online_form",
          mode: "individual_packet",
          onlineApplicationFormId: form.id,
          formVersion: form.version,
          formSlug: form.slug,
        },
        pricing: {
          ...pricing,
          pricingData: pricing.pricingData as Record<string, string | null>,
        },
        recipientSigner: { email: input.email },
      };
      await db.insert(individualPacketCompletionLinks).values({
        id: linkId,
        organizationId: form.organizationId,
        applicationId,
        createdByUserId: form.createdByUserId,
        assignedAgentUserId: form.assignedAgentUserId,
        tokenHash: hashPublicSessionToken(token),
        publicPath,
        tokenExpiresAt,
        setupSnapshot: snapshot,
      });
      await db.insert(publicSubmissionSessions).values({
        id: sessionId,
        organizationId: form.organizationId,
        sourceType: "individual_packet",
        individualPacketCompletionLinkId: linkId,
        status: "email_captured",
        email: input.email,
        sessionTokenHash: hashPublicSessionToken(sessionToken),
        tokenExpiresAt,
        formSnapshot: { ...snapshot, applicationEntry: provenance },
        formVersionSnapshot: form.version,
        autosaveData: { fiservApplicationFieldContractVersion: 3 },
        utmParams: { ...form.defaultUtmParams, ...input.utmParams },
        referrer: input.referrer,
        landingPageUrl: input.landingPageUrl,
        embedOrigin: input.embedOrigin,
      });
      await initializeOnlineFormApplicationDocumentRequests({
        database: db,
        organizationId: form.organizationId,
        onlineApplicationFormId: form.id,
        applicationId,
        packetPackage: "fiserv",
      });
      await db.execute(insertCountryObservation({ organizationId: form.organizationId, applicationId, publicSubmissionSessionId: sessionId }, input.countryObservation, "start", sql`(select 1) created`, sql`${now}::timestamptz`, sql`'start:' || ${sessionId}`));
      return { publicPath, sessionToken, tokenExpiresAt };
    });
  } catch (error) {
    if (error instanceof StartUnavailable) return null;
    throw error;
  } finally {
    await pool.end();
  }
}
