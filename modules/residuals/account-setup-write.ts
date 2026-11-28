import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import { residualDigest } from "./foundation";
import { scopeFor, predecessor } from "./economics-write";
import {
  effectiveTerm,
  emptyTerms,
  type EconomicsTerm,
  type TermValues,
} from "./economics-contracts";
import type { AccountSetup } from "./account-setup";
export async function readAccountTermTimeline(
  db: Database,
  org: string,
  schedule: string | null,
) {
  if (!schedule) return [];
  return (
    await db.query<EconomicsTerm>(
      `select t.id,t.schedule_id,t.generation,t.effective_month::text,t.mode,t.basis,t.rate::text,t.low_rate::text,t.moderate_rate::text,t.high_rate::text,t.monthly_cents::text,exists(select 1 from residual_term_cancellations c where c.term_version_id=t.id) as cancelled from residual_term_versions t where t.organization_id=$1 and t.schedule_id=$2 order by t.generation`,
      [org, schedule],
    )
  ).rows;
}
export async function configureAccountTerms(
  db: Database,
  actor: { organizationId: string; userId: string },
  i: AccountSetup,
  reject: (c: "denied" | "conflict" | "invalid") => never,
) {
  const org = actor.organizationId;
  if (
    !(
      await db.query(
        `select 1 from merchants m join merchant_accounts a on a.merchant_id=m.id and a.organization_id=m.organization_id where m.organization_id=$1 and m.id=$2 and a.id=$3 for update of m,a`,
        [org, i.merchantId, i.accountId],
      )
    ).rows.length
  )
    return reject("denied");
  const old = (
    await db.query<{ id: string; generation: number }>(
      `select id,generation from residual_term_schedules where organization_id=$1 and merchant_id=$2 and account_id=$3 and payee_id is not distinct from $4::uuid and (($5='company' and component='company_retention') or ($5='recipient' and component in ('primary','merchant_referral'))) for update`,
      [org, i.merchantId, i.accountId, i.payeeId, i.kind],
    )
  ).rows;
  if (
    old.length > 1 ||
    (old[0]?.id ?? null) !== i.expectedScheduleId ||
    (old[0]?.generation ?? 0) !== i.expectedGeneration
  )
    return reject("conflict");
  const before = await readAccountTermTimeline(db, org, old[0]?.id ?? null);
  if (residualDigest(before) !== i.expectedTimelineDigest)
    return reject("conflict");
  if (
    i.continueExisting &&
    !before.some(
      (t) =>
        !t.cancelled &&
        t.mode === "no_residual" &&
        t.effective_month < i.effectiveMonth &&
        effectiveTerm(before, t.schedule_id, t.effective_month)?.id === t.id,
    )
  )
    return reject("invalid");
  if (
    i.continueExisting ||
    (i.kind === "company" && i.terms.mode === "no_residual" && !old[0])
  ) {
    // Initial setup and continuation cannot establish a company claim over recorded
    // recipient rights. Existing dated company boundaries still bound this edit.
    const nextBoundary =
      before
        .filter(
          (t) =>
            t.effective_month > i.effectiveMonth &&
            effectiveTerm(before, t.schedule_id, t.effective_month)?.id ===
              t.id,
        )
        .sort((a, b) => a.effective_month.localeCompare(b.effective_month))[0]
        ?.effective_month ?? null;
    const rights = await db.query(
      `select 1 from residual_term_schedules s cross join lateral (
        select $4::date as month union select t.effective_month from residual_term_versions t
        where t.schedule_id=s.id and t.effective_month>$4::date and ($5::date is null or t.effective_month<$5::date)
      ) dates cross join lateral residual_effective_term($1,s.id,dates.month) t
      where s.organization_id=$1 and s.merchant_id=$2 and s.payee_id is not null
        and (s.account_id=$3 or s.account_id is null) and t.mode<>'no_residual' limit 1`,
      [org, i.merchantId, i.accountId, i.effectiveMonth, nextBoundary],
    );
    if (rights.rows.length) return reject("invalid");
  }
  // A replacement before the next boundary may not silently alter later rights.
  // Where requested, restore the exact prior typed term at the end month, unless
  // an existing live boundary already establishes it. Follow remains follow.
  const restore =
    i.preserveFromMonth && old[0]
      ? effectiveTerm(before, old[0].id, i.preserveFromMonth)
      : null;
  if (i.preserveFromMonth && !restore && i.kind !== "company")
    return reject("conflict");
  if (
    before.some(
      (t) =>
        !t.cancelled &&
        t.effective_month > i.effectiveMonth &&
        i.preserveFromMonth &&
        t.effective_month < i.preserveFromMonth,
    )
  )
    return reject("conflict");
  let scope = old[0];
  if (!scope) {
    if (i.kind === "recipient")
      scope = await scopeFor(
        db,
        org,
        i.merchantId,
        i.accountId,
        i.payeeId!,
        reject,
      );
    else
      scope = (
        await db.query<{ id: string; generation: number }>(
          `insert into residual_term_schedules(organization_id,merchant_id,account_id,component) values($1,$2,$3,'company_retention') returning id,generation`,
          [org, i.merchantId, i.accountId],
        )
      ).rows[0];
  }
  let generation = scope.generation;
  const insert = async (month: string, t: TermValues) =>
    (
      await db.query(
        `insert into residual_term_versions(organization_id,schedule_id,effective_month,generation,replaces_term_version_id,mode,basis,rate,low_rate,moderate_rate,high_rate,monthly_cents,actor_user_id,reason) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id,effective_month::text,generation`,
        [
          org,
          scope.id,
          month,
          ++generation,
          await predecessor(db, scope.id, month),
          t.mode,
          t.basis,
          t.rate,
          t.low_rate,
          t.moderate_rate,
          t.high_rate,
          t.monthly_cents,
          actor.userId,
          i.reason,
        ],
      )
    ).rows[0];
  const added = [await insert(i.effectiveMonth, i.terms)];
  if (i.preserveFromMonth && restore?.effective_month !== i.preserveFromMonth)
    added.push(
      await insert(i.preserveFromMonth, restore ?? emptyTerms("follow")),
    );
  const after = await readAccountTermTimeline(db, org, scope.id);
  return {
    merchantId: i.merchantId,
    accountId: i.accountId,
    scheduleId: scope.id,
    before,
    added,
    after,
    kind: i.kind,
  };
}
