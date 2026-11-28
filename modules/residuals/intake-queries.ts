import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { ResidualActor } from "./foundation";
import {
  CATALOG,
  validMonth,
  type MonthSummary,
  type MonthView,
  type RevisionView,
  type SourceView,
  type PendingOriginal,
  type SourceHistory,
  type ReplacementCandidate,
} from "./intake-contracts";
export async function intakeAdmin(db: Database, actor: ResidualActor) {
  return (
    (
      await db.query(
        `select 1 from organization_memberships where organization_id=$1 and user_id=$2 and status='active' and role='admin' for share`,
        [actor.organizationId, actor.userId],
      )
    ).rows.length > 0
  );
}
export async function readIntake(
  db: Database,
  actor: ResidualActor,
  month?: string,
): Promise<{
  months: MonthSummary[];
  view: MonthView | null;
  currentMonth: string;
} | null> {
  try {
    await db.query("begin isolation level repeatable read");
    if (!(await intakeAdmin(db, actor))) {
      await db.query("rollback");
      return null;
    }
    const currentMonth = (
      await db.query<{ month: string }>(
        `select to_char(current_timestamp at time zone 'America/Phoenix','YYYY-MM') as month`,
      )
    ).rows[0].month;
    const months = (
      await db.query<MonthSummary>(
        `select m.reporting_month::text as month,d.revision as "draftRevision",p.revision as "approvedRevision",
      case when p.id is not null then case when p.results->>'knownRevenueCount'='0' then null else p.results->>'knownRevenue' end when (residual_calculation_current(d.organization_id,d.id)) then case when d.results->>'knownRevenueCount'='0' then null else d.results->>'knownRevenue' end end as revenue,
      case when p.id is not null then ((case when p.results ? 'knownEarningsCents' then p.results->>'knownEarningsCents' else p.results->>'earningsCents' end)::numeric/100)::text when (residual_calculation_current(d.organization_id,d.id)) then ((case when d.results ? 'knownEarningsCents' then d.results->>'knownEarningsCents' else d.results->>'earningsCents' end)::numeric/100)::text end as earnings,
      case when p.id is not null then case when p.results->>'partial'='true' then 'Partial' when p.results ? 'partial' then 'Complete' else 'Unavailable' end when coalesce((residual_calculation_current(d.organization_id,d.id)),false) then case when d.results->>'partial'='true' or exists(select 1 from residual_revision_sources rs join residual_report_definitions rd on rd.id=rs.definition_id where rs.revision_id=d.id and rs.selected and rd.role='revenue' and rs.disposition<>'ready') then 'Partial' when d.results ? 'partial' then 'Complete' else 'Unavailable' end else 'Not calculated' end as completeness
      from residual_months m left join residual_revisions d on d.month_id=m.id and d.status='draft' left join residual_revisions p on p.id=m.published_revision_id where m.organization_id=$1 order by m.reporting_month desc`,
        [actor.organizationId],
      )
    ).rows;
    let view: MonthView | null = null;
    if (month && validMonth(month)) {
      const m = (
        await db.query<{ id: string; published_revision_id: string | null }>(
          `select id,published_revision_id from residual_months where organization_id=$1 and reporting_month=$2`,
          [actor.organizationId, month],
        )
      ).rows[0];
      if (m) {
        const revisions = (
          await db.query<Omit<RevisionView, "sources" | "candidates">>(
            `select id,revision,generation,status,updated_at::text as "savedAt",parent_approved_revision_id as "parentApprovedRevisionId",coalesce(residual_calculation_current(organization_id,id),false) as calculated from residual_revisions where month_id=$1 and (status='draft' or id=$2) order by revision`,
            [m.id, m.published_revision_id],
          )
        ).rows;
        const hydrated: RevisionView[] = [];
        for (const rev of revisions) {
          const sources = (
            await db.query<SourceView>(
              `select s.id,s.replaces_source_id as "replacesSourceId",s.definition_id as "definitionId",d.provider,s.report_scope as "reportScope",d.role,d.format,d.mapping,s.disposition,s.reason,
            a.id as "artifactId",a.filename,a.size_bytes::text as "sizeBytes",a.checksum,a.committed_at::text as "receivedAt",
            case when d.role='revenue' and s.disposition in ('ready','excluded') then (select sum(c.amount)::text from residual_contributions c where c.source_id=s.id) end as "knownRevenue",
            (select count(*)::int from residual_contributions c where c.source_id=s.id and c.amount is null) as "missingAmounts",
            coalesce((select jsonb_agg(distinct c.source_period) filter(where c.source_period is not null) from residual_contributions c where c.source_id=s.id),'[]'::jsonb) as "sourcePeriods"
            from residual_revision_sources s join residual_report_definitions d on d.id=s.definition_id and d.organization_id=s.organization_id left join residual_artifacts a on a.id=s.artifact_id and a.organization_id=s.organization_id where s.revision_id=$1 and s.organization_id=$2 and s.selected order by s.created_at,s.id`,
              [rev.id, actor.organizationId],
            )
          ).rows;
          sources.sort((a, b) => {
            const order = (s: SourceView) => {
              const i = CATALOG.findIndex((c) => c.id === s.mapping.catalogId);
              return i < 0 ? 99 : i;
            };
            return (
              order(a) - order(b) || a.reportScope.localeCompare(b.reportScope)
            );
          });
          for (const s of sources)
            s.previous =
              s.replacesSourceId || rev.parentApprovedRevisionId
                ? await sourceHistory(db, actor.organizationId, s.id)
                : [];
          const candidates = (
            await db.query<ReplacementCandidate>(
              `select distinct on (c.replaces_source_id,c.artifact_id) c.id,c.replaces_source_id as "sourceId",c.artifact_id as "artifactId",a.filename,a.created_at as "receivedAt",c.reason from residual_revision_sources c join residual_revision_sources old on old.id=c.replaces_source_id and old.selected join residual_artifacts a on a.id=c.artifact_id and a.status='committed' where c.revision_id=$1 and c.organization_id=$2 and not c.selected and c.artifact_id<>old.artifact_id order by c.replaces_source_id,c.artifact_id,c.created_at desc,c.id`,
              [rev.id, actor.organizationId],
            )
          ).rows;
          hydrated.push({ ...rev, sources, candidates });
        }
        const pending = (
          await db.query<PendingOriginal>(
            `select id,filename,status,actor_user_id=$3 as "canResume",manifest->>'sourceId' as "sourceId",manifest->>'revisionId' as "revisionId",checksum,size_bytes::text as "sizeBytes" from residual_artifacts where organization_id=$1 and month_id=$2 and kind='original' and status<>'committed' order by created_at`,
            [actor.organizationId, m.id, actor.userId],
          )
        ).rows;
        view = {
          month,
          draft: hydrated.find((r) => r.status === "draft") ?? null,
          published:
            hydrated.find((r) => r.id === m.published_revision_id) ?? null,
          pending,
        };
      }
    }
    await db.query("commit");
    return { months, view, currentMonth };
  } catch (e) {
    await db.query("rollback").catch(() => undefined);
    throw e;
  }
}

async function sourceHistory(
  db: Database,
  org: string,
  sourceId: string,
): Promise<SourceHistory[]> {
  // Follow immutable confirmed predecessors; bridge an explicit draft copy through
  // its approved parent by artifact identity. Never expose unconfirmed candidates.
  const result: SourceHistory[] = [],
    seen = new Set<string>();
  let id = sourceId;
  while (true) {
    const row = (
      await db.query<{
        id: string;
        artifactId: string;
        filename: string;
        sizeBytes: string;
        receivedAt: string;
        replacedAt: string | null;
        actor: string | null;
      }>(
        `select p.id,p.artifact_id as "artifactId",a.filename,a.size_bytes::text as "sizeBytes",a.committed_at::text as "receivedAt",q.created_at::text as "replacedAt",coalesce(u.name,u.email,'Recorded user') as actor from residual_revision_sources s join residual_revisions r on r.id=s.revision_id join lateral (select x.* from residual_revision_sources x where x.organization_id=s.organization_id and (x.id=s.replaces_source_id or (s.replaces_source_id is null and x.revision_id=r.parent_approved_revision_id and x.selected and x.artifact_id=s.artifact_id)) limit 1) p on true join residual_artifacts a on a.id=p.artifact_id left join residual_mutation_receipts q on q.organization_id=s.organization_id and q.operation='confirmReplacement' and q.result->>'sourceId'=s.id::text left join users u on u.id=q.actor_user_id where s.id=$1 and s.organization_id=$2`,
        [id, org],
      )
    ).rows[0];
    if (!row || seen.has(row.id)) break;
    seen.add(row.id);
    id = row.id;
    if (row.replacedAt && !result.some((x) => x.artifactId === row.artifactId))
      result.push(row);
  }
  return result;
}
