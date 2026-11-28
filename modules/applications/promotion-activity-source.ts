import "server-only";

import { and, eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { applications, merchants, merchantProducts, paymentProcessingEconomicsProfiles } from "@/db/schema";

/** The promotion writer commits this profile and Application link together.
 * Consumers must apply their existing Application visibility predicate.
 * No actor is persisted; owner/creator and mutable updatedAt are not evidence.
 */
export function applicationPromotionSource() {
  return getDb().select({
    id: paymentProcessingEconomicsProfiles.id,
    applicationId: paymentProcessingEconomicsProfiles.sourceApplicationId,
    organizationId: paymentProcessingEconomicsProfiles.organizationId,
    merchantId: merchantProducts.merchantId,
    occurredAt: paymentProcessingEconomicsProfiles.createdAt,
  }).from(paymentProcessingEconomicsProfiles)
    .innerJoin(merchantProducts, and(
      eq(merchantProducts.id, paymentProcessingEconomicsProfiles.merchantProductId),
      eq(merchantProducts.organizationId, paymentProcessingEconomicsProfiles.organizationId),
      eq(merchantProducts.productType, "payment_processing"),
    ))
    .innerJoin(merchants, and(
      eq(merchants.id, merchantProducts.merchantId),
      eq(merchants.organizationId, merchantProducts.organizationId),
    ))
    .innerJoin(applications, and(
      eq(applications.id, paymentProcessingEconomicsProfiles.sourceApplicationId),
      eq(applications.organizationId, paymentProcessingEconomicsProfiles.organizationId),
      eq(applications.merchantId, merchants.id),
    ))
    .where(eq(paymentProcessingEconomicsProfiles.rulesVersion, "payment_processing_economics_v1"))
    .as("application_promotion");
}
