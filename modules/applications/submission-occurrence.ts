/** Domain history, independent of operational status and current readiness. */
export type SubmissionOccurrenceSource = {
  id: string;
  convertedApplicationId: string | null;
  submittedAt: Date | string | null;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
};

export function getApplicationSubmissionOccurrence(
  applicationId: string,
  session: SubmissionOccurrenceSource | null | undefined,
) {
  if (
    !session ||
    session.convertedApplicationId !== applicationId ||
    !session.submittedAt
  )
    return null;
  const submittedAt = new Date(session.submittedAt);
  if (!Number.isFinite(submittedAt.getTime())) return null;
  return {
    id: session.id,
    applicationId,
    submittedAt,
    actor: "Merchant" as const,
    actorSessionId: session.id,
    firstName: session.firstName ?? null,
    lastName: session.lastName ?? null,
    email: session.email ?? null,
  };
}
