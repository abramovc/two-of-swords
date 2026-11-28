import "server-only";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import { residualDigest } from "./foundation";
import { effectiveTerm } from "./economics-contracts";
import { resolveTerms, type CalculationInput } from "./calculator";

/** Review the effective entitlement inventory for this draft's businesses,
 * including recipients absent from the last result. Future boundaries are not
 * financial changes to the reporting month. Configuration generation locks stay
 * in the writers. */
export function changedTermMerchants(before: CalculationInput | null, now: CalculationInput) {
  if (!before) return [];
  const merchants = new Set([...before.merchantIds ?? [], ...now.merchantIds ?? [],
    ...before.lines.flatMap(l => l.merchant_id ? [l.merchant_id] : []),
    ...now.lines.flatMap(l => l.merchant_id ? [l.merchant_id] : [])]);
  const scopes = (x: CalculationInput, merchant: string) =>
    [...x.scopes, ...(x.treatments ?? []).map(t => ({...t,payee_id:null,component:'company_retention',agreement_schedule_id:null}))]
      .filter(s => s.merchant_id === merchant && (!s.account_id || x.accounts.some(a => a.id === s.account_id && a.merchant_id === merchant)));
  const relevant = (x: CalculationInput, merchant: string) => {
    const accounts = new Set(x.lines.filter(l => l.merchant_id === merchant).flatMap(l => l.account_id ? [l.account_id] : []));
    const active=x.scopes.filter(s=>s.merchant_id===merchant && (!s.account_id || x.accounts.some(a=>a.id===s.account_id && a.merchant_id===merchant)) && (effectiveTerm(x.terms,s.id,x.month) || x.changes.some(c=>c.schedule_id===s.id)));
    const broadFixed=active.filter(s=>!s.account_id && resolveTerms(x,s).values?.mode==='fixed');
    return scopes(x,merchant).filter(s=>{
      const term=effectiveTerm(x.terms,s.id,x.month),change=x.changes.find(c=>c.schedule_id===s.id);
      const inherited=(change??term)?.mode==='follow' && s.agreement_schedule_id ? effectiveTerm(x.terms,s.agreement_schedule_id,x.month) : null;
      return (term || change) && (!s.account_id || accounts.has(s.account_id) || (change??inherited??term)?.mode==='fixed' || change || broadFixed.some(b=>b.payee_id===s.payee_id && b.component===s.component));
    });
  };
  return [...merchants].filter(merchant=>{
    // Compare BOTH old and new catalogs over the same relevant scope set. An
    // added source/captured scope is a draft-input change, not a changed external
    // agreement that was already present in the immutable earlier catalog.
    const selected=[...relevant(before,merchant),...relevant(now,merchant)];
    const ids=new Set(selected.map(s=>s.id));
    const inheritedIds=new Set(selected.filter(s=>[before,now].some(x=>(x.changes.find(c=>c.schedule_id===s.id)??effectiveTerm(x.terms,s.id,x.month))?.mode==='follow')).map(s=>s.id));
    const termsFor=(x:CalculationInput)=>scopes(x,merchant).filter(s=>ids.has(s.id)).map(s=>{
      const term=effectiveTerm(x.terms,s.id,x.month);
      const inherited=inheritedIds.has(s.id) && s.agreement_schedule_id ? effectiveTerm(x.terms,s.agreement_schedule_id,x.month) : null;
      const values=(t:typeof term)=>t?{id:t.id,mode:t.mode,basis:t.basis,rate:t.rate,low_rate:t.low_rate,moderate_rate:t.moderate_rate,high_rate:t.high_rate,monthly_cents:t.monthly_cents}:null;
      return {id:s.id,payee_id:s.payee_id,component:s.component,merchant_id:s.merchant_id,account_id:s.account_id,term:values(term),inherited:values(inherited)};
    }).sort((a,b)=>a.id.localeCompare(b.id));
    return residualDigest(termsFor(before))!==residualDigest(termsFor(now));
  }).sort();
}
export async function termChanges(
  db: Database,
  org: string,
  revision: string,
  now: CalculationInput,
) {
  const prior = (
    await db.query<{ inputs: CalculationInput; calculation: string }>(
      `select prep.result->'calculationInputs' as inputs,saved.request_id::text as calculation
    from residual_revisions r join residual_mutation_receipts saved on saved.organization_id=r.organization_id and saved.request_id=(r.results->>'reviewedCalculationRequestId')::uuid and saved.operation='persistCalculation'
    join residual_mutation_receipts prep on prep.organization_id=saved.organization_id and prep.actor_user_id=saved.actor_user_id and prep.request_id=(saved.input->>'preparationId')::uuid
    where r.id=$1 and r.organization_id=$2`,
      [revision, org],
    )
  ).rows[0];
  const changed = changedTermMerchants(prior?.inputs ?? null, now);
  return { changed, calculation: prior?.calculation };
}
export async function unresolvedTermChanges(
  db: Database,
  org: string,
  revision: string,
  now: CalculationInput,
) {
  const { changed, calculation } = await termChanges(db, org, revision, now);
  if (!changed.length) return [];
  const current = (await db.query<{inventory: unknown; financial: unknown}>(
    `select inventory,residual_month_dependencies($1,$2,inventory) as financial
     from (select residual_dependency_snapshot($1,$2) as inventory) i`,[org,revision])).rows[0];
  const receipts=(await db.query<{merchant:string; result:{reviewedDependencyDigest?:string;reviewedFinancialDependencies?:unknown}}>(
    `select input->>'merchantId' as merchant,result from residual_mutation_receipts
     where organization_id=$1 and input->>'revisionId'=$2 and operation='saveDraftAllocation'
     and result->>'reviewedCalculationRequestId'=$3`,[org,revision,calculation])).rows;
  // Legacy receipts stored a hash, not the observed inventory. Only recover
  // bytes matching that exact hash; transaction timestamps are not observation
  // order. Missing evidence stays fail-closed. New receipts store the projection.
  const inventories=(await db.query<{inventory:unknown}>(
    `select result->'dependencies' as inventory from residual_mutation_receipts
     where organization_id=$1 and operation='prepareCalculation'
     union all select results->'foundationDependencies' from residual_revisions where organization_id=$1
     union all select results->'foundationPreparation'->'dependencies' from residual_revisions where organization_id=$1`,[org])).rows;
  const byDigest=new Map([current.inventory,...inventories.map(r=>r.inventory)].filter(Boolean).map(v=>[residualDigest(v),v]));
  const accepted:string[]=[];
  for (const receipt of receipts) {
    if (!changed.includes(receipt.merchant)) continue;
    let reviewed=receipt.result.reviewedFinancialDependencies;
    if (!reviewed) {
      const inventory=byDigest.get(receipt.result.reviewedDependencyDigest ?? '');
      if (inventory) reviewed=(await db.query<{financial:unknown}>(
        'select residual_month_dependencies($1,$2,$3::jsonb) as financial',[org,revision,JSON.stringify(inventory)])).rows[0].financial;
    }
    if (reviewed && current.financial && residualDigest(reviewed)===residualDigest(current.financial)) accepted.push(receipt.merchant);
  }
  return changed.filter((m) => !accepted.includes(m));
}

export async function pendingTermReviews(
  db: Database,
  org: string,
  revision: string,
) {
  const row = (
    await db.query<{
      merchants: string[] | null;
      calculation: string;
      digest: string;
    }>(
      `select coalesce(results->'reviewRequired',results->'foundationPreparation'->'reviewRequired') as merchants,results->>'reviewedCalculationRequestId' as calculation,results->>'foundationDependencyDigest' as digest from residual_revisions where organization_id=$1 and id=$2`,
      [org, revision],
    )
  ).rows[0];
  if (!row?.merchants?.length) return [];
  const done = (
    await db.query<{ merchant: string }>(
      `select input->>'merchantId' as merchant from residual_mutation_receipts where organization_id=$1 and operation='reviewCalculation' and input->>'revisionId'=$2 and input->>'calculationRequestId'=$3 and (input->>'dependencyDigest'=$4 or result->>'reviewedCalculationDependencyDigest'=$4)`,
      [org, revision, row.calculation, row.digest],
    )
  ).rows.map((x) => x.merchant);
  return row.merchants.filter((id) => !done.includes(id));
}
