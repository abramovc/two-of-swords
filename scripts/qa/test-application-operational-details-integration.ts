import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { config } from "dotenv";
import { eq, inArray, sql } from "drizzle-orm";

config({ path: ".env.local" });

import { getDb } from "@/db/client";
import {
  applicationOperationalDetails,
  applicationPacketSetups,
  applications,
  organizationMemberships,
  organizations,
  users
} from "@/db/schema";
import { getApplicationForOrganization } from "@/modules/applications/queries";
import { writeApplicationOperationalDetails } from "@/modules/applications/operational-details-write";
import { fingerprint } from "@/modules/applications/fiserv-final-artifacts/crypto";
import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget
} from "@/scripts/qa/full-standard-setup-integration-target";

const runId = randomUUID().slice(0, 8);
const organizationAId = randomUUID();
const organizationBId = randomUUID();
const adminId = randomUUID();
const ownerId = randomUUID();
const assigneeId = randomUUID();
const unrelatedId = randomUUID();
const disabledId = randomUUID();
const crossOrganizationUserId = randomUUID();
const applicationId = randomUUID();
const archivedApplicationId = randomUUID();
const crossOrganizationApplicationId = randomUUID();
const userIds = [
  adminId,
  ownerId,
  assigneeId,
  unrelatedId,
  disabledId,
  crossOrganizationUserId
];

function appContext(userId: string, role: "admin" | "standard") {
  return {
    user: { id: userId, email: `${userId}@example.test`, name: "QA User" },
    organization: { id: organizationAId, name: "Operational details QA" },
    membership: {
      id: randomUUID(),
      role,
      status: "active" as const,
      canRevealSensitiveData: false
    }
  };
}

const emptyDetails = {
  middeskUrl: null,
  hubspotUrl: null,
  processor: null,
  gateway: null
};

async function readFinalizationIdentityState(db: ReturnType<typeof getDb>) {
  const application = await getApplicationForOrganization({
    applicationId,
    appContext: appContext(adminId, "admin")
  });
  assert.ok(application);
  const [revision] = await db
    .select({ signingInputRevision: applications.signingInputRevision })
    .from(applications)
    .where(eq(applications.id, applicationId));
  assert.ok(revision);
  const applicationDataSnapshotInput = {
    applicationId: application.id,
    applicationUpdatedAt: application.updatedAt.toISOString(),
    draftDataFingerprint: fingerprint(application.draftData),
    publicSubmissionId: application.publicSubmission?.id ?? null,
    publicSubmissionUpdatedAt:
      application.publicSubmission?.submittedAt?.toISOString() ?? null,
    pricingId: application.pricing?.id ?? null,
    pricingUpdatedAt: application.pricing?.updatedAt?.toISOString() ?? null,
    draftPdfChecksumSha256: "operational-details-fixture-draft-checksum"
  };

  return {
    applicationDataSnapshotInput,
    applicationDataSnapshotFingerprint: fingerprint(
      applicationDataSnapshotInput
    ),
    processorTarget: application.processorTarget,
    signingInputRevision: revision.signingInputRevision,
    packetSetup: application.packetSetup
      ? {
          id: application.packetSetup.id,
          packetPackage: application.packetSetup.packetPackage,
          signatureRequired: application.packetSetup.signatureRequired,
          updatedAt: application.packetSetup.updatedAt.toISOString()
        }
      : null
  };
}

async function main() {
  const verifiedTarget = await verifyFullStandardSetupIntegrationTarget();
  console.log(
    `Application operational details integration target verified: ${describeFullStandardSetupIntegrationTarget(verifiedTarget.target)}.`
  );
  process.env.DATABASE_URL = verifiedTarget.databaseUrl;
  const db = getDb();
  const [schemaState] = (
    await db.execute<{ operational_details_table: string | null }>(sql`
      select to_regclass('public.application_operational_details')::text
        as operational_details_table
    `)
  ).rows;

  if (!schemaState?.operational_details_table) {
    throw new Error(
      "application_operational_details is not migrated on the verified Development target"
    );
  }

  try {
    await db.insert(organizations).values([
      {
        id: organizationAId,
        name: "Operational details QA A",
        slug: `operational-details-qa-a-${runId}`
      },
      {
        id: organizationBId,
        name: "Operational details QA B",
        slug: `operational-details-qa-b-${runId}`
      }
    ]);
    await db.insert(users).values(
      userIds.map((id, index) => ({
        id,
        email: `operational-details-${runId}-${index}@example.test`,
        name: `Operational details QA ${index}`
      }))
    );
    await db.insert(organizationMemberships).values([
      { organizationId: organizationAId, userId: adminId, role: "admin", status: "active" },
      { organizationId: organizationAId, userId: ownerId, role: "standard", status: "active" },
      { organizationId: organizationAId, userId: assigneeId, role: "standard", status: "active" },
      { organizationId: organizationAId, userId: unrelatedId, role: "standard", status: "active" },
      { organizationId: organizationAId, userId: disabledId, role: "admin", status: "disabled" },
      { organizationId: organizationBId, userId: crossOrganizationUserId, role: "admin", status: "active" }
    ]);
    await db.insert(applications).values([
      {
        id: applicationId,
        organizationId: organizationAId,
        createdByUserId: ownerId,
        ownerUserId: ownerId,
        assigneeUserId: assigneeId,
        processorTarget: "fiserv",
        draftData: { qaMarker: "operational-details" }
      },
      {
        id: archivedApplicationId,
        organizationId: organizationAId,
        createdByUserId: ownerId,
        ownerUserId: ownerId,
        assigneeUserId: assigneeId,
        archivedAt: new Date(),
        processorTarget: "fiserv",
        draftData: { qaMarker: "operational-details-archived" }
      },
      {
        id: crossOrganizationApplicationId,
        organizationId: organizationBId,
        createdByUserId: crossOrganizationUserId,
        ownerUserId: crossOrganizationUserId,
        assigneeUserId: crossOrganizationUserId,
        processorTarget: "other",
        draftData: { qaMarker: "operational-details-cross-org" }
      }
    ]);
    await db.insert(applicationPacketSetups).values({
      organizationId: organizationAId,
      applicationId,
      packetPackage: "fiserv",
      signatureRequired: true
    });
    const initialFinalizationIdentity = await readFinalizationIdentityState(db);

    const initialRead = await getApplicationForOrganization({
      applicationId,
      appContext: appContext(adminId, "admin")
    });
    assert.ok(initialRead);
    assert.deepEqual(
      {
        middeskUrl: initialRead.middeskUrl,
        hubspotUrl: initialRead.hubspotUrl,
        processor: initialRead.processor,
        gateway: initialRead.gateway
      },
      emptyDetails,
      "an existing Application without an optional row must resolve four nulls"
    );

    for (const actorUserId of [unrelatedId, disabledId]) {
      assert.deepEqual(
        await writeApplicationOperationalDetails(db, {
          actor: { organizationId: organizationAId, userId: actorUserId },
          applicationId,
          details: { ...emptyDetails, processor: "Denied" }
        }),
        { ok: false, error: "not_authorized_or_invalid" }
      );
    }
    assert.deepEqual(
      await writeApplicationOperationalDetails(db, {
        actor: { organizationId: organizationAId, userId: adminId },
        applicationId: archivedApplicationId,
        details: { ...emptyDetails, processor: "Denied" }
      }),
      { ok: false, error: "not_authorized_or_invalid" }
    );
    assert.deepEqual(
      await writeApplicationOperationalDetails(db, {
        actor: { organizationId: organizationAId, userId: adminId },
        applicationId: crossOrganizationApplicationId,
        details: { ...emptyDetails, processor: "Denied" }
      }),
      { ok: false, error: "not_authorized_or_invalid" }
    );

    const created = await writeApplicationOperationalDetails(db, {
      actor: { organizationId: organizationAId, userId: ownerId },
      applicationId,
      details: {
        middeskUrl: "https://app.middesk.com/businesses/qa#review",
        hubspotUrl: "https://app.hubspot.com/contacts/qa/company/1?view=all",
        processor: "First Data",
        gateway: "Authorize.Net"
      }
    });
    assert.deepEqual(created, { ok: true, changed: true });

    const [createdRow] = await db
      .select()
      .from(applicationOperationalDetails)
      .where(eq(applicationOperationalDetails.applicationId, applicationId));
    assert.ok(createdRow);
    assert.equal(createdRow.organizationId, organizationAId);
    assert.equal(createdRow.createdAt.getTime(), createdRow.updatedAt.getTime());
    assert.deepEqual(
      await readFinalizationIdentityState(db),
      initialFinalizationIdentity,
      "an effective operational insert must not change finalization identity"
    );
    const createdRead = await getApplicationForOrganization({
      applicationId,
      appContext: appContext(adminId, "admin")
    });
    assert.ok(createdRead);
    assert.deepEqual(
      {
        middeskUrl: createdRead.middeskUrl,
        hubspotUrl: createdRead.hubspotUrl,
        processor: createdRead.processor,
        gateway: createdRead.gateway
      },
      {
        middeskUrl: createdRow.middeskUrl,
        hubspotUrl: createdRow.hubspotUrl,
        processor: createdRow.processor,
        gateway: createdRow.gateway
      }
    );
    await assert.rejects(() =>
      db.insert(applicationOperationalDetails).values({
        organizationId: organizationAId,
        applicationId,
        processor: "Duplicate row"
      })
    );

    const beforeNoOpUpdatedAt = createdRow.updatedAt.getTime();
    const [applicationBeforeNoOp] = await db
      .select({ updatedAt: applications.updatedAt })
      .from(applications)
      .where(eq(applications.id, applicationId));
    const noOp = await writeApplicationOperationalDetails(db, {
      actor: { organizationId: organizationAId, userId: assigneeId },
      applicationId,
      details: {
        middeskUrl: createdRow.middeskUrl,
        hubspotUrl: createdRow.hubspotUrl,
        processor: createdRow.processor,
        gateway: createdRow.gateway
      }
    });
    assert.deepEqual(noOp, { ok: true, changed: false });
    const [afterNoOpRow] = await db
      .select()
      .from(applicationOperationalDetails)
      .where(eq(applicationOperationalDetails.applicationId, applicationId));
    assert.equal(afterNoOpRow?.updatedAt.getTime(), beforeNoOpUpdatedAt);
    const [applicationAfterNoOp] = await db
      .select({ updatedAt: applications.updatedAt })
      .from(applications)
      .where(eq(applications.id, applicationId));
    assert.equal(
      applicationAfterNoOp?.updatedAt.getTime(),
      applicationBeforeNoOp?.updatedAt.getTime()
    );
    assert.deepEqual(
      await readFinalizationIdentityState(db),
      initialFinalizationIdentity,
      "an operational no-op must not change finalization identity"
    );

    assert.deepEqual(
      await writeApplicationOperationalDetails(db, {
        actor: { organizationId: organizationAId, userId: assigneeId },
        applicationId,
        details: {
          middeskUrl: createdRow.middeskUrl,
          hubspotUrl: null,
          processor: "Updated processor",
          gateway: createdRow.gateway
        }
      }),
      { ok: true, changed: true }
    );
    const [partiallyClearedRow] = await db
      .select({
        middeskUrl: applicationOperationalDetails.middeskUrl,
        hubspotUrl: applicationOperationalDetails.hubspotUrl,
        processor: applicationOperationalDetails.processor,
        gateway: applicationOperationalDetails.gateway,
        createdAt: applicationOperationalDetails.createdAt,
        updatedAt: applicationOperationalDetails.updatedAt
      })
      .from(applicationOperationalDetails)
      .where(eq(applicationOperationalDetails.applicationId, applicationId));
    assert.deepEqual(
      {
        middeskUrl: partiallyClearedRow.middeskUrl,
        hubspotUrl: partiallyClearedRow.hubspotUrl,
        processor: partiallyClearedRow.processor,
        gateway: partiallyClearedRow.gateway
      },
      {
        middeskUrl: createdRow.middeskUrl,
        hubspotUrl: null,
        processor: "Updated processor",
        gateway: createdRow.gateway
      }
    );
    assert.equal(
      partiallyClearedRow.createdAt.getTime(),
      createdRow.createdAt.getTime()
    );
    assert.ok(
      partiallyClearedRow.updatedAt.getTime() > createdRow.updatedAt.getTime(),
      "an effective operational update must advance only the child timestamp"
    );
    assert.deepEqual(
      await readFinalizationIdentityState(db),
      initialFinalizationIdentity,
      "an effective operational update must not change finalization identity"
    );
    assert.deepEqual(
      await writeApplicationOperationalDetails(db, {
        actor: { organizationId: organizationAId, userId: adminId },
        applicationId,
        details: emptyDetails
      }),
      { ok: true, changed: true }
    );

    const rowsAfterClear = await db
      .select({ id: applicationOperationalDetails.id })
      .from(applicationOperationalDetails)
      .where(eq(applicationOperationalDetails.applicationId, applicationId));
    assert.equal(rowsAfterClear.length, 0);
    const clearedRead = await getApplicationForOrganization({
      applicationId,
      appContext: appContext(adminId, "admin")
    });
    assert.ok(clearedRead);
    assert.deepEqual(
      {
        middeskUrl: clearedRead.middeskUrl,
        hubspotUrl: clearedRead.hubspotUrl,
        processor: clearedRead.processor,
        gateway: clearedRead.gateway
      },
      emptyDetails
    );
    assert.deepEqual(
      await readFinalizationIdentityState(db),
      initialFinalizationIdentity,
      "all-clear must not change finalization identity"
    );
    await assert.rejects(() =>
      db.insert(applicationOperationalDetails).values({
        organizationId: organizationAId,
        applicationId
      })
    );
    const [applicationBeforeEmptyNoOp] = await db
      .select({ updatedAt: applications.updatedAt })
      .from(applications)
      .where(eq(applications.id, applicationId));
    assert.deepEqual(
      await writeApplicationOperationalDetails(db, {
        actor: { organizationId: organizationAId, userId: adminId },
        applicationId,
        details: emptyDetails
      }),
      { ok: true, changed: false }
    );
    const [applicationAfterEmptyNoOp] = await db
      .select({ updatedAt: applications.updatedAt })
      .from(applications)
      .where(eq(applications.id, applicationId));
    assert.equal(
      applicationAfterEmptyNoOp?.updatedAt.getTime(),
      applicationBeforeEmptyNoOp?.updatedAt.getTime()
    );

    const [unchangedApplication] = await db
      .select({
        processorTarget: applications.processorTarget,
        draftData: applications.draftData,
        signingInputRevision: applications.signingInputRevision
      })
      .from(applications)
      .where(eq(applications.id, applicationId));
    assert.deepEqual(unchangedApplication, {
      processorTarget: "fiserv",
      draftData: { qaMarker: "operational-details" },
      signingInputRevision: 0
    });
    const [unchangedPacketSetup] = await db
      .select({
        packetPackage: applicationPacketSetups.packetPackage,
        signatureRequired: applicationPacketSetups.signatureRequired
      })
      .from(applicationPacketSetups)
      .where(eq(applicationPacketSetups.applicationId, applicationId));
    assert.deepEqual(unchangedPacketSetup, {
      packetPackage: "fiserv",
      signatureRequired: true
    });
  } finally {
    await db
      .delete(applicationOperationalDetails)
      .where(
        inArray(applicationOperationalDetails.applicationId, [
          applicationId,
          archivedApplicationId,
          crossOrganizationApplicationId
        ])
      );
    await db
      .delete(applications)
      .where(
        inArray(applications.id, [
          applicationId,
          archivedApplicationId,
          crossOrganizationApplicationId
        ])
      );
    await db
      .delete(organizationMemberships)
      .where(inArray(organizationMemberships.userId, userIds));
    await db
      .delete(organizations)
      .where(inArray(organizations.id, [organizationAId, organizationBId]));
    await db.delete(users).where(inArray(users.id, userIds));

    assert.equal(
      (
        await db
          .select({ id: applicationOperationalDetails.id })
          .from(applicationOperationalDetails)
          .where(
            inArray(applicationOperationalDetails.applicationId, [
              applicationId,
              archivedApplicationId,
              crossOrganizationApplicationId
            ])
          )
      ).length,
      0
    );
    assert.equal(
      (
        await db
          .select({ id: organizations.id })
          .from(organizations)
          .where(inArray(organizations.id, [organizationAId, organizationBId]))
      ).length,
      0
    );
    assert.equal(
      (
        await db.select({ id: users.id }).from(users).where(inArray(users.id, userIds))
      ).length,
      0
    );
  }
}

main()
  .then(() => {
    console.log("Application operational details integration tests passed.");
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
