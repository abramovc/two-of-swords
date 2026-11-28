import "server-only";

import { sql, type SQL } from "drizzle-orm";

import { getDb } from "@/db/client";
import type {
  JourneyEvidence,
  JourneyResidual,
  JourneyStage,
  RecordedJourneyFamily,
  SoftwareIntelligenceJourneys,
  SoftwareIntelligenceSourceResult,
} from "@/modules/software-intelligence/contracts";
import {
  createCachedSourceReader,
  readUncachedSource,
  SoftwareIntelligenceSourceError,
} from "@/modules/software-intelligence/source-state.server";

const EVIDENCE_LIMIT = 25;

type CountRow = Record<string, string | number | null> & { asOf: string | Date };
type EvidenceRow = {
  id: string;
  residualKey: string;
  applicationId: string | null;
  externalReference: string | null;
  applicationDisplayName: string | null;
  fallbackLabel: string;
  status: string;
  occurredAt: string | Date;
  initiatedBy: string | null;
  destination: string | null;
  totalRows: string | number;
};

type RuntimeDb = {
  execute<TRow extends Record<string, unknown>>(
    query: SQL,
  ): PromiseLike<{ rows: TRow[] }>;
};

type FamilyQueries = {
  key: RecordedJourneyFamily["key"];
  label: string;
  aggregate: SQL;
  evidence: SQL;
  normalize: (count: CountRow, evidence: EvidenceRow[]) => RecordedJourneyFamily;
};

function numeric(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function iso(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return date.toISOString();
}

function applicationLabel(row: EvidenceRow) {
  const candidate = row.applicationDisplayName?.trim();
  if (candidate) return candidate;
  const reference = row.externalReference?.trim();
  return reference && !reference.startsWith("public-session:")
    ? reference
    : row.fallbackLabel;
}

function evidence(rows: EvidenceRow[]) {
  return rows.slice(0, EVIDENCE_LIMIT).map<JourneyEvidence>((row) => ({
    id: row.id,
    residualKey: row.residualKey,
    applicationId: row.applicationId,
    label: applicationLabel(row),
    status: row.status,
    occurredAt: iso(row.occurredAt),
    initiatedBy: row.initiatedBy,
    destination:
      row.destination ??
      (row.applicationId ? `/applications/${row.applicationId}` : null),
  }));
}

function stage(key: string, label: string, row: CountRow): JourneyStage {
  return {
    key,
    label,
    current: numeric(row[`${key}Current`]),
    previous: numeric(row[`${key}Previous`]),
  };
}

function residual(key: string, label: string, row: CountRow): JourneyResidual {
  return {
    key,
    label,
    current: numeric(row[`${key}Current`]),
    previous: numeric(row[`${key}Previous`]),
  };
}

function applicationsQueries(organizationId: string): FamilyQueries {
  const cohort = sql`
    select
      application.id,
      application.created_at,
      exists (
        select 1 from individual_packet_completion_links as completion_link
        where completion_link.organization_id = application.organization_id
          and completion_link.application_id = application.id
      ) as packet_linked,
      exists (
        select 1 from individual_packet_completion_links as completion_link
        where completion_link.organization_id = application.organization_id
          and completion_link.application_id = application.id
          and completion_link.last_opened_at is not null
      ) as packet_opened,
      exists (
        select 1
        from public_submission_sessions as submission_session
        join individual_packet_completion_links as completion_link
          on completion_link.id = submission_session.individual_packet_completion_link_id
         and completion_link.organization_id = submission_session.organization_id
        where submission_session.organization_id = application.organization_id
          and completion_link.application_id = application.id
      ) as session_started,
      exists (
        select 1
        from public_submission_sessions as submission_session
        join individual_packet_completion_links as completion_link
          on completion_link.id = submission_session.individual_packet_completion_link_id
         and completion_link.organization_id = submission_session.organization_id
        where submission_session.organization_id = application.organization_id
          and completion_link.application_id = application.id
          and submission_session.submitted_at is not null
      ) as recipient_submitted
    from applications as application
    where application.organization_id = ${organizationId}
      and application.archived_at is null
      and application.created_at >= now() - interval '60 days'
      and not exists (
        select 1 from public_submission_sessions as source_session
        where source_session.organization_id = application.organization_id
          and source_session.converted_application_id = application.id
          and source_session.online_application_form_id is not null
      )
  `;

  return {
    key: "applications",
    label: "Internally initiated Applications",
    aggregate: sql`
      with cohort as (${cohort})
      select
        now() as "asOf",
        count(*) filter (where created_at >= now() - interval '30 days') as "createdCurrent",
        count(*) filter (where created_at < now() - interval '30 days') as "createdPrevious",
        count(*) filter (where created_at >= now() - interval '30 days' and packet_linked) as "linkedCurrent",
        count(*) filter (where created_at < now() - interval '30 days' and packet_linked) as "linkedPrevious",
        count(*) filter (where created_at >= now() - interval '30 days' and packet_opened) as "openedCurrent",
        count(*) filter (where created_at < now() - interval '30 days' and packet_opened) as "openedPrevious",
        count(*) filter (where created_at >= now() - interval '30 days' and session_started) as "startedCurrent",
        count(*) filter (where created_at < now() - interval '30 days' and session_started) as "startedPrevious",
        count(*) filter (where created_at >= now() - interval '30 days' and recipient_submitted) as "submittedCurrent",
        count(*) filter (where created_at < now() - interval '30 days' and recipient_submitted) as "submittedPrevious",
        count(*) filter (where created_at >= now() - interval '30 days' and not packet_linked) as "notLinkedCurrent",
        count(*) filter (where created_at < now() - interval '30 days' and not packet_linked) as "notLinkedPrevious",
        count(*) filter (where created_at >= now() - interval '30 days' and packet_linked and not packet_opened) as "notOpenedCurrent",
        count(*) filter (where created_at < now() - interval '30 days' and packet_linked and not packet_opened) as "notOpenedPrevious",
        count(*) filter (where created_at >= now() - interval '30 days' and packet_opened and not session_started) as "notStartedCurrent",
        count(*) filter (where created_at < now() - interval '30 days' and packet_opened and not session_started) as "notStartedPrevious",
        count(*) filter (where created_at >= now() - interval '30 days' and session_started and not recipient_submitted) as "notSubmittedCurrent",
        count(*) filter (where created_at < now() - interval '30 days' and session_started and not recipient_submitted) as "notSubmittedPrevious"
      from cohort
    `,
    evidence: sql`
      with cohort as (${cohort})
      select
        'application:' || application.id::text as id,
        case
          when not cohort.packet_linked then 'notLinked'
          when cohort.packet_linked and not cohort.packet_opened then 'notOpened'
          when cohort.packet_opened and not cohort.session_started then 'notStarted'
          else 'notSubmitted'
        end as "residualKey",
        application.id as "applicationId",
        application.external_reference as "externalReference",
        coalesce(
          nullif(btrim(merchant.display_name), ''),
          nullif(btrim(merchant.dba_name), ''),
          nullif(btrim(merchant.legal_name), ''),
          nullif(btrim(application.draft_data -> 'business' ->> 'dba'), ''),
          nullif(btrim(application.draft_data -> 'business' ->> 'dbaName'), ''),
          nullif(btrim(application.draft_data -> 'business' ->> 'legalName'), '')
        ) as "applicationDisplayName",
        'Application' as "fallbackLabel",
        application.status::text as status,
        application.created_at as "occurredAt",
        creator.name as "initiatedBy",
        null::text as destination,
        count(*) over () as "totalRows"
      from cohort
      join applications as application on application.id = cohort.id
      left join merchants as merchant
        on merchant.id = application.merchant_id
       and merchant.organization_id = application.organization_id
      left join users as creator on creator.id = application.created_by_user_id
      where cohort.created_at >= now() - interval '30 days'
        and not cohort.recipient_submitted
      order by application.created_at desc, application.id
      limit ${EVIDENCE_LIMIT}
    `,
    normalize: (row, evidenceRows) => ({
      key: "applications",
      label: "Internally initiated Applications",
      cohortWindow: "30d",
      stages: [
        stage("created", "Created", row),
        stage("linked", "Packet Linked", row),
        stage("opened", "Opened", row),
        stage("started", "Session Started", row),
        stage("submitted", "Recipient Submitted", row),
      ],
      residuals: [
        residual("notLinked", "Not yet linked", row),
        residual("notOpened", "Linked, not yet opened", row),
        residual("notStarted", "Opened, session not yet started", row),
        residual("notSubmitted", "Started, not yet submitted", row),
      ],
      fallout: [],
      evidence: evidence(evidenceRows),
      evidenceLimit: EVIDENCE_LIMIT,
      evidenceTruncated: numeric(evidenceRows[0]?.totalRows) > EVIDENCE_LIMIT,
    }),
  };
}

function onlineFormsQueries(organizationId: string): FamilyQueries {
  const cohort = sql`
    select
      submission_session.id,
      submission_session.created_at,
      submission_session.online_application_form_id,
      submission_session.converted_application_id,
      submission_session.status,
      submission_session.autosave_data,
      submission_session.converted_application_id is not null as application_created,
      submission_session.submitted_at is not null as submitted
    from public_submission_sessions as submission_session
    where submission_session.organization_id = ${organizationId}
      and submission_session.online_application_form_id is not null
      and submission_session.created_at >= now() - interval '60 days'
      and (
        submission_session.converted_application_id is null
        or exists (
          select 1
          from applications as converted_application
          where converted_application.id = submission_session.converted_application_id
            and converted_application.organization_id = submission_session.organization_id
            and converted_application.archived_at is null
        )
      )
  `;
  return {
    key: "online_forms",
    label: "Online Forms",
    aggregate: sql`
      with cohort as (${cohort})
      select
        now() as "asOf",
        count(*) filter (where created_at >= now() - interval '30 days') as "startedCurrent",
        count(*) filter (where created_at < now() - interval '30 days') as "startedPrevious",
        count(*) filter (where created_at >= now() - interval '30 days' and application_created) as "createdCurrent",
        count(*) filter (where created_at < now() - interval '30 days' and application_created) as "createdPrevious",
        count(*) filter (where created_at >= now() - interval '30 days' and submitted) as "submittedCurrent",
        count(*) filter (where created_at < now() - interval '30 days' and submitted) as "submittedPrevious",
        count(*) filter (where created_at >= now() - interval '30 days' and not application_created) as "notCreatedCurrent",
        count(*) filter (where created_at < now() - interval '30 days' and not application_created) as "notCreatedPrevious",
        count(*) filter (where created_at >= now() - interval '30 days' and application_created and not submitted) as "notSubmittedCurrent",
        count(*) filter (where created_at < now() - interval '30 days' and application_created and not submitted) as "notSubmittedPrevious"
      from cohort
    `,
    evidence: sql`
      with cohort as (${cohort})
      select
        'online-form-session:' || cohort.id::text as id,
        case when not cohort.application_created then 'notCreated' else 'notSubmitted' end as "residualKey",
        application.id as "applicationId",
        application.external_reference as "externalReference",
        coalesce(
          nullif(btrim(merchant.display_name), ''),
          nullif(btrim(merchant.dba_name), ''),
          nullif(btrim(merchant.legal_name), ''),
          nullif(btrim(application.draft_data -> 'business' ->> 'dba'), ''),
          nullif(btrim(application.draft_data -> 'business' ->> 'dbaName'), ''),
          nullif(btrim(application.draft_data -> 'business' ->> 'legalName'), ''),
          nullif(btrim(cohort.autosave_data -> 'business' ->> 'dba'), ''),
          nullif(btrim(cohort.autosave_data -> 'business' ->> 'dbaName'), ''),
          nullif(btrim(cohort.autosave_data -> 'business' ->> 'legalName'), '')
        ) as "applicationDisplayName",
        'Online Form session' as "fallbackLabel",
        cohort.status::text as status,
        cohort.created_at as "occurredAt",
        null::text as "initiatedBy",
        case
          when application.id is not null then '/applications/' || application.id::text
          when cohort.online_application_form_id is not null then '/online-forms/' || cohort.online_application_form_id::text
          else null
        end as destination,
        count(*) over () as "totalRows"
      from cohort
      left join applications as application
        on application.id = cohort.converted_application_id
       and application.organization_id = ${organizationId}
      left join merchants as merchant
        on merchant.id = application.merchant_id
       and merchant.organization_id = application.organization_id
      where cohort.created_at >= now() - interval '30 days'
        and not cohort.submitted
      order by cohort.created_at desc, cohort.id
      limit ${EVIDENCE_LIMIT}
    `,
    normalize: (row, evidenceRows) => ({
      key: "online_forms",
      label: "Online Forms",
      cohortWindow: "30d",
      stages: [
        stage("started", "Started", row),
        stage("created", "Application created", row),
        stage("submitted", "Submitted", row),
      ],
      residuals: [
        residual("notCreated", "Started, no Application created", row),
        residual("notSubmitted", "Application created, not yet submitted", row),
      ],
      fallout: [],
      evidence: evidence(evidenceRows),
      evidenceLimit: EVIDENCE_LIMIT,
      evidenceTruncated: numeric(evidenceRows[0]?.totalRows) > EVIDENCE_LIMIT,
    }),
  };
}

function documentRequestsQueries(organizationId: string): FamilyQueries {
  const cohort = sql`
    select
      request_round.id,
      request_round.application_id,
      request_round.activated_at,
      request_round.status,
      request_round.created_by_user_id,
      exists (
        select 1 from public_submission_documents as submission_document
        where submission_document.organization_id = request_round.organization_id
          and submission_document.document_request_round_id = request_round.id
          and submission_document.status = 'uploaded'
          and submission_document.deleted_at is null
      ) as document_uploaded,
      request_round.submitted_at is not null as submitted
    from document_request_rounds as request_round
    join applications as owning_application
      on owning_application.id = request_round.application_id
     and owning_application.organization_id = request_round.organization_id
     and owning_application.archived_at is null
    where request_round.organization_id = ${organizationId}
      and request_round.activated_at is not null
      and request_round.activated_at >= now() - interval '60 days'
  `;
  return {
    key: "document_requests",
    label: "Document Requests",
    aggregate: sql`
      with cohort as (${cohort})
      select
        now() as "asOf",
        count(*) filter (where activated_at >= now() - interval '30 days') as "activatedCurrent",
        count(*) filter (where activated_at < now() - interval '30 days') as "activatedPrevious",
        count(*) filter (where activated_at >= now() - interval '30 days' and document_uploaded) as "uploadedCurrent",
        count(*) filter (where activated_at < now() - interval '30 days' and document_uploaded) as "uploadedPrevious",
        count(*) filter (where activated_at >= now() - interval '30 days' and submitted) as "submittedCurrent",
        count(*) filter (where activated_at < now() - interval '30 days' and submitted) as "submittedPrevious",
        count(*) filter (where activated_at >= now() - interval '30 days' and not document_uploaded) as "notUploadedCurrent",
        count(*) filter (where activated_at < now() - interval '30 days' and not document_uploaded) as "notUploadedPrevious",
        count(*) filter (where activated_at >= now() - interval '30 days' and document_uploaded and not submitted) as "notSubmittedCurrent",
        count(*) filter (where activated_at < now() - interval '30 days' and document_uploaded and not submitted) as "notSubmittedPrevious"
      from cohort
    `,
    evidence: sql`
      with cohort as (${cohort})
      select
        'document-request:' || cohort.id::text as id,
        case when not cohort.document_uploaded then 'notUploaded' else 'notSubmitted' end as "residualKey",
        application.id as "applicationId",
        application.external_reference as "externalReference",
        coalesce(
          nullif(btrim(merchant.display_name), ''),
          nullif(btrim(merchant.dba_name), ''),
          nullif(btrim(merchant.legal_name), ''),
          nullif(btrim(application.draft_data -> 'business' ->> 'dba'), ''),
          nullif(btrim(application.draft_data -> 'business' ->> 'dbaName'), ''),
          nullif(btrim(application.draft_data -> 'business' ->> 'legalName'), '')
        ) as "applicationDisplayName",
        'Application' as "fallbackLabel",
        cohort.status::text as status,
        cohort.activated_at as "occurredAt",
        creator.name as "initiatedBy",
        null::text as destination,
        count(*) over () as "totalRows"
      from cohort
      join applications as application
        on application.id = cohort.application_id
       and application.organization_id = ${organizationId}
      left join merchants as merchant
        on merchant.id = application.merchant_id
       and merchant.organization_id = application.organization_id
      left join users as creator on creator.id = cohort.created_by_user_id
      where cohort.activated_at >= now() - interval '30 days'
        and not cohort.submitted
      order by cohort.activated_at desc, cohort.id
      limit ${EVIDENCE_LIMIT}
    `,
    normalize: (row, evidenceRows) => ({
      key: "document_requests",
      label: "Document Requests",
      cohortWindow: "30d",
      stages: [
        stage("activated", "Activated", row),
        stage("uploaded", "Document Uploaded", row),
        stage("submitted", "Submitted", row),
      ],
      residuals: [
        residual("notUploaded", "Activated, no document uploaded", row),
        residual("notSubmitted", "Document uploaded, not yet submitted", row),
      ],
      fallout: [],
      evidence: evidence(evidenceRows),
      evidenceLimit: EVIDENCE_LIMIT,
      evidenceTruncated: numeric(evidenceRows[0]?.totalRows) > EVIDENCE_LIMIT,
    }),
  };
}

function signingQueries(organizationId: string): FamilyQueries {
  const cohort = sql`
    select
      ceremony.id,
      ceremony.application_id,
      ceremony.completed_at,
      ceremony.status,
      exists (
        select 1
        from application_finalization_attempts as attempt
        join application_final_artifact_versions as artifact_version
          on artifact_version.id = attempt.artifact_version_id
         and artifact_version.organization_id = attempt.organization_id
         and artifact_version.application_id = attempt.application_id
        where attempt.organization_id = ceremony.organization_id
          and artifact_version.signing_ceremony_id = ceremony.id
          and attempt.started_at >= ceremony.completed_at
      ) as finalization_started,
      exists (
        select 1
        from application_finalization_attempts as attempt
        join application_final_artifact_versions as artifact_version
          on artifact_version.id = attempt.artifact_version_id
         and artifact_version.organization_id = attempt.organization_id
         and artifact_version.application_id = attempt.application_id
        where attempt.organization_id = ceremony.organization_id
          and artifact_version.signing_ceremony_id = ceremony.id
          and attempt.status = 'succeeded'
          and attempt.started_at >= ceremony.completed_at
      ) as finalized,
      exists (
        select 1
        from application_finalization_attempts as attempt
        join application_final_artifact_versions as artifact_version
          on artifact_version.id = attempt.artifact_version_id
         and artifact_version.organization_id = attempt.organization_id
         and artifact_version.application_id = attempt.application_id
        where attempt.organization_id = ceremony.organization_id
          and artifact_version.signing_ceremony_id = ceremony.id
          and attempt.status = 'failed'
          and attempt.started_at >= ceremony.completed_at
      ) as had_failure,
      (
        select count(*)
        from application_finalization_attempts as attempt
        join application_final_artifact_versions as artifact_version
          on artifact_version.id = attempt.artifact_version_id
         and artifact_version.organization_id = attempt.organization_id
         and artifact_version.application_id = attempt.application_id
        where attempt.organization_id = ceremony.organization_id
          and artifact_version.signing_ceremony_id = ceremony.id
          and attempt.status = 'failed'
          and attempt.started_at >= ceremony.completed_at
      ) as failed_attempts,
      (
        select count(*)
        from application_finalization_attempts as attempt
        join application_final_artifact_versions as artifact_version
          on artifact_version.id = attempt.artifact_version_id
         and artifact_version.organization_id = attempt.organization_id
         and artifact_version.application_id = attempt.application_id
        where attempt.organization_id = ceremony.organization_id
          and artifact_version.signing_ceremony_id = ceremony.id
          and attempt.attempt_number > 1
          and attempt.started_at >= ceremony.completed_at
      ) as retry_attempts
    from application_signing_ceremonies as ceremony
    join applications as owning_application
      on owning_application.id = ceremony.application_id
     and owning_application.organization_id = ceremony.organization_id
     and owning_application.archived_at is null
    where ceremony.organization_id = ${organizationId}
      and ceremony.is_synthetic_fixture = false
      and ceremony.completed_at >= now() - interval '60 days'
  `;
  return {
    key: "signing",
    label: "Signing",
    aggregate: sql`
      with cohort as (${cohort})
      select
        now() as "asOf",
        count(*) filter (where completed_at >= now() - interval '30 days') as "signedCurrent",
        count(*) filter (where completed_at < now() - interval '30 days') as "signedPrevious",
        count(*) filter (where completed_at >= now() - interval '30 days' and finalization_started) as "startedCurrent",
        count(*) filter (where completed_at < now() - interval '30 days' and finalization_started) as "startedPrevious",
        count(*) filter (where completed_at >= now() - interval '30 days' and finalized) as "finalizedCurrent",
        count(*) filter (where completed_at < now() - interval '30 days' and finalized) as "finalizedPrevious",
        count(*) filter (where completed_at >= now() - interval '30 days' and not finalization_started) as "notStartedCurrent",
        count(*) filter (where completed_at < now() - interval '30 days' and not finalization_started) as "notStartedPrevious",
        count(*) filter (where completed_at >= now() - interval '30 days' and finalization_started and not finalized and not had_failure) as "notFinalizedCurrent",
        count(*) filter (where completed_at < now() - interval '30 days' and finalization_started and not finalized and not had_failure) as "notFinalizedPrevious",
        coalesce(sum(failed_attempts) filter (where completed_at >= now() - interval '30 days'), 0) as "failedCurrent",
        coalesce(sum(failed_attempts) filter (where completed_at < now() - interval '30 days'), 0) as "failedPrevious",
        coalesce(sum(retry_attempts) filter (where completed_at >= now() - interval '30 days'), 0) as "retriedCurrent",
        coalesce(sum(retry_attempts) filter (where completed_at < now() - interval '30 days'), 0) as "retriedPrevious",
        count(*) filter (where completed_at >= now() - interval '30 days' and had_failure and not finalized) as "unrecoveredCurrent",
        count(*) filter (where completed_at < now() - interval '30 days' and had_failure and not finalized) as "unrecoveredPrevious"
      from cohort
    `,
    evidence: sql`
      with cohort as (${cohort})
      select
        'signing:' || cohort.id::text as id,
        case when not cohort.finalization_started then 'notStarted' else 'notFinalized' end as "residualKey",
        application.id as "applicationId",
        application.external_reference as "externalReference",
        coalesce(
          nullif(btrim(merchant.display_name), ''),
          nullif(btrim(merchant.dba_name), ''),
          nullif(btrim(merchant.legal_name), ''),
          nullif(btrim(application.draft_data -> 'business' ->> 'dba'), ''),
          nullif(btrim(application.draft_data -> 'business' ->> 'dbaName'), ''),
          nullif(btrim(application.draft_data -> 'business' ->> 'legalName'), '')
        ) as "applicationDisplayName",
        'Application' as "fallbackLabel",
        cohort.status::text as status,
        cohort.completed_at as "occurredAt",
        null::text as "initiatedBy",
        null::text as destination,
        count(*) over () as "totalRows"
      from cohort
      join applications as application
        on application.id = cohort.application_id
       and application.organization_id = ${organizationId}
      left join merchants as merchant
        on merchant.id = application.merchant_id
       and merchant.organization_id = application.organization_id
      where cohort.completed_at >= now() - interval '30 days'
        and (
          not cohort.finalization_started
          or (cohort.finalization_started and not cohort.finalized and not cohort.had_failure)
        )
      order by cohort.completed_at desc, cohort.id
      limit ${EVIDENCE_LIMIT}
    `,
    normalize: (row, evidenceRows) => ({
      key: "signing",
      label: "Signing",
      cohortWindow: "30d",
      stages: [
        stage("signed", "Signed", row),
        stage("started", "Finalization started", row),
        stage("finalized", "Finalized", row),
      ],
      residuals: [
        residual("notStarted", "Signed, finalization not yet started", row),
        residual("notFinalized", "Finalization started, not yet finalized", row),
      ],
      fallout: [
        residual("failed", "Finalization failed", row),
        residual("retried", "Finalization retried", row),
        residual("unrecovered", "Failed without recorded recovery", row),
      ],
      evidence: evidence(evidenceRows),
      evidenceLimit: EVIDENCE_LIMIT,
      evidenceTruncated: numeric(evidenceRows[0]?.totalRows) > EVIDENCE_LIMIT,
    }),
  };
}

async function readFamily(db: RuntimeDb, queries: FamilyQueries) {
  const [aggregateResult, evidenceResult] = await Promise.all([
    db.execute<CountRow>(queries.aggregate),
    db.execute<EvidenceRow>(queries.evidence),
  ]);
  const countRow = aggregateResult.rows[0];
  if (!countRow) {
    throw new Error("Missing aggregate row.");
  }
  return {
    family: queries.normalize(countRow, evidenceResult.rows),
    asOf: iso(countRow.asOf),
  };
}

function newJourneyCache() {
  return createCachedSourceReader<SoftwareIntelligenceJourneys>({
    source: "journeys",
    ttlMs: 5 * 60_000,
    maxStaleMs: 30 * 60_000,
    defaultFailureLimitation: "Runtime journey refresh failed.",
  });
}

const journeyCaches = new Map<string, ReturnType<typeof newJourneyCache>>();

function journeyCacheFor(organizationId: string) {
  const existing = journeyCaches.get(organizationId);
  if (existing) return existing;
  const created = newJourneyCache();
  journeyCaches.set(organizationId, created);
  return created;
}

export async function readRuntimeJourneys({
  organizationId,
  db = getDb(),
  uncached = false,
}: {
  organizationId: string;
  db?: RuntimeDb;
  uncached?: boolean;
}): Promise<SoftwareIntelligenceSourceResult<SoftwareIntelligenceJourneys>> {
  return (uncached ? readUncachedSource : journeyCacheFor(organizationId).read)(async () => {
    const familyQueries = [
      applicationsQueries(organizationId),
      onlineFormsQueries(organizationId),
      documentRequestsQueries(organizationId),
      signingQueries(organizationId),
    ];
    const settled = await Promise.allSettled(
      familyQueries.map((queries) => readFamily(db, queries)),
    );
    const successful = settled.flatMap((result) =>
      result.status === "fulfilled" ? [result.value] : [],
    );
    if (successful.length === 0) {
      throw new SoftwareIntelligenceSourceError("Runtime journey read failed.");
    }
    const failedFamilies = settled.flatMap((result, index) =>
      result.status === "rejected" ? [familyQueries[index].label] : [],
    );
    const anyCurrent = successful.some(({ family }) =>
      family.stages.some((item) => item.current > 0),
    );
    return {
      data: {
        source: "runtime",
        environment: "production",
        unit: "durable_records",
        families: successful.map(({ family }) => family),
      },
      availability: failedFamilies.length > 0 ? "partial" : "complete",
      outcome: anyCurrent ? "data" : "zero",
      asOf: successful.reduce<string | null>(
        (latest, result) => (!latest || result.asOf > latest ? result.asOf : latest),
        null,
      ),
      limitations:
        failedFamilies.length > 0
          ? [`Runtime journey families unavailable: ${failedFamilies.join(", ")}.`]
          : [],
    };
  });
}

export const runtimeJourneyTestSupport = {
  applicationLabel,
  applicationsQueries,
  onlineFormsQueries,
  documentRequestsQueries,
  signingQueries,
  clearCache() {
    for (const cache of journeyCaches.values()) cache.clear();
    journeyCaches.clear();
  },
};
