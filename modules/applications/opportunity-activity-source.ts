import "server-only";
import { sql } from "drizzle-orm";
import { applications } from "@/db/schema";
import { opportunityVisibility, type OpportunityActor } from "@/modules/opportunities/queries";

/** Application callers must apply their own visibility. Link existence belongs
 * to Application history; an Opportunity destination needs its own authority.
 * Correlated scalar reads cannot multiply the existing Application-created row.
 */
export function opportunityActivitySource(actor: OpportunityActor) {
  const linked = sql`opportunity.linked_application_id = ${applications.id}
    and opportunity.organization_id = ${applications.organizationId}`;
  return {
    fromOpportunity: sql<boolean>`exists (select 1 from opportunities opportunity where ${linked})`,
    activityOpportunityId: sql<string | null>`(select opportunity.id from opportunities opportunity
      where ${linked} and ${opportunityVisibility(actor)})`,
  };
}
