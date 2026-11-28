import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { config } from "dotenv";
import { and, eq, inArray, sql } from "drizzle-orm";

config({ path: ".env.local" });

import { getDb } from "@/db/client";
import {
  getReadOnlyCurrentAppContext,
  type ReadOnlyCurrentAppContext,
} from "@/lib/read-only-app-context";
import {
  applicationFinalArtifactObjects,
  applicationFinalArtifactVersions,
  applicationPacketSetups,
  applicationPricing,
  applicationRecipients,
  applicationResponsibilityHistory,
  applicationSigningCeremonies,
  applicationSigningInputSnapshotProtectedValues,
  applicationSigningInputSnapshots,
  applications,
  documentRequestRows,
  individualPacketCompletionLinks,
  onlineApplicationForms,
  operationalEmailNotifications,
  organizationMemberships,
  organizations,
  publicSubmissionDocuments,
  publicSubmissionSessions,
  users,
} from "@/db/schema";
import {
  getFullStandardDraftDefaultPricing,
  getFullStandardDraftPilotPreflight,
} from "@/modules/applications/full-standard-draft-pilot";
import { createFullStandardDraftActionCore } from "@/modules/applications/full-standard-draft-action-core";
import { createFullStandardDraftForContext } from "@/modules/applications/full-standard-draft-write";
import { updateApplicationStatusForContext } from "@/modules/applications/application-status-write";
import {
  FISERV_V2_PRICING_CONTRACT,
  FISERV_V3_PRICING_CONTRACT,
} from "@/modules/pricing/fiserv-v2-pricing-contract";
import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget,
} from "@/scripts/qa/full-standard-setup-integration-target";

const runId = randomUUID().slice(0, 8);
const organizationId = randomUUID();
const allowedUserId = randomUUID();
const deniedUserId = randomUUID();
const internalOrganizationSlug = "two-of-swords-internal";

const productionEnvironment = {
  NODE_ENV: "production",
  VERCEL_ENV: "production",
  FULL_STANDARD_DRAFT_PILOT_ENABLED: "0",
  FULL_STANDARD_DRAFT_PILOT_USER_IDS: "",
} as const;

async function assertNoOutOfScopeRows(db: ReturnType<typeof getDb>) {
  const counts = await Promise.all([
    db.select().from(applicationRecipients).where(eq(applicationRecipients.organizationId, organizationId)).then((rows) => rows.length),
    db.select().from(individualPacketCompletionLinks).where(eq(individualPacketCompletionLinks.organizationId, organizationId)).then((rows) => rows.length),
    db.select().from(publicSubmissionSessions).where(eq(publicSubmissionSessions.organizationId, organizationId)).then((rows) => rows.length),
    db.select().from(onlineApplicationForms).where(eq(onlineApplicationForms.organizationId, organizationId)).then((rows) => rows.length),
    db.select().from(publicSubmissionDocuments).where(eq(publicSubmissionDocuments.organizationId, organizationId)).then((rows) => rows.length),
    db.select().from(applicationSigningInputSnapshots).where(eq(applicationSigningInputSnapshots.organizationId, organizationId)).then((rows) => rows.length),
    db.select().from(applicationSigningInputSnapshotProtectedValues).where(eq(applicationSigningInputSnapshotProtectedValues.organizationId, organizationId)).then((rows) => rows.length),
    db.select().from(applicationSigningCeremonies).where(eq(applicationSigningCeremonies.organizationId, organizationId)).then((rows) => rows.length),
    db.select().from(applicationFinalArtifactVersions).where(eq(applicationFinalArtifactVersions.organizationId, organizationId)).then((rows) => rows.length),
    db.select().from(applicationFinalArtifactObjects).where(eq(applicationFinalArtifactObjects.organizationId, organizationId)).then((rows) => rows.length),
    db.select().from(operationalEmailNotifications).where(eq(operationalEmailNotifications.organizationId, organizationId)).then((rows) => rows.length),
  ]);

  assert.deepEqual(counts, Array(11).fill(0));
}

async function assertNoDraftRows(
  db: ReturnType<typeof getDb>,
  applicationId: string,
) {
  const [apps, setups, pricings] = await Promise.all([
    db.select({ id: applications.id }).from(applications).where(eq(applications.id, applicationId)),
    db.select({ id: applicationPacketSetups.id }).from(applicationPacketSetups).where(eq(applicationPacketSetups.applicationId, applicationId)),
    db.select({ id: applicationPricing.id }).from(applicationPricing).where(eq(applicationPricing.applicationId, applicationId)),
  ]);

  assert.equal(apps.length, 0);
  assert.equal(setups.length, 0);
  assert.equal(pricings.length, 0);
}

async function main() {
  const verifiedTarget = await verifyFullStandardSetupIntegrationTarget();
  console.log(
    `Full Standard draft pilot integration target verified: ${describeFullStandardSetupIntegrationTarget(verifiedTarget.target)}.`,
  );

  process.env.DATABASE_URL = verifiedTarget.databaseUrl;
  const db = getDb();

  try {
    const [internalOrganization] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.slug, internalOrganizationSlug));
    assert.ok(internalOrganization);

    await db.insert(organizations).values({
      id: organizationId,
      name: "Full Standard draft pilot QA",
      slug: `full-standard-draft-pilot-qa-${runId}`,
    });
    await db.insert(users).values([
      { id: allowedUserId, email: `pilot-allowed-${runId}@example.test`, name: "Pilot Allowed" },
      { id: deniedUserId, email: `pilot-denied-${runId}@example.test`, name: "Pilot Denied" },
    ]);
    await db.insert(organizationMemberships).values([
      { organizationId, userId: allowedUserId, role: "admin", status: "active" },
      { organizationId, userId: deniedUserId, role: "standard", status: "disabled" },
      {
        organizationId: internalOrganization.id,
        userId: deniedUserId,
        role: "standard",
        status: "disabled",
      },
    ]);

    const [deniedUserBefore] = await db
      .select({
        clerkUserId: users.clerkUserId,
        name: users.name,
      })
      .from(users)
      .where(eq(users.id, deniedUserId));
    const [deniedMembershipBefore] = await db
      .select({ status: organizationMemberships.status })
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.userId, deniedUserId),
          eq(organizationMemberships.organizationId, internalOrganization.id),
        ),
      );
    let mutableContextResolutionCount = 0;
    let draftWriterInvocationCount = 0;
    let deniedReadOnlyContext: ReadOnlyCurrentAppContext | null = null;
    let deniedReadOnlyMembershipStatus: ReadOnlyCurrentAppContext["membership"]["status"] | null = null;
    const denied = await createFullStandardDraftActionCore(
      { signatureRequired: false },
      {
        getPilotPreflight: async () => {
          deniedReadOnlyContext = await getReadOnlyCurrentAppContext({
            clerkUser: {
              id: `clerk-denied-${runId}`,
              fullName: "Changed Denied User",
              emailAddresses: [
                {
                  emailAddress: `pilot-denied-${runId}@example.test`,
                  verification: { status: "verified" },
                },
              ],
            },
            db,
          });
          deniedReadOnlyMembershipStatus = deniedReadOnlyContext?.membership.status ?? null;

          return getFullStandardDraftPilotPreflight({
            environment: productionEnvironment,
            currentAppContext: deniedReadOnlyContext,
          });
        },
        getMutableAppContext: async () => {
          mutableContextResolutionCount += 1;
          throw new Error("Denied preflight must not resolve mutable app context.");
        },
        createDraft: async () => {
          draftWriterInvocationCount += 1;
          throw new Error("Denied preflight must not invoke the draft writer.");
        },
      },
    );
    const [deniedUserAfter] = await db
      .select({
        clerkUserId: users.clerkUserId,
        name: users.name,
      })
      .from(users)
      .where(eq(users.id, deniedUserId));
    const [deniedMembershipAfter] = await db
      .select({ status: organizationMemberships.status })
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.userId, deniedUserId),
          eq(organizationMemberships.organizationId, internalOrganization.id),
        ),
      );

    assert.equal(deniedReadOnlyMembershipStatus, null);
    assert.deepEqual(denied, {
      applicationId: null,
      error: "Unable to create a Full Standard draft.",
    });
    assert.equal(mutableContextResolutionCount, 0);
    assert.equal(draftWriterInvocationCount, 0);
    assert.deepEqual(deniedUserAfter, deniedUserBefore);
    assert.deepEqual(deniedMembershipAfter, deniedMembershipBefore);
    const [deniedApplications, deniedSetups, deniedPricings] = await Promise.all([
      db.select({ id: applications.id }).from(applications).where(eq(applications.organizationId, organizationId)),
      db.select({ id: applicationPacketSetups.id }).from(applicationPacketSetups).where(eq(applicationPacketSetups.organizationId, organizationId)),
      db.select({ id: applicationPricing.id }).from(applicationPricing).where(eq(applicationPricing.organizationId, organizationId)),
    ]);
    assert.equal(deniedApplications.length, 0);
    assert.equal(deniedSetups.length, 0);
    assert.equal(deniedPricings.length, 0);
    await assertNoOutOfScopeRows(db);

    const unsigned = await createFullStandardDraftForContext({
      organizationId,
      userId: allowedUserId,
      signatureRequired: false,
      environment: productionEnvironment,
      db,
    });
    const signed = await createFullStandardDraftForContext({
      organizationId,
      userId: allowedUserId,
      signatureRequired: true,
      environment: productionEnvironment,
      db,
    });

    assert.ok(unsigned.applicationId);
    assert.ok(signed.applicationId);

    const applicationIds = [unsigned.applicationId, signed.applicationId];
    const [createdApplications, setups, pricings, responsibilityHistory] = await Promise.all([
      db.select().from(applications).where(inArray(applications.id, applicationIds)),
      db.select().from(applicationPacketSetups).where(inArray(applicationPacketSetups.applicationId, applicationIds)),
      db.select().from(applicationPricing).where(inArray(applicationPricing.applicationId, applicationIds)),
      db
        .select({ id: applicationResponsibilityHistory.id })
        .from(applicationResponsibilityHistory)
        .where(inArray(applicationResponsibilityHistory.applicationId, applicationIds)),
    ]);

    assert.equal(createdApplications.length, 2);
    assert.equal(setups.length, 2);
    assert.equal(pricings.length, 2);
    assert.equal(responsibilityHistory.length, 0);
    const requirements = await db.select().from(documentRequestRows).where(inArray(documentRequestRows.applicationId, applicationIds));
    for (const id of applicationIds) {
      const rows = requirements.filter((row) => row.applicationId === id);
      assert.equal(rows.length, 5);
      assert.ok(rows.every((row) => row.organizationId === organizationId && row.scopeType === "application" && row.scopeId === id && row.source === "package_default"));
    }

    for (const application of createdApplications) {
      assert.equal(application.organizationId, organizationId);
      assert.equal(application.createdByUserId, allowedUserId);
      assert.equal(application.ownerUserId, allowedUserId);
      assert.equal(application.assigneeUserId, allowedUserId);
      assert.equal(application.waitingOn, "payline");
      assert.equal(application.productType, "payment_processing");
      assert.equal(application.processorTarget, "fiserv");
      assert.equal(application.status, "draft");
      assert.equal(application.externalReference, null);
      assert.deepEqual(application.draftData, {
        fiservApplicationFieldContractVersion: 3,
        documentRequestOwnershipVersion: 1,
      });
    }

    const setupByApplicationId = new Map(setups.map((setup) => [setup.applicationId, setup]));
    assert.equal(setupByApplicationId.get(unsigned.applicationId)?.packetPackage, "fiserv");
    assert.equal(setupByApplicationId.get(unsigned.applicationId)?.signatureRequired, false);
    assert.equal(setupByApplicationId.get(signed.applicationId)?.packetPackage, "fiserv");
    assert.equal(setupByApplicationId.get(signed.applicationId)?.signatureRequired, true);
    for (const setup of setups) {
      assert.equal(setup.primarySignerRecipientId, null);
      assert.equal(setup.configuredOwnerCount, null);
      assert.equal(setup.ownerOneInitializedAt, null);
    }

    const pricingByApplicationId = new Map(pricings.map((pricing) => [pricing.applicationId, pricing]));
    const unsignedPricing = pricingByApplicationId.get(unsigned.applicationId);
    const signedPricing = pricingByApplicationId.get(signed.applicationId);
    assert.ok(unsignedPricing);
    assert.ok(signedPricing);
    const comparableUnsignedPricing = {
      pricingMode: unsignedPricing.pricingMode,
      selectedPricingTemplateKey: unsignedPricing.selectedPricingTemplateKey,
      pricingData: unsignedPricing.pricingData,
      modifiedFromTemplate: unsignedPricing.modifiedFromTemplate,
    };
    const comparableSignedPricing = {
      pricingMode: signedPricing.pricingMode,
      selectedPricingTemplateKey: signedPricing.selectedPricingTemplateKey,
      pricingData: signedPricing.pricingData,
      modifiedFromTemplate: signedPricing.modifiedFromTemplate,
    };
    assert.deepEqual(comparableUnsignedPricing, comparableSignedPricing);
    assert.deepEqual(
      comparableUnsignedPricing,
      getFullStandardDraftDefaultPricing(FISERV_V3_PRICING_CONTRACT),
    );

    const signedStatusBefore = createdApplications.find(
      (application) => application.id === signed.applicationId,
    );
    assert.ok(signedStatusBefore);
    assert.deepEqual(
      await updateApplicationStatusForContext(db, {
        applicationId: signed.applicationId,
        organizationId,
        actorUserId: allowedUserId,
        actorIsAdmin: true,
        status: "submitted",
      }),
      { ok: false, code: "signed_submission_boundary" },
    );
    const [signedStatusAfter] = await db
      .select({
        status: applications.status,
        statusChangedAt: applications.statusChangedAt,
        updatedAt: applications.updatedAt,
      })
      .from(applications)
      .where(eq(applications.id, signed.applicationId));
    assert.deepEqual(signedStatusAfter, {
      status: signedStatusBefore.status,
      statusChangedAt: signedStatusBefore.statusChangedAt,
      updatedAt: signedStatusBefore.updatedAt,
    });

    const invalidSignedContractCases = [
      {
        name: "field 3 with fiserv_v2",
        mutate: async (applicationId: string) => {
          await db
            .update(applicationPricing)
            .set({
              pricingData: {
                pricingContract: FISERV_V2_PRICING_CONTRACT,
              },
            })
            .where(eq(applicationPricing.applicationId, applicationId));
        },
      },
      {
        name: "field 2 with fiserv_v3",
        mutate: async (applicationId: string) => {
          await db.execute(sql`
            update applications
               set draft_data = jsonb_build_object(
                 'fiservApplicationFieldContractVersion',
                 2
               )
             where id = ${applicationId}
          `);
        },
      },
      {
        name: "unsupported pricing contract",
        mutate: async (applicationId: string) => {
          await db
            .update(applicationPricing)
            .set({ pricingData: { pricingContract: "fiserv_v99" } })
            .where(eq(applicationPricing.applicationId, applicationId));
        },
      },
      {
        name: "missing pricing",
        mutate: async (applicationId: string) => {
          await db
            .delete(applicationPricing)
            .where(eq(applicationPricing.applicationId, applicationId));
        },
      },
      {
        name: "unsupported field marker",
        mutate: async (applicationId: string) => {
          await db.execute(sql`
            update applications
               set draft_data = jsonb_build_object(
                 'fiservApplicationFieldContractVersion',
                 99
               )
             where id = ${applicationId}
          `);
        },
      },
    ] as const;

    for (const invalidCase of invalidSignedContractCases) {
      const fixture = await createFullStandardDraftForContext({
        organizationId,
        userId: allowedUserId,
        signatureRequired: true,
        environment: productionEnvironment,
        db,
      });
      assert.ok(fixture.applicationId, invalidCase.name);
      await invalidCase.mutate(fixture.applicationId);

      const [before] = await db
        .select({
          status: applications.status,
          statusChangedAt: applications.statusChangedAt,
          updatedAt: applications.updatedAt,
        })
        .from(applications)
        .where(eq(applications.id, fixture.applicationId));
      assert.ok(before, invalidCase.name);

      assert.deepEqual(
        await updateApplicationStatusForContext(db, {
          applicationId: fixture.applicationId,
          organizationId,
          actorUserId: allowedUserId,
          actorIsAdmin: true,
          status: "submitted",
        }),
        { ok: false, code: "signed_submission_boundary" },
        invalidCase.name,
      );

      const [after] = await db
        .select({
          status: applications.status,
          statusChangedAt: applications.statusChangedAt,
          updatedAt: applications.updatedAt,
        })
        .from(applications)
        .where(eq(applications.id, fixture.applicationId));
      assert.deepEqual(after, before, invalidCase.name);
      await assertNoOutOfScopeRows(db);
    }

    const unsignedStatus = await updateApplicationStatusForContext(db, {
      applicationId: unsigned.applicationId,
      organizationId,
      actorUserId: allowedUserId,
      actorIsAdmin: true,
      status: "submitted",
    });
    assert.equal(unsignedStatus.ok, true);
    if (!unsignedStatus.ok) {
      throw new Error("Unsigned Full Standard status behavior changed.");
    }
    assert.equal(unsignedStatus.application.changed, true);
    assert.equal(unsignedStatus.application.status, "submitted");
    await assertNoOutOfScopeRows(db);

    const pricing = getFullStandardDraftDefaultPricing();
    const setupFailureApplicationId = randomUUID();
    await assert.rejects(() =>
      db.batch([
        db.insert(applications).values({
          id: setupFailureApplicationId,
          organizationId,
          createdByUserId: allowedUserId,
          ownerUserId: allowedUserId,
          assigneeUserId: allowedUserId,
          productType: "payment_processing",
          processorTarget: "fiserv",
          status: "draft",
          statusChangedAt: new Date(),
          draftData: {},
        }),
        db.insert(applicationPacketSetups).values({
          organizationId,
          applicationId: randomUUID(),
          packetPackage: "fiserv",
          signatureRequired: false,
        }),
      ]),
    );
    await assertNoDraftRows(db, setupFailureApplicationId);

    const pricingFailureApplicationId = randomUUID();
    await assert.rejects(() =>
      db.batch([
        db.insert(applications).values({
          id: pricingFailureApplicationId,
          organizationId,
          createdByUserId: allowedUserId,
          ownerUserId: allowedUserId,
          assigneeUserId: allowedUserId,
          productType: "payment_processing",
          processorTarget: "fiserv",
          status: "draft",
          statusChangedAt: new Date(),
          draftData: {},
        }),
        db.insert(applicationPacketSetups).values({
          organizationId,
          applicationId: pricingFailureApplicationId,
          packetPackage: "fiserv",
          signatureRequired: false,
        }),
        db.insert(applicationPricing).values({
          organizationId,
          applicationId: randomUUID(),
          ...pricing,
        }),
      ]),
    );
    await assertNoDraftRows(db, pricingFailureApplicationId);
    await assertNoOutOfScopeRows(db);

    console.log("Full Standard draft pilot integration checks passed.");
  } finally {
    await db.delete(organizations).where(eq(organizations.id, organizationId));
    await db.delete(users).where(inArray(users.id, [allowedUserId, deniedUserId]));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
