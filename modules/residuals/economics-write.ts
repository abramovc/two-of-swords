import "server-only";
import { residualDigest } from "./foundation";
import { readCalculationInputs } from "./economics-queries";
import { allocationReplacementReviews } from "./replacement-decisions";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import {
  emptyTerms,
  type EconomicsMutation,
  type TermValues,
} from "./economics-contracts";
type Reject = (code: "invalid" | "denied" | "conflict") => never;
type Scope = {
  id: string;
  generation: number;
  agreement_schedule_id: string | null;
  payee_id: string;
  account_id: string | null;
};
export async function scopeFor(
  db: Database,
  org: string,
  merchant: string,
  account: string | null,
  payee: string,
  reject: Reject,
): Promise<Scope> {
  const p = (
    await db.query<{ kind: string }>(
      `select kind from earnings_payees where organization_id=$1 and id=$2 for update`,
      [org, payee],
    )
  ).rows[0];
  if (!p) return reject("denied");
  if (
    account &&
    !(
      await db.query(
        `select 1 from merchant_accounts where organization_id=$1 and merchant_id=$2 and id=$3`,
        [org, merchant, account],
      )
    ).rows.length
  )
    return reject("conflict");
  const component = p.kind === "agent" ? "primary" : "merchant_referral";
  await db.query(
    `insert into residual_term_schedules(organization_id,payee_id,component) values($1,$2,$3) on conflict do nothing`,
    [org, payee, component],
  );
  const root = (
    await db.query<{ id: string }>(
      `select id from residual_term_schedules where organization_id=$1 and payee_id=$2 and component=$3 and merchant_id is null`,
      [org, payee, component],
    )
  ).rows[0];
  await db.query(
    `insert into residual_term_schedules(organization_id,payee_id,merchant_id,account_id,component,agreement_schedule_id) values($1,$2,$3,$4,$5,$6) on conflict do nothing`,
    [org, payee, merchant, account, component, root.id],
  );
  const scope = (
    await db.query<Scope>(
      `select id,generation,agreement_schedule_id,payee_id,account_id from residual_term_schedules where organization_id=$1 and merchant_id=$2 and account_id is not distinct from $3::uuid and payee_id=$4 and component=$5 for update`,
      [org, merchant, account, payee, component],
    )
  ).rows[0];
  if (!scope || scope.agreement_schedule_id !== root.id)
    return reject("conflict");
  return scope;
}
export async function predecessor(
  db: Database,
  schedule: string,
  month: string,
) {
  return (
    (
      await db.query<{ id: string }>(
        `select id from residual_term_versions where schedule_id=$1 and effective_month=$2 order by generation desc limit 1`,
        [schedule, month],
      )
    ).rows[0]?.id ?? null
  );
}
export async function baseline(
  db: Database,
  org: string,
  revision: string,
  schedule: string,
  month: string,
) {
  await db.query(
    `insert into residual_term_baselines(organization_id,revision_id,schedule_id,generation,term_version_id) select $1,$2,s.id,s.generation,(select id from residual_effective_term($1,s.id,$4::date)) from residual_term_schedules s where s.organization_id=$1 and (s.id=$3 or s.id=(select agreement_schedule_id from residual_term_schedules where id=$3)) on conflict(revision_id,schedule_id) do update set generation=excluded.generation,term_version_id=excluded.term_version_id`,
    [org, revision, schedule, month],
  );
}
const values = (t: TermValues) => [
  t.mode,
  t.basis,
  t.rate,
  t.low_rate,
  t.moderate_rate,
  t.high_rate,
  t.monthly_cents,
];
/** Runs inside foundation's existing Admin/org/request transaction and receipt. */
export async function mutateEconomics(
  db: Database,
  actor: { organizationId: string; userId: string },
  input: EconomicsMutation,
  reject: Reject,
) {
  const org = actor.organizationId;
  if (
    !(
      await db.query(
        `select 1 from merchants where id=$1 and organization_id=$2 for update`,
        [input.merchantId, org],
      )
    ).rows.length
  )
    return reject("denied");
  if (input.operation === "initializeMerchantTerms") {
    // A month-only proposal can create an empty scope. Initialize its continuing
    // terms without changing that proposal or its reviewed baseline. Existing
    // changed-term review still protects the draft; recurring proposals conflict.
    // This never relaxes the historical-edit guard or replaces an old term.
    const scope = await scopeFor(
      db,
      org,
      input.merchantId,
      input.accountId,
      input.payeeId,
      reject,
    );
    if (
      scope.generation !== 0 ||
      (
        await db.query(
          `select 1 from residual_term_versions where schedule_id=$1 union all select 1 from residual_allocation_changes where schedule_id=$1 and intent<>'month_only' limit 1`,
          [scope.id],
        )
      ).rows.length
    )
      return reject("conflict");
    const terms = [];
    for (const [index, entry] of input.entries.entries()) {
      const after = (
        await db.query(
          `insert into residual_term_versions(organization_id,schedule_id,effective_month,generation,mode,basis,rate,low_rate,moderate_rate,high_rate,monthly_cents,actor_user_id,reason) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id,effective_month::text,generation,mode,basis,rate::text`,
          [
            org,
            scope.id,
            entry.effectiveMonth,
            index + 1,
            ...values(entry.terms),
            actor.userId,
            input.reason,
          ],
        )
      ).rows[0];
      terms.push(after);
    }
    return {
      merchantId: input.merchantId,
      accountId: input.accountId,
      scheduleId: scope.id,
      before: null,
      terms,
    };
  }
  if (input.operation === "saveMerchantTerms") {
    const current = (
      await db.query<{ month: string }>(
        `select date_trunc('month',current_date)::date::text as month`,
      )
    ).rows[0].month;
    if (input.effectiveMonth < current) return reject("invalid");
    const scope = await scopeFor(
      db,
      org,
      input.merchantId,
      input.accountId,
      input.payeeId,
      reject,
    );
    if (scope.generation !== input.expectedGeneration)
      return reject("conflict");
    if (
      (await predecessor(db, scope.id, input.effectiveMonth)) !==
      input.replacesTermVersionId
    )
      return reject("conflict");
    const append = async (target: Scope, previous: string | null) => {
      const before =
        (
          await db.query(
            `select id,mode,basis,rate::text,low_rate::text,moderate_rate::text,high_rate::text,monthly_cents::text,effective_month::text from residual_effective_term($1,$2,$3::date)`,
            [org, target.id, input.effectiveMonth],
          )
        ).rows[0] ?? null;
      const after = (
        await db.query(
          `insert into residual_term_versions(organization_id,schedule_id,effective_month,generation,replaces_term_version_id,mode,basis,rate,low_rate,moderate_rate,high_rate,monthly_cents,actor_user_id,reason) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id,mode,basis,rate::text,low_rate::text,moderate_rate::text,high_rate::text,monthly_cents::text,effective_month::text`,
          [
            org,
            target.id,
            input.effectiveMonth,
            target.generation + 1,
            previous,
            ...values(input.terms),
            actor.userId,
            input.reason,
          ],
        )
      ).rows[0];
      return { scheduleId: target.id, before, after };
    };
    const targets: { scope: Scope; previous: string | null }[] = [];
    if (input.allAccounts) {
      const accounts = (
        await db.query<{ id: string }>(
          `select id from merchant_accounts where organization_id=$1 and merchant_id=$2 order by id`,
          [org, input.merchantId],
        )
      ).rows;
      if (
        JSON.stringify(accounts.map((a) => a.id)) !==
        JSON.stringify([...input.allAccounts.ids].sort())
      )
        return reject("conflict");
      const scopes = (
        await db.query<Scope>(
          `select s.id,s.generation,s.agreement_schedule_id,s.payee_id,s.account_id from residual_term_schedules s join merchant_accounts a on a.id=s.account_id and a.merchant_id=s.merchant_id and a.organization_id=s.organization_id where s.organization_id=$1 and s.merchant_id=$2 and s.payee_id=$3 and s.component=(select component from residual_term_schedules where id=$4) order by s.id for update of s`,
          [org, input.merchantId, input.payeeId, scope.id],
        )
      ).rows;
      if (scopes.length !== input.allAccounts.scopes.length)
        return reject("conflict");
      for (const target of scopes) {
        const expected = input.allAccounts.scopes.find(
          (s) => s.id === target.id,
        );
        const previous = await predecessor(db, target.id, input.effectiveMonth);
        if (
          !expected ||
          expected.generation !== target.generation ||
          expected.predecessor !== previous
        )
          return reject("conflict");
        targets.push({ scope: target, previous });
      }
    }
    const { before, after } = await append(scope, input.replacesTermVersionId);
    const accountChanges = [];
    for (const target of targets)
      accountChanges.push(await append(target.scope, target.previous));
    return { merchantId: input.merchantId, before, after, accountChanges };
  }
  const row = (
    await db.query<{ month: string }>(
      `select m.reporting_month::text as month from residual_revisions r join residual_months m on m.id=r.month_id where r.id=$1 and r.organization_id=$2`,
      [input.revisionId, org],
    )
  ).rows[0];
  if (!row) return reject("denied");
  await db.query(`select residual_lock_month($1,$2::date)`, [org, row.month]);
  const rev = (
    await db.query<{ generation: number; status: string }>(
      `select generation,status from residual_revisions where id=$1 and organization_id=$2 for update`,
      [input.revisionId, org],
    )
  ).rows[0];
  if (rev.status !== "draft" || rev.generation !== input.expectedGeneration)
    return reject("conflict");
  const dependencies = (
    await db.query<{ value: unknown }>(
      "select residual_month_dependencies($1,$2,residual_dependency_snapshot($1,$2)) as value",
      [org, input.revisionId],
    )
  ).rows[0].value;
  if (input.expectedDependencyDigest !== residualDigest(dependencies))
    return reject("conflict");
  const staleBaseline =
    (
      await db.query(
        `select 1 from residual_term_baselines b join residual_term_schedules s on s.id=b.schedule_id where b.revision_id=$1 and residual_baseline_changed(b.organization_id,b.revision_id,b.schedule_id) and (s.merchant_id=$2 or s.id in (select agreement_schedule_id from residual_term_schedules where merchant_id=$2)) limit 1`,
        [input.revisionId, input.merchantId],
      )
    ).rows.length > 0;
  const before = (
    await db.query(
      `select c.* from residual_allocation_changes c join residual_term_schedules s on s.id=c.schedule_id where c.revision_id=$1 and c.organization_id=$2 and s.merchant_id=$3 order by c.schedule_id`,
      [input.revisionId, org, input.merchantId],
    )
  ).rows;
  if (input.action === "remove" || input.action === "current") {
    await db.query(
      `delete from residual_allocation_changes c using residual_term_schedules s where c.schedule_id=s.id and c.organization_id=$1 and c.revision_id=$2 and s.merchant_id=$3 and ($4='remove' or c.intent='recurring')`,
      [org, input.revisionId, input.merchantId, input.action],
    );
  } else if (input.action === "replace") {
    // All rows in one transaction: no partially saved recipient vector can escape.
    for (const r of input.rows)
      if (!r.retain)
        await scopeFor(db, org, input.merchantId, null, r.payeeId, reject);
    const scopes = (
      await db.query<Scope>(
        `select s.id,s.generation,s.agreement_schedule_id,s.payee_id,s.account_id from residual_term_schedules s left join merchant_accounts a on a.id=s.account_id where s.organization_id=$1 and s.merchant_id=$2 and s.component not in ('agent_referral','company_retention') and (s.account_id is null or a.merchant_id=s.merchant_id) and (exists(select 1 from residual_term_versions t where t.schedule_id=s.id) or s.payee_id=any($3::uuid[]) or exists(select 1 from residual_allocation_changes c where c.schedule_id=s.id and c.revision_id=$4)) order by s.id for update of s`,
        [
          org,
          input.merchantId,
          input.rows.map((r) => r.payeeId),
          input.revisionId,
        ],
      )
    ).rows;
    // Retain preserves typed terms/proposals. Bind the scope/root vector so a
    // concurrent change cannot be accepted as the supposedly unchanged value.
    for (const recipient of input.rows.filter((r) => r.retain)) {
      const own = scopes.filter((s) => s.payee_id === recipient.payeeId);
      const ids = [
        ...new Set(
          own.flatMap((s) => [
            s.id,
            ...(s.agreement_schedule_id ? [s.agreement_schedule_id] : []),
          ]),
        ),
      ];
      const actual = (
        await db.query<{ id: string; generation: number }>(
          `select id,generation from residual_term_schedules where organization_id=$1 and id=any($2::uuid[]) order by id for update`,
          [org, ids],
        )
      ).rows;
      const expected = [...recipient.retain!].sort((a, b) =>
        a.id.localeCompare(b.id),
      );
      if (!own.length || JSON.stringify(actual) !== JSON.stringify(expected))
        return reject("conflict");
    }
    for (const s of scopes) {
      await baseline(db, org, input.revisionId, s.id, row.month);
      if (input.rows.find((r) => r.payeeId === s.payee_id)?.retain) continue;
      const rate = input.rows.find((r) => r.payeeId === s.payee_id)?.rate;
      const terms: TermValues =
        rate === undefined
          ? emptyTerms("no_residual")
          : {
              ...emptyTerms("no_residual"),
              mode: "percent",
              basis: "payline_top_line",
              rate,
            };
      await db.query(
        `insert into residual_allocation_changes(organization_id,revision_id,schedule_id,intent,effective_month,replaces_term_version_id,mode,basis,rate,low_rate,moderate_rate,high_rate,monthly_cents,reason,actor_user_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) on conflict(revision_id,schedule_id) do update set intent=excluded.intent,effective_month=excluded.effective_month,replaces_term_version_id=excluded.replaces_term_version_id,mode=excluded.mode,basis=excluded.basis,rate=excluded.rate,low_rate=null,moderate_rate=null,high_rate=null,monthly_cents=null,reason=excluded.reason,actor_user_id=excluded.actor_user_id`,
        [
          org,
          input.revisionId,
          s.id,
          input.intent,
          row.month,
          input.intent === "recurring"
            ? await predecessor(db, s.id, row.month)
            : null,
          ...values(terms),
          input.reason,
          actor.userId,
        ],
      );
    }
  }
  // Refresh retained proposal baselines explicitly; month-only records and adjustments survive current/reconfirm.
  const retained = (
    await db.query<{ id: string }>(
      `select s.id from residual_term_schedules s where s.organization_id=$1 and s.merchant_id=$2 and (exists(select 1 from residual_allocation_changes c where c.schedule_id=s.id and c.revision_id=$3) or exists(select 1 from residual_term_baselines b where b.schedule_id=s.id and b.revision_id=$3)) order by s.id`,
      [org, input.merchantId, input.revisionId],
    )
  ).rows;
  for (const s of retained) {
    await baseline(db, org, input.revisionId, s.id, row.month);
    await db.query(
      `update residual_allocation_changes set replaces_term_version_id=case when intent='recurring' then $3::uuid else null end where revision_id=$1 and schedule_id=$2`,
      [input.revisionId, s.id, await predecessor(db, s.id, row.month)],
    );
  }
  const after = (
    await db.query(
      `select c.* from residual_allocation_changes c join residual_term_schedules s on s.id=c.schedule_id where c.revision_id=$1 and c.organization_id=$2 and s.merchant_id=$3 order by c.schedule_id`,
      [input.revisionId, org, input.merchantId],
    )
  ).rows;
  const renewedDecisions: Record<string, unknown>[] = [];
  if (input.action !== "remove" && (await db.query(
    `select 1 from residual_decisions where organization_id=$1 and revision_id=$2 and evidence->'replacementReview'->>'scope'='allocation' limit 1`,
    [org,input.revisionId])).rows.length) {
    const inputs = await readCalculationInputs(db,org,input.revisionId,row.month);
    const ids = allocationReplacementReviews(inputs,input.merchantId).map(d => d.id);
    if (ids.length) {
      renewedDecisions.push(...(await db.query<Record<string,unknown>>(
        `select id,contribution_id,source_id,kind,reason,evidence,actor_user_id,created_at::text from residual_decisions where organization_id=$1 and revision_id=$2 and id=any($3::uuid[]) order by id`,
        [org,input.revisionId,ids])).rows);
      await db.query(`delete from residual_decisions where organization_id=$1 and revision_id=$2 and id=any($3::uuid[])`,[org,input.revisionId,ids]);
      for (const prior of renewedDecisions) await db.query(
        `insert into residual_decisions(organization_id,revision_id,contribution_id,kind,reason,evidence,actor_user_id) values($1,$2,$3,$4,$5,$6::jsonb,$7)`,
        [org,input.revisionId,prior.contribution_id,
          input.action === "replace" && input.rows.length === 0 ? "no_residual" : "allocation",input.reason,
          JSON.stringify({version:1,scope:"allocation",affectedContributionIds:[prior.contribution_id],replacementRenewal:{priorDecision:prior,action:input.action}}),actor.userId]);
    }
  }
  const generation = (
    await db.query<{ generation: number }>(
      `select generation from residual_revisions where id=$1`,
      [input.revisionId],
    )
  ).rows[0].generation;
  const review = (
    await db.query<{ calculation: string | null; dependencies: unknown }>(
      `select results->>'reviewedCalculationRequestId' as calculation,residual_month_dependencies($1,id,residual_dependency_snapshot($1,id)) as dependencies from residual_revisions where id=$2`,
      [org, input.revisionId],
    )
  ).rows[0];
  return {
    revisionId: input.revisionId,
    generation,
    before,
    after,
    renewedDecisions,
    reviewedDependencyDigest: residualDigest(review.dependencies),
    reviewedFinancialDependencies: review.dependencies,
    requiresReview:
      renewedDecisions.length > 0 || staleBaseline || input.action === "current" || input.action === "reconfirm",
    reviewedCalculationRequestId: review.calculation,
  };
}
