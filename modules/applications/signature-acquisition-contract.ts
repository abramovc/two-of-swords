import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

export function acquiredSignatureSql(application: SQL = sql`application`, setup: SQL = sql`setup`) {
  return sql`(${application}.draft_data -> 'fiservApplicationFieldContractVersion' = '3'::jsonb
    and ${application}.draft_data -> 'documentRequestOwnershipVersion' = '1'::jsonb
    and ${setup}.signature_required is true
    and ${setup}.signature_added_at is not null and ${setup}.signature_added_by_user_id is not null)`;
}

export function signedSourceSql(link: SQL = sql`completion_link`) {
  return sql`(${link}.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'applications_detail'
    or ((${link}.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'online_form'
      or (${link}.setup_snapshot -> 'sourceMetadata' ->> 'createdFrom' = 'partner_api'
        and ${link}.created_by_caller_id is not null))
      and ${link}.setup_snapshot -> 'applicationAccessContractVersion' = '1'::jsonb
      and ${link}.setup_snapshot -> 'fiservApplicationFieldContractVersion' = '3'::jsonb))`;
}

export function priorAcquiredSubmissionSql(application: SQL = sql`application`, setup: SQL = sql`setup`, session: SQL = sql`public_session`) {
  return sql`(${acquiredSignatureSql(application, setup)}
    and ${session}.status = 'submitted' and ${session}.converted_application_id = ${application}.id
    and ${session}.submitted_at is not null and ${session}.submitted_at <= ${setup}.signature_added_at)`;
}

export function acquiredApplicationSql(applicationId: SQLWrapper) {
  return sql<boolean>`exists (select 1 from applications acquisition_app
    join application_packet_setups acquisition_setup on acquisition_setup.application_id = acquisition_app.id
      and acquisition_setup.organization_id = acquisition_app.organization_id
    where acquisition_app.id = ${applicationId}
      and ${acquiredSignatureSql(sql`acquisition_app`, sql`acquisition_setup`)})`;
}
