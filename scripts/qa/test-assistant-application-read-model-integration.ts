import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { config } from "dotenv";
import { inArray } from "drizzle-orm";

config({ path: ".env.local" });

import { getDb } from "@/db/client";
import {
  applicationOperationalDetails,
  applicationPacketSetups,
  applications,
  merchants,
  organizationMemberships,
  organizations,
  users
} from "@/db/schema";
import {
  getAssistantApplicationSummary,
  listAssistantApplications,
  searchAssistantApplications
} from "@/modules/assistant/application-read-model";
import { serializeToolResult } from "@/modules/assistant/tools";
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
const crossOrganizationUserId = randomUUID();
const activeApplicationId = randomUUID();
const archivedApplicationId = randomUUID();
const crossOrganizationApplicationId = randomUUID();
const merchantAId = randomUUID();
const merchantBId = randomUUID();
const userIds = [
  adminId,
  ownerId,
  assigneeId,
  unrelatedId,
  crossOrganizationUserId
];
const applicationIds = [
  activeApplicationId,
  archivedApplicationId,
  crossOrganizationApplicationId
];
const providerValues = {
  middeskUrl: `https://app.middesk.example/businesses/${runId}?secret=middesk-${runId}`,
  hubspotUrl: `https://app.hubspot.example/contacts/${runId}?secret=hubspot-${runId}`
};

function appContext({
  organizationId = organizationAId,
  role,
  userId
}: {
  organizationId?: string;
  role: "admin" | "standard";
  userId: string;
}) {
  return {
    user: {
      id: userId,
      email: `assistant-read-model-${userId}@example.test`,
      name: "Assistant read-model actor"
    },
    organization: {
      id: organizationId,
      name: `Assistant read-model QA ${organizationId}`
    },
    membership: {
      id: randomUUID(),
      role,
      status: "active" as const,
      canRevealSensitiveData: false
    }
  };
}

function assertSafeSerializedApplication(value: unknown) {
  const serialized = JSON.stringify(value);

  for (const unsafeValue of [
    ...userIds,
    ...userIds.map((id) => `assistant-read-model-${id}@example.test`),
    providerValues.middeskUrl,
    providerValues.hubspotUrl,
    `middesk-${runId}`,
    `hubspot-${runId}`
  ]) {
    assert.equal(
      serialized.includes(unsafeValue),
      false,
      `Assistant serialization must not contain ${unsafeValue}`
    );
  }
}

async function main() {
  const verifiedTarget = await verifyFullStandardSetupIntegrationTarget();
  console.log(
    `Assistant Application read-model integration target verified: ${describeFullStandardSetupIntegrationTarget(verifiedTarget.target)}.`
  );
  process.env.DATABASE_URL = verifiedTarget.databaseUrl;
  const db = getDb();

  try {
    await db.insert(organizations).values([
      {
        id: organizationAId,
        name: "Assistant read-model QA A",
        slug: `assistant-read-model-qa-a-${runId}`
      },
      {
        id: organizationBId,
        name: "Assistant read-model QA B",
        slug: `assistant-read-model-qa-b-${runId}`
      }
    ]);
    await db.insert(users).values([
      {
        id: adminId,
        email: `assistant-read-model-${adminId}@example.test`,
        name: "QA Admin"
      },
      {
        id: ownerId,
        email: `assistant-read-model-${ownerId}@example.test`,
        name: "QA Relationship Owner"
      },
      {
        id: assigneeId,
        email: `assistant-read-model-${assigneeId}@example.test`,
        name: "QA Operations Assignee"
      },
      {
        id: unrelatedId,
        email: `assistant-read-model-${unrelatedId}@example.test`,
        name: "QA Unrelated User"
      },
      {
        id: crossOrganizationUserId,
        email: `assistant-read-model-${crossOrganizationUserId}@example.test`,
        name: null
      }
    ]);
    await db.insert(organizationMemberships).values([
      {
        organizationId: organizationAId,
        userId: adminId,
        role: "admin",
        status: "active"
      },
      {
        organizationId: organizationAId,
        userId: ownerId,
        role: "standard",
        status: "active"
      },
      {
        organizationId: organizationAId,
        userId: assigneeId,
        role: "standard",
        status: "active"
      },
      {
        organizationId: organizationAId,
        userId: unrelatedId,
        role: "standard",
        status: "active"
      },
      {
        organizationId: organizationBId,
        userId: crossOrganizationUserId,
        role: "admin",
        status: "active"
      }
    ]);
    await db.insert(merchants).values([
      {
        id: merchantAId,
        organizationId: organizationAId,
        legalName: "Assistant Read Model Merchant A",
        dbaName: "Safe Merchant A"
      },
      {
        id: merchantBId,
        organizationId: organizationBId,
        legalName: "Assistant Read Model Merchant B",
        dbaName: "Safe Merchant B"
      }
    ]);
    await db.insert(applications).values([
      {
        id: activeApplicationId,
        organizationId: organizationAId,
        merchantId: merchantAId,
        createdByUserId: ownerId,
        ownerUserId: ownerId,
        assigneeUserId: assigneeId,
        waitingOn: "merchant",
        productType: "payment_processing",
        processorTarget: "setup-target-only",
        draftData: { qaMarker: `assistant-read-model-${runId}` }
      },
      {
        id: archivedApplicationId,
        organizationId: organizationAId,
        merchantId: merchantAId,
        createdByUserId: ownerId,
        ownerUserId: ownerId,
        assigneeUserId: assigneeId,
        archivedAt: new Date(),
        productType: "payment_processing",
        draftData: { qaMarker: `assistant-read-model-archived-${runId}` }
      },
      {
        id: crossOrganizationApplicationId,
        organizationId: organizationBId,
        merchantId: merchantBId,
        createdByUserId: crossOrganizationUserId,
        ownerUserId: crossOrganizationUserId,
        assigneeUserId: crossOrganizationUserId,
        productType: "payment_processing",
        draftData: { qaMarker: `assistant-read-model-cross-${runId}` }
      }
    ]);
    await db.insert(applicationPacketSetups).values({
      organizationId: organizationAId,
      applicationId: activeApplicationId,
      packetPackage: "fiserv",
      signatureRequired: true
    });
    await db.insert(applicationOperationalDetails).values({
      organizationId: organizationAId,
      applicationId: activeApplicationId,
      middeskUrl: providerValues.middeskUrl,
      hubspotUrl: providerValues.hubspotUrl,
      processor: "Operational Processor QA",
      gateway: "Gateway QA"
    });

    const adminSummary = await getAssistantApplicationSummary({
      appContext: appContext({ userId: adminId, role: "admin" }),
      applicationId: activeApplicationId
    });
    assert.ok(adminSummary);
    assert.equal(adminSummary.productType, "payment_processing");
    assert.equal(adminSummary.processorTarget, "setup-target-only");
    assert.deepEqual(adminSummary.responsibility, {
      owner: { displayLabel: "QA Relationship Owner", isCurrentUser: false },
      assignee: {
        displayLabel: "QA Operations Assignee",
        isCurrentUser: false
      },
      waitingOn: { value: "merchant", label: "Merchant" },
      permissions: {
        canReassignAssignee: true,
        canUpdateWaitingOn: true,
        canEditOperationalDetails: true
      }
    });
    assert.deepEqual(adminSummary.operationalDetails, {
      processor: "Operational Processor QA",
      gateway: "Gateway QA",
      hasMiddeskUrl: true,
      hasHubspotUrl: true
    });
    assertSafeSerializedApplication(adminSummary);
    assertSafeSerializedApplication(
      serializeToolResult({
        ok: true,
        tool: "get_application_summary",
        data: adminSummary
      })
    );
    const adminSearch = await searchAssistantApplications({
      appContext: appContext({ userId: adminId, role: "admin" }),
      input: { query: "Safe Merchant A", limit: 5 }
    });
    assert.equal(adminSearch.returnedCount, 1);
    assert.equal("operationalDetails" in adminSearch.results[0]!, false);
    assertSafeSerializedApplication(adminSearch);

    const ownerSummary = await getAssistantApplicationSummary({
      appContext: appContext({ userId: ownerId, role: "standard" }),
      applicationId: activeApplicationId
    });
    assert.ok(ownerSummary);
    assert.equal(ownerSummary.responsibility.owner.isCurrentUser, true);
    assert.deepEqual(ownerSummary.responsibility.permissions, {
      canReassignAssignee: false,
      canUpdateWaitingOn: true,
      canEditOperationalDetails: true
    });

    const assigneeSummary = await getAssistantApplicationSummary({
      appContext: appContext({ userId: assigneeId, role: "standard" }),
      applicationId: activeApplicationId
    });
    assert.ok(assigneeSummary);
    assert.equal(assigneeSummary.responsibility.assignee.isCurrentUser, true);
    assert.deepEqual(assigneeSummary.responsibility.permissions, {
      canReassignAssignee: false,
      canUpdateWaitingOn: true,
      canEditOperationalDetails: true
    });

    assert.equal(
      await getAssistantApplicationSummary({
        appContext: appContext({ userId: unrelatedId, role: "standard" }),
        applicationId: activeApplicationId
      }),
      null
    );
    assert.deepEqual(
      await listAssistantApplications({
        appContext: appContext({ userId: unrelatedId, role: "standard" })
      }),
      []
    );
    assert.equal(
      await getAssistantApplicationSummary({
        appContext: appContext({
          organizationId: organizationBId,
          userId: crossOrganizationUserId,
          role: "admin"
        }),
        applicationId: activeApplicationId
      }),
      null
    );
    assert.equal(
      await getAssistantApplicationSummary({
        appContext: appContext({ userId: adminId, role: "admin" }),
        applicationId: archivedApplicationId
      }),
      null
    );

    const crossOrganizationVisible = await getAssistantApplicationSummary({
      appContext: appContext({
        organizationId: organizationBId,
        userId: crossOrganizationUserId,
        role: "admin"
      }),
      applicationId: crossOrganizationApplicationId
    });
    assert.ok(crossOrganizationVisible);
    assert.equal(crossOrganizationVisible.displayName, "Safe Merchant B");
    assert.deepEqual(crossOrganizationVisible.responsibility.owner, {
      displayLabel: "Owner assigned",
      isCurrentUser: true
    });
    assert.deepEqual(crossOrganizationVisible.responsibility.assignee, {
      displayLabel: "Assignee assigned",
      isCurrentUser: true
    });
    assertSafeSerializedApplication(crossOrganizationVisible);
  } finally {
    await db
      .delete(applicationOperationalDetails)
      .where(inArray(applicationOperationalDetails.applicationId, applicationIds));
    await db
      .delete(applicationPacketSetups)
      .where(inArray(applicationPacketSetups.applicationId, applicationIds));
    await db.delete(applications).where(inArray(applications.id, applicationIds));
    await db
      .delete(merchants)
      .where(inArray(merchants.id, [merchantAId, merchantBId]));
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
          .select({ id: applications.id })
          .from(applications)
          .where(inArray(applications.id, applicationIds))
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
    console.log("Assistant Application read-model integration tests passed.");
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
