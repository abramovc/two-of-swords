import { insertCountryObservation, type PublicFormCountry } from "./country-observation";
import "server-only";

import { isDeepStrictEqual } from "node:util";
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { and, eq, sql } from "drizzle-orm";
import * as schema from "@/db/schema";
import { getApplicationCurrentAnswers } from "@/modules/applications/fiserv-current-answers";
import { getApplicationSubmissionOccurrence } from "@/modules/applications/submission-occurrence";
import { getAcceptedFiservExecutionExistsSql } from "@/modules/applications/fiserv-accepted-execution-authority";
import { getCanonicalSubmissionCompletionError } from "./canonical-submission-readiness";
import { fiservPacketDocumentReadinessCtes } from "./fiserv-packet-documents";
import {
  getFullStandardPublicApplicationEligibilityCtes,
  FullStandardPublicApplicationUnavailableError,
  type FullStandardPublicApplicationEligibilityTarget,
} from "./full-standard-public-application-eligibility";

type SubmissionDb = ReturnType<typeof drizzle<typeof schema>>;
type SubmissionTransaction = Parameters<
  Parameters<SubmissionDb["transaction"]>[0]
>[0];
type SubmissionInput = {
  countryObservation?: PublicFormCountry;
  target: FullStandardPublicApplicationEligibilityTarget;
  reviewedAnswers: Record<string, unknown> | null;
  completionTokenHash: string;
  acknowledged: boolean;
};

/** Caller owns the transaction. Exported for independent pinned-actor proof. */
export async function acceptCanonicalSubmissionInTransaction(
  db: SubmissionTransaction,
  input: SubmissionInput,
) {
  const { target } = input;
  // A separate statement is essential: after waiting, subsequent reads see the
  // preceding writer's commit, including inserts into protected/document tables.
  await db.execute(sql`select id from applications where id = ${target.applicationId}
    and organization_id = ${target.organizationId} for update`);
  const access = getFullStandardPublicApplicationEligibilityCtes(
    {
      organizationId: target.organizationId,
      applicationId: target.applicationId,
      completionLinkId: target.completionLinkId,
      publicSubmissionSessionId: target.publicSubmissionSessionId,
      submissionRead: true,
    },
    sql`not ${getAcceptedFiservExecutionExistsSql(target)}
    and not exists (select 1 from application_signing_input_snapshots snapshot
      where snapshot.application_id = application.id and snapshot.organization_id = application.organization_id
        and snapshot.status in ('active', 'building'))
    and public_session.online_application_form_id is null
    and public_session.form_snapshot -> 'signatureRequired' = 'false'::jsonb
    and completion_link.token_hash = ${input.completionTokenHash}`,
  );
  const result = await db.execute<{
    draft: Record<string, unknown>;
  }>(sql`with ${access}
    select application.draft_data as draft
    from eligible join locked_application application on application.id = eligible.application_id`);
  const row = result.rows[0];
  if (!row) throw new FullStandardPublicApplicationUnavailableError();
  // Query through Drizzle for typed camelCase fields; the access CTE retains locks.
  const [session] = await db
    .select()
    .from(schema.publicSubmissionSessions)
    .where(
      eq(schema.publicSubmissionSessions.id, target.publicSubmissionSessionId),
    );
  const occurrence = getApplicationSubmissionOccurrence(
    target.applicationId,
    session,
  );
  if (occurrence) return { occurrence, accepted: false };
  if (
    session.submittedAt ||
    session.convertedApplicationId ||
    !["email_captured", "in_progress"].includes(session.status)
  )
    throw new FullStandardPublicApplicationUnavailableError();
  if (!input.acknowledged)
    return {
      error:
        "Confirm that you have reviewed the application before submitting.",
    };
  const draft = getApplicationCurrentAnswers(row.draft);
  if (
    !input.reviewedAnswers ||
    !isDeepStrictEqual(
      draft,
      getApplicationCurrentAnswers(input.reviewedAnswers),
    )
  )
    return {
      error:
        "Application details changed. Reload and review the current values before continuing.",
    };

  const [recipient] = await db
    .select()
    .from(schema.applicationRecipients)
    .innerJoin(
      schema.applicationPacketSetups,
      and(
        eq(
          schema.applicationPacketSetups.primarySignerRecipientId,
          schema.applicationRecipients.id,
        ),
        eq(schema.applicationPacketSetups.applicationId, target.applicationId),
        eq(
          schema.applicationPacketSetups.organizationId,
          target.organizationId,
        ),
      ),
    )
    .where(
      and(
        eq(schema.applicationRecipients.applicationId, target.applicationId),
        eq(schema.applicationRecipients.organizationId, target.organizationId),
      ),
    )
    .for("update", { of: schema.applicationRecipients });
  if (!recipient) throw new FullStandardPublicApplicationUnavailableError();
  const bank = await db
    .select({ id: schema.publicSubmissionBankAccounts.id })
    .from(schema.publicSubmissionBankAccounts)
    .where(
      and(
        eq(
          schema.publicSubmissionBankAccounts.organizationId,
          target.organizationId,
        ),
        eq(
          schema.publicSubmissionBankAccounts.publicSubmissionSessionId,
          session.id,
        ),
        eq(
          schema.publicSubmissionBankAccounts.purpose,
          "deposits_and_withdrawals",
        ),
      ),
    )
    .for("update");
  const ownerFields = await db
    .select({ field: schema.publicSubmissionOwnerIdentityRecords.fieldKey })
    .from(schema.publicSubmissionOwnerIdentityRecords)
    .where(
      and(
        eq(
          schema.publicSubmissionOwnerIdentityRecords.organizationId,
          target.organizationId,
        ),
        eq(
          schema.publicSubmissionOwnerIdentityRecords.publicSubmissionSessionId,
          session.id,
        ),
        eq(schema.publicSubmissionOwnerIdentityRecords.ownerIndex, 0),
      ),
    )
    .for("update");
  const error = getCanonicalSubmissionCompletionError({
    draft,
    ownerFields: ownerFields.map((row) => row.field),
    hasBank: bank.length === 1,
  });
  if (error) return { error };
  const documents =
    await db.execute(sql`with eligible as (select ${session.id}::uuid as public_submission_session_id),
    ${fiservPacketDocumentReadinessCtes(target, sql`eligible`)} select * from packet_documents_ready`);
  if (!documents.rows.length)
    return {
      error:
        "Upload the required documents before submitting, or reload if document access changed.",
    };
  // Recheck time-based access immediately before writing, with the same locked
  // authority; a slow validation cannot extend an expired grant.
  const currentAccess = await db.execute(
    sql`with ${access} select * from eligible`,
  );
  if (!currentAccess.rows.length)
    throw new FullStandardPublicApplicationUnavailableError();
  const [{ acceptedAt }] = (
    await db.execute<{ acceptedAt: string }>(
      sql`select clock_timestamp() as "acceptedAt"`,
    )
  ).rows;
  const now = new Date(acceptedAt);
  const owner = draft.owners[0];
  await db
    .update(schema.applicationRecipients)
    .set({
      firstName: owner.firstName,
      lastName: owner.lastName,
      email: owner.email,
      signerTitle: owner.title || null,
      updatedAt: now,
    })
    .where(
      eq(schema.applicationRecipients.id, recipient.application_recipients.id),
    );
  await db
    .update(schema.applications)
    .set({
      status: sql`case when status in ('draft', 'in_progress') then 'submitted'::application_status else status end`,
      statusChangedAt: sql`case when status in ('draft', 'in_progress') then ${now} else status_changed_at end`,
      updatedAt: now,
    })
    .where(eq(schema.applications.id, target.applicationId));
  const [accepted] = await db
    .update(schema.publicSubmissionSessions)
    .set({
      status: "submitted",
      submittedAt: now,
      convertedApplicationId: target.applicationId,
      firstName: owner.firstName,
      lastName: owner.lastName,
      email: owner.email,
      // A one-time safe historical snapshot, never a competing current-answer source.
      autosaveData: {
        ...draft,
        review: {
          acknowledged: true,
          acknowledgedAt: now.toISOString(),
          packetPackage: "fiserv",
          showReviewLinks: false,
          reviewedResources: [],
        },
      },
      updatedAt: now,
      lastSeenAt: now,
    })
    .where(eq(schema.publicSubmissionSessions.id, session.id))
    .returning();
  await db.execute(insertCountryObservation(target, input.countryObservation, "submission", sql`(select 1) accepted`, sql`${now}::timestamptz`, sql`'submission:' || ${session.id}`));
  return {
    occurrence: getApplicationSubmissionOccurrence(
      target.applicationId,
      accepted,
    )!,
    accepted: true,
  };
}

export async function acceptCanonicalSubmission(input: SubmissionInput) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  pool.on("error", () => undefined);
  try {
    return await drizzle(pool, { schema }).transaction((db) =>
      acceptCanonicalSubmissionInTransaction(db, input),
    );
  } finally {
    await pool.end();
  }
}
