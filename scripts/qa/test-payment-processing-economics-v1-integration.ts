import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { config } from "dotenv";
import { eq, inArray, sql } from "drizzle-orm";

config({ path: ".env.local" });

import { getDb } from "@/db/client";
import {
  applications,
  merchantProducts,
  merchants,
  organizationMemberships,
  organizations,
  paymentProcessingEconomicsProfiles,
  users
} from "@/db/schema";
import {
  PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION,
  calculatePaymentProcessingEconomics
} from "@/modules/merchants/payment-processing-economics-v1";
import {
  describeFullStandardSetupIntegrationTarget,
  verifyFullStandardSetupIntegrationTarget
} from "@/scripts/qa/full-standard-setup-integration-target";

const runId = randomUUID().slice(0, 8);
const organizationAId = randomUUID();
const organizationBId = randomUUID();
const userAId = randomUUID();
const userBId = randomUUID();
const merchantAId = randomUUID();
const merchantASecondId = randomUUID();
const legacyMerchantId = randomUUID();
const merchantBId = randomUUID();
const applicationAId = randomUUID();
const applicationASecondId = randomUUID();
const applicationAThirdId = randomUUID();
const applicationBId = randomUUID();

async function expectRejected(action: () => Promise<unknown>) {
  await assert.rejects(action);
}

async function main() {
  const verifiedTarget = await verifyFullStandardSetupIntegrationTarget();
  console.log(
    `Payment Processing Economics integration target verified: ${describeFullStandardSetupIntegrationTarget(verifiedTarget.target)}.`
  );

  process.env.DATABASE_URL = verifiedTarget.databaseUrl;
  const db = getDb();

  const migrationState = await db.execute<{
    products_table: string | null;
    profiles_table: string | null;
  }>(sql`
    select
      to_regclass('public.merchant_products')::text as products_table,
      to_regclass('public.payment_processing_economics_profiles')::text as profiles_table
  `);
  assert.deepEqual(migrationState.rows[0], {
    products_table: "merchant_products",
    profiles_table: "payment_processing_economics_profiles"
  });

  try {
    await db.insert(organizations).values([
      {
        id: organizationAId,
        name: "Payment Processing Economics QA A",
        slug: `payment-processing-economics-qa-a-${runId}`
      },
      {
        id: organizationBId,
        name: "Payment Processing Economics QA B",
        slug: `payment-processing-economics-qa-b-${runId}`
      }
    ]);
    await db.insert(users).values([
      {
        id: userAId,
        email: `payment-processing-economics-qa-a-${runId}@example.test`,
        name: "Economics QA A"
      },
      {
        id: userBId,
        email: `payment-processing-economics-qa-b-${runId}@example.test`,
        name: "Economics QA B"
      }
    ]);
    await db.insert(organizationMemberships).values([
      {
        organizationId: organizationAId,
        userId: userAId,
        role: "admin",
        status: "active"
      },
      {
        organizationId: organizationBId,
        userId: userBId,
        role: "admin",
        status: "active"
      }
    ]);
    await db.insert(merchants).values([
      {
        id: merchantAId,
        organizationId: organizationAId,
        legalName: "Economics QA Merchant A"
      },
      {
        id: merchantASecondId,
        organizationId: organizationAId,
        legalName: "Economics QA Merchant A Second"
      },
      {
        id: legacyMerchantId,
        organizationId: organizationAId,
        legalName: "Economics QA Existing Merchant"
      },
      {
        id: merchantBId,
        organizationId: organizationBId,
        legalName: "Economics QA Merchant B"
      }
    ]);
    await db.insert(applications).values([
      {
        id: applicationAId,
        organizationId: organizationAId,
        createdByUserId: userAId,
        ownerUserId: userAId,
        assigneeUserId: userAId,
        status: "approved",
        draftData: { qaMarker: "payment-processing-economics" }
      },
      {
        id: applicationASecondId,
        organizationId: organizationAId,
        createdByUserId: userAId,
        ownerUserId: userAId,
        assigneeUserId: userAId,
        status: "approved",
        draftData: { qaMarker: "payment-processing-economics-second" }
      },
      {
        id: applicationAThirdId,
        organizationId: organizationAId,
        createdByUserId: userAId,
        ownerUserId: userAId,
        assigneeUserId: userAId,
        status: "approved",
        draftData: { qaMarker: "payment-processing-economics-third" }
      },
      {
        id: applicationBId,
        organizationId: organizationBId,
        createdByUserId: userBId,
        ownerUserId: userBId,
        assigneeUserId: userBId,
        status: "approved",
        draftData: { qaMarker: "payment-processing-economics-cross-org" }
      }
    ]);

    const existingMerchantProducts = await db
      .select({ id: merchantProducts.id })
      .from(merchantProducts)
      .where(eq(merchantProducts.merchantId, legacyMerchantId));
    assert.deepEqual(existingMerchantProducts, []);

    const concurrentProductIds = [randomUUID(), randomUUID()];
    const concurrentProductResults = await Promise.allSettled(
      concurrentProductIds.map((id) =>
        db.insert(merchantProducts).values({
          id,
          organizationId: organizationAId,
          merchantId: merchantAId,
          productType: "payment_processing"
        })
      )
    );
    assert.equal(
      concurrentProductResults.filter((result) => result.status === "fulfilled")
        .length,
      1
    );
    assert.equal(
      concurrentProductResults.filter((result) => result.status === "rejected")
        .length,
      1
    );

    const [productA] = await db
      .select()
      .from(merchantProducts)
      .where(eq(merchantProducts.merchantId, merchantAId));
    assert.ok(productA);

    const productASecondId = randomUUID();
    const productBId = randomUUID();
    await db.insert(merchantProducts).values([
      {
        id: productASecondId,
        organizationId: organizationAId,
        merchantId: merchantASecondId,
        productType: "payment_processing"
      },
      {
        id: productBId,
        organizationId: organizationBId,
        merchantId: merchantBId,
        productType: "payment_processing"
      }
    ]);

    await expectRejected(() =>
      db.insert(merchantProducts).values({
        organizationId: organizationAId,
        merchantId: legacyMerchantId,
        productType: "not_payment_processing"
      })
    );
    await expectRejected(() =>
      db.insert(merchantProducts).values({
        organizationId: organizationBId,
        merchantId: legacyMerchantId,
        productType: "payment_processing"
      })
    );

    const calculated = calculatePaymentProcessingEconomics({
      rulesVersion: PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION,
      processor: "other",
      otherProcessorName: "  QA Processor  ",
      riskType: "high",
      approvedMonthlyProcessingVolumeCents: "123456789",
      basisPoints: "31"
    });
    assert.equal(calculated.ok, true);
    assert.ok(productA);
    if (!calculated.ok || !productA) {
      throw new Error("Expected a valid Economics v1 profile and product.");
    }

    const profileAId = randomUUID();
    await db.insert(paymentProcessingEconomicsProfiles).values({
      id: profileAId,
      organizationId: organizationAId,
      merchantProductId: productA.id,
      sourceApplicationId: applicationAId,
      ...calculated.profile
    });

    const [storedProfile] = await db
      .select()
      .from(paymentProcessingEconomicsProfiles)
      .where(eq(paymentProcessingEconomicsProfiles.id, profileAId));
    assert.ok(storedProfile);
    assert.equal(storedProfile.rulesVersion, calculated.profile.rulesVersion);
    assert.equal(storedProfile.processor, "other");
    assert.equal(storedProfile.otherProcessorName, "QA Processor");
    assert.equal(storedProfile.riskType, "high");
    assert.equal(
      storedProfile.approvedMonthlyProcessingVolumeCents,
      BigInt("123456789")
    );
    assert.equal(storedProfile.basisPoints, 31);

    const recalculated = calculatePaymentProcessingEconomics(storedProfile);
    assert.equal(recalculated.ok, true);
    if (recalculated.ok) {
      assert.deepEqual(recalculated.economics, calculated.economics);
    }

    await expectRejected(() =>
      db.insert(paymentProcessingEconomicsProfiles).values({
        organizationId: organizationAId,
        merchantProductId: productASecondId,
        sourceApplicationId: applicationASecondId,
        rulesVersion: "payment_processing_economics_v2",
        processor: "fiserv",
        otherProcessorName: null,
        riskType: "low",
        approvedMonthlyProcessingVolumeCents: BigInt(1),
        basisPoints: 1
      })
    );
    await expectRejected(() =>
      db.insert(paymentProcessingEconomicsProfiles).values({
        organizationId: organizationAId,
        merchantProductId: productASecondId,
        sourceApplicationId: applicationASecondId,
        rulesVersion: PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION,
        processor: "other",
        otherProcessorName: "   ",
        riskType: "low",
        approvedMonthlyProcessingVolumeCents: BigInt(1),
        basisPoints: 1
      })
    );
    await expectRejected(() =>
      db.insert(paymentProcessingEconomicsProfiles).values({
        organizationId: organizationAId,
        merchantProductId: productASecondId,
        sourceApplicationId: applicationASecondId,
        rulesVersion: PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION,
        processor: "nuvei",
        otherProcessorName: null,
        riskType: "high",
        approvedMonthlyProcessingVolumeCents: BigInt(1),
        basisPoints: 30
      })
    );
    await expectRejected(() =>
      db.insert(paymentProcessingEconomicsProfiles).values({
        organizationId: organizationBId,
        merchantProductId: productBId,
        sourceApplicationId: applicationASecondId,
        rulesVersion: PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION,
        processor: "fiserv",
        otherProcessorName: null,
        riskType: "low",
        approvedMonthlyProcessingVolumeCents: BigInt(1),
        basisPoints: 1
      })
    );

    const concurrentProfileIds = [randomUUID(), randomUUID()];
    const concurrentProfileResults = await Promise.allSettled(
      concurrentProfileIds.map((id, index) =>
        db.insert(paymentProcessingEconomicsProfiles).values({
          id,
          organizationId: organizationAId,
          merchantProductId: productASecondId,
          sourceApplicationId:
            index === 0 ? applicationASecondId : applicationAThirdId,
          rulesVersion: PAYMENT_PROCESSING_ECONOMICS_V1_RULES_VERSION,
          processor: "fiserv",
          otherProcessorName: null,
          riskType: "low",
          approvedMonthlyProcessingVolumeCents: BigInt(1),
          basisPoints: 1
        })
      )
    );
    assert.equal(
      concurrentProfileResults.filter((result) => result.status === "fulfilled")
        .length,
      1
    );
    assert.equal(
      concurrentProfileResults.filter((result) => result.status === "rejected")
        .length,
      1
    );

    await expectRejected(() =>
      db.delete(applications).where(eq(applications.id, applicationAId))
    );

    const durableColumns = await db.execute<{
      column_name: string;
      data_type: string;
    }>(sql`
      select column_name, data_type
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'payment_processing_economics_profiles'
      order by ordinal_position
    `);
    assert.deepEqual(
      durableColumns.rows.map((row) => row.column_name),
      [
        "id",
        "organization_id",
        "merchant_product_id",
        "source_application_id",
        "rules_version",
        "processor",
        "other_processor_name",
        "risk_type",
        "approved_monthly_processing_volume_cents",
        "basis_points",
        "created_at"
      ]
    );
    assert.equal(
      durableColumns.rows.find(
        (row) => row.column_name === "approved_monthly_processing_volume_cents"
      )?.data_type,
      "bigint"
    );
    assert.equal(
      durableColumns.rows.find((row) => row.column_name === "basis_points")
        ?.data_type,
      "integer"
    );
  } finally {
    await db
      .delete(paymentProcessingEconomicsProfiles)
      .where(
        inArray(paymentProcessingEconomicsProfiles.organizationId, [
          organizationAId,
          organizationBId
        ])
      );
    await db
      .delete(merchantProducts)
      .where(
        inArray(merchantProducts.organizationId, [
          organizationAId,
          organizationBId
        ])
      );
    await db
      .delete(applications)
      .where(
        inArray(applications.organizationId, [organizationAId, organizationBId])
      );
    await db.delete(organizations).where(eq(organizations.id, organizationAId));
    await db.delete(organizations).where(eq(organizations.id, organizationBId));
    await db.delete(users).where(inArray(users.id, [userAId, userBId]));

    const residue = await db.execute<{
      application_count: number;
      membership_count: number;
      merchant_count: number;
      organization_count: number;
      product_count: number;
      profile_count: number;
      user_count: number;
    }>(sql`
      select
        (select count(*)::int from organizations
          where id in (${organizationAId}, ${organizationBId})) as organization_count,
        (select count(*)::int from users
          where id in (${userAId}, ${userBId})) as user_count,
        (select count(*)::int from organization_memberships
          where organization_id in (${organizationAId}, ${organizationBId})) as membership_count,
        (select count(*)::int from merchants
          where organization_id in (${organizationAId}, ${organizationBId})) as merchant_count,
        (select count(*)::int from applications
          where organization_id in (${organizationAId}, ${organizationBId})) as application_count,
        (select count(*)::int from merchant_products
          where organization_id in (${organizationAId}, ${organizationBId})) as product_count,
        (select count(*)::int from payment_processing_economics_profiles
          where organization_id in (${organizationAId}, ${organizationBId})) as profile_count
    `);
    assert.deepEqual(residue.rows[0], {
      organization_count: 0,
      user_count: 0,
      membership_count: 0,
      merchant_count: 0,
      application_count: 0,
      product_count: 0,
      profile_count: 0
    });
  }

  console.log(
    "Payment Processing Economics v1 integration checks and synthetic cleanup passed."
  );
}

void main();
