import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  applications,
  opportunities,
  organizations,
  organizationMemberships,
  users,
} from "@/db/schema";
import { createOrRecoverOpportunity } from "@/modules/opportunities/create";
import { materializeOpportunity } from "@/modules/opportunities/materialization";
import { updateFiservApplicationDraftInputsForContext } from "@/modules/applications/application-signed-input-write";
import {
  getApplicationCurrentAnswers,
  updateApplicationCurrentAnswerRows,
} from "@/modules/applications/fiserv-current-answers";
import {
  changedLevel2Rows,
  toApplicationLevel2Data,
} from "@/modules/applications/application-level2";
import { level2Fixture } from "./application-level2-fixture";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
import { readSigningWriteAuthority } from "./read-signing-write-authority";

config({ path: ".env.local", quiet: true });
async function main() {
  const target = await verifyFullStandardSetupIntegrationTarget({
    ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_ALLOW: "1",
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL,
  });
  process.env.DATABASE_URL = target.databaseUrl;
  console.log("835 verified Development target", target.target);
  const db = getDb(),
    organizationId = randomUUID(),
    userId = randomUUID();
  const actor = { organizationId, userId };
  try {
    assert.equal(
      (
        await db
          .select()
          .from(organizations)
          .where(eq(organizations.id, organizationId))
      ).length,
      0,
    );
    await db
      .insert(organizations)
      .values({
        id: organizationId,
        name: "835 synthetic",
        slug: `qa-835-${organizationId}`,
      });
    await db
      .insert(users)
      .values({
        id: userId,
        name: "835 synthetic",
        email: `${userId}@example.test`,
      });
    await db
      .insert(organizationMemberships)
      .values({ organizationId, userId, role: "admin", status: "active" });
    const start = await createOrRecoverOpportunity({
      actor,
      operationId: randomUUID(),
      intake: { business_legal_name: "835 synthetic" },
      db,
    });
    assert.ok(start.opportunityId);
    const handoff = await materializeOpportunity({
      actor,
      opportunityId: start.opportunityId,
      expectedWorkingRevision: 0,
      db,
    });
    assert.equal(handoff.kind, "linked");
    if (handoff.kind !== "linked") throw new Error("Synthetic handoff failed");
    const applicationId = handoff.application.id;
    const read = async () =>
      (
        await db
          .select()
          .from(applications)
          .where(eq(applications.id, applicationId))
      )[0];
    const opportunityBefore = await db
      .select()
      .from(opportunities)
      .where(eq(opportunities.id, start.opportunityId));
    const project = (draft: Record<string, unknown>) =>
      toApplicationLevel2Data({
        ...level2Fixture,
        currentAnswers: getApplicationCurrentAnswers(draft),
        detailSections: { business: [], owners: [], processing: [], bank: [] },
        completionLinkLabel: "",
        completionLinkUnavailable: true,
      });
    const initial = (await read()).draftData;
    assert.deepEqual(initial.business, { legalName: "835 synthetic" });
    const baseline = project(initial).rows.business;
    assert.equal(
      baseline.find((r) => r.fieldKey === "legal_address_same_as_business")!
        .value,
      "",
    );
    const emailRows = changedLevel2Rows(
      baseline.map((r) =>
        r.fieldKey === "business_email"
          ? { ...r, value: "835@example.test" }
          : r,
      ),
      baseline,
    );
    assert.deepEqual(
      emailRows.map((r) => r.fieldKey),
      ["business_email"],
    );
    const write = async (
      before: Record<string, unknown>,
      section: string,
      rows: { fieldKey: string; value: string }[],
    ) => {
      const draftData = updateApplicationCurrentAnswerRows(
        before,
        section,
        rows,
      );
      const result = await updateFiservApplicationDraftInputsForContext(db, {
        applicationId,
        organizationId,
        actorUserId: userId,
        actorIsAdmin: true,
        expectedDraftData: before,
        expectedSubmissionId: null,
        expectedSigningAuthority:
          await readSigningWriteAuthority(applicationId),
        draftData,
      });
      assert.equal(result.ok, true);
      assert.deepEqual(
        (await read()).draftData,
        JSON.parse(JSON.stringify(draftData)),
      );
      return (await read()).draftData;
    };
    let saved = await write(
      initial,
      "business",
      emailRows as { fieldKey: string; value: string }[],
    );
    assert.deepEqual(saved, {
      ...initial,
      business: { legalName: "835 synthetic", email: "835@example.test" },
    });
    saved = await write(saved, "processing", [
      { fieldKey: "processing_average_ticket", value: "0" },
    ]);
    assert.equal(
      Object.hasOwn(saved.business as object, "legalAddressSameAsBusiness"),
      false,
    );
    for (const value of ["true", "false", ""]) {
      saved = await write(saved, "business", [
        { fieldKey: "legal_address_same_as_business", value },
      ]);
      assert.equal(
        getApplicationCurrentAnswers(saved).business.legalAddressSameAsBusiness,
        value === "" ? null : value === "true",
      );
      assert.equal(
        project(saved).rows.business.find(
          (r) => r.fieldKey === "legal_address_same_as_business",
        )!.value,
        value,
      );
    }
    saved = await write(saved, "business", [
      { fieldKey: "company_structure", value: "LLC" },
    ]);
    saved = await write(saved, "business", [
      { fieldKey: "company_structure", value: "" },
    ]);
    assert.equal(
      getApplicationCurrentAnswers(saved).business.companyStructure,
      "",
    );
    assert.equal(
      getApplicationCurrentAnswers(saved).processing.averageTicket,
      "0",
    );
    const unchanged = await read();
    const guarded = {
      applicationId,
      organizationId,
      actorUserId: userId,
      actorIsAdmin: true,
      expectedDraftData: saved,
      expectedSubmissionId: null,
      expectedSigningAuthority: await readSigningWriteAuthority(applicationId),
      draftData: initial,
    };
    assert.equal(
      (
        await updateFiservApplicationDraftInputsForContext(db, {
          ...guarded,
          expectedDraftData: initial,
        })
      ).ok,
      false,
    );
    assert.equal(
      (
        await updateFiservApplicationDraftInputsForContext(db, {
          ...guarded,
          expectedSigningAuthority: "stale-authority",
        })
      ).ok,
      false,
    );
    assert.equal(
      (
        await updateFiservApplicationDraftInputsForContext(db, {
          ...guarded,
          actorUserId: randomUUID(),
          actorIsAdmin: false,
        })
      ).ok,
      false,
    );
    assert.deepEqual(await read(), unchanged);
    // Real commit followed by lost transport response: reload, never infer rollback.
    const afterLost = updateApplicationCurrentAnswerRows(saved, "business", [
      { fieldKey: "business_email", value: "lost-response@example.test" },
    ]);
    const lostDb = {
      execute: db.execute.bind(db),
      batch: async (...args: Parameters<typeof db.batch>) => {
        await db.batch(...args);
        throw new Error("Synthetic response lost after commit");
      },
    } as unknown as typeof db;
    await assert.rejects(
      () =>
        updateFiservApplicationDraftInputsForContext(lostDb, {
          ...guarded,
          draftData: afterLost,
        }),
      /response lost/,
    );
    assert.deepEqual(
      (await read()).draftData,
      JSON.parse(JSON.stringify(afterLost)),
    );
    assert.equal(
      getApplicationCurrentAnswers((await read()).draftData).business
        .legalAddressSameAsBusiness,
      null,
    );
    assert.equal(
      (await updateFiservApplicationDraftInputsForContext(db, guarded)).ok,
      false,
    );
    assert.deepEqual(
      await db
        .select()
        .from(opportunities)
        .where(eq(opportunities.id, start.opportunityId)),
      opportunityBefore,
    );
    console.log(
      "PASS 835: real sparse handoff and guarded writer; email/Processing-only saves, durable Yes/No/clear/select/zero reload, unchanged Opportunity, stale/signing/denied zero writes, committed-response-lost recovery.",
    );
  } finally {
    await db
      .delete(opportunities)
      .where(eq(opportunities.organizationId, organizationId));
    await db.delete(organizations).where(eq(organizations.id, organizationId));
    await db.delete(users).where(eq(users.id, userId));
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
          .from(opportunities)
          .where(eq(opportunities.organizationId, organizationId))
      ).length,
      0,
    );
    assert.equal(
      (
        await db
          .select()
          .from(organizations)
          .where(eq(organizations.id, organizationId))
      ).length,
      0,
    );
    assert.equal(
      (await db.select().from(users).where(eq(users.id, userId))).length,
      0,
    );
    console.log("835 synthetic fixture cleanup verified: zero residue.");
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
