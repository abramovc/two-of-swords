import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { applications, merchants, merchantProducts, paymentProcessingEconomicsProfiles, organizations, organizationMemberships, users } from "@/db/schema";
import { listMerchantRowsForAppContext, getMerchantDetailForAppContext } from "@/modules/merchants/queries";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
import type { AppContext } from "@/lib/visibility";

config({ path: ".env.local", quiet: true });

async function main() {
  const verified = await verifyFullStandardSetupIntegrationTarget();
  process.env.DATABASE_URL = verified.databaseUrl;
  const db = getDb();
  const org = randomUUID(), otherOrg = randomUUID();
  const names = ["admin", "owner", "assignee", "legacy", "outsider", "disabled", "cross"];
  const people = Object.fromEntries(names.map(name => [name, randomUUID()]));
  const saved = randomUUID(), missing = randomUUID(), zero = randomUUID(), foreign = randomUUID();
  const source = randomUUID(), extra = randomUUID(), missingSource = randomUUID(), zeroSource = randomUUID(), foreignSource = randomUUID();
  const productIds = [randomUUID(), randomUUID(), randomUUID()];
  const context = (person: string, organizationId = org) => ({
    user: { id: people[person], email: "synthetic@example.test", name: "926 Synthetic" },
    organization: { id: organizationId, name: "926 Synthetic" },
    membership: { id: randomUUID(), role: ["admin", "cross"].includes(person) ? "admin" : "standard", status: "active" },
  }) as AppContext;
  const detail = (person: string, id = saved, organizationId = org) => getMerchantDetailForAppContext({ merchantId: id, appContext: context(person, organizationId) });
  const counts = async () => (await db.execute(sql`select
    (select count(*)::int from organizations) as organizations,
    (select count(*)::int from users) as users,
    (select count(*)::int from merchants) as merchants,
    (select count(*)::int from applications) as applications,
    (select count(*)::int from payment_processing_economics_profiles) as profiles`)).rows;
  const before = await counts();
  try {
    await db.insert(organizations).values([
      { id: org, name: "926 Synthetic", slug: `926-${org}` },
      { id: otherOrg, name: "926 Synthetic Other", slug: `926-${otherOrg}` },
    ]);
    await db.insert(users).values(names.map(name => ({ id: people[name], name: `926 ${name}`, email: `926-${people[name]}@example.test` })));
    await db.insert(organizationMemberships).values(names.map(name => ({ organizationId: name === "cross" ? otherOrg : org, userId: people[name], role: ["admin", "cross"].includes(name) ? "admin" as const : "standard" as const, status: name === "disabled" ? "disabled" as const : "active" as const })));
    await db.insert(merchants).values([
      ...[saved, missing, zero].map(id => ({ id, organizationId: org, legalName: `926 Synthetic ${id}`, ownerUserId: people.owner, assigneeUserId: people.assignee })),
      { id: foreign, organizationId: otherOrg, legalName: `926 Synthetic ${foreign}`, ownerUserId: people.cross },
    ]);
    await db.insert(applications).values([
      ...[[source, saved], [extra, saved], [missingSource, missing], [zeroSource, zero]].map(([id, merchantId]) => ({ id, merchantId, organizationId: org, createdByUserId: people.legacy, ownerUserId: people.legacy, assigneeUserId: people.legacy, status: "approved" as const, draftData: { processing: { monthlyVolume: "999999999" } } })),
      { id: foreignSource, merchantId: foreign, organizationId: otherOrg, createdByUserId: people.cross, ownerUserId: people.cross, assigneeUserId: people.cross, status: "approved", draftData: {} },
    ]);
    await db.insert(merchantProducts).values([
      { id: productIds[0], merchantId: saved, organizationId: org, productType: "payment_processing" },
      { id: productIds[1], merchantId: zero, organizationId: org, productType: "payment_processing" },
      { id: productIds[2], merchantId: foreign, organizationId: otherOrg, productType: "payment_processing" },
    ]);
    await db.insert(paymentProcessingEconomicsProfiles).values([
      { organizationId: org, merchantProductId: productIds[0], sourceApplicationId: source, rulesVersion: "payment_processing_economics_v1", processor: "fiserv", riskType: "low", approvedMonthlyProcessingVolumeCents: BigInt(100_005), basisPoints: 101 },
      { organizationId: org, merchantProductId: productIds[1], sourceApplicationId: zeroSource, rulesVersion: "payment_processing_economics_v1", processor: "nexio", riskType: "high", approvedMonthlyProcessingVolumeCents: BigInt(1), basisPoints: 7 },
      { organizationId: otherOrg, merchantProductId: productIds[2], sourceApplicationId: foreignSource, rulesVersion: "payment_processing_economics_v1", processor: "fiserv", riskType: "low", approvedMonthlyProcessingVolumeCents: BigInt(100_000), basisPoints: 200 },
    ]);
    const profilesBefore = await db.select().from(paymentProcessingEconomicsProfiles).where(inArray(paymentProcessingEconomicsProfiles.organizationId, [org, otherOrg]));
    for (const person of ["admin", "owner", "assignee", "legacy"]) {
      const rows = await listMerchantRowsForAppContext(context(person));
      assert.equal(rows.length, 3, `${person} sees only the three authorized Merchants`);
      const row = rows.find(row => row.id === saved)!;
      assert.equal(row.estimatedMonthlyRecurringRevenueCents, "707");
      assert.equal(row.revenueDisplay, "$7.07/mo", "saved cents, not draft volume or a sum across linked Applications");
      const record = await detail(person);
      assert.ok(record);
      assert.equal(record.revenueDisplay, row.revenueDisplay);
      assert.equal(record.revenueBasis, row.revenueBasis);
      assert.equal(record.applications.length, ["owner", "assignee"].includes(person) ? 0 : 2, "Merchant economics do not grant Application access");
      assert.equal(rows.find(row => row.id === missing)?.revenueDisplay, "Not available");
      assert.equal((await detail(person, missing))?.estimatedMonthlyRecurringRevenueCents, null);
      assert.equal(rows.find(row => row.id === zero)?.revenueDisplay, "$0.00/mo");
      assert.equal((await detail(person, zero))?.revenueKind, "est");
    }
    for (const person of ["outsider", "disabled", "cross"]) {
      assert.deepEqual(await listMerchantRowsForAppContext(context(person)), []);
      assert.equal(await detail(person), null);
    }
    assert.equal(await detail("admin", foreign), null, "Admin is still organization-scoped");
    assert.equal(await detail("cross", saved, otherOrg), null);
    assert.equal((await detail("cross", foreign, otherOrg))?.revenueDisplay, "$14.00/mo");

    await db.update(applications).set({ archivedAt: new Date() }).where(inArray(applications.id, [source, extra]));
    for (const person of ["admin", "owner", "assignee"]) {
      const rows = await listMerchantRowsForAppContext(context(person));
      assert.equal(rows.find(row => row.id === saved)?.revenueDisplay, "$7.07/mo");
      const record = await detail(person);
      assert.equal(record?.revenueDisplay, "$7.07/mo");
      assert.equal(record?.applications.length, 0, "archived Application payloads stay excluded");
    }
    assert.equal(await detail("legacy"), null, "an archived Application alone cannot grant Merchant access");
    assert.ok(!(await listMerchantRowsForAppContext(context("legacy"))).some(row => row.id === saved));
    assert.deepEqual(await db.select().from(paymentProcessingEconomicsProfiles).where(inArray(paymentProcessingEconomicsProfiles.organizationId, [org, otherOrg])), profilesBefore, "reads and source archival leave saved economics untouched");
    console.log("PASS actual Merchant list/detail reads: exact cents, duplicate/draft independence, missing/zero, allowed/denied tenant and user scopes, archived-source durability without Application exposure.");
  } finally {
    await db.delete(paymentProcessingEconomicsProfiles).where(inArray(paymentProcessingEconomicsProfiles.organizationId, [org, otherOrg]));
    await db.delete(applications).where(inArray(applications.organizationId, [org, otherOrg]));
    await db.delete(merchants).where(inArray(merchants.organizationId, [org, otherOrg]));
    await db.delete(organizations).where(inArray(organizations.id, [org, otherOrg]));
    await db.delete(users).where(inArray(users.id, Object.values(people)));
    assert.deepEqual(await counts(), before, "fixture cleanup returns counts to baseline");
    assert.equal((await db.select().from(organizations).where(eq(organizations.id, org))).length, 0);
    console.log("PASS verified Development synthetic cleanup; all scoped rows removed and baseline counts restored.");
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
