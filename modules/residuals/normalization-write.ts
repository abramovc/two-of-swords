import "server-only";
import { STANDARD_ADAPTER, STANDARD_FIELD, STANDARD_PIN } from "./standard-upload";
import { OTHER_PROCESSORS, processorKey, processorNamespace, validOtherProcessor, type OtherProcessorEvidence } from "./other-processors";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type { ResidualActor } from "./foundation";
import { CATALOG, type OriginalTarget } from "./intake-contracts";
import {
  ADAPTER_VERSION,
  EXPLICIT_ADAPTER,
  EXPLICIT_PIN,
  SOURCE_PIN,
  type NormalizedReport,
  type Identity,
} from "./report-adapters";

export type NormalizationMutation = OriginalTarget & {
  operation: "normalizeOriginal";
  requestId: string;
  artifactId: string;
  checksum: string;
  definitionId: string;
  report: NormalizedReport | null;
  failure: string | null;
};
type Reject = (code: "denied" | "conflict" | "invalid") => never;
type Account = {
  id: string;
  merchant_id: string;
  namespace: string;
  identifier: string;
  reference_id: string | null;
  evidence: object | null;
};
type Match = {
  accountId: string | null;
  merchantId: string | null;
  status: "exact" | "crosswalk" | "unmatched" | "conflicting";
  references: string[];
};
export function matchIdentities(
  identities: Pick<Identity, "namespace" | "value" | "eligible">[],
  accounts: Account[],
): Match {
  const primary = identities[0];
  const exact = primary?.eligible
    ? accounts.filter(
        (a) =>
          !a.reference_id &&
          a.namespace === primary.namespace &&
          a.identifier === primary.value,
      )
    : [];
  const crosswalk = accounts.filter(
    (a) =>
      a.reference_id &&
      a.evidence &&
      identities.some(
        (i) =>
          i.eligible && i.namespace === a.namespace && i.value === a.identifier,
      ),
  );
  const ids = new Set([...exact, ...crosswalk].map((a) => a.id));
  const match = exact[0] ?? crosswalk[0];
  return {
    accountId: ids.size === 1 ? match.id : null,
    merchantId: ids.size === 1 ? match.merchant_id : null,
    status:
      ids.size > 1
        ? "conflicting"
        : ids.size === 0
          ? "unmatched"
          : exact.length
            ? "exact"
            : "crosswalk",
    references: crosswalk.map((a) => a.reference_id!),
  };
}

/** Internal writer: only normalizeOriginal's server-side byte parser supplies report.
 * Runs inside foundation's Admin/request/dependency transaction. No client line input. */
export async function mutateNormalization(
  db: Database,
  actor: ResidualActor,
  input: NormalizationMutation,
  reject: Reject,
) {
  const org = actor.organizationId;
  const scope = (
    await db.query<{ month: string }>(
      `select m.reporting_month::text as month from residual_revisions r join residual_months m on m.id=r.month_id where r.id=$1 and r.organization_id=$2`,
      [input.revisionId, org],
    )
  ).rows[0];
  if (!scope) return reject("denied");
  await db.query(`select residual_lock_month($1,$2::date)`, [org, scope.month]);
  const r = (
    await db.query<{ status: string; generation: number }>(
      `select status,generation from residual_revisions where id=$1 and organization_id=$2 for update`,
      [input.revisionId, org],
    )
  ).rows[0];
  if (r.status !== "draft" || r.generation !== input.expectedGeneration)
    return reject("conflict");
  const s = (
    await db.query<{
      definition_id: string;
      provider: string;
      report_scope: string;
      version: number;
      role: string;
      format: string;
      mapping: Record<string, unknown>;
      artifact_id: string;
      checksum: string;
      disposition: string;
    }>(
      `select s.definition_id,d.provider,d.report_scope,d.version,d.role,d.format,d.mapping,s.artifact_id,a.checksum,s.disposition from residual_revision_sources s join residual_report_definitions d on d.id=s.definition_id join residual_artifacts a on a.id=s.artifact_id and a.month_id=(select month_id from residual_revisions where id=s.revision_id) where s.id=$1 and s.revision_id=$2 and s.organization_id=$3 and s.selected and a.status='committed' and a.kind='original' for update of s`,
      [input.sourceId, input.revisionId, org],
    )
  ).rows[0];
  if (!s) return reject("denied");
  if (
    s.definition_id !== input.definitionId ||
    s.artifact_id !== input.artifactId ||
    s.checksum !== input.checksum ||
    s.disposition === "excluded"
  )
    return reject("conflict");
  const existing = (
    await db.query<{ count: number }>(
      `select count(*)::int as count from residual_contributions where source_id=$1`,
      [input.sourceId],
    )
  ).rows[0].count;
  if (existing)
    return {
      revisionId: input.revisionId,
      sourceId: input.sourceId,
      artifactId: input.artifactId,
      generation: r.generation,
      disposition: s.disposition,
      contributionCount: existing,
      alreadyNormalized: true,
    };
  let reason = input.failure;
  let unmatched = 0,
    conflicting = 0,
    count = 0;
  const report = input.report;
  if (s.role !== "revenue") {
    if (report) return reject("invalid");
    reason = null;
  } else if (report) {
    const c = await ensureReportDefinition(
      db,
      org,
      input.sourceId,
      s,
      report,
      reject,
    );
    const lines = await matchReport(db, org, c.provider, report);
    // Include excluded-but-selected contributions: restoring them must never cause
    // double counting. A free-text scope label and a different filename are not proof.
    const prior = (
      await db.query<{
        account_id: string | null;
        raw_identifiers: { identifiers?: Identity[]; section?: string };
      }>(
        `select c.account_id,c.raw_identifiers from residual_contributions c join residual_revision_sources s on s.id=c.source_id join residual_report_definitions d on d.id=s.definition_id where s.revision_id=$1 and s.selected and s.id<>$2 and d.role='revenue' and d.mapping->>'catalogId'=$3`,
        [input.revisionId, input.sourceId, report.family],
      )
    ).rows;
    const overlaps = report.family !== OTHER_PROCESSORS && hasReportOverlap(prior, lines);
    if (overlaps)
      reason =
        "Possible overlapping report/account scope. Original retained; no revenue added. Existing contributions are unchanged. Replacement review is required.";
    else {
      const rows = normalizedRows(report, lines);
      await db.query(
        `insert into residual_contributions(organization_id,revision_id,source_id,adapter_version,coordinate,account_id,merchant_id,raw_identifiers,source_period,raw_amount,amount,source_payout_raw,source_payout_amount,source_payout_coordinate,created_at) select $1,$2,$3,$4,x.coordinate,x.account_id,x.merchant_id,x.raw_identifiers,x.source_period,x.raw_amount,x.amount::numeric,x.source_payout_raw,x.source_payout_amount::numeric,x.source_payout_coordinate,clock_timestamp() from jsonb_to_recordset($5::jsonb) as x(coordinate text,account_id uuid,merchant_id uuid,raw_identifiers jsonb,source_period jsonb,raw_amount text,amount text,source_payout_raw text,source_payout_amount text,source_payout_coordinate text)`,
        [
          org,
          input.revisionId,
          input.sourceId,
          report.adapterVersion,
          JSON.stringify(rows),
        ],
      );
      count = rows.length;
      unmatched = lines.filter((l) => l.match.status === "unmatched").length;
      conflicting = lines.filter(
        (l) => l.match.status === "conflicting",
      ).length;
      reason =
        [
          ...report.notices,
          ...(unmatched
            ? [`${unmatched} line(s) have unresolved accounts.`]
            : []),
          ...(conflicting
            ? [`${conflicting} line(s) have conflicting account evidence.`]
            : []),
        ].join(" ") || null;
    }
  }
  const disposition = s.role !== "revenue" || count > 0 ? "ready" : "attention";
  await db.query(
    `update residual_revision_sources set disposition=$2,reason=$3,updated_at=clock_timestamp() where id=$1`,
    [input.sourceId, disposition, reason],
  );
  const current = (
    await db.query<{ generation: number }>(
      `select generation from residual_revisions where id=$1`,
      [input.revisionId],
    )
  ).rows[0];
  return {
    revisionId: input.revisionId,
    sourceId: input.sourceId,
    artifactId: input.artifactId,
    ...current,
    disposition,
    reason,
    contributionCount: count,
    unmatched,
    conflicting,
    adapterVersion: report?.adapterVersion ?? null,
  };
}

/** The same current, organization/kind-qualified inventory is used by normalization
 * and calculation identity revalidation. Unrelated references are not evidence. */
export async function matchOtherProcessorRows<T extends {
  identifiers: Pick<Identity,"namespace"|"value"|"eligible">[];
  otherProcessor?: OtherProcessorEvidence;
}>(db: Database, org: string, rows: T[]) {
  const inventory = (await db.query<Account & {
    provider:string; account_version:number; reference_version:number|null;
  }>(`select a.id,a.merchant_id,a.provider,a.namespace,a.identifier,a.version as account_version,
      null::uuid as reference_id,null::integer as reference_version,null::jsonb as evidence
      from merchant_accounts a where a.organization_id=$1 and a.kind='processor'
      union all select a.id,a.merchant_id,a.provider,x.namespace,x.identifier,a.version,x.id,x.version,x.evidence
      from merchant_accounts a join account_crosswalks x on x.account_id=a.id and x.organization_id=a.organization_id
      where a.organization_id=$1 and a.kind='processor' order by id,namespace,identifier,reference_id nulls first`,[org])).rows;
  return rows.map(row => {
    const metadata=row.otherProcessor;
    const eligible = validOtherProcessor(metadata) ? inventory.filter(a =>
      a.reference_id
        ? !!a.evidence && a.namespace===processorNamespace(metadata.processorKey) && row.identifiers.some(i=>i.eligible && i.namespace===a.namespace && i.value===a.identifier)
        : processorKey(a.provider)===metadata.processorKey && row.identifiers[0]?.eligible && row.identifiers[0].namespace===a.namespace && row.identifiers[0].value===a.identifier
    ) : [];
    return {...row,match:matchIdentities(row.identifiers,eligible),matchEvidence:eligible.map(a=>[
      a.id,a.merchant_id,a.provider,a.namespace,a.identifier,a.account_version,a.reference_id,a.reference_version
    ])};
  });
}

export async function matchReport(
  db: Database,
  org: string,
  provider: string,
  report: NormalizedReport,
) {
  const kind = ["nmi", "authnet"].includes(report.family)
    ? "gateway"
    : "processor";
  if (report.family === OTHER_PROCESSORS) return matchOtherProcessorRows(db, org, report.lines);
  const accounts = (
    await db.query<Account>(
      `select a.id,a.merchant_id,a.namespace,a.identifier,null::uuid as reference_id,null::jsonb as evidence from merchant_accounts a where a.organization_id=$1 and lower(a.provider)=lower($2) and a.kind=$3 union all select a.id,a.merchant_id,x.namespace,x.identifier,x.id,x.evidence from merchant_accounts a join account_crosswalks x on x.account_id=a.id and x.organization_id=a.organization_id where a.organization_id=$1 and lower(a.provider)=lower($2) and a.kind=$3`,
      [org, provider, kind],
    )
  ).rows;
  const lines = report.lines.map((line) => ({
    ...line,
    match: matchIdentities(line.identifiers, accounts),
  }));
  return lines;
}

export type MatchedLine = Awaited<ReturnType<typeof matchReport>>[number];
export type PriorLine = {
  account_id: string | null;
  raw_identifiers: { identifiers?: Identity[]; section?: string };
};
export function hasReportOverlap(prior: PriorLine[], lines: MatchedLine[]) {
  return prior.some(
    (old) =>
      !Array.isArray(old.raw_identifiers?.identifiers) ||
      !old.raw_identifiers.identifiers?.some((i) => i.eligible) ||
      lines.some(
        (line) =>
          !line.identifiers[0]?.eligible ||
          !old.raw_identifiers.identifiers?.[0]?.eligible ||
          line.match.status === "conflicting" ||
          (old.raw_identifiers.identifiers[0].namespace !==
            line.identifiers[0].namespace &&
            !(
              old.account_id &&
              line.match.accountId &&
              old.account_id !== line.match.accountId
            )) ||
          (old.account_id !== null &&
            old.account_id === line.match.accountId) ||
          old.raw_identifiers.identifiers!.some(
            (a) =>
              a.eligible &&
              line.identifiers.some(
                (b) =>
                  b.eligible &&
                  a.namespace === b.namespace &&
                  a.value === b.value,
              ),
          ),
      ),
  );
}

export function normalizedRows(report: NormalizedReport, lines: MatchedLine[]) {
  return lines.map((l) => ({
    coordinate: l.coordinate,
    account_id: l.match.accountId,
    merchant_id: l.match.merchantId,
    raw_identifiers: {
      version: 1,
      family: report.family,
      section: report.section,
      variant: report.variant,
      identifiers: l.identifiers,
      match: l.match,
      ...(l.otherProcessor ? {otherProcessor:l.otherProcessor}:{}),
      amountEncoding: {
        kind: l.amountKind,
        ...(l.amountBinary ? { binary: l.amountBinary } : {}),
      },
    },
    source_payout_raw: l.sourcePayout?.rawAmount ?? null,
    source_payout_amount: l.sourcePayout?.amount ?? null,
    source_payout_coordinate: l.sourcePayout?.coordinate ?? null,
    source_period: l.sourcePeriod,
    raw_amount: l.rawAmount,
    amount: l.amount,
  }));
}

export type MappingSource = {
  provider: string;
  report_scope: string;
  version: number;
  role: string;
  format: string;
  mapping: Record<string, unknown>;
};
export async function ensureReportDefinition(
  db: Database,
  org: string,
  sourceId: string,
  s: MappingSource,
  report: NormalizedReport,
  reject: Reject,
) {
  const c = CATALOG.find((c) => c.id === report.family);
  const standard = report.adapterVersion === STANDARD_ADAPTER;
  const explicit = report.adapterVersion === EXPLICIT_ADAPTER;
  const legacyPin =
    report.family === OTHER_PROCESSORS
      ? "68fed62e36a570a39eb224dac84b775ef7041145"
      : SOURCE_PIN;
  const knownDefinition =
    c &&
    ((s.version === 1 &&
      !s.mapping.adapterVersion &&
      s.mapping.field === c.field) ||
      (s.version === 2 &&
        s.mapping.adapterVersion === ADAPTER_VERSION &&
        s.mapping.field === c.field &&
        s.mapping.sourcePin === legacyPin) ||
      (s.version === 3 &&
        s.mapping.adapterVersion === STANDARD_ADAPTER &&
        s.mapping.field === STANDARD_FIELD &&
        s.mapping.sourcePin === STANDARD_PIN) ||
      (s.version === 4 && s.mapping.adapterVersion === EXPLICIT_ADAPTER &&
        s.mapping.field === STANDARD_FIELD && s.mapping.sourcePin === EXPLICIT_PIN));
  if (
    !c ||
    s.provider !== c.provider ||
    s.mapping.catalogId !== c.id ||
    !knownDefinition ||
    JSON.stringify(s.mapping.formats) !== JSON.stringify(c.formats) ||
    (!standard && !explicit && report.adapterVersion !== ADAPTER_VERSION) ||
    !report.lines.length ||
    new Set(report.lines.map((l) => l.coordinate)).size !== report.lines.length
  )
    return reject("invalid");
  const mapping = {
    catalogId: c.id,
    formats: c.formats,
    field: standard || explicit ? STANDARD_FIELD : c.field,
    period: c.period,
    adapterVersion: report.adapterVersion,
    sourcePin: explicit ? EXPLICIT_PIN : standard ? STANDARD_PIN : legacyPin,
    ...(report.family === OTHER_PROCESSORS
      ? { sourcePolicy: "other-processors-retained-v1" }
      : {}),
  };
  const version = explicit ? 4 : standard ? 3 : 2;
  if (s.version !== version) {
    await db.query(
      `insert into residual_report_definitions(organization_id,provider,report_scope,version,role,format,mapping) values($1,$2,$3,$6,'revenue',$4,$5::jsonb) on conflict(organization_id,provider,report_scope,version) do nothing`,
      [
        org,
        s.provider,
        s.report_scope,
        s.format,
        JSON.stringify(mapping),
        version,
      ],
    );
    const next = (
      await db.query<{ id: string; matches: boolean }>(
        `select id,(mapping=$4::jsonb and role='revenue') as matches from residual_report_definitions where organization_id=$1 and provider=$2 and report_scope=$3 and version=$5`,
        [org, s.provider, s.report_scope, JSON.stringify(mapping), version],
      )
    ).rows[0];
    if (!next?.matches) return reject("conflict");
    await db.query(
      `update residual_revision_sources set definition_id=$2 where id=$1`,
      [sourceId, next.id],
    );
  } else if (
    s.mapping.adapterVersion !== report.adapterVersion ||
    s.mapping.sourcePin !== mapping.sourcePin
  )
    return reject("conflict");
  return c;
}
