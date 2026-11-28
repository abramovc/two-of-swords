import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { Pool, type QueryResultRow } from "@neondatabase/serverless";
import { PgDialect } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { merchantVisibility } from "@/modules/merchants/access";
import { resolveMerchantOwner } from "@/modules/merchants/owner";
import { runResidualMutation } from "@/modules/residuals/foundation";
import { runMerchantOperation } from "@/modules/merchants/operations-write";
import { runPrimaryPartnerBackfill, type PrimaryPartnerBackfill } from "@/scripts/operations/merchant-primary-partner-backfill";
import type { ApplicationPromotionDatabase as Database } from "@/modules/applications/application-promotion-write";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";

config({path:'.env.local',quiet:true});
const sha='a'.repeat(64);
export async function primaryPartnerFixture(client: Database) {
  const org=randomUUID(), otherOrg=randomUUID(), admin=randomUUID(), owner=randomUUID(), recipient=randomUUID(), foreign=randomUUID();
  const partner=randomUUID(), unlinked=randomUUID(), foreignPartner=randomUUID();
  const manifest: PrimaryPartnerBackfill={batch:'961-synthetic',organizationId:org,provenance:{source:'synthetic'},merchants:[]};
  // Product writers own transactions. Savepoints allow this author test to leave
  // zero committed fixture rows; B independently proves real commit/recovery.
  let depth=0;
  const db: Database={async query<Row extends QueryResultRow>(s:string,v?:unknown[]) {
    if(s==='begin')return client.query<Row>(`savepoint fixture_${++depth}`);
    if(s==='commit')return client.query<Row>(`release savepoint fixture_${depth--}`);
    if(s==='rollback'){const n=depth--;await client.query(`rollback to savepoint fixture_${n}`);return client.query<Row>(`release savepoint fixture_${n}`);}
    return client.query<Row>(s,v);
  }};
  await client.query('begin');
  try {
    await client.query("insert into organizations(id,name,slug) values($1,'961 synthetic',$1::uuid::text),($2,'961 foreign',$2::uuid::text)",[org,otherOrg]);
    for(const id of [admin,owner,recipient,foreign])await client.query("insert into users(id,name,email,clerk_user_id) values($1,'961 User',$2,$3)",[id,`${id}@example.test`,`qa961_${id}`]);
    await client.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$3,'admin','active'),($1,$4,'standard','active'),($1,$5,'standard','active'),($2,$6,'admin','active')",[org,otherOrg,admin,owner,recipient,foreign]);
    await client.query("insert into earnings_payees(id,organization_id,kind,name,business_name,user_id,user_link_evidence) values($1,$4,'agent','Linked Contact','961 Linked',$5,'{}'),($2,$4,'agent','Unlinked Contact','961 Unlinked',null,null),($3,$6,'agent','Foreign',null,null,null)",[partner,unlinked,foreignPartner,org,recipient,otherOrg]);
    for(let i=0;i<87;i++) {
      const id=randomUUID(),product=randomUUID(),account=randomUUID(),p=i%2?unlinked:partner;
      await client.query("insert into merchants(id,organization_id,legal_name,owner_user_id,assignee_user_id) values($1,$2,$3,$4,$4)",[id,org,`961 Synthetic ${i}`,owner]);
      await client.query("insert into merchant_products(id,organization_id,merchant_id,product_type) values($1,$2,$3,'payment_processing')",[product,org,id]);
      await client.query("insert into merchant_accounts(id,organization_id,merchant_id,product_id,provider,kind,namespace,identifier,evidence) values($1,$2,$3,$4,'Synthetic','processor','mid',$5,'{}')",[account,org,id,product,String(i)]);
      manifest.merchants.push({merchantId:id,groupKey:`synthetic-${i}`,partnerId:p,partnerKey:`synthetic-${i%2}`,partnerName:i%2?'Unlinked Contact':'Linked Contact',partnerBusinessName:i%2?'961 Unlinked':'961 Linked',expectedOwnerUserId:owner,expectedAssigneeUserId:owner,expectedRevision:0,accounts:[{id:account,provider:'Synthetic',kind:'processor',namespace:'mid',identifier:String(i)}]});
    }
    const untouched=randomUUID();await client.query("insert into merchants(id,organization_id,legal_name,owner_user_id) values($1,$2,'961 Untouched',$3)",[untouched,org,owner]);
    const state=async()=>(await client.query("select to_jsonb(m) as state from merchants m where organization_id=$1 order by id",[org])).rows;
    const before=await state();
    const actor={organizationId:org,userId:admin};
    const command={operation:'setPrimaryPartner' as const,requestId:randomUUID(),merchantId:manifest.merchants[0].merchantId,partnerId:partner,expectedPartnerId:null,expectedRevision:0,reason:'Synthetic explicit primary'};
    assert.deepEqual(await runResidualMutation(db,{...actor,userId:recipient},command),{ok:false,error:'denied'});
    assert.deepEqual(await runResidualMutation(db,actor,{...command,partnerId:foreignPartner}),{ok:false,error:'denied'});
    assert.deepEqual(await runResidualMutation(db,{organizationId:otherOrg,userId:foreign},command),{ok:false,error:'denied'});
    assert.deepEqual(await runResidualMutation(db,actor,{...command,expectedRevision:1}),{ok:false,error:'conflict'});
    const bad=structuredClone(manifest);bad.merchants[86].accounts[0].identifier='mismatch';
    await assert.rejects(runPrimaryPartnerBackfill(db,actor,bad,sha,true),/account identity drift/);
    assert.deepEqual(await state(),before,'whole-batch preflight rejects without mutation');
    assert.deepEqual(await runPrimaryPartnerBackfill(db,actor,manifest,sha),{mode:'preflight',total:87,completed:0,pending:87});
    // Fail after a successful first writer. Entire batch must roll back.
    let writes=0;
    const failing:Database={async query<Row extends QueryResultRow>(s:string,v?:unknown[]){if(s.startsWith('update merchants set primary_partner_id')&&++writes===2)throw Error('injected');return db.query<Row>(s,v);}};
    await assert.rejects(runPrimaryPartnerBackfill(failing,actor,manifest,sha,true));
    assert.deepEqual(await state(),before,'later failure rolls back earlier effects and receipts');
    assert.equal((await client.query("select count(*)::int n from residual_mutation_receipts where organization_id=$1",[org])).rows[0].n,0);
    assert.deepEqual(await runPrimaryPartnerBackfill(db,actor,manifest,sha,true),{mode:'completed',total:87,completed:87,changed:87});
    const after=await state();
    for(let i=0;i<before.length;i++) {
      const b=before[i].state as Record<string,unknown>,a=after[i].state as Record<string,unknown>;
      if(b.id===untouched)assert.deepEqual(a,b);
      else {const ignore=(x:Record<string,unknown>)=>Object.fromEntries(Object.entries(x).filter(([k])=>!['primary_partner_id','operational_revision','updated_at'].includes(k)));assert.deepEqual(ignore(a),ignore(b));assert.equal(a.operational_revision,1);}
    }
    assert.deepEqual(await runPrimaryPartnerBackfill(db,actor,manifest,sha,true),{mode:'completed',total:87,completed:87,changed:0});
    assert.deepEqual(await state(),after,'repeat leaves all values and timestamps unchanged');
    for(const [id,count] of [[owner,88],[recipient,0],[foreign,0]] as const){
      const q=new PgDialect().sqlToQuery(sql`select count(*)::int n from merchants where ${merchantVisibility({organization:{id:org},user:{id}})}`);
      assert.equal((await client.query(q.sql,q.params)).rows[0].n,count,'primary linked user receives no Merchant access');
    }
    assert.deepEqual(await runMerchantOperation(db,{organizationId:org,userId:recipient},{merchantId:command.merchantId,field:'waitingOn',value:'merchant',expectedRevision:1}),{ok:false,error:'denied'});
    const changed={...command,requestId:randomUUID(),partnerId:unlinked,expectedPartnerId:partner,expectedRevision:1};
    const result=await runResidualMutation(db,actor,changed);assert.ok(result.ok);
    assert.deepEqual(await runResidualMutation(db,actor,changed),result,'receipt replay');
    assert.deepEqual(await runResidualMutation(db,actor,{...changed,partnerId:partner}),{ok:false,error:'conflict'});
    await assert.rejects(runPrimaryPartnerBackfill(db,actor,manifest,sha,true),/receipt\/state conflict/);
    console.log('PASS 87-row actual-writer rehearsal, atomic rollback, repeat, audit, isolation, revision conflicts and preservation.');
  } finally {await client.query('rollback');}
}
async function main(){
  const linked=resolveMerchantOwner({primaryPartnerId:'p',partner:{id:'p',name:'Contact',businessName:'Business'},ownerUserId:'u',user:{name:'Legacy',email:'legacy@example.test'}});
  assert.equal(linked.ownerName,'Business');assert.equal(linked.ownerInitials,'BU');assert.equal(linked.ownerFilterId,'partner:p');assert.ok(linked.ownerSearchText.includes('Contact'));
  assert.equal(resolveMerchantOwner({primaryPartnerId:'p',partner:null,ownerUserId:'u',user:{name:'Legacy',email:'legacy@example.test'}}).ownerName,'Owner unavailable');
  assert.equal(resolveMerchantOwner({primaryPartnerId:null,partner:null,ownerUserId:'u',user:{name:'Legacy',email:'legacy@example.test'}}).ownerName,'Legacy');
  const verified=await verifyFullStandardSetupIntegrationTarget({...process.env,FULL_STANDARD_SETUP_INTEGRATION_ALLOW:'1',FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL:process.env.DATABASE_URL});
  const pool=new Pool({connectionString:verified.databaseUrl,max:1});const c=await pool.connect();try{await primaryPartnerFixture(c);}finally{c.release();await pool.end();}
}
main().catch(e=>{console.error(e);process.exitCode=1});
