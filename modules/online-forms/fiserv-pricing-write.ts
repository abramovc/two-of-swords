import "server-only";

import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { validateFiservPricingPayload, type FiservPricingPayload } from "@/modules/pricing/fiserv-v2-pricing-contract";

/** Source serialization shared with canonical Start and the bounded cutover.
 * A fresh statement after locking rechecks membership, assignment and lineage.
 * Missing expected documents (including older clients) fail closed.
 */
export async function updateFiservOnlineFormPricingForContext(
  database: Pick<ReturnType<typeof getDb>, "batch" | "execute">,
  input: {
    onlineFormId: string;
    organizationId: string;
    actorUserId: string;
    expectedPricingData?: Record<string, unknown> | null;
    pricing: FiservPricingPayload;
  },
) {
  const validated = validateFiservPricingPayload(input.pricing);
  if (!validated.pricing) return { error: validated.error ?? "Pricing could not be saved." };
  const pricing = validated.pricing;
  const results = await database.batch([
    database.execute(sql`select id from organization_memberships
      where organization_id = ${input.organizationId} and user_id = ${input.actorUserId}
      for share`),
    database.execute(sql`select id from online_application_forms
      where id = ${input.onlineFormId} and organization_id = ${input.organizationId}
      for update`),
    database.execute<{ id: string; slug: string | null; pricingData: Record<string, unknown> }>(sql`
      update online_application_forms f set
        pricing_mode = ${pricing.pricingMode},
        selected_pricing_template_key = ${pricing.selectedPricingTemplateKey},
        pricing_data = ${JSON.stringify(pricing.pricingData)}::jsonb,
        modified_from_template = ${pricing.modifiedFromTemplate},
        updated_at = clock_timestamp()
      where f.id = ${input.onlineFormId} and f.organization_id = ${input.organizationId}
        and f.archived_at is null and f.status <> 'archived'
        and f.packet_package = 'fiserv' and f.processor_target = 'fiserv'
        and exists (select 1 from organization_memberships m
          where m.organization_id = f.organization_id and m.user_id = ${input.actorUserId}
            and m.status = 'active' and (m.role = 'admin'
              or f.created_by_user_id = m.user_id or f.assigned_agent_user_id = m.user_id))
        and ${input.expectedPricingData !== undefined}
        and f.pricing_data is not distinct from ${input.expectedPricingData == null ? null : JSON.stringify(input.expectedPricingData)}::jsonb
        and f.pricing_data ->> 'pricingContract' in ('fiserv_v2', 'fiserv_v3')
        and f.pricing_data ->> 'pricingContract' = ${pricing.pricingData.pricingContract as string}
        and f.pricing_data ->> 'pricingRevision' is not distinct from ${(pricing.pricingData.pricingRevision as string | undefined) ?? null}
      returning f.id, f.slug, f.pricing_data as "pricingData"
    `),
  ]);
  const saved = results[2].rows[0];
  return saved ? { error: null, ...saved } : {
    error: "This form changed or is no longer available. Reload its current pricing before saving again.",
  };
}
