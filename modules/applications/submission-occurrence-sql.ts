import "server-only";
import { sql, type SQLWrapper } from "drizzle-orm";

/** The existing unique converted_application_id index identifies the occurrence. */
export function applicationSubmissionIdSql(
  applicationId: string | SQLWrapper,
  organizationId: string | SQLWrapper,
) {
  return sql<
    string | null
  >`(select accepted_submission.id from public_submission_sessions accepted_submission
    where accepted_submission.converted_application_id = ${applicationId}
      and accepted_submission.organization_id = ${organizationId}
      and accepted_submission.submitted_at is not null)`;
}
