import { sql, type SQLWrapper } from "drizzle-orm";

/** Safe source token, never authorization. Includes activation at an unchanged revision. */
export function signingWriteAuthoritySql(applicationId: string | SQLWrapper) {
  return sql<string>`(select jsonb_build_array(app.signing_input_revision,
    setup.signature_required, setup.signature_added_at,
    (select jsonb_agg(jsonb_build_array(snapshot.id, snapshot.status) order by snapshot.id)
      from application_signing_input_snapshots snapshot where snapshot.application_id = app.id
        and snapshot.status in ('building', 'active')))::text
    from applications app join application_packet_setups setup on setup.application_id = app.id
      and setup.organization_id = app.organization_id where app.id = ${applicationId})`;
}
