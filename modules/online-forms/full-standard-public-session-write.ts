import { insertCountryObservation, type PublicFormCountry } from "./country-observation";
import {
  executeFullStandardAnswerWrite,
  getFullStandardPublicApplicationEligibilityCtes,
} from "./full-standard-current-answer-write";
import { getApplicationCurrentAnswers } from "@/modules/applications/fiserv-current-answers";
import { acquiredApplicationSql } from "@/modules/applications/signature-acquisition-contract";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import {
  FULL_STANDARD_PUBLIC_APPLICATION_UNAVAILABLE,
  type FullStandardPublicApplicationEligibilityTarget,
  type FullStandardPublicApplicationUnavailableResult,
  type FullStandardPublicApplicationWriteDb,
} from "@/modules/online-forms/full-standard-public-application-eligibility";

export type FullStandardPublicSessionMutation =
  | {
      kind: "email_touch";
      email: string;
    }
  | {
      kind: "progress_save";
      autosaveData: Record<string, unknown>;
    };

export type FullStandardPublicSessionMutationResult =
  | {
      ok: true;
      session: {
        id: string;
        status: string;
        email: string | null;
        autosaveData: Record<string, unknown>;
        lastSeenAt: Date | string | null;
        updatedAt: Date | string;
      };
    }
  | FullStandardPublicApplicationUnavailableResult;

type MutatedSessionRow = {
  id: string;
  status: string;
  email: string | null;
  autosaveData: Record<string, unknown>;
  lastSeenAt: Date | string | null;
  updatedAt: Date | string;
};

export async function mutateWritableFullStandardPublicSession({
  database = getDb(),
  target,
  mutation,
  expectedAutosaveData,
  countryObservation,
}: {
  database?: FullStandardPublicApplicationWriteDb;
  target: FullStandardPublicApplicationEligibilityTarget;
  mutation: FullStandardPublicSessionMutation;
  expectedAutosaveData?: Record<string, unknown>;
  countryObservation?: PublicFormCountry;
}): Promise<FullStandardPublicSessionMutationResult> {
  if (
    (mutation.kind !== "email_touch" && mutation.kind !== "progress_save") ||
    target.expectedApplicationDraftData === undefined
  )
    return FULL_STANDARD_PUBLIC_APPLICATION_UNAVAILABLE;
  const nextDraft =
    mutation.kind === "progress_save"
      ? {
          ...target.expectedApplicationDraftData,
          ...getApplicationCurrentAnswers(mutation.autosaveData),
        }
      : null;
  const eligibilityCtes = getFullStandardPublicApplicationEligibilityCtes({
    ...target,
    expectedAutosaveData,
    requireApplicationSource: mutation.kind !== "email_touch",
  });
  const updateValues =
    mutation.kind === "email_touch"
      ? sql`
            email = case when public_session.submitted_at is not null then public_session.email else ${mutation.email} end,
            status = public_session.status,
            last_seen_at = clock_timestamp(),
            updated_at = clock_timestamp()
          `
      : sql`
            autosave_data = public_session.autosave_data,
            status = case when public_session.submitted_at is not null then public_session.status else 'in_progress'::public_submission_session_status end,
            last_seen_at = clock_timestamp(),
            updated_at = clock_timestamp()
          `;

  const result = await executeFullStandardAnswerWrite<MutatedSessionRow>(
    database,
    target,
    sql`
    with ${eligibilityCtes},
    updated_application as (
      update applications as application
      set draft_data = ${JSON.stringify(nextDraft)}::jsonb, updated_at = clock_timestamp()
      from eligible
      where ${nextDraft !== null} and application.id = eligible.application_id
      returning application.id
    ),
    updated_session as (
      update public_submission_sessions as public_session
         set ${updateValues}
        from eligible
       where public_session.id = eligible.public_submission_session_id
         and public_session.organization_id = ${target.organizationId}

         and (${nextDraft === null} or exists (select 1 from updated_application))
      returning
        public_session.id,
        public_session.status::text as status,
        public_session.email,
        -- Match the current-session reader's outstanding acquired Review projection.
        -- Accepted signing is excluded by the existing ordinary-write eligibility.
        case when ${nextDraft !== null} and ${acquiredApplicationSql(sql`${target.applicationId}`)}
          then jsonb_build_object('review', public_session.autosave_data -> 'signedReview')
          else public_session.autosave_data end as "autosaveData",
        public_session.last_seen_at as "lastSeenAt",
        public_session.updated_at as "updatedAt"
    )
    , country_observation as materialized (
      ${insertCountryObservation(target, countryObservation, "save", sql`updated_session`, sql`updated_session."updatedAt"`, sql`'save:' || ${target.publicSubmissionSessionId} || ':' || updated_session."updatedAt"::text`)}
    )
    select * from updated_session where (select count(*) from country_observation) >= 0
  `,
    mutation.kind === "progress_save",
  );
  const [session] = result.rows;

  if (!session) {
    return FULL_STANDARD_PUBLIC_APPLICATION_UNAVAILABLE;
  }

  return {
    ok: true,
    session: nextDraft
      ? {
          ...session,
          autosaveData: {
            ...getApplicationCurrentAnswers(nextDraft, session.autosaveData),
            signingWriteAuthority: result.signingWriteAuthority,
          },
        }
      : session,
  };
}
