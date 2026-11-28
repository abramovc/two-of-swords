import "server-only";
import { readAccountTermTimeline } from "./account-setup-write";
import { matchOtherProcessorRows } from "./normalization-write";
import { OTHER_PROCESSORS } from "./other-processors";
import { residualDigest } from "./foundation";
import { changedTermMerchants } from "./approval-terms";
import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { merchantVisibility } from "@/modules/merchants/access";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import type {
  EconomicsScope,
  EconomicsTerm,
  MerchantEconomicsView,
} from "./economics-contracts";
import { calculateResiduals, type CalculationInput } from "./calculator";
export const termColumns = `t.id,t.schedule_id,t.generation,t.replaces_term_version_id,t.effective_month::text,t.mode,t.basis,t.rate::text,t.low_rate::text,t.moderate_rate::text,t.high_rate::text,t.monthly_cents::text,t.reason,t.created_at::text, (select jsonb_build_object('reason',c.reason,'actor',coalesce(cu.name,cu.email,'Recorded user'),'at',c.created_at::text) from residual_term_cancellations c left join users cu on cu.id=c.actor_user_id where c.term_version_id=t.id) as cancellation,coalesce(u.name,u.email,'Recorded user') as actor,exists(select 1 from residual_term_cancellations c where c.term_version_id=t.id) as cancelled`;
export async function readEconomicsCatalog(db: Database, org: string) {
  const scopes = (
    await db.query<EconomicsScope>(
      `select s.*,coalesce(p.business_name,p.name) as name from residual_term_schedules s join earnings_payees p on p.id=s.payee_id and p.organization_id=s.organization_id where s.organization_id=$1 and s.component<>'agent_referral' order by case s.component when 'primary' then 0 else 1 end,lower(coalesce(p.business_name,p.name)),s.id`,
      [org],
    )
  ).rows;
  const terms = (
    await db.query<EconomicsTerm>(
      `select ${termColumns} from residual_term_versions t left join users u on u.id=t.actor_user_id where t.organization_id=$1 order by t.schedule_id,t.effective_month,t.generation`,
      [org],
    )
  ).rows;
  const treatments = (
    await db.query<NonNullable<CalculationInput["treatments"]>[number]>(
      `select id,merchant_id,account_id,generation from residual_term_schedules where organization_id=$1 and component='company_retention' order by id`,
      [org],
    )
  ).rows;
  return { scopes, terms, treatments };
}
/** Called under foundation's organization dependency + revision locks, before calculation. */
export async function readCalculationInputs(
  db: Database,
  org: string,
  revision: string,
  month: string,
  replacement?: { sourceId: string; lines: CalculationInput["lines"] },
  replacementEvidence = false,
): Promise<CalculationInput> {
  const catalog = await readEconomicsCatalog(db, org);
  const persistedLines = (
    await db.query<CalculationInput["lines"][number]>(
      `select c.id,c.source_id,c.coordinate,c.adapter_version,c.merchant_id,c.account_id,c.amount::text,c.source_period as "sourcePeriod",s.disposition,jsonb_build_object('family',d.mapping->>'catalogId','arrival',coalesce(c.raw_identifiers->>'intakeOrder',to_char(c.created_at at time zone 'UTC','YYYY-MM-DD HH24:MI:SS.US')),'provider',coalesce(c.raw_identifiers->'otherProcessor'->>'reportedProcessor',d.provider),'checksum',(select checksum from residual_artifacts where id=s.artifact_id),'identifiers',c.raw_identifiers->'identifiers','other',c.raw_identifiers->'otherProcessor') as "sourceIdentity",case when c.source_payout_raw is null then null else jsonb_build_object('rawAmount',c.source_payout_raw,'amount',c.source_payout_amount::text,'coordinate',c.source_payout_coordinate,'field','Payouts','version','cardconnect-payouts-v1','artifactId',s.artifact_id,'sha256',(select checksum from residual_artifacts a where a.id=s.artifact_id and a.organization_id=s.organization_id)) end as source_payout from residual_contributions c join residual_revision_sources s on s.id=c.source_id and s.organization_id=c.organization_id join residual_report_definitions d on d.id=s.definition_id and d.organization_id=s.organization_id where c.organization_id=$1 and c.revision_id=$2 and s.selected and d.role='revenue' order by c.id`,
      [org, revision],
    )
  ).rows;
  const lines = replacement
    ? [
        ...persistedLines.filter((l) => l.source_id !== replacement.sourceId),
        ...replacement.lines,
      ]
    : persistedLines;
  // Old calculations retain their exact input shape. Mixed-source review starts only after intake.
  if (!replacementEvidence && !lines.some((l) => l.sourceIdentity?.family === OTHER_PROCESSORS))
    for (const line of lines) delete line.sourceIdentity;
  const accounts = (
    await db.query<CalculationInput["accounts"][number]>(
      `select id,merchant_id,identifier from merchant_accounts where organization_id=$1 order by id`,
      [org],
    )
  ).rows;
  const risk = (
    await db.query<CalculationInput["risk"][number]>(
      `select * from residual_merchant_risk($1) order by merchant_id`,
      [org],
    )
  ).rows;
  const changes = (
    await db.query<CalculationInput["changes"][number]>(
      `select id,schedule_id,intent,reason,mode,basis,rate::text,low_rate::text,moderate_rate::text,high_rate::text,monthly_cents::text from residual_allocation_changes where organization_id=$1 and revision_id=$2 order by id`,
      [org, revision],
    )
  ).rows;
  const adjustments = (
    await db.query<CalculationInput["adjustments"][number]>(
      `select id,payee_id,merchant_id,cents::text,reason from residual_adjustments where organization_id=$1 and revision_id=$2 order by id`,
      [org, revision],
    )
  ).rows;
  const decisions = (
    await db.query<CalculationInput["decisions"][number]>(
      `select id,contribution_id,source_id,kind,reason,evidence from residual_decisions where organization_id=$1 and revision_id=$2 order by id`,
      [org, revision],
    )
  ).rows;
  // Explicit reviewed associations overlay immutable normalization evidence.
  // A corrected current account must be reviewed again; never move old evidence.
  for (const line of lines) {
    if (!replacementEvidence) delete line.sourcePeriod;
    const links = decisions.filter(
      (d) =>
        d.contribution_id === line.id &&
        d.kind === "allocation" &&
        typeof d.evidence.accountId === "string",
    );
    if (links.length === 1) {
      const a = accounts.find(
        (a) =>
          a.id === links[0].evidence.accountId &&
          a.merchant_id === links[0].evidence.merchantId,
      );
      line.original_account_id = line.account_id;
      line.original_merchant_id = line.merchant_id;
      line.account_id = a?.id ?? null;
      line.merchant_id = a?.merchant_id ?? null;
    }
  }
  const otherLines = lines.filter(
    (l) => l.sourceIdentity?.family === OTHER_PROCESSORS,
  );
  if (otherLines.length) {
    const matches = await matchOtherProcessorRows(
      db,
      org,
      otherLines.map((l) => ({
        identifiers: l.sourceIdentity!.identifiers ?? [],
        otherProcessor: l.sourceIdentity!.other,
      })),
    );
    for (const [index, line] of otherLines.entries()) {
      const currentMatch = matches[index];
      line.sourceIdentity!.matchEvidence = currentMatch.matchEvidence;
      // Immutable normalization and old link decisions are not current authority.
      // Do not silently move an old contribution to a newly matching account.
      if (
        currentMatch.match.accountId !== line.account_id ||
        currentMatch.match.merchantId !== line.merchant_id
      ) {
        line.original_account_id ??= line.account_id;
        line.original_merchant_id ??= line.merchant_id;
        line.account_id = null;
        line.merchant_id = null;
      }
    }
  }
  const captured = (
    await db.query<{ merchant_id: string }>(
      `select distinct s.merchant_id from residual_term_baselines b join residual_term_schedules s on s.id=b.schedule_id and s.organization_id=b.organization_id where b.organization_id=$1 and b.revision_id=$2 and s.merchant_id is not null`,
      [org, revision],
    )
  ).rows;
  const merchantIds = [
    ...new Set([
      ...lines.flatMap((l) => (l.merchant_id ? [l.merchant_id] : [])),
      ...captured.map((s) => s.merchant_id),
      ...catalog.scopes
        .filter((s) => changes.some((c) => c.schedule_id === s.id))
        .flatMap((s) => (s.merchant_id ? [s.merchant_id] : [])),
    ]),
  ];
  return {
    month,
    ...catalog,
    merchantIds,
    lines,
    accounts,
    risk,
    changes,
    adjustments,
    decisions,
  };
}
/** Admin economics is separate from workspace access. No earnings association grants this read. */
export async function readMerchantEconomics(
  db: Database,
  actor: { organizationId: string; userId: string },
  merchantId: string,
): Promise<MerchantEconomicsView | null> {
  await db.query("begin");
  try {
    const member = (
      await db.query<{ role: string }>(
        `select role from organization_memberships where organization_id=$1 and user_id=$2 and status='active' for share`,
        [actor.organizationId, actor.userId],
      )
    ).rows[0];
    await db.query(`select residual_lock_dependencies($1)`, [
      actor.organizationId,
    ]);
    const visible = new PgDialect().sqlToQuery(
      sql`select 1 from merchants where merchants.id=${merchantId}::uuid and ${merchantVisibility({ organization: { id: actor.organizationId }, user: { id: actor.userId } })} for share`,
    );
    const authorized =
      member && (await db.query(visible.sql, visible.params)).rows.length;
    if (!authorized) {
      await db.query("rollback");
      return null;
    }
    const merchant = (
      await db.query<{ name: string; month: string }>(
        `select coalesce(display_name,dba_name,legal_name,'Merchant') as name,date_trunc('month',current_date)::date::text as month from merchants where organization_id=$1 and id=$2`,
        [actor.organizationId, merchantId],
      )
    ).rows[0];
    if (!merchant) {
      await db.query("rollback");
      return null;
    }
    const admin = member!.role === "admin";
    const own = admin
      ? null
      : (
          await db.query<{ id: string }>(
            `select p.id from earnings_payees p join users u on u.id=p.user_id where p.organization_id=$1 and p.user_id=$2 and p.user_link_evidence is not null and u.clerk_user_id is not null for share of p,u`,
            [actor.organizationId, actor.userId],
          )
        ).rows[0]?.id;
    if (!admin && !own) {
      await db.query("rollback");
      return null;
    }
    const catalog = await readEconomicsCatalog(db, actor.organizationId);
    const accounts = (
      await db.query<MerchantEconomicsView["accounts"][number]>(
        `select id,provider,kind,identifier from merchant_accounts where organization_id=$1 and merchant_id=$2 order by created_at,id`,
        [actor.organizationId, merchantId],
      )
    ).rows;
    const partners = (
      await db.query<MerchantEconomicsView["partners"][number]>(
        `select id,coalesce(business_name,name) as name,kind from earnings_payees where organization_id=$1 order by lower(coalesce(business_name,name)),id`,
        [actor.organizationId],
      )
    ).rows;
    const risk =
      (
        await db.query<NonNullable<MerchantEconomicsView["risk"]>>(
          `select risk_tier,source_kind from residual_merchant_risk($1) where merchant_id=$2`,
          [actor.organizationId, merchantId],
        )
      ).rows[0] ?? null;
    const scoped = catalog.scopes.filter(
      (s) => s.merchant_id === merchantId && (admin || s.payee_id === own),
    );
    const ids = new Set(scoped.flatMap((s) => [s.id, s.agreement_schedule_id]));
    const initializableScopeIds = admin
      ? (
          await db.query<{ id: string }>(
            `select s.id from residual_term_schedules s where s.organization_id=$1 and s.merchant_id=$2 and s.payee_id is not null and s.generation=0 and not exists(select 1 from residual_term_versions v where v.schedule_id=s.id) and not exists(select 1 from residual_allocation_changes c where c.schedule_id=s.id and c.intent<>'month_only')`,
            [actor.organizationId, merchantId],
          )
        ).rows.map((s) => s.id)
      : [];
    const approved = (
      await db.query<{
        id: string;
        month: string;
        payee_id: string;
        detail: {
          lines?: {
            merchantId: string;
            accountId: string | null;
            rate: string | null;
            scheduleId: string;
            identifier?: string | null;
          }[];
        };
      }>(
        `select r.id,m.reporting_month::text as month,r.payee_id,r.detail from residual_recipient_results r join residual_revisions v on v.id=r.revision_id join residual_months m on m.id=v.month_id where r.organization_id=$1 and v.status='approved' and exists(select 1 from residual_term_schedules s where s.organization_id=r.organization_id and s.payee_id=r.payee_id and s.merchant_id=$2) order by m.reporting_month desc,v.revision desc`,
        [actor.organizationId, merchantId],
      )
    ).rows;
    const recorded = approved
      .filter((r) => admin || r.payee_id === own)
      .flatMap((r) => {
        const lines = Array.isArray(r.detail?.lines)
          ? r.detail.lines.filter((l) => l.merchantId === merchantId)
          : [];
        return lines.length
          ? [
              {
                id: r.id,
                month: r.month.slice(0, 7),
                partnerId: r.payee_id,
                kind: scoped.some(
                  (s) => s.payee_id === r.payee_id && s.component === "primary",
                )
                  ? "primary"
                  : "additional",
                terms: lines.map((l) => ({
                  lookupId: l.accountId
                    ? (l.identifier ?? "Account identifier not recorded")
                    : "Business monthly amount",
                  share: l.rate ?? null,
                })),
              },
            ]
          : [];
      });
    const treatments = admin
      ? await Promise.all(
          catalog.treatments
            .filter((t) => t.merchant_id === merchantId)
            .map(async (t) => ({
              ...t,
              terms: catalog.terms.filter((v) => v.schedule_id === t.id),
              timelineDigest: residualDigest(
                await readAccountTermTimeline(db, actor.organizationId, t.id),
              ),
            })),
        )
      : [];
    await db.query("commit");
    return {
      merchantId,
      ...merchant,
      admin,
      ownPayeeId: own ?? null,
      accounts,
      partners: partners.filter((p) => admin || p.id === own),
      scopes: scoped,
      initializableScopeIds,
      terms: catalog.terms.filter((t) => ids.has(t.schedule_id)),
      risk,
      recorded,
      treatments,
    };
  } catch (e) {
    await db.query("rollback").catch(() => undefined);
    throw e;
  }
}
export type DraftEconomicsView = {
  revisionId: string;
  generation: number;
  month: string;
  merchantId: string;
  name: string;
  inputs: CalculationInput;
  changed: boolean;
  results: Record<string, unknown> | null;
  reviewedInputs: CalculationInput | null;
  dependencyDigest: string;
  partners: { id: string; name: string }[];
  preview: ReturnType<typeof calculateResiduals> | null;
};
export async function readDraftEconomics(
  db: Database,
  actor: { organizationId: string; userId: string },
  month: string,
  merchantId: string,
): Promise<DraftEconomicsView | null> {
  await db.query("begin");
  try {
    if (
      !(
        await db.query(
          `select 1 from organization_memberships where organization_id=$1 and user_id=$2 and role='admin' and status='active' for share`,
          [actor.organizationId, actor.userId],
        )
      ).rows.length
    ) {
      await db.query("rollback");
      return null;
    }
    await db.query(`select residual_lock_dependencies($1)`, [
      actor.organizationId,
    ]);
    await db.query(`select residual_lock_month($1,$2::date)`, [
      actor.organizationId,
      month,
    ]);
    const r = (
      await db.query<{
        id: string;
        generation: number;
        results: Record<string, unknown> | null;
        changed: boolean;
      }>(
        `select r.id,r.generation,r.results,(not residual_dependencies_current(r.organization_id,r.id,r.results->'foundationDependencies') and r.calculation_version is not null) or exists(select 1 from residual_term_baselines b join residual_term_schedules s on s.id=b.schedule_id where b.revision_id=r.id and residual_baseline_changed(b.organization_id,b.revision_id,b.schedule_id)) as changed from residual_revisions r join residual_months m on m.id=r.month_id where r.organization_id=$1 and m.reporting_month=$2 and r.status='draft' for share of r`,
        [actor.organizationId, month],
      )
    ).rows[0];
    const m = (
      await db.query<{ name: string }>(
        `select coalesce(display_name,dba_name,legal_name,'Merchant') as name from merchants where id=$1 and organization_id=$2`,
        [merchantId, actor.organizationId],
      )
    ).rows[0];
    if (!r || !m) {
      await db.query("rollback");
      return null;
    }
    const inputs = await readCalculationInputs(
      db,
      actor.organizationId,
      r.id,
      month,
    );
    const partners = (
      await db.query<{ id: string; name: string }>(
        `select id,coalesce(business_name,name) as name from earnings_payees where organization_id=$1 order by lower(coalesce(business_name,name)),id`,
        [actor.organizationId],
      )
    ).rows;
    // The prior successful calculation's immutable preparation receipt is the
    // reviewed evidence, including cancellations, scopes and risk as they were.
    const reviewedInputs =
      (
        await db.query<{ inputs: CalculationInput }>(
          `select prep.result->'calculationInputs' as inputs
       from residual_mutation_receipts saved
       join residual_mutation_receipts prep on prep.organization_id=saved.organization_id
         and prep.actor_user_id=saved.actor_user_id
         and prep.request_id=(saved.input->>'preparationId')::uuid
         and prep.operation='prepareCalculation'
       where saved.organization_id=$1 and saved.operation='persistCalculation'
         and saved.input->>'revisionId'=$2
         and ($3::uuid is null or saved.request_id=$3::uuid)
       order by saved.created_at desc,saved.id desc limit 1`,
          [
            actor.organizationId,
            r.id,
            r.results?.reviewedCalculationRequestId ?? null,
          ],
        )
      ).rows[0]?.inputs ?? null;
    const dependencyDigest = residualDigest(
      (
        await db.query<{ value: unknown }>(
          "select residual_month_dependencies($1,$2,residual_dependency_snapshot($1,$2)) as value",
          [actor.organizationId, r.id],
        )
      ).rows[0].value,
    );
    // Refresh the reporting-month preview without changing draft state on a GET.
    let preview: ReturnType<typeof calculateResiduals> | null = null;
    try {
      preview = calculateResiduals(inputs);
    } catch {
      /* Unsupported inputs remain unresolved. */
    }
    await db.query("commit");
    return {
      revisionId: r.id,
      generation: r.generation,
      month,
      merchantId,
      name: m.name,
      inputs,
      changed:
        r.changed ||
        changedTermMerchants(reviewedInputs, inputs).includes(merchantId),
      results: r.results,
      reviewedInputs,
      dependencyDigest,
      partners,
      preview,
    };
  } catch (e) {
    await db.query("rollback").catch(() => undefined);
    throw e;
  }
}
