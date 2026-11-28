import { normalizeCountry } from "./country";

export type CountryBackfillRow = {
  organizationId: string; applicationId: string; sessionId: string; completionLinkId: string;
  submittedAt: string; country: string; requestId: string; requestAt: string; signed: boolean;
};
export type CountryBackfillManifest = {
  version: 1; source: "vercel";
  target: { project: string; branch: string; database: string };
  rows: CountryBackfillRow[];
};
const literal = (value: string) => `'${value.replaceAll("'", "''")}'`;

/** Produces a bounded review artifact; deliberately has no execution/connection API. */
export function countryBackfillSql(manifest: CountryBackfillManifest): string {
  if (manifest.version !== 1 || manifest.source !== "vercel" || !Array.isArray(manifest.rows) || manifest.rows.length > 200)
    throw new Error("Invalid or unbounded country manifest");
  for (const field of [manifest.target.project, manifest.target.branch, manifest.target.database])
    if (!/^[a-z0-9_-]{1,100}$/.test(field)) throw new Error("Invalid target identity");
  const sources = new Set<string>();
  const requests = new Set<string>();
  for (const row of manifest.rows) {
    for (const id of [row.organizationId, row.applicationId, row.sessionId, row.completionLinkId])
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error("Invalid record identity");
    const delta = Date.parse(row.submittedAt) - Date.parse(row.requestAt);
    if (!Number.isFinite(delta) || delta < 0 || delta > 30_000 || normalizeCountry(row.country) !== row.country || typeof row.signed !== "boolean")
      throw new Error("Unsupported country or acceptance evidence");
    if (!/^[A-Za-z0-9_-]{10,150}$/.test(row.requestId) || requests.has(row.requestId) || sources.has(row.sessionId))
      throw new Error("Ambiguous or duplicate source");
    sources.add(row.sessionId); requests.add(row.requestId);
  }
  const statements = manifest.rows.map(row => {
    const org = literal(row.organizationId), app = literal(row.applicationId), session = literal(row.sessionId);
    const at = `${literal(row.submittedAt)}::timestamptz`;
    return `
  perform 1 from applications where id = ${app} and organization_id = ${org} for update;
  if not exists (
    select 1 from public_submission_sessions s
    join individual_packet_completion_links l on l.id=s.individual_packet_completion_link_id and l.organization_id=s.organization_id
    where s.id=${session} and s.organization_id=${org} and s.converted_application_id=${app}
      and l.id=${literal(row.completionLinkId)} and l.application_id=${app} and s.submitted_at=${at}
      and (exists (select 1 from application_signing_ceremonies c where c.public_submission_session_id=s.id
        and c.application_id=${app} and c.organization_id=${org} and c.completed_at=s.submitted_at and not c.is_synthetic_fixture)) = ${row.signed}
  ) then raise exception 'Country backfill durable source changed'; end if;
  if exists (select 1 from application_country_observations where organization_id=${org}
    and source_key=${literal(`submission:${row.sessionId}`)} and provenance='vercel_history'
    and (application_id<>${app} or public_submission_session_id<>${session} or country is distinct from ${literal(row.country)} or occurred_at<>${at}))
  then raise exception 'Country backfill historical conflict'; end if;
  insert into application_country_observations
    (organization_id, application_id, public_submission_session_id, source_key, action, country, occurred_at, provenance, evidence_id)
  values (${org}, ${app}, ${session}, ${literal(`submission:${row.sessionId}`)}, 'submission', ${literal(row.country)}, ${at},
    'vercel_history', ${literal(`${row.requestId}@${row.requestAt}`)})
  on conflict (organization_id, source_key) do nothing;`;
  });
  return `-- Prepared artifact only. Requires exact target-specific data-write authorization.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
do $country_backfill$
begin
  if current_database() <> ${literal(manifest.target.database)}
    or current_setting('neon.project_id', true) is distinct from ${literal(manifest.target.project)}
    or current_setting('neon.branch_id', true) is distinct from ${literal(manifest.target.branch)}
  then raise exception 'Country backfill target mismatch'; end if;
${statements.join("\n")}
end $country_backfill$;
commit;
`;
}
