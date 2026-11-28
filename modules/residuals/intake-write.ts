import "server-only";
import { randomUUID } from "node:crypto";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { ResidualActor } from "./foundation";
import { CATALOG, sourceUploadFormats, type IntakeMutation, type DefinitionMapping } from "./intake-contracts";
type Reject = (code: "denied" | "conflict" | "invalid") => never;
const mime = {
  csv: "text/csv",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
};
export async function mutateIntake(
  db: Database,
  actor: ResidualActor,
  input: IntakeMutation,
  reject: Reject,
) {
  const org = actor.organizationId;
  if (input.operation === "startIntake") {
    await db.query(`select residual_lock_month($1,$2::date)`, [
      org,
      input.month,
    ]);
    const m = (
      await db.query<{ id: string; published_revision_id: string | null }>(
        `insert into residual_months(organization_id,reporting_month) values($1,$2) on conflict(organization_id,reporting_month) do update set reporting_month=excluded.reporting_month returning id,published_revision_id`,
        [org, input.month],
      )
    ).rows[0];
    const existing = (
      await db.query<{ id: string }>(
        `select id from residual_revisions where month_id=$1 and status='draft'`,
        [m.id],
      )
    ).rows[0];
    if (existing) return current(db, existing.id);
    if (m.published_revision_id && !input.change)
      return { month: input.month, published: true };
    const r = (
      await db.query<{ id: string }>(
        `insert into residual_revisions(organization_id,month_id,revision,parent_approved_revision_id) select $1,$2,coalesce(max(revision),0)+1,$3 from residual_revisions where month_id=$2 returning id`,
        [org, m.id, m.published_revision_id],
      )
    ).rows[0];
    if (m.published_revision_id) {
      // A same-month change preserves working evidence, never mutates publication.
      const sources = (
        await db.query<{ id: string }>(
          `select id from residual_revision_sources where revision_id=$1 and selected order by id`,
          [m.published_revision_id],
        )
      ).rows;
      for (const source of sources) {
        const next = randomUUID();
        await db.query(
          `insert into residual_revision_sources(id,organization_id,revision_id,definition_id,report_scope,artifact_id,disposition,reason) select $2,organization_id,$3,definition_id,report_scope,artifact_id,disposition,reason from residual_revision_sources where id=$1`,
          [source.id, next, r.id],
        );
        await db.query(
          `insert into residual_contributions(organization_id,revision_id,source_id,coordinate,adapter_version,account_id,merchant_id,raw_identifiers,source_period,raw_amount,amount,source_payout_raw,source_payout_amount,source_payout_coordinate,created_at) select organization_id,$2,$3,coordinate,adapter_version,account_id,merchant_id,raw_identifiers,source_period,raw_amount,amount,source_payout_raw,source_payout_amount,source_payout_coordinate,created_at from residual_contributions where source_id=$1`,
          [source.id, r.id, next],
        );
      }
      await db.query(
        `insert into residual_decisions(organization_id,revision_id,contribution_id,source_id,kind,reason,evidence,actor_user_id,created_at)
        select d.organization_id,$2,nc.id,ns.id,d.kind,d.reason,d.evidence,d.actor_user_id,d.created_at from residual_decisions d
        left join residual_revision_sources os on os.id=d.source_id
        left join residual_contributions oc on oc.id=d.contribution_id
        left join residual_revision_sources cs on cs.id=oc.source_id
        left join residual_revision_sources ns on ns.revision_id=$2 and ns.definition_id=os.definition_id and ns.report_scope=os.report_scope and ns.selected
        left join residual_revision_sources ncs on ncs.revision_id=$2 and ncs.definition_id=cs.definition_id and ncs.report_scope=cs.report_scope and ncs.selected
        left join residual_contributions nc on nc.source_id=ncs.id and nc.coordinate=oc.coordinate and nc.adapter_version=oc.adapter_version
        where d.revision_id=$1 and (d.source_id is null or ns.id is not null) and (d.contribution_id is null or nc.id is not null)`,
        [m.published_revision_id, r.id],
      );
      await db.query(
        `insert into residual_term_baselines(organization_id,revision_id,schedule_id,generation,term_version_id) select organization_id,$2,schedule_id,generation,term_version_id from residual_term_baselines where revision_id=$1`,
        [m.published_revision_id, r.id],
      );
      await db.query(
        `insert into residual_allocation_changes(organization_id,revision_id,schedule_id,replaces_term_version_id,intent,effective_month,mode,basis,rate,low_rate,moderate_rate,high_rate,monthly_cents,reason,actor_user_id,created_at) select organization_id,$2,schedule_id,replaces_term_version_id,intent,effective_month,mode,basis,rate,low_rate,moderate_rate,high_rate,monthly_cents,reason,actor_user_id,created_at from residual_allocation_changes where revision_id=$1 and intent='month_only'`,
        [m.published_revision_id, r.id],
      );
      // Decisions/adjustments remain explicitly month-scoped; the result engine
      // must re-evaluate the new generation. Staged recurring proposals are not replayed.
      await db.query(
        `insert into residual_adjustments(organization_id,revision_id,payee_id,merchant_id,cents,reason,actor_user_id) select organization_id,$2,payee_id,merchant_id,cents,reason,actor_user_id from residual_adjustments where revision_id=$1`,
        [m.published_revision_id, r.id],
      );
    } else {
      const prior = (
        await db.query<{ id: string }>(
          `select r.id from residual_months m join residual_revisions r on r.month_id=m.id where m.organization_id=$1 and m.reporting_month<$2 order by m.reporting_month desc,r.revision desc limit 1`,
          [org, input.month],
        )
      ).rows[0];
      if (prior) {
        await db.query(
          `insert into residual_revision_sources(organization_id,revision_id,definition_id,report_scope) select organization_id,$2,definition_id,report_scope from residual_revision_sources where revision_id=$1 and selected`,
          [prior.id, r.id],
        );
      } else {
        // Availability is not a required-file count; operators add the recurring category explicitly.
        for (const c of CATALOG.filter(c => c.id !== "other-processors")) {
          const definition = await define(
            db,
            org,
            c.provider,
            c.scope,
            "revenue",
            c.formats[0],
            {
              catalogId: c.id,
              formats: c.formats,
              field: c.field,
              period: c.period,
            },
            reject,
          );
          await db.query(
            `insert into residual_revision_sources(organization_id,revision_id,definition_id,report_scope) values($1,$2,$3,$4)`,
            [org, r.id, definition, c.scope],
          );
        }
      }
    }
    return current(db, r.id);
  }
  if (
    input.operation === "abandonOriginal" ||
    input.operation === "confirmOriginalCleanup"
  ) {
    const a = (
      await db.query<{ status: string }>(
        `select status from residual_artifacts where id=$1 and organization_id=$2 and kind='original' for update`,
        [input.artifactId, org],
      )
    ).rows[0];
    if (!a) return reject("denied");
    if (a.status === "committed") return reject("conflict");
    if (input.operation === "abandonOriginal")
      await db.query(
        `update residual_artifacts set status='abandoned',updated_at=clock_timestamp() where id=$1`,
        [input.artifactId],
      );
    else {
      if (a.status !== "abandoned") return reject("conflict");
      await db.query(
        `update residual_artifacts set cleanup_confirmed_at=clock_timestamp() where id=$1`,
        [input.artifactId],
      );
    }
    return { artifactId: input.artifactId, status: "abandoned" };
  }
  if (!("revisionId" in input)) return reject("invalid");
  const scope = (
    await db.query<{ month: string }>(
      `select m.reporting_month::text as month from residual_months m join residual_revisions r on r.month_id=m.id where r.id=$1 and r.organization_id=$2`,
      [input.revisionId, org],
    )
  ).rows[0];
  if (!scope) return reject("denied");
  await db.query(`select residual_lock_month($1,$2::date)`, [org, scope.month]);
  const r = (
    await db.query<{ month_id: string; status: string; generation: number }>(
      `select month_id,status,generation from residual_revisions where id=$1 and organization_id=$2 for update`,
      [input.revisionId, org],
    )
  ).rows[0];
  if (r.status !== "draft" || r.generation !== input.expectedGeneration)
    return reject("conflict");
  if (input.operation === "addIntakeScope") {
    const c = CATALOG.find((x) => x.id === input.catalogId);
    const mapping =
      input.role === "revenue" && c
        ? {
            catalogId: c.id,
            formats: c.formats,
            field: c.field,
            period: c.period,
          }
        : { formats: [input.format], field: "No revenue", period: null };
    const definition = await define(
      db,
      org,
      input.provider,
      input.reportScope,
      input.role,
      input.format,
      mapping,
      reject,
    );
    await db.query(
      `insert into residual_revision_sources(organization_id,revision_id,definition_id,report_scope) values($1,$2,$3,$4)`,
      [org, input.revisionId, definition, input.reportScope],
    );
    return current(db, input.revisionId);
  }
  const s = (
    await db.query<{
      artifact_id: string | null;
      disposition: string;
      reason: string | null;
      mapping: DefinitionMapping;
      role: string;
      format: string;
    }>(
      `select s.artifact_id,s.disposition,s.reason,d.mapping,d.format,d.role from residual_revision_sources s join residual_report_definitions d on d.id=s.definition_id and d.organization_id=s.organization_id where s.id=$1 and s.revision_id=$2 and s.organization_id=$3 and (s.selected or ($4 and not s.selected and s.replaces_source_id is not null and exists(select 1 from residual_revision_sources prior where prior.id=s.replaces_source_id and prior.revision_id=s.revision_id and prior.selected))) for update of s`,
      [
        input.sourceId,
        input.revisionId,
        org,
        input.operation === "prepareOriginal" ||
          input.operation === "commitOriginal",
      ],
    )
  ).rows[0];
  if (!s) return reject("denied");
  if (input.operation === "setSourceDisposition") {
    // Restore derives readiness from retained evidence, not a fabricated validation.
    const previous = (
      await db.query<{ state: string; reason: string | null }>(
        `select result->>'previousDisposition' as state,result->>'previousReason' as reason from residual_mutation_receipts where organization_id=$1 and operation='setSourceDisposition' and input->>'sourceId'=$2 and input->>'excluded'='true' order by created_at desc limit 1`,
        [org, input.sourceId],
      )
    ).rows[0];
    const restored = s.artifact_id
      ? previous?.state === "ready"
        ? "ready"
        : "attention"
      : "awaiting";
    await db.query(
      `update residual_revision_sources set disposition=$2,reason=$3,updated_at=clock_timestamp() where id=$1`,
      [
        input.sourceId,
        input.excluded ? "excluded" : restored,
        input.excluded ? input.reason : (previous?.reason ?? null),
      ],
    );
    return {
      ...(await current(db, input.revisionId)),
      previousReason:
        s.disposition === "excluded" ? (previous?.reason ?? null) : s.reason,
      previousDisposition:
        s.disposition === "excluded"
          ? (previous?.state ?? "attention")
          : s.disposition,
    };
  }
  if (input.operation === "prepareOriginal") {
    if (s.artifact_id || s.disposition === "excluded")
      return reject("conflict");
    if (!sourceUploadFormats(s).includes(input.format))
      return reject("invalid");
    const duplicate = (
      await db.query<{ id: string; filename: string; status: string }>(
        `select id,filename,status from residual_artifacts where month_id=$1 and checksum=$2 and kind='original' and status<>'abandoned'`,
        [r.month_id, input.checksum],
      )
    ).rows[0];
    if (duplicate)
      return {
        duplicate: true,
        artifactId: duplicate.id,
        filename: duplicate.filename,
        status: duplicate.status,
      };
    const key = `residuals/${org}/${input.requestId}/original.${input.format}`;
    const a = (
      await db.query<{ id: string }>(
        `insert into residual_artifacts(organization_id,month_id,kind,actor_user_id,request_id,storage_key,checksum,filename,mime_type,size_bytes,manifest) values($1,$2,'original',$3,$4,$5,$6,$7,$8,$9,$10::jsonb) returning id`,
        [
          org,
          r.month_id,
          actor.userId,
          input.requestId,
          key,
          input.checksum,
          input.filename,
          mime[input.format],
          input.sizeBytes,
          JSON.stringify({
            version: 1,
            revisionId: input.revisionId,
            sourceId: input.sourceId,
            expectedGeneration: input.expectedGeneration,
          }),
        ],
      )
    ).rows[0];
    return { artifactId: a.id };
  }
  const a = (
    await db.query<{
      status: string;
      manifest: { revisionId: string; sourceId: string };
    }>(
      `select status,manifest from residual_artifacts where id=$1 and organization_id=$2 and month_id=$3 and kind='original' and actor_user_id=$4 for update`,
      [input.artifactId, org, r.month_id, actor.userId],
    )
  ).rows[0];
  if (!a) return reject("denied");
  if (
    a.manifest.revisionId !== input.revisionId ||
    a.manifest.sourceId !== input.sourceId ||
    a.status !== "pending" ||
    s.artifact_id ||
    s.disposition === "excluded"
  )
    return reject("conflict");
  await db.query(
    `update residual_artifacts set status='committed',committed_at=clock_timestamp(),updated_at=clock_timestamp() where id=$1`,
    [input.artifactId],
  );
  await db.query(
    `update residual_revision_sources set artifact_id=$2,disposition='attention',reason=null,updated_at=clock_timestamp() where id=$1`,
    [input.sourceId, input.artifactId],
  );
  return {
    ...(await current(db, input.revisionId)),
    artifactId: input.artifactId,
  };
}
async function current(db: Database, id: string) {
  const r = (
    await db.query<{ generation: number; revision: number }>(
      `select generation,revision from residual_revisions where id=$1`,
      [id],
    )
  ).rows[0];
  return { revisionId: id, ...r };
}
async function define(
  db: Database,
  org: string,
  provider: string,
  scope: string,
  role: string,
  format: string,
  mapping: object,
  reject: Reject,
) {
  await db.query(
    `insert into residual_report_definitions(organization_id,provider,report_scope,version,role,format,mapping) values($1,$2,$3,1,$4,$5,$6::jsonb) on conflict(organization_id,provider,report_scope,version) do nothing`,
    [org, provider, scope, role, format, JSON.stringify(mapping)],
  );
  const d = (
    await db.query<{ id: string; role: string }>(
      `select id,role from residual_report_definitions where organization_id=$1 and provider=$2 and report_scope=$3 order by version desc limit 1`,
      [org, provider, scope],
    )
  ).rows[0];
  if (d.role !== role) return reject("conflict");
  return d.id;
}
