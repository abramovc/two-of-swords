/** 952 regression fixture: actual primitives and SQL; outer rollback removes all
 * synthetic rows. Independent session and real COMMIT proof is a separate B gate. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool, type QueryResultRow } from "@neondatabase/serverless";
import { config } from "dotenv";
import type { ApplicationPromotionDatabase } from "@/modules/applications/application-promotion-write";
import { runResidualMutation, reconcileResidualMutation, readResidualMerchantEconomics, type ResidualMutation } from "@/modules/residuals/foundation";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
config({ path: ".env.local", quiet: true });

export async function runResidualCorrectionsFixture(client: ApplicationPromotionDatabase) {
  const org=randomUUID(), foreignOrg=randomUUID(), user=randomUUID(), merchant=randomUUID(), second=randomUUID(), product=randomUUID(), secondProduct=randomUUID(), account=randomUUID(), payee=randomUUID(), schedule=randomUUID();
  const actor={organizationId:org,userId:user};
  let opened=false;
  const db: ApplicationPromotionDatabase={async query<Row extends QueryResultRow>(sql:string,values?:unknown[]) {
    if(sql==='begin') { opened=true; return client.query<Row>('savepoint correction_operation'); }
    if(sql==='commit') { await client.query('set constraints all immediate'); await client.query('set constraints all deferred'); const r=await client.query<Row>('release savepoint correction_operation');opened=false;return r; }
    if(sql==='rollback') { if(!opened)return {rows:[] as Row[],rowCount:0}; await client.query('rollback to savepoint correction_operation');opened=false;return client.query<Row>('release savepoint correction_operation'); }
    return client.query<Row>(sql,values);
  }};
  const run=(input:ResidualMutation)=>runResidualMutation(db,actor,input);
  async function success(input:ResidualMutation) { const r=await run(input);assert.ok(r.ok,JSON.stringify(r));return r.value; }
  async function rejects(sql:string,values:unknown[]) { await client.query('savepoint negative');let rejected=false;try{await client.query(sql,values);await client.query('set constraints all immediate');}catch {rejected=true;}finally{await client.query('rollback to savepoint negative');await client.query('release savepoint negative');}assert.ok(rejected,sql); }
  async function state(revisionId:string) {const r=(await client.query('select generation from residual_revisions where id=$1',[revisionId])).rows[0];return {revisionId,expectedGeneration:r.generation as number};}
  async function prepared(revisionId:string) {const r=await success({operation:'prepareCalculation',requestId:randomUUID(),...await state(revisionId)});return {operation:'persistCalculation' as const,requestId:randomUUID(),...await state(revisionId),preparationId:String(r.preparationId),calculationVersion:'952-fixture',summary:{},recipients:[]};}
  try {
    await client.query('begin');
    await client.query("set local statement_timeout='20s'");
    await client.query("insert into organizations(id,name,slug) values($1,'952 fixture',$1::uuid::text),($2,'952 foreign',$2::uuid::text)",[org,foreignOrg]);
    await client.query("insert into users(id,name,email) values($1,'952 fixture',$2)",[user,`952-${user}@example.test`]);
    await client.query("insert into organization_memberships(organization_id,user_id,role,status,can_approve_residuals) values($1,$2,'admin','active',true)",[org,user]);
    await client.query("insert into merchants(id,organization_id,legal_name) values($1,$3,'952 A'),($2,$3,'952 B')",[merchant,second,org]);
    await client.query("insert into merchant_products(id,organization_id,merchant_id,product_type) values($1,$3,$4,'payment_processing'),($2,$3,$5,'payment_processing')",[product,secondProduct,org,merchant,second]);
    await client.query("insert into merchant_accounts(id,organization_id,merchant_id,product_id,provider,kind,namespace,identifier,evidence) values($1,$2,$3,$4,'952','processor','mid','000052','{}')",[account,org,merchant,product]);
    await client.query("update merchants set mid='000052',legacy_account_id=$2,account_authority_version=1 where id=$1",[merchant,account]);
    await client.query("insert into earnings_payees(id,organization_id,kind,name) values($1,$2,'agent','952 recipient')",[payee,org]);
    await client.query("insert into residual_term_schedules(id,organization_id,payee_id,merchant_id,account_id,component) values($1,$2,$3,$4,$5,'primary')",[schedule,org,payee,merchant,account]);
    const term=randomUUID();
    await client.query("insert into residual_term_versions(id,organization_id,schedule_id,effective_month,generation,mode,basis,rate,actor_user_id,reason) values($1,$2,$3,'2000-01-01',1,'percent','payline_top_line',0.1,$4,'952 original')",[term,org,schedule,user]);
    const originalTerms=(await client.query('select * from residual_term_versions where schedule_id=$1',[schedule])).rows;
    const draft=await success({operation:'startDraft',requestId:randomUUID(),month:'2000-02-01'}), revisionId=String(draft.revisionId);
    const definition=randomUUID(),source=randomUUID(),contribution=randomUUID();
    await client.query("insert into residual_report_definitions(id,organization_id,provider,report_scope,role,version,mapping,format) values($1,$2,'952','fixture','revenue',1,'{}','csv')",[definition,org]);
    await client.query("insert into residual_revision_sources(id,organization_id,revision_id,definition_id,report_scope,disposition,reason) values($1,$2,$3,$4,'fixture','excluded','Synthetic history preservation')",[source,org,revisionId,definition]);
    await client.query("insert into residual_contributions(id,organization_id,revision_id,source_id,coordinate,adapter_version,account_id,merchant_id,raw_identifiers,raw_amount,amount) values($1,$2,$3,$4,'1','952',$5,$6,'{}','10',10)",[contribution,org,revisionId,source,account,merchant]);
    const historicalContribution=(await client.query('select * from residual_contributions where id=$1',[contribution])).rows;
    const pending=await prepared(revisionId);
    const correction:ResidualMutation={operation:'correctAccount',requestId:randomUUID(),accountId:account,expectedVersion:1,merchantId:second,productId:secondProduct,provider:'952',kind:'processor',namespace:'mid',identifier:'000053',reason:'Evidenced mistaken association',evidence:{fixture:true}};
    const corrected=await success(correction);
    const correctedSecondRevision=Number((await client.query('select operational_revision from merchants where id=$1',[second])).rows[0].operational_revision);
    assert.equal(correctedSecondRevision,1,'Account correction advances the unlinked destination revision once');
    assert.deepEqual(await success(correction),corrected,'Retry returns original receipt');
    assert.deepEqual(await reconcileResidualMutation(db,actor,correction.requestId),{ok:true,value:corrected});
    assert.deepEqual(await run({...correction,identifier:'000054'}),{ok:false,error:'conflict'});
    assert.deepEqual(await run(pending),{ok:false,error:'conflict'},'Account change after preparation blocks save');
    assert.deepEqual((await client.query('select * from residual_term_versions where schedule_id=$1',[schedule])).rows,originalTerms);
    assert.deepEqual((await client.query('select * from residual_contributions where id=$1',[contribution])).rows,historicalContribution);
    assert.equal((await client.query('select merchant_id from residual_term_schedules where id=$1',[schedule])).rows[0].merchant_id,merchant);
    assert.deepEqual((await client.query('select mid,legacy_account_id from merchants where id=$1',[merchant])).rows[0],{mid:null,legacy_account_id:null});
    assert.equal((await client.query('select version from merchant_accounts where id=$1',[account])).rows[0].version,2);
    assert.equal((await readResidualMerchantEconomics(db,actor,{merchantId:second,accountId:account,reportingMonth:'2000-02-01'})).schedules.length,0,'Old terms do not move with corrected account');
    await assert.rejects(readResidualMerchantEconomics(db,actor,{merchantId:merchant,accountId:account,reportingMonth:'2000-02-01'}));
    await rejects("insert into residual_term_schedules(organization_id,payee_id,merchant_id,account_id,component) values($1,$2,$3,$4,'fixed')",[org,payee,merchant,account]);
    const newSchedule=randomUUID();
    await client.query("insert into residual_term_schedules(id,organization_id,payee_id,merchant_id,account_id,component) values($1,$2,$3,$4,$5,'primary')",[newSchedule,org,payee,second,account]);
    assert.equal((await readResidualMerchantEconomics(db,actor,{merchantId:second,accountId:account,reportingMonth:'2000-02-01'})).schedules.length,1);
    assert.deepEqual(await run({...correction,requestId:randomUUID(),expectedVersion:2,productId:product}),{ok:false,error:'denied'});
    assert.deepEqual(await runResidualMutation(db,{organizationId:foreignOrg,userId:user},{...correction,requestId:randomUUID()}),{ok:false,error:'denied'});
    const newRecipientCalculation=await prepared(revisionId);
    const addedPayee=randomUUID();
    await client.query("insert into earnings_payees(id,organization_id,kind,name) values($1,$2,'referral','952 additional')",[addedPayee,org]);
    const addedScope=(await client.query("insert into residual_term_schedules(organization_id,payee_id,merchant_id,component) values($1,$2,$3,'merchant_referral') returning id",[org,addedPayee,second])).rows[0].id;
    await client.query("insert into residual_term_versions(organization_id,schedule_id,effective_month,generation,mode,basis,low_rate,moderate_rate,high_rate,actor_user_id,reason) values($1,$2,'2000-01-01',1,'risk_rates','payline_top_line',0.1,0.2,0.3,$3,'Month-effective new recipient')",[org,addedScope,user]);
    assert.deepEqual(await run(newRecipientCalculation),{ok:false,error:'conflict'},'Recipient absent from earlier results is detected');
    const riskCalculation=await prepared(revisionId);
    const risk=await success({operation:'setIntakeRisk',requestId:randomUUID(),merchantId:second,expectedRevision:correctedSecondRevision,tier:'high',reason:'Explicit tier'});
    assert.equal((risk.before as Record<string,unknown>).intake_risk_tier,null);
    assert.equal((risk.after as Record<string,unknown>).intake_risk_tier,'high');
    assert.deepEqual(await run(riskCalculation),{ok:false,error:'conflict'});
    assert.equal((await readResidualMerchantEconomics(db,actor,{merchantId:second,reportingMonth:'2000-02-01'})).risk.risk_tier,'high');
    const application=randomUUID();
    await client.query('insert into applications(id,organization_id,created_by_user_id) values($1,$2,$3)',[application,org,user]);
    const profileSql="insert into payment_processing_economics_profiles(organization_id,merchant_product_id,source_application_id,rules_version,processor,risk_type,approved_monthly_processing_volume_cents,basis_points) values($1,$2,$3,'payment_processing_economics_v1','nexio','low',100000,50)";
    await rejects(profileSql,[org,secondProduct,application]);
    await success({operation:'setIntakeRisk',requestId:randomUUID(),merchantId:second,expectedRevision:correctedSecondRevision+1,tier:null,reason:'Remove mistaken tier'});
    const profileCalculation=await prepared(revisionId);
    await client.query(profileSql,[org,secondProduct,application]);
    const profile=(await client.query('select * from payment_processing_economics_profiles where merchant_product_id=$1',[secondProduct])).rows;
    assert.deepEqual(await run(profileCalculation),{ok:false,error:'conflict'},'New profile authority invalidates prior inputs');
    const resolved=await readResidualMerchantEconomics(db,actor,{merchantId:second,reportingMonth:'2000-02-01'});
    assert.equal(resolved.risk.source_kind,'profile');assert.equal(resolved.risk.risk_tier,'low');
    assert.deepEqual(await run({operation:'setIntakeRisk',requestId:randomUUID(),merchantId:second,expectedRevision:correctedSecondRevision+2,tier:'high',reason:'Competing value'}),{ok:false,error:'invalid'});
    await rejects("update merchants set intake_risk_tier='high',operational_revision=operational_revision+1 where id=$1",[second]);
    assert.deepEqual((await client.query('select * from payment_processing_economics_profiles where merchant_product_id=$1',[secondProduct])).rows,profile,'Existing eMRR inputs unchanged');
    await success({operation:'setIntakeRisk',requestId:randomUUID(),merchantId:merchant,expectedRevision:1,tier:'moderate',reason:'Explicit profile-less tier'});
    await rejects('update merchant_products set merchant_id=$2 where id=$1',[secondProduct,merchant]);
    const earlier=randomUUID(),future=randomUUID(),later=randomUUID();
    const dates=(await client.query("select (date_trunc('month',current_date)+interval '2 months')::date::text future,(date_trunc('month',current_date)+interval '4 months')::date::text later")).rows[0];
    for(const [id,date,generation] of [[earlier,'2000-01-01',1],[future,dates.future,2],[later,dates.later,3]]) await client.query("insert into residual_term_versions(id,organization_id,schedule_id,effective_month,generation,mode,basis,rate,actor_user_id,reason) values($1,$2,$3,$4,$5,'percent','payline_top_line',0.2,$6,'952 boundary')",[id,org,newSchedule,date,generation,user]);
    const cancellationCalculation=await prepared(revisionId);
    const cancel:ResidualMutation={operation:'cancelTerm',requestId:randomUUID(),scheduleId:newSchedule,termVersionId:future,expectedGeneration:3,reason:'Cancel specific future change'};
    const cancellation=await success(cancel);assert.deepEqual(await success(cancel),cancellation);
    await success(cancellationCalculation); // Cancelling a future-only boundary cannot invalidate this month.
    assert.equal((await client.query('select id from residual_effective_term($1,$2,$3)',[org,newSchedule,dates.future])).rows[0].id,earlier);
    assert.equal((await client.query('select id from residual_effective_term($1,$2,$3)',[org,newSchedule,dates.later])).rows[0].id,later);
    assert.equal((await client.query('select count(*)::int n from residual_term_versions where schedule_id=$1',[newSchedule])).rows[0].n,3);
    await rejects('delete from residual_term_cancellations where term_version_id=$1',[future]);
    await rejects('update residual_term_versions set rate=0 where id=$1',[future]);
    assert.equal((await run({...cancel,requestId:randomUUID(),expectedGeneration:4,termVersionId:earlier})).ok,false);
    const currentBoundary=randomUUID();
    await client.query("insert into residual_term_versions(id,organization_id,schedule_id,effective_month,generation,mode,basis,rate,actor_user_id,reason) values($1,$2,$3,date_trunc('month',current_date)::date,5,'percent','payline_top_line',0.2,$4,'Current reporting boundary')",[currentBoundary,org,newSchedule,user]);
    assert.deepEqual(await run({...cancel,requestId:randomUUID(),expectedGeneration:5,termVersionId:currentBoundary}),{ok:false,error:'invalid'},'Current boundary rejection is definite');
    assert.deepEqual(await run({...cancel,requestId:randomUUID(),expectedGeneration:5}),{ok:false,error:'conflict'},'Already cancelled is definite, not unconfirmed');
    const soleSchedule=randomUUID(),soleTerm=randomUUID(),replacement=randomUUID();
    await client.query("insert into residual_term_schedules(id,organization_id,payee_id,component) values($1,$2,$3,'primary')",[soleSchedule,org,payee]);
    await client.query("insert into residual_term_versions(id,organization_id,schedule_id,effective_month,generation,mode,basis,rate,actor_user_id,reason) values($1,$2,$3,$4,1,'percent','payline_top_line',0.2,$5,'Sole future')",[soleTerm,org,soleSchedule,dates.future,user]);
    await client.query("insert into residual_term_versions(id,organization_id,schedule_id,effective_month,generation,replaces_term_version_id,mode,basis,rate,actor_user_id,reason) values($1,$2,$3,$4,2,$5,'percent','payline_top_line',0.3,$6,'Replace future')",[replacement,org,soleSchedule,dates.future,soleTerm,user]);
    assert.deepEqual(await run({...cancel,requestId:randomUUID(),scheduleId:soleSchedule,termVersionId:soleTerm,expectedGeneration:2}),{ok:false,error:'conflict'});
    await success({...cancel,requestId:randomUUID(),scheduleId:soleSchedule,termVersionId:replacement,expectedGeneration:2});
    assert.equal((await client.query('select * from residual_effective_term($1,$2,$3)',[org,soleSchedule,dates.future])).rows.length,0,'Sole cancelled boundary returns Not set without reviving its predecessor');
    await success({operation:'captureTerms',requestId:randomUUID(),...await state(revisionId),scheduleIds:[newSchedule]});
    const allocation={operation:'stageAllocation' as const,requestId:randomUUID(),...await state(revisionId),scheduleId:newSchedule,intent:'month_only' as const,effectiveMonth:'2000-02-01',replacesTermVersionId:null,terms:{mode:'percent' as const,basis:'payline_top_line' as const,rate:'0.3'},reason:'First allocation'};
    const first=await success(allocation);assert.equal(first.before,null);
    const next=await success({...allocation,requestId:randomUUID(),...await state(revisionId),terms:{...allocation.terms,rate:'0.4'},reason:'Correct allocation'});
    assert.deepEqual(next.before,first.after);
    assert.equal(String((next.after as Record<string,unknown>).rate),'0.4');
    const finalCalc=await prepared(revisionId);await success(finalCalc);
    console.log('PASS 952 account/history/MID, risk authority, cancellation, pre-calculation dependencies and actual allocation receipts.');
  } finally {
    await client.query('rollback');
    assert.equal((await client.query('select count(*)::int n from organizations where id=any($1::uuid[])',[[org,foreignOrg]])).rows[0].n,0);
  }
}
async function main() {
  const verified=await verifyFullStandardSetupIntegrationTarget();
  const pool=new Pool({connectionString:verified.databaseUrl,max:1});const client=await pool.connect();
  try {
    assert.deepEqual((await client.query("select current_setting('neon.project_id',true) project,current_setting('neon.branch_id',true) branch,current_database() name")).rows[0],{project:verified.target.projectId,branch:verified.target.branchId,name:verified.target.databaseName});
    await runResidualCorrectionsFixture(client);
  } finally {client.release();await pool.end();}
}
if (/test-residual-foundation-corrections\.[cm]?[jt]s$/.test(process.argv[1]??'')) main().catch(error=>{console.error(error instanceof assert.AssertionError?error.message:'952 synthetic QA failed; no credentials/parameters logged.');process.exitCode=1;});
