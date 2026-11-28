import "server-only";
import { sql } from "drizzle-orm";
import { applicationNotes, applications } from "@/db/schema";

// A note keeps its original source forever. Callers must additionally constrain
// the Application by their existing tenant/visibility rule. EXISTS cannot
// multiply rows; the 761 link is the only path from an Opportunity to history.
export const applicationNoteSource = sql`(
  ${applicationNotes.applicationId} = ${applications.id}
  or exists (
    select 1 from opportunities note_opportunity
    where note_opportunity.id = ${applicationNotes.opportunityId}
      and note_opportunity.organization_id = ${applicationNotes.organizationId}
      and note_opportunity.organization_id = ${applications.organizationId}
      and note_opportunity.linked_application_id = ${applications.id}
  )
)`;
