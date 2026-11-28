import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { opportunities, organizationMemberships, organizations, users } from "@/db/schema";
import { createOrRecoverOpportunity } from "@/modules/opportunities/create";
import { getOpportunityForActor, type OpportunityDb } from "@/modules/opportunities/queries";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";

config({ path: ".env.local", quiet: true });

async function main() {
  const target = await verifyFullStandardSetupIntegrationTarget({
    ...process.env,
    FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL
  });
  console.log("Opportunity author proof target:", target.target);
  const db = getDb();
  const organizationId = randomUUID(), creator = randomUUID(), other = randomUUID(), admin = randomUUID();
  const actor = { organizationId, userId: creator };
  const scope = eq(opportunities.organizationId, organizationId);
  const baseline = await db.select({ id: opportunities.id }).from(opportunities).where(scope);
  assert.equal(baseline.length, 0);
  try {
    await db.insert(organizations).values({ id: organizationId, name: "759 synthetic", slug: `qa-759-${organizationId}` });
    await db.insert(users).values([creator, other, admin].map((id) => ({ id, email: `qa-759-${id}@example.test`, name: "759 synthetic" })));
    await db.insert(organizationMemberships).values([creator, other, admin].map((userId) => ({
      organizationId, userId, status: "active" as const, role: userId === admin ? "admin" as const : "standard" as const
    })));
    const input = { actor, operationId: randomUUID(), intake: { business_email: "partial@example.test" } };
    const first = await createOrRecoverOpportunity(input);
    assert.ok(first.opportunityId);
    assert.deepEqual(await createOrRecoverOpportunity(input), first, "Retry recovers one identity");
    const record = await getOpportunityForActor(actor, first.opportunityId);
    assert.ok(record);
    assert.deepEqual(record.intake, input.intake, "Contact-only intake survives reopen without a name or website");
    assert.equal(record.ownerUserId, creator);
    assert.equal(record.assigneeUserId, creator);
    assert.equal(record.status, "new");
    assert.equal(record.waitingOn, "payline");
    assert.equal(await getOpportunityForActor({ organizationId, userId: other }, record.id), null);
    assert.equal(await getOpportunityForActor({ organizationId: randomUUID(), userId: creator }, record.id), null);
    assert.ok(await getOpportunityForActor({ organizationId, userId: admin }, record.id));

    // A real committed INSERT whose acknowledgement is withheld by the test.
    let hideResponse = true;
    const lostResponseDb = { execute: async (...args: Parameters<typeof db.execute>) => {
      const result = await db.execute(...args);
      if (hideResponse) { hideResponse = false; throw new Error("Synthetic lost response after commit"); }
      return result;
    } } as OpportunityDb;
    const emptyInput = { actor, operationId: randomUUID(), intake: {} };
    const recovered = await createOrRecoverOpportunity({ ...emptyInput, db: lostResponseDb });
    assert.ok(recovered.opportunityId);
    assert.deepEqual(await createOrRecoverOpportunity(emptyInput), recovered);
    assert.deepEqual((await getOpportunityForActor(actor, recovered.opportunityId))?.intake, {});
    assert.equal((await db.select().from(opportunities).where(scope)).length, 2);

    // Fixture reassignment only: operational assignment UI/writers belong to 764.
    await db.update(opportunities).set({ ownerUserId: other, assigneeUserId: other }).where(eq(opportunities.id, record.id));
    assert.equal(await getOpportunityForActor(actor, record.id), null, "Creator history grants no access");
    assert.equal((await createOrRecoverOpportunity(input)).opportunityId, null, "Receipt cannot bypass current relationships");
    assert.ok(await getOpportunityForActor({ organizationId, userId: other }, record.id));
    assert.equal((await db.select().from(opportunities).where(scope)).length, 2);

    const downstream = await db.execute(sql`
      select
        (select count(*) from applications where organization_id = ${organizationId}) as applications,
        (select count(*) from application_packet_setups where organization_id = ${organizationId}) as setups,
        (select count(*) from application_pricing where organization_id = ${organizationId}) as pricing,
        (select count(*) from document_request_rows where organization_id = ${organizationId}) as documents,
        (select count(*) from public_submission_sessions where organization_id = ${organizationId}) as sessions,
        (select count(*) from application_signing_ceremonies where organization_id = ${organizationId}) as signing
    `);
    assert.ok(Object.values(downstream.rows[0]).every((count) => Number(count) === 0));
    console.log("Actual writer/read path: partial and empty starts, defaults, retry, lost response, current visibility and zero downstream rows passed.");
  } finally {
    await db.delete(opportunities).where(scope);
    await db.delete(organizationMemberships).where(eq(organizationMemberships.organizationId, organizationId));
    await db.delete(organizations).where(eq(organizations.id, organizationId));
    await db.delete(users).where(inArray(users.id, [creator, other, admin]));
    assert.equal((await db.select().from(opportunities).where(scope)).length, 0);
    assert.equal((await db.select().from(organizations).where(eq(organizations.id, organizationId))).length, 0);
    assert.equal((await db.select().from(users).where(inArray(users.id, [creator, other, admin]))).length, 0);
    console.log("Synthetic fixture cleanup returned scoped state to baseline.");
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
