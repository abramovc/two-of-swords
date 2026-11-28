import "server-only";
import { DEFAULT_FISERV_SETUP } from "./fiserv-setup";
import { buildPackageDefaultRows } from "@/modules/online-forms/document-request-rows";
import { APPLICATION_DOCUMENT_OWNERSHIP_VERSION } from "./document-ownership";

import { randomUUID } from "crypto";
import { and, eq, sql } from "drizzle-orm";
import { validateApplicationEntryName } from "./new-application-entry";
import { applicationStartReference } from "./application-start-operation";

import { getDb } from "@/db/client";
import {
  applicationPacketSetups,
  applications,
} from "@/db/schema";
import { getApplicationResponsibilityDefaults } from "@/modules/applications/responsibility";
import { withFiservApplicationFieldContractVersion } from "@/modules/applications/fiserv-field-contract-version";
import { CURRENT_FULL_STANDARD_CONTRACT } from "@/modules/applications/current-full-standard-contract";
import { assertSupportedFiservContractPair } from "@/modules/applications/fiserv-contract-pair";
import {
  canCreateFullStandardDraftPilot,
  getFullStandardDraftDefaultPricing,
} from "@/modules/applications/full-standard-draft-pilot";

type PilotEnvironment = Partial<Pick<
  NodeJS.ProcessEnv,
  | "FULL_STANDARD_DRAFT_PILOT_ENABLED"
  | "FULL_STANDARD_DRAFT_PILOT_USER_IDS"
  | "NODE_ENV"
  | "VERCEL_ENV"
>>;

export type FullStandardDraftWriteDb = ReturnType<typeof getDb>;

export type FullStandardDraftWriteResult =
  | { applicationId: string; error: null; signatureAcquired?: boolean }
  | { applicationId: null; error: string };

/** Shared foundation statements. Every child is conditional on the newly inserted
 * Application UUID, so a losing guarded create initializes nothing. The caller
 * must execute these in the SAME batch as the Application insert.
 */
function fullStandardFoundationStatements({ database, applicationId, organizationId, signatureRequired, pricing, now }: {
  database: FullStandardDraftWriteDb; applicationId: string; organizationId: string;
  signatureRequired: boolean; pricing: ReturnType<typeof getFullStandardDraftDefaultPricing>; now: Date;
}) {
  // Shares the existing atomic batch. A losing Start has no row with this new
  // UUID, so it cannot initialize a second requirement set.
  const documentRows = buildPackageDefaultRows({
    organizationId, packetPackage: "fiserv", now,
    scope: { scopeType: "application", scopeId: applicationId, applicationId },
  });
  const documents = database.execute(sql`
    insert into document_request_rows (organization_id, application_id, scope_type, scope_id,
      request_key, label, requirement_level, source, source_package_document_key, status, display_order)
    select app.organization_id, app.id, 'application', app.id, requirement."requestKey", requirement.label,
      requirement."requirementLevel"::document_request_requirement_level, 'package_default',
      requirement."sourcePackageDocumentKey", 'active', requirement."displayOrder"
    from applications app cross join jsonb_to_recordset(${JSON.stringify(documentRows)}::jsonb)
      as requirement("requestKey" text, label text, "requirementLevel" text, "sourcePackageDocumentKey" text, "displayOrder" integer)
    where app.id = ${applicationId} and app.organization_id = ${organizationId}
  `);

  return [
    database.execute(sql`insert into application_packet_setups
      (organization_id, application_id, packet_package, signature_required)
      select organization_id, id, 'fiserv', ${signatureRequired}
      from applications where id = ${applicationId} and organization_id = ${organizationId}`),
    database.execute(sql`insert into application_pricing
      (organization_id, application_id, pricing_mode, selected_pricing_template_key, pricing_data, modified_from_template)
      select organization_id, id, ${pricing.pricingMode}, ${pricing.selectedPricingTemplateKey},
        ${JSON.stringify(pricing.pricingData)}::jsonb, ${pricing.modifiedFromTemplate}
      from applications where id = ${applicationId} and organization_id = ${organizationId}`),
    documents,
  ] as const;
}

export function fullStandardInitialDraft(values: Record<string, unknown> = {}) {
  assertSupportedFiservContractPair(CURRENT_FULL_STANDARD_CONTRACT);
  return withFiservApplicationFieldContractVersion(
    { ...values, fiservSetup: structuredClone(DEFAULT_FISERV_SETUP), documentRequestOwnershipVersion: APPLICATION_DOCUMENT_OWNERSHIP_VERSION },
    CURRENT_FULL_STANDARD_CONTRACT.fieldContractVersion,
  );
}

export async function createFullStandardDraftForContext({
  organizationId,
  userId,
  signatureRequired,
  startOperationId,
  legalBusinessName,
  environment = process.env,
  db,
}: {
  organizationId: string;
  userId: string;
  signatureRequired: boolean;
  startOperationId?: string;
  legalBusinessName?: string;
  environment?: PilotEnvironment;
  db?: FullStandardDraftWriteDb;
}): Promise<FullStandardDraftWriteResult> {
  if (
    typeof signatureRequired !== "boolean" ||
    !canCreateFullStandardDraftPilot(userId, environment)
  ) {
    return {
      applicationId: null,
      error: "Unable to create a Full Standard draft.",
    };
  }

  const name = legalBusinessName === undefined ? undefined : validateApplicationEntryName(legalBusinessName);
  if (name && name.error) return { applicationId: null, error: name.error };
  const initialValues = name ? { business: { legalName: name.value } } : {};

  let pricing;

  try {
    assertSupportedFiservContractPair(CURRENT_FULL_STANDARD_CONTRACT);
    pricing = getFullStandardDraftDefaultPricing(
      CURRENT_FULL_STANDARD_CONTRACT.pricingContract,
      CURRENT_FULL_STANDARD_CONTRACT.pricingRevision,
    );
  } catch {
    return {
      applicationId: null,
      error: "Unable to create a Full Standard draft.",
    };
  }

  const database = db ?? getDb();
  const now = new Date();
  const applicationId = randomUUID();

  // The unique receipt serializes independent requests before any foundation
  // rows are created. A losing insert must not create setup/pricing of its own.
  if (startOperationId !== undefined) {
    try {
      const externalReference = applicationStartReference(startOperationId, `internal:${userId}`);
      await database.batch([
        database.insert(applications).values({
          id: applicationId, organizationId, merchantId: null,
          createdByUserId: userId, ...getApplicationResponsibilityDefaults(userId),
          productType: "payment_processing", processorTarget: "fiserv",
          status: "draft", externalReference,
          draftData: fullStandardInitialDraft(initialValues),
        }).onConflictDoNothing({ target: [applications.organizationId, applications.externalReference] }),
        ...fullStandardFoundationStatements({ database, applicationId, organizationId, signatureRequired, pricing, now }),
      ]);
      const [receipt] = await database.select({
        id: applications.id, archivedAt: applications.archivedAt,
        signatureRequired: applicationPacketSetups.signatureRequired,
        signatureAddedAt: applicationPacketSetups.signatureAddedAt,
        signatureAddedByUserId: applicationPacketSetups.signatureAddedByUserId,
      }).from(applications).innerJoin(applicationPacketSetups, and(
        eq(applicationPacketSetups.applicationId, applications.id),
        eq(applicationPacketSetups.organizationId, applications.organizationId),
      )).where(and(
        eq(applications.organizationId, organizationId),
        eq(applications.externalReference, externalReference),
        eq(applications.createdByUserId, userId),
        sql`exists (select 1 from organization_memberships membership
          where membership.organization_id = ${organizationId} and membership.user_id = ${userId}
            and membership.status = 'active'
            and (membership.role = 'admin' or ${applications.ownerUserId} = ${userId}
              or ${applications.assigneeUserId} = ${userId}))`,
      ));
      // Signature is a live, one-way requirement, not the identity of Start.
      // Recover a legitimately acquired signature without rewriting any answers
      // or requiring the Application to return to its original unsigned state.
      const acquired = !!(receipt?.signatureRequired && receipt.signatureAddedAt && receipt.signatureAddedByUserId);
      return receipt && !receipt.archivedAt && (receipt.signatureRequired === signatureRequired || (!signatureRequired && acquired))
        ? { applicationId: receipt.id, error: null, ...(acquired ? { signatureAcquired: true } : {}) }
        : { applicationId: null, error: "Unable to create a Full Standard draft." };
    } catch {
      return { applicationId: null, error: "Unable to create a Full Standard draft." };
    }
  }

  try {
    await database.batch([
      database.insert(applications).values({
        id: applicationId,
        organizationId,
        merchantId: null,
        createdByUserId: userId,
        ...getApplicationResponsibilityDefaults(userId),
        productType: "payment_processing",
        processorTarget: "fiserv",
        status: "draft",
        statusChangedAt: now,
        draftData: fullStandardInitialDraft(initialValues),
        createdAt: now,
        updatedAt: now,
      }),
      ...fullStandardFoundationStatements({ database, applicationId, organizationId, signatureRequired, pricing, now }),
    ]);
  } catch {
    return {
      applicationId: null,
      error: "Unable to create a Full Standard draft.",
    };
  }

  return { applicationId, error: null };
}

/** Opportunity entry into the SAME Full Standard foundation. Keep the row lock
 * until every foundation row and the authority transfer commit together.
 * Projection is accepted only while both source revisions still match.
 */
export async function writeFullStandardOpportunityFoundation({ db, actor, opportunity, draftData, pricing }: {
  db: FullStandardDraftWriteDb;
  actor: { organizationId: string; userId: string };
  opportunity: { id: string; workingRevision: number; operationalRevision: number };
  draftData: Record<string, unknown>;
  pricing: ReturnType<typeof getFullStandardDraftDefaultPricing>;
}) {
  const applicationId = randomUUID(), now = new Date();
  const defaults = getApplicationResponsibilityDefaults(actor.userId);
  await db.batch([
    db.execute(sql`
      with actor_membership as materialized (
        select membership.role from organization_memberships membership
        where membership.organization_id = ${actor.organizationId}
          and membership.user_id = ${actor.userId} and membership.status = 'active'
        for share
      ), eligible as materialized (
        select opportunity.id, opportunity.owner_user_id, opportunity.assignee_user_id
        from opportunities opportunity cross join actor_membership membership
        where opportunity.id = ${opportunity.id}::uuid and opportunity.organization_id = ${actor.organizationId}
          and (membership.role = 'admin' or opportunity.owner_user_id = ${actor.userId} or opportunity.assignee_user_id = ${actor.userId})
          and opportunity.linked_application_id is null
          and opportunity.status in ('new', 'researching', 'follow_up', 'closed')
          and opportunity.working_revision = ${opportunity.workingRevision}
          and opportunity.operational_revision = ${opportunity.operationalRevision}
        for update of opportunity
      )
      insert into applications (id, organization_id, created_by_user_id, owner_user_id, assignee_user_id,
        waiting_on, product_type, processor_target, status, draft_data)
      select ${applicationId}::uuid, ${actor.organizationId}::uuid, ${actor.userId}::uuid,
        coalesce(eligible.owner_user_id, ${defaults.ownerUserId}::uuid),
        coalesce(eligible.assignee_user_id, ${defaults.assigneeUserId}::uuid),
        ${defaults.waitingOn}::application_waiting_on, 'payment_processing', 'fiserv', 'draft', ${JSON.stringify(draftData)}::jsonb
      from eligible
    `),
    ...fullStandardFoundationStatements({ database: db, applicationId, organizationId: actor.organizationId, signatureRequired: false, pricing, now }),
    db.execute(sql`
      update opportunities opportunity
      set linked_application_id = ${applicationId}::uuid, status = 'application_created',
        waiting_on = 'application', closure_reason = null,
        operational_revision = opportunity.operational_revision + 1,
        updated_at = greatest(opportunity.updated_at, clock_timestamp())
      where opportunity.id = ${opportunity.id}::uuid and opportunity.organization_id = ${actor.organizationId}
        and exists (select 1 from applications application
          where application.id = ${applicationId}::uuid and application.organization_id = ${actor.organizationId})
    `),
  ]);
}
