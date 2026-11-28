import { insertCountryObservation, type PublicFormCountry } from "./country-observation";
import { ownerOneRecipientWriteCtes, hasCompleteOwnerOneContact } from "@/modules/applications/owner-one-recipient-write";
import {
  executeFullStandardAnswerWrite,
  getFullStandardPublicApplicationEligibilityCtes,
} from "./full-standard-current-answer-write";
import {
  getApplicationCurrentAnswers,
  hasApplicationCurrentAnswers,
} from "@/modules/applications/fiserv-current-answers";
import { fiservPacketDocumentReadinessCtes } from "./fiserv-packet-documents";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { sanitizeFiservPublicAutosaveData } from "@/modules/applications/fiserv-draft";
import {
  FullStandardPublicApplicationUnavailableError,
  type FullStandardPublicApplicationEligibilityTarget,
} from "@/modules/online-forms/full-standard-public-application-eligibility";

export { FullStandardPublicApplicationUnavailableError };

type FullStandardPublicApplicationSession = {
  id: string;
  autosaveData?: Record<string, unknown>;
  applicationDraftData?: unknown;
  signingWriteAuthority?: string | null;
  organizationId: string;
  individualPacketCompletionLinkId: string | null;
  sourceApplicationId: string | null;
  convertedApplicationId: string | null;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
};

type FullStandardPublicApplicationWriteDb = Pick<
  ReturnType<typeof getDb>,
  "execute" | "select" | "batch"
>;

type FullStandardRecipient = {
  firstName: string;
  lastName: string;
  email: string;
  signerTitle: string | null;
};

type CoupledWriteRow = {
  applicationId: string;
  signatureRequired: boolean;
  submittedAt: Date | string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getStringValue(value: Record<string, unknown>, key: string) {
  const candidate = value[key];

  return typeof candidate === "string" ? candidate.trim() : "";
}

function getRecipient({
  autosaveData,
}: {
  session: FullStandardPublicApplicationSession;
  autosaveData: Record<string, unknown>;
}): FullStandardRecipient | null {
  const owner =
    Array.isArray(autosaveData.owners) && isRecord(autosaveData.owners[0])
      ? autosaveData.owners[0]
      : {};
  return {
    firstName: getStringValue(owner, "firstName"),
    lastName: getStringValue(owner, "lastName"),
    email: getStringValue(owner, "email"),
    signerTitle: getStringValue(owner, "title") || null,
  };
}

function isCoupledWriteAssertionError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const candidate = error as { code?: string; cause?: unknown };

  return (
    candidate.code === "22012" || isCoupledWriteAssertionError(candidate.cause)
  );
}

function getEligibilityTarget(
  session: FullStandardPublicApplicationSession,
): FullStandardPublicApplicationEligibilityTarget | null {
  const applicationId = session.sourceApplicationId ?? session.convertedApplicationId;

  if (
    !applicationId ||
    !session.individualPacketCompletionLinkId ||
    !hasApplicationCurrentAnswers(session.applicationDraftData)
  ) {
    return null;
  }

  return {
    expectedSigningAuthority: session.signingWriteAuthority ?? undefined,
    organizationId: session.organizationId,
    applicationId,
    completionLinkId: session.individualPacketCompletionLinkId,
    publicSubmissionSessionId: session.id,
    ...(hasApplicationCurrentAnswers(session.applicationDraftData)
      ? { expectedApplicationDraftData: session.applicationDraftData as Record<string, unknown> }
      : {}),
  };
}

function getPrimaryRecipientEligibilityCtes() {
  return sql`
    locked_primary_recipient as materialized (
      select
        recipient.id,
        recipient.organization_id,
        recipient.application_id
      from application_recipients as recipient
      inner join eligible
        on eligible.primary_signer_recipient_id = recipient.id
       and eligible.application_id = recipient.application_id
       and eligible.organization_id = recipient.organization_id
      for update of recipient
    ),
    primary_recipient_eligible as materialized (
      select
        eligible.application_id,
        eligible.organization_id,
        eligible.completion_link_id,
        eligible.public_submission_session_id,
        eligible.packet_setup_id,
        eligible.signature_required,
        (select signature_added_at is not null from locked_packet_setup) as acquired,
        primary_recipient.id as recipient_id
      from eligible
      inner join locked_primary_recipient as primary_recipient
        on primary_recipient.id = eligible.primary_signer_recipient_id
       and primary_recipient.application_id = eligible.application_id
    )
  `;
}

function normalizeSubmittedAt(value: Date | string | null) {
  return typeof value === "string" ? new Date(value) : value;
}

/**
 * Updates the existing Full Standard Application, its authoritative primary
 * signer recipient, and the bound public session above the shared public write guard
 * eligibility boundary. The recipient lock follows the shared setup lock.
 */
export async function persistFullStandardPublicApplicationOwnerOne({
  database = getDb(),
  session,
  autosaveData,
  now,
  countryObservation,
}: {
  database?: FullStandardPublicApplicationWriteDb;
  session: FullStandardPublicApplicationSession;
  autosaveData: Record<string, unknown>;
  now: Date;
  countryObservation?: PublicFormCountry;
}) {
  const target = getEligibilityTarget(session);
  const recipient = getRecipient({ session, autosaveData });

  if (!target || !recipient) {
    throw new FullStandardPublicApplicationUnavailableError();
  }

  const draftData = {
    ...target.expectedApplicationDraftData,
    ...getApplicationCurrentAnswers(autosaveData),
  };
  const eligibilityCtes = getFullStandardPublicApplicationEligibilityCtes({
    ...target,
    expectedAutosaveData: session.autosaveData,
    requireApplicationSource: true,
  });
  const ownerIdentityCtes = ownerOneRecipientWriteCtes(recipient, now);
  let rows: Awaited<ReturnType<typeof executeFullStandardAnswerWrite<CoupledWriteRow>>>;

  try {
    rows = await executeFullStandardAnswerWrite<CoupledWriteRow>(
      database,
      target,
      sql`
      with ${eligibilityCtes},
      owner_write_target as materialized (select application_id, organization_id from eligible),
      ${ownerIdentityCtes},
      updated_application as (
        update applications as application
           set draft_data = ${JSON.stringify(draftData)}::jsonb,
               updated_at = ${now}
          from eligible
         where application.id = eligible.application_id
           and application.organization_id = ${target.organizationId}
           and application.archived_at is null
           and application.status in ('draft', 'in_progress')
           and exists (select 1 from owner_identity_written where application_id = application.id)
        returning application.id
      ),
      updated_session as (
        update public_submission_sessions as public_session
           set autosave_data = public_session.autosave_data,
               email = case when public_session.submitted_at is not null or not ${hasCompleteOwnerOneContact(recipient)} then public_session.email else ${recipient.email} end,
               last_seen_at = ${now},
               updated_at = ${now},
               status = case when public_session.submitted_at is not null then public_session.status else 'in_progress'::public_submission_session_status end
          from eligible, updated_application
         where public_session.id = eligible.public_submission_session_id
           and public_session.organization_id = ${target.organizationId}
           and public_session.individual_packet_completion_link_id = ${target.completionLinkId}
           -- Exact session eligibility (including acquired historical submission) is already locked above.
        returning public_session.id
      ),
      country_observation as materialized (
        ${insertCountryObservation(target, countryObservation, "save", sql`updated_session`, sql`${now}::timestamptz`, sql`'save:' || ${target.publicSubmissionSessionId} || ':' || ${now}::timestamptz::text`)}
      ),
      asserted as (
        select 1 / case
          when (select count(*) from eligible) = 0 then 1
          else
            (select count(*)::integer from updated_application) *
            (select count(*)::integer from owner_identity_written) *
            (select count(*)::integer from updated_session)
        end as complete
      )
      select
        eligible.application_id as "applicationId",
        eligible.signature_required as "signatureRequired",
        null::timestamptz as "submittedAt"
      from eligible,
           updated_application,
           updated_session,
           asserted
      where asserted.complete = 1 and (select count(*) from country_observation) >= 0
    `,
      true,
    );
  } catch (error) {
    if (isCoupledWriteAssertionError(error)) {
      throw new FullStandardPublicApplicationUnavailableError();
    }

    throw error;
  }

  if (rows.rows.length !== 1) {
    throw new FullStandardPublicApplicationUnavailableError();
  }

  return { applicationId: target.applicationId, signingWriteAuthority: rows.signingWriteAuthority };
}

export async function persistFullStandardPublicApplicationCompletion({
  database = getDb(),
  session,
  autosaveData,
  now,
  countryObservation,
}: {
  database?: FullStandardPublicApplicationWriteDb;
  session: FullStandardPublicApplicationSession;
  autosaveData: Record<string, unknown>;
  now: Date;
  countryObservation?: PublicFormCountry;
}) {
  const target = getEligibilityTarget(session);
  const recipient = getRecipient({
    session,
    autosaveData: target?.expectedApplicationDraftData
      ? getApplicationCurrentAnswers(target.expectedApplicationDraftData)
      : autosaveData,
  });

  if (!target || !recipient) {
    throw new FullStandardPublicApplicationUnavailableError();
  }

  const draftData = target.expectedApplicationDraftData;
  const sessionAutosaveData = sanitizeFiservPublicAutosaveData({
    ...autosaveData,
    review: {
      acknowledged: true,
      acknowledgedAt: now.toISOString(),
      packetPackage: "fiserv",
      showReviewLinks: false,
      reviewedResources: [],
    },
  });
  const eligibilityCtes = getFullStandardPublicApplicationEligibilityCtes({
    ...target,
    expectedAutosaveData: session.autosaveData,
    requireApplicationSource: true,
  });
  const primaryRecipientCtes = getPrimaryRecipientEligibilityCtes();
  let rows: Awaited<ReturnType<typeof database.execute<CoupledWriteRow>>>;

  try {
    rows = await executeFullStandardAnswerWrite<CoupledWriteRow>(
      database,
      target,
      sql`
      with ${eligibilityCtes},
      ${primaryRecipientCtes},
      ${fiservPacketDocumentReadinessCtes(target, sql`primary_recipient_eligible`)},
      completion_eligible as materialized (
        select primary_recipient_eligible.*
        from primary_recipient_eligible
        inner join packet_documents_ready
          on packet_documents_ready.public_submission_session_id = primary_recipient_eligible.public_submission_session_id
        inner join locked_completion_link as completion_link
          on completion_link.id = primary_recipient_eligible.completion_link_id
        where primary_recipient_eligible.signature_required
          and (completion_link.setup_snapshot -> 'signatureRequired' = to_jsonb(primary_recipient_eligible.signature_required) or primary_recipient_eligible.acquired)
      ),
      updated_application as (
        update applications as application
           set draft_data = ${JSON.stringify(draftData)}::jsonb,
               status = case
                 when completion_eligible.signature_required
                   then 'in_progress'::application_status
                 else 'submitted'::application_status
               end,
               status_changed_at = case
                 when completion_eligible.signature_required then
                   case
                     when application.status = 'draft' then ${now}
                     else application.status_changed_at
                   end
                 else ${now}
               end,
               updated_at = ${now}
          from completion_eligible
         where application.id = completion_eligible.application_id
           and application.organization_id = ${target.organizationId}
           and application.archived_at is null
           and application.status in ('draft', 'in_progress')
        returning application.id
      ),
      updated_recipient as (
        update application_recipients as recipient_row
           set first_name = ${recipient.firstName},
               last_name = ${recipient.lastName},
               email = ${recipient.email},
               signer_title = ${recipient.signerTitle},
               updated_at = ${now}
          from completion_eligible, updated_application
         where recipient_row.id = completion_eligible.recipient_id
           and recipient_row.application_id = completion_eligible.application_id
           and recipient_row.organization_id = ${target.organizationId}
        returning recipient_row.id
      ),
      updated_session as (
        update public_submission_sessions as public_session
           set status = case
                 when public_session.submitted_at is not null then public_session.status
                 when completion_eligible.signature_required
                   then 'in_progress'::public_submission_session_status
                 else 'submitted'::public_submission_session_status
               end,
               submitted_at = case
                 when completion_eligible.signature_required
                   then public_session.submitted_at
                 else coalesce(public_session.submitted_at, ${now})
               end,
               converted_application_id = case
                 when completion_eligible.signature_required
                   then public_session.converted_application_id
                 else completion_eligible.application_id
               end,
               autosave_data = jsonb_set(public_session.autosave_data, case when completion_eligible.acquired then '{signedReview}'::text[] else '{review}'::text[] end, ${JSON.stringify(sessionAutosaveData.review)}::jsonb),
               email = case when public_session.submitted_at is not null then public_session.email else ${recipient.email} end,
               last_seen_at = ${now},
               updated_at = ${now}
          from completion_eligible, updated_application, updated_recipient
         where public_session.id = completion_eligible.public_submission_session_id
           and public_session.organization_id = ${target.organizationId}
           and public_session.individual_packet_completion_link_id = ${target.completionLinkId}
           -- Exact session eligibility (including acquired historical submission) is already locked above.
        returning public_session.submitted_at
      ),
      country_observation as materialized (
        ${insertCountryObservation(target, countryObservation, "save", sql`updated_session`, sql`${now}::timestamptz`, sql`'save:' || ${target.publicSubmissionSessionId} || ':' || ${now}::timestamptz::text`)}
      ),
      asserted as (
        select 1 / case
          when (select count(*) from completion_eligible) = 0 then 1
          else
            (select count(*)::integer from updated_application) *
            (select count(*)::integer from updated_recipient) *
            (select count(*)::integer from updated_session)
        end as complete
      )
      select
        completion_eligible.application_id as "applicationId",
        completion_eligible.signature_required as "signatureRequired",
        updated_session.submitted_at as "submittedAt"
      from completion_eligible,
           updated_application,
           updated_recipient,
           updated_session,
           asserted
      where asserted.complete = 1 and (select count(*) from country_observation) >= 0
    `,
    );
  } catch (error) {
    if (isCoupledWriteAssertionError(error)) {
      throw new FullStandardPublicApplicationUnavailableError();
    }

    throw error;
  }

  const [persisted] = rows.rows;

  if (persisted) {
    return {
      applicationId: target.applicationId,
      signatureRequired: persisted.signatureRequired,
      submittedTransitionOccurred: !persisted.signatureRequired,
      submittedAt: normalizeSubmittedAt(persisted.submittedAt),
    };
  }

  throw new FullStandardPublicApplicationUnavailableError();
}
