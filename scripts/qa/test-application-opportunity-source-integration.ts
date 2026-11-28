import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { eq, inArray } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  applications,
  opportunities,
  organizations,
  organizationMemberships,
  users,
} from "@/db/schema";
import type { AppContext } from "@/lib/visibility";
import { getApplicationOpportunitySources } from "@/modules/applications/opportunity-source";
import { materializeOpportunity } from "@/modules/opportunities/materialization";
import { updateApplicationCurrentAnswerRows } from "@/modules/applications/fiserv-current-answers";
import { updateFiservApplicationDraftInputsForContext } from "@/modules/applications/application-signed-input-write";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
import { readSigningWriteAuthority } from "./read-signing-write-authority";

config({ path: ".env.local", quiet: true });
async function main() {
  const target = await verifyFullStandardSetupIntegrationTarget({
    ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL,
  });
  process.env.DATABASE_URL = target.databaseUrl;
  console.log("838 verified Development target", target.target);
  const db = getDb(),
    organizationId = randomUUID(),
    otherOrganizationId = randomUUID();
  const owner = randomUUID(),
    assignee = randomUUID(),
    denied = randomUUID(),
    opportunityId = randomUUID();
  const userIds = [owner, assignee, denied];
  const context = (userId: string, role = "standard", org = organizationId) =>
    ({
      organization: { id: org },
      user: { id: userId },
      membership: { role, status: "active" },
    }) as AppContext;
  const actor = { organizationId, userId: owner };
  try {
    assert.equal(
      (
        await db
          .select()
          .from(organizations)
          .where(
            inArray(organizations.id, [organizationId, otherOrganizationId]),
          )
      ).length,
      0,
    );
    await db
      .insert(organizations)
      .values(
        [organizationId, otherOrganizationId].map((id) => ({
          id,
          name: "838 synthetic",
          slug: `qa-838-${id}`,
        })),
      );
    await db
      .insert(users)
      .values(
        userIds.map((id) => ({
          id,
          name: "838 original agent",
          email: `${id}@example.test`,
        })),
      );
    await db
      .insert(organizationMemberships)
      .values(
        userIds.map((userId) => ({
          organizationId,
          userId,
          role: userId === owner ? ("admin" as const) : ("standard" as const),
          status: "active" as const,
        })),
      );
    // Seed retained synthetic evidence only. No creation action, producer job,
    // acquisition or external request is scheduled by this fixture.
    await db.insert(opportunities).values({
      id: opportunityId,
      organizationId,
      createdByUserId: owner,
      ownerUserId: owner,
      assigneeUserId: owner,
      startOperationId: randomUUID(),
      intake: { business_legal_name: "838 synthetic" },
      workingState: {
        fields: {
          state_filed: {
            current: {
              value: "AZ",
              origin: { class: "provider", source: "Middesk" },
              evidence: ["Arizona registry"],
            },
            decision: null,
            alternatives: [],
            history: [],
          },
          business_email: {
            current: {
              value: "invalid",
              origin: { class: "provider", source: "Middesk" },
              evidence: ["Arizona registry"],
            },
            decision: null,
            alternatives: [],
            history: [],
          },
        },
      },
    });
    const handoff = await materializeOpportunity({
      actor,
      opportunityId,
      expectedWorkingRevision: 0,
      db,
    });
    assert.equal(handoff.kind, "linked");
    if (handoff.kind !== "linked")
      throw new Error("838 synthetic handoff failed");
    const applicationId = handoff.application.id;
    const read = () =>
      getApplicationOpportunitySources({
        applicationId,
        appContext: context(owner, "admin"),
        db,
      });
    const expected = {
      business_legal_name: "838 original agent",
      state_filed: "AZ Registry",
    };
    assert.deepEqual(await read(), expected);
    const frozen = await db
      .select()
      .from(opportunities)
      .where(eq(opportunities.id, opportunityId));
    for (const value of ["CA", "", "AZ"]) {
      const before = (
        await db
          .select()
          .from(applications)
          .where(eq(applications.id, applicationId))
      )[0].draftData;
      const draftData = updateApplicationCurrentAnswerRows(before, "business", [
        { fieldKey: "state_filed", value },
        { fieldKey: "business_email", value: "later@example.test" },
      ]);
      const saved = await updateFiservApplicationDraftInputsForContext(db, {
        applicationId,
        organizationId,
        actorUserId: owner,
        actorIsAdmin: true,
        expectedDraftData: before,
        expectedSubmissionId: null,
        expectedSigningAuthority:
          await readSigningWriteAuthority(applicationId),
        draftData,
      });
      assert.equal(saved.ok, true);
      assert.deepEqual(
        (
          await db
            .select()
            .from(applications)
            .where(eq(applications.id, applicationId))
        )[0].draftData,
        draftData,
      );
      assert.deepEqual(
        await read(),
        expected,
        "Historical attribution survives durable changes and clear/re-entry",
      );
    }
    assert.deepEqual(
      await db
        .select()
        .from(opportunities)
        .where(eq(opportunities.id, opportunityId)),
      frozen,
    );
    await db
      .update(applications)
      .set({ assigneeUserId: assignee })
      .where(eq(applications.id, applicationId));
    assert.deepEqual(
      await getApplicationOpportunitySources({
        applicationId,
        appContext: context(assignee),
        db,
      }),
      {},
      "Application access does not grant Opportunity evidence access",
    );
    assert.equal(
      await getApplicationOpportunitySources({
        applicationId,
        appContext: context(denied),
        db,
      }),
      null,
    );
    assert.equal(
      await getApplicationOpportunitySources({
        applicationId,
        appContext: context(owner, "admin", otherOrganizationId),
        db,
      }),
      null,
    );
    await db
      .update(opportunities)
      .set({ assigneeUserId: assignee })
      .where(eq(opportunities.id, opportunityId));
    assert.deepEqual(
      await getApplicationOpportunitySources({
        applicationId,
        appContext: context(assignee),
        db,
      }),
      expected,
    );
    const standaloneId = randomUUID();
    await db
      .insert(applications)
      .values({
        id: standaloneId,
        organizationId,
        createdByUserId: owner,
        ownerUserId: owner,
        assigneeUserId: owner,
      });
    assert.equal(
      await getApplicationOpportunitySources({
        applicationId: standaloneId,
        appContext: context(owner, "admin"),
        db,
      }),
      null,
    );
    console.log(
      "PASS 838 Development: real sparse handoff, guarded edits/clear/re-entry, frozen source unchanged, allowed/denied/cross-tenant/reassigned reads, no-link Application. No provider calls.",
    );
  } finally {
    await db
      .delete(opportunities)
      .where(eq(opportunities.organizationId, organizationId));
    await db
      .delete(organizations)
      .where(inArray(organizations.id, [organizationId, otherOrganizationId]));
    await db.delete(users).where(inArray(users.id, userIds));
    assert.equal(
      (
        await db
          .select()
          .from(opportunities)
          .where(eq(opportunities.organizationId, organizationId))
      ).length,
      0,
    );
    assert.equal(
      (
        await db
          .select()
          .from(applications)
          .where(eq(applications.organizationId, organizationId))
      ).length,
      0,
    );
    assert.equal(
      (
        await db
          .select()
          .from(organizations)
          .where(
            inArray(organizations.id, [organizationId, otherOrganizationId]),
          )
      ).length,
      0,
    );
    assert.equal(
      (await db.select().from(users).where(inArray(users.id, userIds))).length,
      0,
    );
    console.log("838 cleanup: zero synthetic fixture residue.");
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
