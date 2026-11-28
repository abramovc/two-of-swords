import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  getApplicationDirectVisibilityWhere,
  type AppContext,
} from "@/lib/visibility";
import {
  opportunityVisibility,
  type OpportunityDb,
} from "@/modules/opportunities/queries";
import { projectOpportunityApplicationSources } from "@/modules/opportunities/application-source";
import type { WorkingContext } from "@/modules/opportunities/working-state";

/** Null means no linked Opportunity. An empty map makes no attribution claim.
 * Link existence is Application-scoped, like inherited Notes; source contents
 * additionally require current Opportunity access. Never return source JSON.
 */
export async function getApplicationOpportunitySources({
  applicationId,
  appContext,
  db = getDb(),
}: {
  applicationId: string;
  appContext: AppContext;
  db?: OpportunityDb;
}): Promise<Record<string, string> | null> {
  const { rows } = await db.execute<
    WorkingContext & { workingState: unknown }
  >(sql`
    select opportunity.intake, opportunity.source, opportunity.working_state as "workingState",
      creator.name as "creatorName", creator.email as "creatorEmail"
    from applications
    inner join opportunities linked on linked.linked_application_id = applications.id
      and linked.organization_id = applications.organization_id
      and linked.status = 'application_created'
    left join opportunities opportunity on opportunity.id = linked.id
      and ${opportunityVisibility({ organizationId: appContext.organization.id, userId: appContext.user.id })}
    left join users creator on creator.id = opportunity.created_by_user_id
    where applications.id = ${applicationId} and ${getApplicationDirectVisibilityWhere(appContext)}
  `);
  const source = rows[0];
  if (!source) return null;
  if (source.workingState == null) return {};
  return projectOpportunityApplicationSources(source, source.workingState);
}
