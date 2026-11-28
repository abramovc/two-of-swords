import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { config } from "dotenv";
import { and, eq, inArray, sql } from "drizzle-orm";

config({ path: ".env.local" });

import { getDb } from "@/db/client";
import {
  applicationPacketSetups,
  applicationResponsibilityHistory,
  applications,
  onlineApplicationForms,
  organizationMemberships,
  organizations,
  users
} from "@/db/schema";
import { getApplicationForOrganization } from "@/modules/applications/queries";
import {
  getApplicationResponsibilityDefaults,
  getApplicationResponsibilityCapabilities,
  listEligibleApplicationAssignees,
  reassignApplicationAssignee,
  updateApplicationWaitingOn
} from "@/modules/applications/responsibility";
import { resolveActivePublicSubmissionSourceCreatorId } from "@/modules/online-forms/public-submission-creator";
import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget
} from "@/scripts/qa/full-standard-setup-integration-target";

const runId = randomUUID().slice(0, 8);
const organizationAId = randomUUID();
const organizationBId = randomUUID();
const adminId = randomUUID();
const creatorId = randomUUID();
const ownerId = randomUUID();
const originalAssigneeId = randomUUID();
const nextAssigneeId = randomUUID();
const inactiveAssigneeId = randomUUID();
const invitedAssigneeId = randomUUID();
const raceAssigneeId = randomUUID();
const unrelatedStandardId = randomUUID();
const legacyPacketAgentId = randomUUID();
const crossOrganizationUserId = randomUUID();
const applicationId = randomUUID();
const packetlessApplicationId = randomUUID();
const legacyPacketApplicationId = randomUUID();
const raceApplicationId = randomUUID();
const archivedApplicationId = randomUUID();
const oldWriterApplicationId = randomUUID();
const creationRaceApplicationId = randomUUID();
const constraintParentTable = `application_responsibility_parent_${runId}`;
const constraintChildTable = `application_responsibility_child_${runId}`;

function appContext(userId: string, role: "admin" | "standard") {
  return {
    user: { id: userId, email: `${userId}@example.test`, name: "QA User" },
    organization: { id: organizationAId, name: "Application responsibility QA" },
    membership: { id: randomUUID(), role, status: "active" as const }
  };
}

async function expectRejected(action: () => Promise<unknown>) {
  await assert.rejects(action);
}

async function main() {
  const verifiedTarget = await verifyFullStandardSetupIntegrationTarget();
  console.log(
    `Application responsibility integration target verified: ${describeFullStandardSetupIntegrationTarget(verifiedTarget.target)}.`
  );

  // Queries imported by the read models must use the same dedicated target.
  process.env.DATABASE_URL = verifiedTarget.databaseUrl;
  const db = getDb();

  try {
    await db.insert(organizations).values([
      {
        id: organizationAId,
        name: "Application responsibility QA A",
        slug: `application-responsibility-qa-a-${runId}`
      },
      {
        id: organizationBId,
        name: "Application responsibility QA B",
        slug: `application-responsibility-qa-b-${runId}`
      }
    ]);
    await db.insert(users).values([
      { id: adminId, email: `qa-admin-${runId}@example.test`, name: "QA Admin" },
      { id: creatorId, email: `qa-creator-${runId}@example.test`, name: "QA Creator" },
      { id: ownerId, email: `qa-owner-${runId}@example.test`, name: "QA Owner" },
      { id: originalAssigneeId, email: `qa-assignee-a-${runId}@example.test`, name: "QA Assignee A" },
      { id: nextAssigneeId, email: `qa-assignee-b-${runId}@example.test`, name: "QA Assignee B" },
      { id: inactiveAssigneeId, email: `qa-inactive-${runId}@example.test`, name: "QA Inactive" },
      { id: invitedAssigneeId, email: `qa-invited-${runId}@example.test`, name: "QA Invited" },
      { id: raceAssigneeId, email: `qa-race-${runId}@example.test`, name: "QA Race" },
      { id: unrelatedStandardId, email: `qa-standard-${runId}@example.test`, name: "QA Standard" },
      { id: legacyPacketAgentId, email: `qa-legacy-${runId}@example.test`, name: "QA Legacy Agent" },
      { id: crossOrganizationUserId, email: `qa-cross-${runId}@example.test`, name: "QA Cross Org" }
    ]);
    await db.insert(organizationMemberships).values([
      { organizationId: organizationAId, userId: adminId, role: "admin", status: "active" },
      { organizationId: organizationAId, userId: creatorId, role: "standard", status: "active" },
      { organizationId: organizationAId, userId: ownerId, role: "standard", status: "active" },
      { organizationId: organizationAId, userId: originalAssigneeId, role: "standard", status: "active" },
      { organizationId: organizationAId, userId: nextAssigneeId, role: "standard", status: "active" },
      { organizationId: organizationAId, userId: inactiveAssigneeId, role: "standard", status: "disabled" },
      { organizationId: organizationAId, userId: invitedAssigneeId, role: "standard", status: "invited" },
      { organizationId: organizationAId, userId: raceAssigneeId, role: "standard", status: "active" },
      { organizationId: organizationAId, userId: unrelatedStandardId, role: "standard", status: "active" },
      { organizationId: organizationAId, userId: legacyPacketAgentId, role: "standard", status: "active" },
      { organizationId: organizationBId, userId: crossOrganizationUserId, role: "standard", status: "active" }
    ]);
    await db.insert(applications).values([
      {
        id: applicationId,
        organizationId: organizationAId,
        createdByUserId: creatorId,
        ...getApplicationResponsibilityDefaults(creatorId),
        ownerUserId: ownerId,
        assigneeUserId: originalAssigneeId,
        status: "draft",
        statusChangedAt: new Date(),
        draftData: { qaMarker: "responsibility" }
      },
      {
        id: packetlessApplicationId,
        organizationId: organizationAId,
        createdByUserId: creatorId,
        ownerUserId: creatorId,
        assigneeUserId: creatorId,
        status: "draft",
        statusChangedAt: new Date(),
        draftData: { qaMarker: "packetless" }
      },
      {
        id: legacyPacketApplicationId,
        organizationId: organizationAId,
        createdByUserId: creatorId,
        ownerUserId: ownerId,
        assigneeUserId: ownerId,
        status: "draft",
        statusChangedAt: new Date(),
        draftData: { qaMarker: "legacy-packet-agent" }
      },
      {
        id: raceApplicationId,
        organizationId: organizationAId,
        createdByUserId: creatorId,
        ownerUserId: ownerId,
        assigneeUserId: originalAssigneeId,
        status: "draft",
        statusChangedAt: new Date(),
        draftData: { qaMarker: "membership-race" }
      },
      {
        id: archivedApplicationId,
        organizationId: organizationAId,
        createdByUserId: creatorId,
        ownerUserId: ownerId,
        assigneeUserId: originalAssigneeId,
        status: "draft",
        statusChangedAt: new Date(),
        archivedAt: new Date(),
        draftData: { qaMarker: "archived-responsibility" }
      }
    ]);
    await db.insert(applicationPacketSetups).values({
      organizationId: organizationAId,
      applicationId: legacyPacketApplicationId,
      packetPackage: "pre_application",
      assignedAgentUserId: legacyPacketAgentId
    });

    assert.equal(
      await resolveActivePublicSubmissionSourceCreatorId(db, {
        organizationId: organizationAId,
        sourceCreatedByUserId: creatorId
      }),
      creatorId
    );
    assert.equal(
      await resolveActivePublicSubmissionSourceCreatorId(db, {
        organizationId: organizationAId,
        sourceCreatedByUserId: crossOrganizationUserId
      }),
      null
    );
    assert.equal(
      await resolveActivePublicSubmissionSourceCreatorId(db, {
        organizationId: organizationAId,
        sourceCreatedByUserId: null
      }),
      null
    );

    // The mixed-version migration window is safe for old writers that omit
    // Owner/Assignee: the database derives both from active creator provenance.
    const oldWriterInsert = await db.execute<{
      owner_user_id: string;
      assignee_user_id: string;
    }>(sql`
      insert into applications (
        id, organization_id, created_by_user_id, status, status_changed_at, draft_data
      ) values (
        ${oldWriterApplicationId}, ${organizationAId}, ${creatorId},
        'draft'::application_status, now(), '{}'::jsonb
      )
      returning owner_user_id, assignee_user_id
    `);
    assert.equal(oldWriterInsert.rows[0]?.owner_user_id, creatorId);
    assert.equal(oldWriterInsert.rows[0]?.assignee_user_id, creatorId);
    await expectRejected(() =>
      db.insert(applications).values({
        id: randomUUID(),
        organizationId: organizationAId,
        createdByUserId: creatorId,
        ownerUserId: crossOrganizationUserId,
        assigneeUserId: creatorId,
        status: "draft",
        statusChangedAt: new Date(),
        draftData: {}
      })
    );
    await expectRejected(() =>
      db.insert(applicationResponsibilityHistory).values({
        organizationId: organizationBId,
        applicationId,
        responsibilityType: "waiting_on",
        actorUserId: crossOrganizationUserId,
        previousWaitingOn: null,
        nextWaitingOn: "merchant"
      })
    );

    // Both production preflight query shapes are executable and read-only:
    // the first relies only on pre-0029 columns, while the second verifies
    // post-migration Owner and Assignee facts.
    const preMigrationPreflight = await db.execute(sql`
      select application.id
      from applications as application
      left join application_packet_setups as packet_setup
        on packet_setup.application_id = application.id
       and packet_setup.organization_id = application.organization_id
      left join organization_memberships as creator_membership
        on creator_membership.organization_id = application.organization_id
       and creator_membership.user_id = application.created_by_user_id
      where application.id = ${packetlessApplicationId}
        and packet_setup.id is null
        and creator_membership.status = 'active'::organization_membership_status
    `);
    assert.equal(preMigrationPreflight.rows.length, 1);
    const postMigrationPreflight = await db.execute(sql`
      select application.owner_user_id, application.assignee_user_id
      from applications as application
      join organization_memberships as owner_membership
        on owner_membership.organization_id = application.organization_id
       and owner_membership.user_id = application.owner_user_id
      join organization_memberships as assignee_membership
        on assignee_membership.organization_id = application.organization_id
       and assignee_membership.user_id = application.assignee_user_id
      where application.id = ${packetlessApplicationId}
        and owner_membership.status = 'active'::organization_membership_status
        and assignee_membership.status = 'active'::organization_membership_status
    `);
    assert.equal(postMigrationPreflight.rows.length, 1);

    const eligibleAssignees = await listEligibleApplicationAssignees(db, {
      organizationId: organizationAId,
      userId: adminId
    });
    assert.deepEqual(
      eligibleAssignees.map((member) => member.userId),
      [
        adminId,
        originalAssigneeId,
        nextAssigneeId,
        creatorId,
        legacyPacketAgentId,
        ownerId,
        raceAssigneeId,
        unrelatedStandardId
      ]
    );
    assert.deepEqual(
      Object.keys(eligibleAssignees[0] ?? {}).sort(),
      ["email", "name", "userId"]
    );
    assert.equal(eligibleAssignees.some((member) => member.userId === inactiveAssigneeId), false);
    assert.equal(eligibleAssignees.some((member) => member.userId === invitedAssigneeId), false);
    assert.equal(
      eligibleAssignees.some((member) => member.userId === crossOrganizationUserId),
      false
    );
    assert.deepEqual(
      await listEligibleApplicationAssignees(db, {
        organizationId: organizationAId,
        userId: ownerId
      }),
      []
    );

    assert.deepEqual(
      getApplicationResponsibilityCapabilities({
        actor: { userId: adminId, role: "admin" },
        application: { ownerUserId: ownerId, assigneeUserId: originalAssigneeId }
      }),
      { canReassignAssignee: true, canUpdateWaitingOn: true }
    );
    for (const userId of [ownerId, originalAssigneeId]) {
      assert.deepEqual(
        getApplicationResponsibilityCapabilities({
          actor: { userId, role: "standard" },
          application: { ownerUserId: ownerId, assigneeUserId: originalAssigneeId }
        }),
        { canReassignAssignee: false, canUpdateWaitingOn: true }
      );
    }
    assert.deepEqual(
      getApplicationResponsibilityCapabilities({
        actor: { userId: ownerId, role: "standard" },
        application: { ownerUserId: ownerId, assigneeUserId: ownerId }
      }),
      { canReassignAssignee: false, canUpdateWaitingOn: true }
    );
    assert.deepEqual(
      getApplicationResponsibilityCapabilities({
        actor: { userId: unrelatedStandardId, role: "standard" },
        application: { ownerUserId: ownerId, assigneeUserId: originalAssigneeId }
      }),
      { canReassignAssignee: false, canUpdateWaitingOn: false }
    );

    const ownerCanRead = await getApplicationForOrganization({
      applicationId,
      appContext: appContext(ownerId, "standard")
    });
    const assigneeCanRead = await getApplicationForOrganization({
      applicationId,
      appContext: appContext(originalAssigneeId, "standard")
    });
    const adminCanRead = await getApplicationForOrganization({
      applicationId,
      appContext: appContext(adminId, "admin")
    });
    const creatorCannotRead = await getApplicationForOrganization({
      applicationId,
      appContext: appContext(creatorId, "standard")
    });
    const legacyAgentCannotRead = await getApplicationForOrganization({
      applicationId: legacyPacketApplicationId,
      appContext: appContext(legacyPacketAgentId, "standard")
    });
    assert.ok(ownerCanRead);
    assert.ok(assigneeCanRead);
    assert.ok(adminCanRead);
    assert.equal(creatorCannotRead, null);
    assert.equal(legacyAgentCannotRead, null);

    const nonAdminReassignment = await reassignApplicationAssignee(db, {
      actor: { organizationId: organizationAId, userId: ownerId },
      applicationId,
      assigneeUserId: nextAssigneeId
    });
    assert.deepEqual(nonAdminReassignment, { ok: false, error: "not_authorized_or_invalid" });

    const crossOrganizationReassignment = await reassignApplicationAssignee(db, {
      actor: { organizationId: organizationAId, userId: adminId },
      applicationId,
      assigneeUserId: crossOrganizationUserId
    });
    assert.deepEqual(crossOrganizationReassignment, { ok: false, error: "not_authorized_or_invalid" });
    const inactiveReassignment = await reassignApplicationAssignee(db, {
      actor: { organizationId: organizationAId, userId: adminId },
      applicationId,
      assigneeUserId: inactiveAssigneeId
    });
    assert.deepEqual(inactiveReassignment, { ok: false, error: "not_authorized_or_invalid" });
    const invitedReassignment = await reassignApplicationAssignee(db, {
      actor: { organizationId: organizationAId, userId: adminId },
      applicationId,
      assigneeUserId: invitedAssigneeId
    });
    assert.deepEqual(invitedReassignment, { ok: false, error: "not_authorized_or_invalid" });
    const archivedReassignment = await reassignApplicationAssignee(db, {
      actor: { organizationId: organizationAId, userId: adminId },
      applicationId: archivedApplicationId,
      assigneeUserId: nextAssigneeId
    });
    const archivedWaitingOn = await updateApplicationWaitingOn(db, {
      actor: { organizationId: organizationAId, userId: adminId },
      applicationId: archivedApplicationId,
      waitingOn: "merchant"
    });
    assert.deepEqual(archivedReassignment, { ok: false, error: "not_authorized_or_invalid" });
    assert.deepEqual(archivedWaitingOn, { ok: false, error: "not_authorized_or_invalid" });
    const archivedHistory = await db
      .select({ id: applicationResponsibilityHistory.id })
      .from(applicationResponsibilityHistory)
      .where(eq(applicationResponsibilityHistory.applicationId, archivedApplicationId));
    assert.equal(archivedHistory.length, 0);

    const reassignment = await reassignApplicationAssignee(db, {
      actor: { organizationId: organizationAId, userId: adminId },
      applicationId,
      assigneeUserId: nextAssigneeId
    });
    assert.deepEqual(reassignment, { ok: true, changed: true });
    const [beforeNoOpReassignment] = await db
      .select({ updatedAt: applications.updatedAt })
      .from(applications)
      .where(eq(applications.id, applicationId));
    const assigneeHistoryBeforeNoOp = await db
      .select({ id: applicationResponsibilityHistory.id })
      .from(applicationResponsibilityHistory)
      .where(
        and(
          eq(applicationResponsibilityHistory.applicationId, applicationId),
          eq(applicationResponsibilityHistory.responsibilityType, "assignee")
        )
      );
    const noOpReassignment = await reassignApplicationAssignee(db, {
      actor: { organizationId: organizationAId, userId: adminId },
      applicationId,
      assigneeUserId: nextAssigneeId
    });
    assert.deepEqual(noOpReassignment, { ok: true, changed: false });
    const [afterNoOpReassignment] = await db
      .select({ updatedAt: applications.updatedAt })
      .from(applications)
      .where(eq(applications.id, applicationId));
    const assigneeHistoryAfterNoOp = await db
      .select({ id: applicationResponsibilityHistory.id })
      .from(applicationResponsibilityHistory)
      .where(
        and(
          eq(applicationResponsibilityHistory.applicationId, applicationId),
          eq(applicationResponsibilityHistory.responsibilityType, "assignee")
        )
      );
    assert.equal(
      afterNoOpReassignment?.updatedAt.getTime(),
      beforeNoOpReassignment?.updatedAt.getTime()
    );
    assert.equal(assigneeHistoryAfterNoOp.length, assigneeHistoryBeforeNoOp.length);

    const formerAssigneeCannotRead = await getApplicationForOrganization({
      applicationId,
      appContext: appContext(originalAssigneeId, "standard")
    });
    const nextAssigneeCanRead = await getApplicationForOrganization({
      applicationId,
      appContext: appContext(nextAssigneeId, "standard")
    });
    assert.equal(formerAssigneeCannotRead, null);
    assert.ok(nextAssigneeCanRead);

    const unauthorizedWaitingOn = await updateApplicationWaitingOn(db, {
      actor: { organizationId: organizationAId, userId: unrelatedStandardId },
      applicationId,
      waitingOn: "merchant"
    });
    assert.deepEqual(unauthorizedWaitingOn, { ok: false, error: "not_authorized_or_invalid" });
    const [beforePaylineNoOp] = await db
      .select({ updatedAt: applications.updatedAt })
      .from(applications)
      .where(eq(applications.id, applicationId));
    const paylineHistoryBeforeNoOp = await db
      .select({ id: applicationResponsibilityHistory.id })
      .from(applicationResponsibilityHistory)
      .where(
        and(
          eq(applicationResponsibilityHistory.applicationId, applicationId),
          eq(applicationResponsibilityHistory.responsibilityType, "waiting_on")
        )
      );
    const paylineNoOp = await updateApplicationWaitingOn(db, {
      actor: { organizationId: organizationAId, userId: ownerId },
      applicationId,
      waitingOn: "payline"
    });
    const [afterPaylineNoOp] = await db
      .select({ updatedAt: applications.updatedAt })
      .from(applications)
      .where(eq(applications.id, applicationId));
    const paylineHistoryAfterNoOp = await db
      .select({ id: applicationResponsibilityHistory.id })
      .from(applicationResponsibilityHistory)
      .where(
        and(
          eq(applicationResponsibilityHistory.applicationId, applicationId),
          eq(applicationResponsibilityHistory.responsibilityType, "waiting_on")
        )
      );
    assert.deepEqual(paylineNoOp, { ok: true, changed: false });
    assert.equal(
      afterPaylineNoOp?.updatedAt.getTime(),
      beforePaylineNoOp?.updatedAt.getTime()
    );
    assert.equal(paylineHistoryAfterNoOp.length, paylineHistoryBeforeNoOp.length);

    await db
      .update(applications)
      .set({ status: "submitted", statusChangedAt: new Date() })
      .where(eq(applications.id, applicationId));
    const [paylineAfterStatusChange] = await db
      .select({ waitingOn: applications.waitingOn })
      .from(applications)
      .where(eq(applications.id, applicationId));
    assert.equal(paylineAfterStatusChange?.waitingOn, "payline");

    const ownerWaitingOn = await updateApplicationWaitingOn(db, {
      actor: { organizationId: organizationAId, userId: ownerId },
      applicationId,
      waitingOn: "merchant"
    });
    const assigneeWaitingOn = await updateApplicationWaitingOn(db, {
      actor: { organizationId: organizationAId, userId: nextAssigneeId },
      applicationId,
      waitingOn: null
    });
    const adminWaitingOn = await updateApplicationWaitingOn(db, {
      actor: { organizationId: organizationAId, userId: adminId },
      applicationId,
      waitingOn: "payline"
    });
    const [beforeNoOpWaitingOn] = await db
      .select({ updatedAt: applications.updatedAt })
      .from(applications)
      .where(eq(applications.id, applicationId));
    const waitingHistoryBeforeNoOp = await db
      .select({ id: applicationResponsibilityHistory.id })
      .from(applicationResponsibilityHistory)
      .where(
        and(
          eq(applicationResponsibilityHistory.applicationId, applicationId),
          eq(applicationResponsibilityHistory.responsibilityType, "waiting_on")
        )
      );
    const noOpWaitingOn = await updateApplicationWaitingOn(db, {
      actor: { organizationId: organizationAId, userId: adminId },
      applicationId,
      waitingOn: "payline"
    });
    assert.deepEqual(ownerWaitingOn, { ok: true, changed: true });
    assert.deepEqual(assigneeWaitingOn, { ok: true, changed: true });
    assert.deepEqual(adminWaitingOn, { ok: true, changed: true });
    assert.deepEqual(noOpWaitingOn, { ok: true, changed: false });
    const [afterNoOpWaitingOn] = await db
      .select({ updatedAt: applications.updatedAt })
      .from(applications)
      .where(eq(applications.id, applicationId));
    const waitingHistoryAfterNoOp = await db
      .select({ id: applicationResponsibilityHistory.id })
      .from(applicationResponsibilityHistory)
      .where(
        and(
          eq(applicationResponsibilityHistory.applicationId, applicationId),
          eq(applicationResponsibilityHistory.responsibilityType, "waiting_on")
        )
      );
    assert.equal(afterNoOpWaitingOn?.updatedAt.getTime(), beforeNoOpWaitingOn?.updatedAt.getTime());
    assert.equal(waitingHistoryAfterNoOp.length, waitingHistoryBeforeNoOp.length);

    await db
      .update(applications)
      .set({ status: "submitted", statusChangedAt: new Date() })
      .where(eq(applications.id, packetlessApplicationId));
    const [existingNullAfterStatusChange] = await db
      .select({ waitingOn: applications.waitingOn })
      .from(applications)
      .where(eq(applications.id, packetlessApplicationId));
    assert.equal(existingNullAfterStatusChange?.waitingOn, null);

    const history = await db
      .select({
        responsibilityType: applicationResponsibilityHistory.responsibilityType,
        actorUserId: applicationResponsibilityHistory.actorUserId,
        previousUserId: applicationResponsibilityHistory.previousUserId,
        nextUserId: applicationResponsibilityHistory.nextUserId,
        previousWaitingOn: applicationResponsibilityHistory.previousWaitingOn,
        nextWaitingOn: applicationResponsibilityHistory.nextWaitingOn
      })
      .from(applicationResponsibilityHistory)
      .where(eq(applicationResponsibilityHistory.applicationId, applicationId));
    assert.equal(history.filter((row) => row.responsibilityType === "assignee").length, 1);
    assert.equal(history.filter((row) => row.responsibilityType === "waiting_on").length, 3);
    assert.ok(
      history.some(
        (row) =>
          row.responsibilityType === "assignee" &&
          row.actorUserId === adminId &&
          row.previousUserId === originalAssigneeId &&
          row.nextUserId === nextAssigneeId
      )
    );
    assert.ok(
      history.some(
        (row) =>
          row.responsibilityType === "waiting_on" &&
          row.actorUserId === ownerId &&
          row.previousWaitingOn === "payline" &&
          row.nextWaitingOn === "merchant"
      )
    );
    assert.ok(
      history.some(
        (row) =>
          row.responsibilityType === "waiting_on" &&
          row.actorUserId === nextAssigneeId &&
          row.previousWaitingOn === "merchant" &&
          row.nextWaitingOn === null
      )
    );
    assert.ok(
      history.some(
        (row) =>
          row.responsibilityType === "waiting_on" &&
          row.actorUserId === adminId &&
          row.previousWaitingOn === null &&
          row.nextWaitingOn === "payline"
      )
    );

    // The membership trigger blocks unresolved responsibility and reusable-form
    // dependencies. Reassignment clears the Assignee blocker before a disable.
    await expectRejected(() =>
      db
        .update(organizationMemberships)
        .set({ status: "disabled" })
        .where(
          and(
            eq(organizationMemberships.organizationId, organizationAId),
            eq(organizationMemberships.userId, nextAssigneeId)
          )
        )
    );
    await expectRejected(() =>
      db
        .delete(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, organizationAId),
            eq(organizationMemberships.userId, ownerId)
          )
        )
    );
    await reassignApplicationAssignee(db, {
      actor: { organizationId: organizationAId, userId: adminId },
      applicationId,
      assigneeUserId: ownerId
    });
    await db
      .update(organizationMemberships)
      .set({ status: "disabled" })
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationAId),
          eq(organizationMemberships.userId, nextAssigneeId)
        )
      );
    await expectRejected(() =>
      db
        .update(organizationMemberships)
        .set({ status: "disabled" })
        .where(
          and(
            eq(organizationMemberships.organizationId, organizationAId),
            eq(organizationMemberships.userId, ownerId)
          )
        )
    );
    await db.insert(onlineApplicationForms).values({
      organizationId: organizationAId,
      createdByUserId: creatorId,
      assignedAgentUserId: ownerId,
      name: "QA reusable form",
      slug: `qa-reusable-${runId}`,
      status: "published",
      publishedAt: new Date()
    });
    await expectRejected(() =>
      db
        .update(organizationMemberships)
        .set({ status: "disabled" })
        .where(
          and(
            eq(organizationMemberships.organizationId, organizationAId),
            eq(organizationMemberships.userId, creatorId)
          )
        )
    );

    // Two requests race against the same row. Both statements serialize and
    // produce a truthful final state plus one history row per effective change.
    const concurrentOne = reassignApplicationAssignee(db, {
      actor: { organizationId: organizationAId, userId: adminId },
      applicationId: legacyPacketApplicationId,
      assigneeUserId: originalAssigneeId
    });
    const concurrentTwo = reassignApplicationAssignee(db, {
      actor: { organizationId: organizationAId, userId: adminId },
      applicationId: legacyPacketApplicationId,
      assigneeUserId: unrelatedStandardId
    });
    const [concurrentResultOne, concurrentResultTwo] = await Promise.all([
      concurrentOne,
      concurrentTwo
    ]);
    assert.equal(concurrentResultOne.ok, true);
    assert.equal(concurrentResultTwo.ok, true);
    const concurrentHistory = await db
      .select({ id: applicationResponsibilityHistory.id })
      .from(applicationResponsibilityHistory)
      .where(
        and(
          eq(applicationResponsibilityHistory.applicationId, legacyPacketApplicationId),
          eq(applicationResponsibilityHistory.responsibilityType, "assignee")
        )
      );
    assert.equal(concurrentHistory.length, 2);

    // The reassignment CTE locks the target membership before the Application.
    // A concurrent disable therefore either wins before reassignment (which is
    // rejected) or is rejected after the reassignment commits; it cannot leave
    // an Application assigned to a disabled member.
    const raceReassignment = reassignApplicationAssignee(db, {
      actor: { organizationId: organizationAId, userId: adminId },
      applicationId: raceApplicationId,
      assigneeUserId: raceAssigneeId
    });
    const raceDisable = db
      .update(organizationMemberships)
      .set({ status: "disabled" })
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationAId),
          eq(organizationMemberships.userId, raceAssigneeId)
        )
      );
    const [raceReassignmentResult, raceDisableResult] = await Promise.allSettled([
      raceReassignment,
      raceDisable
    ]);
    const [raceApplication] = await db
      .select({ assigneeUserId: applications.assigneeUserId })
      .from(applications)
      .where(eq(applications.id, raceApplicationId));
    const [raceMembership] = await db
      .select({ status: organizationMemberships.status })
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationAId),
          eq(organizationMemberships.userId, raceAssigneeId)
        )
      );
    assert.notEqual(
      raceApplication?.assigneeUserId === raceAssigneeId && raceMembership?.status === "disabled",
      true
    );
    assert.ok(
      raceReassignmentResult.status === "rejected" ||
        raceDisableResult.status === "rejected" ||
        (raceReassignmentResult.status === "fulfilled" && !raceReassignmentResult.value.ok)
    );

    // The same database trigger protects an old authenticated/public writer
    // against a disable that races after its source-creator precheck.
    const creationInsert = db.execute(sql`
      insert into applications (
        id, organization_id, created_by_user_id, status, status_changed_at, draft_data
      ) values (
        ${creationRaceApplicationId}, ${organizationAId}, ${legacyPacketAgentId},
        'draft'::application_status, now(), '{}'::jsonb
      )
    `);
    const creationDisable = db
      .update(organizationMemberships)
      .set({ status: "disabled" })
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationAId),
          eq(organizationMemberships.userId, legacyPacketAgentId)
        )
      );
    const [creationInsertResult, creationDisableResult] = await Promise.allSettled([
      creationInsert,
      creationDisable
    ]);
    const [creationRaceApplication] = await db
      .select({ id: applications.id, ownerUserId: applications.ownerUserId })
      .from(applications)
      .where(eq(applications.id, creationRaceApplicationId));
    const [creationRaceMembership] = await db
      .select({ status: organizationMemberships.status })
      .from(organizationMemberships)
      .where(
        and(
          eq(organizationMemberships.organizationId, organizationAId),
          eq(organizationMemberships.userId, legacyPacketAgentId)
        )
      );
    assert.notEqual(
      creationRaceApplication?.ownerUserId === legacyPacketAgentId &&
        creationRaceMembership?.status === "disabled",
      true
    );
    assert.ok(
      creationInsertResult.status === "rejected" || creationDisableResult.status === "rejected"
    );

    // This temporary synthetic foreign key models the final production gate:
    // after anomaly resolution, a NOT VALID constraint is explicitly validated
    // and the catalog reports it as enforced. It does not touch real records.
    await db.execute(sql.raw(`create table ${constraintParentTable} (id uuid primary key)`));
    await db.execute(
      sql.raw(`create table ${constraintChildTable} (id uuid primary key, parent_id uuid not null)`)
    );
    const unresolvedParentId = randomUUID();
    await db.execute(sql.raw(`insert into ${constraintChildTable} values ('${randomUUID()}', '${unresolvedParentId}')`));
    await db.execute(
      sql.raw(
        `alter table ${constraintChildTable} add constraint ${constraintChildTable}_parent_fk foreign key (parent_id) references ${constraintParentTable}(id) not valid`
      )
    );
    const unvalidatedConstraint = await db.execute<{
      convalidated: boolean;
    }>(sql.raw(`select convalidated from pg_constraint where conname = '${constraintChildTable}_parent_fk'`));
    assert.equal(unvalidatedConstraint.rows[0]?.convalidated, false);
    await db.execute(sql.raw(`insert into ${constraintParentTable} values ('${unresolvedParentId}')`));
    await db.execute(
      sql.raw(`alter table ${constraintChildTable} validate constraint ${constraintChildTable}_parent_fk`)
    );
    const validatedConstraint = await db.execute<{
      convalidated: boolean;
    }>(sql.raw(`select convalidated from pg_constraint where conname = '${constraintChildTable}_parent_fk'`));
    assert.equal(validatedConstraint.rows[0]?.convalidated, true);
  } finally {
    await db.execute(sql.raw(`drop table if exists ${constraintChildTable}`));
    await db.execute(sql.raw(`drop table if exists ${constraintParentTable}`));
    await db
      .delete(applications)
      .where(
        inArray(applications.id, [
          applicationId,
          packetlessApplicationId,
          legacyPacketApplicationId,
          raceApplicationId,
          archivedApplicationId,
          oldWriterApplicationId,
          creationRaceApplicationId
        ])
      );
    await db
      .delete(onlineApplicationForms)
      .where(eq(onlineApplicationForms.organizationId, organizationAId));
    await db.delete(organizations).where(eq(organizations.id, organizationAId));
    await db.delete(organizations).where(eq(organizations.id, organizationBId));
    await db
      .delete(users)
      .where(
        inArray(users.id, [
          adminId,
          creatorId,
          ownerId,
          originalAssigneeId,
          nextAssigneeId,
          inactiveAssigneeId,
          invitedAssigneeId,
          raceAssigneeId,
          unrelatedStandardId,
          legacyPacketAgentId,
          crossOrganizationUserId
        ])
      );
    const residue = await db.execute<{
      application_count: number;
      form_count: number;
      history_count: number;
      membership_count: number;
      organization_count: number;
      user_count: number;
      child_table: string | null;
      parent_table: string | null;
    }>(sql`
      select
        (select count(*)::int from organizations
          where id in (${organizationAId}, ${organizationBId})) as organization_count,
        (select count(*)::int from applications
          where organization_id in (${organizationAId}, ${organizationBId})) as application_count,
        (select count(*)::int from application_responsibility_history
          where organization_id in (${organizationAId}, ${organizationBId})) as history_count,
        (select count(*)::int from organization_memberships
          where organization_id in (${organizationAId}, ${organizationBId})) as membership_count,
        (select count(*)::int from online_application_forms
          where organization_id in (${organizationAId}, ${organizationBId})) as form_count,
        (select count(*)::int from users
          where email like ${`qa-%-${runId}@example.test`}) as user_count,
        to_regclass(${constraintChildTable})::text as child_table,
        to_regclass(${constraintParentTable})::text as parent_table
    `);
    assert.deepEqual(residue.rows[0], {
      organization_count: 0,
      application_count: 0,
      history_count: 0,
      membership_count: 0,
      form_count: 0,
      user_count: 0,
      child_table: null,
      parent_table: null
    });
  }

  console.log("Application responsibility integration checks and synthetic cleanup passed.");
}

void main();
