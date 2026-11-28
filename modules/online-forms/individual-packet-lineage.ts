import { sql, type SQLWrapper } from "drizzle-orm";

export function isIndividualPacketLineageValid(
  session: {
    sourceType: string;
    convertedApplicationId: string | null;
    onlineApplicationFormId: string | null;
    individualPacketCompletionLinkId: string | null;
    linkApplicationId: string | null;
    linkOrganizationId: string | null;
  },
  applicationId: string,
  organizationId: string,
) {
  return (
    session.sourceType === "individual_packet" &&
    session.onlineApplicationFormId === null &&
    session.individualPacketCompletionLinkId !== null &&
    session.linkApplicationId === applicationId &&
    session.linkOrganizationId === organizationId &&
    (session.convertedApplicationId === null ||
      session.convertedApplicationId === applicationId)
  );
}

// Count lineage before filtering eligibility. Expired, revoked and terminal
// siblings must not disappear from the ownership decision.
export function individualPacketAuthorityPredicate(
  applicationId: string | SQLWrapper,
  sessionId: string | SQLWrapper,
) {
  return sql`(select count(*) = 1 and bool_and(candidate.id = ${sessionId})
    from public_submission_sessions candidate
    left join individual_packet_completion_links candidate_link
      on candidate_link.id = candidate.individual_packet_completion_link_id
    where candidate.converted_application_id = ${applicationId}
       or candidate_link.application_id = ${applicationId})`;
}

export function isUnfinishedPacketSession(
  session: {
    status: string;
    submittedAt: Date | null;
    convertedApplicationId: string | null;
    revokedAt: Date | null;
    tokenExpiresAt: Date | null;
  },
  now = new Date(),
) {
  return (
    ["opened", "email_captured", "in_progress"].includes(session.status) &&
    !session.submittedAt &&
    !session.convertedApplicationId &&
    !session.revokedAt &&
    (!session.tokenExpiresAt || session.tokenExpiresAt > now)
  );
}
