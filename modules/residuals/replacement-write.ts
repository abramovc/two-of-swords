import "server-only";
import { OTHER_PROCESSORS } from "./other-processors";
import { replacementDecisions } from "./replacement-decisions";
import { randomUUID } from "node:crypto";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import { residualDigest, type ResidualActor } from "./foundation";
import { originalPhase } from "./intake-storage";
import { readCalculationInputs } from "./economics-queries";
import {
  ensureReportDefinition,
  matchReport,
  normalizedRows,
  hasReportOverlap,
  type MappingSource,
  type PriorLine,
} from "./normalization-write";
import { compareReplacement } from "./replacement-comparison";
import { type NormalizedReport } from "./report-adapters";
import type {
  ReplacementMutation,
  ReplacementLine,
} from "./replacement-contracts";
type Reject = (code: "denied" | "conflict" | "invalid") => never;
type Source = MappingSource & {
  id: string;
  definition_id: string;
  artifact_id: string;
  checksum: string;
  filename: string;
  selected: boolean;
  disposition: string;
  reason: string | null;
  replaces_source_id: string | null;
};
async function source(db: Database, org: string, revision: string, id: string) {
  return (
    await db.query<Source>(
      `select s.*,d.provider,d.version,d.role,d.format,d.mapping,a.checksum,a.filename from residual_revision_sources s join residual_report_definitions d on d.id=s.definition_id and d.organization_id=s.organization_id join residual_artifacts a on a.id=s.artifact_id and a.organization_id=s.organization_id and a.status='committed' and a.kind='original' where s.id=$1 and s.revision_id=$2 and s.organization_id=$3 for update of s`,
      [id, revision, org],
    )
  ).rows[0];
}
async function current(db: Database, revisionId: string) {
  return {
    revisionId,
    ...(
      await db.query<{ generation: number }>(
        `select generation from residual_revisions where id=$1`,
        [revisionId],
      )
    ).rows[0],
  };
}
async function reviewed(
  db: Database,
  org: string,
  revision: string,
  month: string,
  old: Source,
  candidate: Source,
  report: NormalizedReport | null,
) {
  const matched = report
    ? await matchReport(db, org, old.provider, report)
    : [];
  // Stable under the guarded preparation generation, later than every selected
  // contribution. Confirmation persists precisely the order used by comparison.
  const arrival = (await db.query<{value:string}>(
    `select to_char(coalesce(max(coalesce(raw_identifiers->>'intakeOrder',to_char(created_at at time zone 'UTC','YYYY-MM-DD HH24:MI:SS.US')))::timestamp,(select created_at at time zone 'UTC' from residual_revision_sources where id=$3))+interval '1 microsecond','YYYY-MM-DD HH24:MI:SS.US') as value from residual_contributions where organization_id=$1 and revision_id=$2`,[org,revision,candidate.id])).rows[0].value;
  const rows = report
    ? normalizedRows(report, matched).map((r) => ({
        ...r,
        id: originalPhase(candidate.id, r.coordinate),
        raw_identifiers: {...r.raw_identifiers, intakeOrder: arrival},
      }))
    : [];
  const prior = (
    await db.query<PriorLine>(
      `select c.account_id,c.raw_identifiers from residual_contributions c join residual_revision_sources s on s.id=c.source_id join residual_report_definitions d on d.id=s.definition_id where s.revision_id=$1 and s.selected and s.id<>$2 and d.role='revenue' and d.mapping->>'catalogId'=$3`,
      [revision, old.id, report?.family ?? ""],
    )
  ).rows;
  if (report?.family !== OTHER_PROCESSORS && hasReportOverlap(prior, matched)) return null;
  const before = await readCalculationInputs(db, org, revision, month, undefined, true);
  const after = await readCalculationInputs(db, org, revision, month, {
    sourceId: old.id,
    lines: rows.map((r) => ({
      id: r.id,
      source_id: candidate.id,
      coordinate: r.coordinate,
      adapter_version: report!.adapterVersion,
      account_id: r.account_id,
      merchant_id: r.merchant_id,
      amount: r.amount,
      sourcePeriod: r.source_period,
      disposition: "ready",
      sourceIdentity:{family:report!.family,arrival:r.raw_identifiers.intakeOrder,provider:r.raw_identifiers.otherProcessor?.reportedProcessor ?? old.provider,checksum:candidate.checksum,identifiers:r.raw_identifiers.identifiers,...(r.raw_identifiers.otherProcessor?{other:r.raw_identifiers.otherProcessor}:{})},
      source_payout: r.source_payout_raw === null ? null : { rawAmount:r.source_payout_raw,amount:r.source_payout_amount,coordinate:r.source_payout_coordinate!,field:"Payouts" as const,version:"cardconnect-payouts-v1" as const,artifactId:candidate.artifact_id,sha256:candidate.checksum },
    })),
  }, true);
  // Keep the prior actor/time alongside each immutable predecessor record.
  const provenance = (await db.query<{ id: string; actor_user_id: string; created_at: string }>(
    `select id,actor_user_id,created_at::text from residual_decisions where organization_id=$1 and revision_id=$2 order by id`, [org,revision])).rows;
  for (const decision of before.decisions) {
    const recorded = provenance.find(p => p.id === decision.id);
    if (recorded) decision.evidence = {...decision.evidence, recordedBy: recorded.actor_user_id, recordedAt: recorded.created_at};
  }
  const transition = replacementDecisions(before, after, old.id, candidate.id,
    (decision, line) => originalPhase(candidate.id, decision + ":" + line));
  const dependencies = (
    await db.query<{ snapshot: unknown }>(
      `select residual_dependency_snapshot($1,$2) as snapshot`,
      [org, revision],
    )
  ).rows[0].snapshot;
  const selection = (
    await db.query(
      `select s.id,s.definition_id,s.artifact_id,s.disposition,s.reason from residual_revision_sources s where s.revision_id=$1 and s.selected order by s.id`,
      [revision],
    )
  ).rows;
  const oldRows = (
    await db.query<{
      id: string;
      coordinate: string;
      account_id: string | null;
      merchant_id: string | null;
      amount: string | null;
      raw_identifiers: { identifiers?: ReplacementLine["identifiers"] };
      source_period: unknown;
    }>(
      `select id,coordinate,account_id,merchant_id,amount::text,raw_identifiers,source_period from residual_contributions where source_id=$1 order by coordinate`,
      [old.id],
    )
  ).rows;
  const beforeLines: ReplacementLine[] = oldRows.map((r) => ({
    contributionId: r.id,
    coordinate: r.coordinate,
    accountId: r.account_id,
    merchantId: r.merchant_id,
    amount: r.amount,
    identifiers: r.raw_identifiers.identifiers ?? [],
    sourcePeriod: r.source_period,
  }));
  const afterLines: ReplacementLine[] = rows
    .map((r) => ({
      contributionId: r.id,
      coordinate: r.coordinate,
      accountId: r.account_id,
      merchantId: r.merchant_id,
      amount: r.amount,
      identifiers: r.raw_identifiers.identifiers,
      sourcePeriod: r.source_period,
    }))
    .sort((a, b) => a.coordinate.localeCompare(b.coordinate));
  const unknownInputs =
    (
      await db.query(
        `select 1 from residual_revision_sources s join residual_report_definitions d on d.id=s.definition_id where s.revision_id=$1 and s.selected and d.role='revenue' and s.disposition in ('awaiting','attention') and not exists(select 1 from residual_contributions c where c.source_id=s.id) limit 1`,
        [revision],
      )
    ).rows.length > 0;
  const comparison = compareReplacement(
    before,
    after,
    beforeLines.map(line => ({...line, calculationIssues: transition.reviews
      .filter(r => r.oldContributionId === line.contributionId && !r.newContributionId).map(r => r.reason)})),
    afterLines.map(line => ({...line, calculationIssues: transition.reviews
      .filter(r => r.newContributionId === line.contributionId).map(r => r.reason)})),
    unknownInputs,
  );
  return {
    rows,
    ...transition,
    comparison,
    digest: residualDigest({
      before,
      after,
      dependencies,
      selection,
      old,
      candidate,
      rows,
      transition,
    }),
  };
}
/** Runs only inside foundation's Admin/request/dependency transaction. */
export async function mutateReplacement(
  db: Database,
  actor: ResidualActor,
  input: ReplacementMutation,
  reject: Reject,
) {
  const org = actor.organizationId;
  const scope = (
    await db.query<{ month: string; month_id: string }>(
      `select m.reporting_month::text as month,m.id as month_id from residual_revisions r join residual_months m on m.id=r.month_id where r.id=$1 and r.organization_id=$2`,
      [input.revisionId, org],
    )
  ).rows[0];
  if (!scope) return reject("denied");
  await db.query(`select residual_lock_month($1,$2::date)`, [org, scope.month]);
  const rev = (
    await db.query<{ status: string; generation: number }>(
      `select status,generation from residual_revisions where id=$1 for update`,
      [input.revisionId],
    )
  ).rows[0];
  if (rev.status !== "draft" || rev.generation !== input.expectedGeneration)
    return reject("conflict");
  const old = await source(db, org, input.revisionId, input.sourceId);
  if (!old || !old.selected || old.disposition === "excluded")
    return reject("conflict");
  if (input.operation === "startReplacement") {
    if (input.retainedArtifactId === old.artifact_id) return reject("conflict");
    if (
      input.retainedArtifactId &&
      !(
        await db.query(
          `select 1 from residual_artifacts where id=$1 and month_id=$2 and organization_id=$3 and kind='original' and status='committed'`,
          [input.retainedArtifactId, scope.month_id, org],
        )
      ).rows.length
    )
      return reject("denied");
    if (input.retainedArtifactId) {
      const existing = (await db.query<{id:string}>(
        `select id from residual_revision_sources where organization_id=$1 and revision_id=$2 and replaces_source_id=$3 and artifact_id=$4 and not selected order by created_at desc,id limit 1`,
        [org,input.revisionId,old.id,input.retainedArtifactId],
      )).rows[0];
      if (existing) return { ...(await current(db,input.revisionId)), candidateId:existing.id };
    }
    const id = randomUUID();
    await db.query(
      `insert into residual_revision_sources(id,organization_id,revision_id,definition_id,report_scope,selected,replaces_source_id,artifact_id,disposition) values($1,$2,$3,$4,$5,false,$6,$7,$8)`,
      [
        id,
        org,
        input.revisionId,
        old.definition_id,
        old.report_scope,
        old.id,
        input.retainedArtifactId,
        input.retainedArtifactId ? "attention" : "awaiting",
      ],
    );
    return { ...(await current(db, input.revisionId)), candidateId: id };
  }
  const prepared =
    input.operation === "confirmReplacement"
      ? (
          await db.query<{
            input: Extract<
              ReplacementMutation,
              { operation: "prepareReplacement" }
            >;
            result: {
              digest: string;
              comparison: { candidateId: string; generation: number };
            };
          }>(
            `select input,result from residual_mutation_receipts where organization_id=$1 and actor_user_id=$2 and request_id=$3 and operation='prepareReplacement'`,
            [org, actor.userId, input.preparationId],
          )
        ).rows[0]
      : null;
  const preparation =
    input.operation === "prepareReplacement" ? input : prepared?.input;
  if (
    !preparation ||
    preparation.revisionId !== input.revisionId ||
    preparation.sourceId !== old.id
  )
    return reject("conflict");
  let candidate = await source(
    db,
    org,
    input.revisionId,
    preparation.candidateId,
  );
  if (
    !candidate ||
    candidate.selected ||
    candidate.replaces_source_id !== old.id ||
    candidate.artifact_id !== preparation.artifactId ||
    candidate.checksum !== preparation.checksum ||
    candidate.artifact_id === old.artifact_id ||
    candidate.role !== old.role ||
    candidate.provider !== old.provider ||
    candidate.report_scope !== old.report_scope
  )
    return reject("conflict");
  const report = preparation.report;
  let reason = preparation.failure;
  if (candidate.role === "revenue") {
    if (report) {
      await ensureReportDefinition(
        db,
        org,
        candidate.id,
        candidate,
        report,
        reject,
      );
      candidate = await source(db, org, input.revisionId, candidate.id);
    } else if (!reason) return reject("invalid");
  } else if (report || reason) return reject("invalid");
  const result = reason
    ? null
    : await reviewed(
        db,
        org,
        input.revisionId,
        scope.month,
        old,
        candidate,
        report,
      );
  if (!reason && !result)
    reason =
      "Possible overlap with another selected source. Review that scope before replacing; no contributions changed.";
  if (input.operation === "prepareReplacement") {
    if (reason) {
      if (candidate.reason !== reason)
        await db.query(
          `update residual_revision_sources set disposition='attention',reason=$2,updated_at=clock_timestamp() where id=$1`,
          [candidate.id, reason],
        );
      return {
        ...(await current(db, input.revisionId)),
        candidateId: candidate.id,
        reason,
        comparison: null,
      };
    }
    return {
      ...(await current(db, input.revisionId)),
      candidateId: candidate.id,
      digest: result!.digest,
      comparison: {
        ...result!.comparison,
        preparationId: input.requestId,
        candidateId: candidate.id,
        generation: (await current(db, input.revisionId)).generation,
        oldFile: old.filename,
        newFile: candidate.filename,
      },
    };
  }
  if (
    !result ||
    !prepared?.result.digest ||
    prepared.result.digest !== result.digest ||
    prepared.result.comparison.generation !== input.expectedGeneration
  )
    return reject("conflict");
  if (
    (
      await db.query(
        `select 1 from residual_contributions where source_id=$1`,
        [candidate.id],
      )
    ).rows.length
  )
    return reject("conflict");
  await db.query(
    `update residual_revision_sources set selected=false,updated_at=clock_timestamp() where id=$1`,
    [old.id],
  );
  await db.query(
    `update residual_revision_sources set selected=true,disposition='ready',reason=$2,updated_at=clock_timestamp() where id=$1`,
    [
      candidate.id,
      report
        ? [
            ...report.notices,
            ...(result.rows.some(
              (r) =>
                r.raw_identifiers.match.status !== "exact" &&
                r.raw_identifiers.match.status !== "crosswalk",
            )
              ? [
                  "Unresolved or conflicting account evidence remains for review.",
                ]
              : []),
          ].join(" ") || null
        : null,
    ],
  );
  if (result.rows.length)
    await db.query(
      `insert into residual_contributions(id,organization_id,revision_id,source_id,adapter_version,coordinate,account_id,merchant_id,raw_identifiers,source_period,raw_amount,amount,source_payout_raw,source_payout_amount,source_payout_coordinate) select x.id,$1,$2,$3,$4,x.coordinate,x.account_id,x.merchant_id,x.raw_identifiers,x.source_period,x.raw_amount,x.amount::numeric,x.source_payout_raw,x.source_payout_amount::numeric,x.source_payout_coordinate from jsonb_to_recordset($5::jsonb) as x(id uuid,coordinate text,account_id uuid,merchant_id uuid,raw_identifiers jsonb,source_period jsonb,raw_amount text,amount text,source_payout_raw text,source_payout_amount text,source_payout_coordinate text)`,
      [
        org,
        input.revisionId,
        candidate.id,
        report!.adapterVersion,
        JSON.stringify(result.rows),
      ],
    );
  if (result.superseded.length) await db.query(
    `delete from residual_decisions where organization_id=$1 and revision_id=$2 and id=any($3::uuid[])`,
    [org,input.revisionId,result.superseded.map(d => d.id)]);
  for (const d of result.carried) await db.query(
    `insert into residual_decisions(id,organization_id,revision_id,contribution_id,kind,reason,evidence,actor_user_id) values($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
    [d.id,org,input.revisionId,d.contribution_id,d.kind,d.reason,JSON.stringify(d.evidence),actor.userId]);
  return {
    ...(await current(db, input.revisionId)),
    sourceId: candidate.id,
    replacedSourceId: old.id,
    artifactId: candidate.artifact_id,
    preparationId: input.preparationId,
    decisionTransition: {carried: result.carried, superseded: result.superseded},
  };
}
