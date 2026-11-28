import * as naming from "@/modules/partner-access/credential-name";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {ModuleKind,transpileModule} from "typescript";
import * as crypto from "node:crypto";
import {PartnerAccessDenied,validCallerId,PARTNER_CAPABILITIES,withPartnerRequest} from "@/modules/partner-access/authority";
import {sanitizeSentryEvent} from "@/modules/observability/sentry-privacy";

// Actual modules with explicit external seams. No DB/provider mutations; not a
// substitute for Profile 4 database concurrency or deployed browser/provider proof.
function load<T>(file:string,seams:Record<string,unknown>,extra:Record<string,unknown>={}) {
  const output={exports:{} as T};
  runInNewContext(transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ModuleKind.CommonJS,target:9}}).outputText,
    {exports:output.exports,require:(name:string)=>{if(name==='server-only')return{};if (name.endsWith("credential-timing")) return {recordCredentialPhase() {}, collectCredentialPhases() {}, credentialPhase: (_phase: string, run: () => Promise<unknown>) => run(), withCredentialTiming: (run: () => Promise<Response>) => run()}; assert.ok(name in seams,`Missing seam ${name}`);return seams[name];},
      Buffer,URL,Request,Response,AbortSignal,Date,console,...extra});
  return output.exports;
}
const sourceIssuer='https://production.clerk.example';
const actor={issuer:sourceIssuer,userId:'11111111-1111-4111-8111-111111111111',clerkUserId:'user_owner'};
const other={...actor,userId:'22222222-2222-4222-8222-222222222222',clerkUserId:'user_other'};
const environment={environment:'sandbox',issuer:'https://sandbox.clerk.example'};
const key='test-only-service-signing-material-000000000';
const audience='https://sandbox.example';
const nonces=new Set<string>();
const service=load<typeof import('@/modules/partner-access/personal-service')>('modules/partner-access/personal-service.ts',{
  'node:crypto':crypto,'./authority':{PartnerAccessDenied,partnerTransaction:async(fn: (db:unknown)=>unknown)=>fn({query:async(sql:string,values:string[])=>{
    if(sql.startsWith('delete'))return {rowCount:0};
    const fresh=!nonces.has(values[0]);nonces.add(values[0]);return{rowCount:fresh?1:0};
  }})},
},{process:{env:{DEVELOPER_SANDBOX_ORIGIN:audience,DEVELOPER_CREDENTIAL_SERVICE_SECRET:key}}});
async function transportTests(){
  const stamp=String(Date.now()),nonce=crypto.randomUUID(),body=JSON.stringify({actor,action:'issue'});
  const signature=service.serviceSignature(key,'credentials',stamp,nonce,body,audience);
  assert.ok(service.validServiceSignature(key,'credentials',stamp,nonce,body,signature,audience));
  for(const [purpose,payload,destination,time] of [
    ['eligibility',body,audience,stamp],['credentials',body+' ',audience,stamp],
    ['credentials',body,'https://other.example',stamp],['credentials',body,audience,String(Date.now()-60000)],
  ] as const)assert.equal(service.validServiceSignature(key,purpose,time,nonce,payload,signature,destination),false);
  const request=()=>new Request(audience+'/api/internal/developer-credentials',{method:'POST',headers:{'content-type':'application/json','x-payline-time':stamp,'x-payline-nonce':nonce,'x-payline-signature':signature},body});
  assert.deepEqual(JSON.parse(JSON.stringify(await service.receiveService(request(),'credentials'))),JSON.parse(body));
  await assert.rejects(()=>service.receiveService(request(),'credentials'),PartnerAccessDenied);
}
async function identityTests(){
  const state=new Map([[actor.userId,{active:true,admin:false,approved:false}],[other.userId,{active:true,admin:true,approved:false}]]);
  const identity=load<typeof import('@/modules/partner-access/personal-identity')>('modules/partner-access/personal-identity.ts',{
    '@clerk/nextjs/server':{},'@/lib/read-only-app-context':{},
    './authority':{PartnerAccessDenied,validCallerId},'./runtime':{getPartnerRuntime:()=>environment},
    './personal-service':{callService:async(_:string,principal:typeof actor)=>{const value=state.get(principal.userId);if(!value)throw new PartnerAccessDenied();return value;}},
  },{process:{env:{DEVELOPER_PRODUCTION_ISSUER:sourceIssuer}}});
  await identity.authorizePersonal(actor,actor,false,true); // Test, no approval or browser session
  await assert.rejects(()=>identity.authorizePersonal(actor,other,false,false),PartnerAccessDenied);
  await assert.rejects(()=>identity.authorizePersonal(actor,other,true,false),PartnerAccessDenied);
  await assert.rejects(()=>identity.authorizePersonal(other,actor,true,true),PartnerAccessDenied);
  state.get(actor.userId)!.active=false;
  await assert.rejects(()=>identity.authorizePersonal(actor,actor,false,false),PartnerAccessDenied);
  await identity.authorizePersonal(other,actor,true,false); // operator cleanup despite disabled owner
  state.get(actor.userId)!.active=true;
  await identity.authorizePersonal(actor,actor,false,true);
  const db={query:async()=>({rows:[actor]})};
  await identity.assertPersonalCallerEligible(db as never,'caller');
  state.get(actor.userId)!.active=false;
  await assert.rejects(()=>identity.assertPersonalCallerEligible(db as never,'caller'),PartnerAccessDenied);
  state.delete(actor.userId);
  await assert.rejects(()=>identity.assertPersonalCallerEligible(db as never,'caller')); // outage/unknown fails closed
}
async function provisioningTests(){
  let state='reserved',caller:string|null=null,creates=0,failResponse=true;
  let clientFailure=false,authorizationCalls=0,failAuthorizationAt=0;
  const organizations:Array<{id:string;privateMetadata:Record<string,unknown>}>=[];
  const reservation={id:'33333333-3333-4333-8333-333333333333',correlation_id:'44444444-4444-4444-8444-444444444444'};
  const db={query:async(sql:string,values:unknown[])=>{
    if(sql.startsWith('insert into partner_personal_integrations'))return {rows:[]};
    if(sql.startsWith('select id,correlation_id'))return {rows:[{...reservation,state,caller_id:caller}]};
    if(sql.startsWith('update partner_personal_integrations set state=\'pending\'')){
      const dispatch=state==='reserved';if(dispatch)state='pending';return{rowCount:dispatch?1:0};
    }
    if(sql.startsWith('update partner_personal_integrations set state=\'reserved\'')){state='reserved';return{rows:[]};}
    if(sql.startsWith('update partner_personal_integrations set state=\'ready\'')){state='ready';caller=values[1] as string;return{rows:[]};}
    if(sql.startsWith('insert into organizations')||sql.startsWith('insert into partner_bindings')||sql.startsWith('insert into partner_callers'))return{rows:[]};
    assert.fail(sql);
  }};
  const provisioning=load<typeof import('@/modules/partner-access/personal-provisioning')>('modules/partner-access/personal-provisioning.ts',{
    '@clerk/nextjs/server':{clerkClient:async()=>{if(clientFailure){clientFailure=false;throw new Error('Client unavailable');}return{organizations:{
      createOrganization:async(input:{privateMetadata:Record<string,unknown>;createdBy?:string})=>{
        assert.equal(input.createdBy,undefined);creates++;const org={id:'org_personal',privateMetadata:input.privateMetadata};organizations.push(org);
        if(failResponse){failResponse=false;throw new Error('response lost');}return org;
      },getOrganizationList:async()=>({data:organizations,totalCount:organizations.length}),
    }};}},'@clerk/backend/errors':{isClerkAPIResponseError:()=>false},'node:crypto':crypto,
    './authority':{PartnerAccessDenied,PARTNER_CAPABILITIES,partnerTransaction:async(fn:(db:unknown)=>unknown)=>fn(db)},
    './runtime':{getPartnerRuntime:()=>environment},'./personal-identity':{authorizePersonal:async()=>{if(++authorizationCalls===failAuthorizationAt)throw new Error('Eligibility unavailable');return{active:true,approved:false};},ensurePrincipal:async()=>'principal'},
  });
  const request={actor,owner:actor,cleanup:false,command:{action:'overview' as const}};
  clientFailure=true;
  await assert.rejects(()=>provisioning.personalIntegration(request));assert.equal(state,'reserved');assert.equal(creates,0);
  authorizationCalls=0;failAuthorizationAt=2;
  await assert.rejects(()=>provisioning.personalIntegration(request));assert.equal(state,'reserved');assert.equal(creates,0);
  failAuthorizationAt=0;
  await assert.rejects(()=>provisioning.personalIntegration(request));assert.equal(creates,1);assert.equal(state,'pending');
  const recovered=await provisioning.personalIntegration(request);assert.ok(recovered);assert.equal(creates,1);
  assert.equal(await provisioning.personalIntegration(request),recovered);assert.equal(creates,1);
  // An unresolved dispatch with no correlated provider object must never create again.
  state='pending';caller=null;organizations.length=0;
  await assert.rejects(()=>provisioning.personalIntegration(request));assert.equal(creates,1);
}
async function routeTests(){
  let forwarded=0,local=0,active=true;
  const route=load<typeof import('@/app/api/developer-settings/credentials/route')>('app/api/developer-settings/credentials/route.ts',{
    '@/modules/partner-access/credential-name':naming,
    '@/modules/partner-access/personal-identity':{currentProductionPrincipal:async()=>{if(!active)throw new PartnerAccessDenied();return actor;},productionEligibility:async()=>({active,admin:false,approved:false}),samePrincipal:(a:unknown,b:unknown)=>a===b},
    '@/modules/partner-access/personal-credentials':{parsePersonalCommand:(c:Record<string,unknown>)=>{if(c.action!=='overview'||Object.keys(c).some(k=>k!=='action'))throw new PartnerAccessDenied();return c;},executePersonalCredential:async()=>{local++;return{status:'complete'};}},
    '@/modules/partner-access/personal-contract':{personalEnvironment:(v:string)=>['sandbox','production'].includes(v)},
    '@/modules/partner-access/personal-service':{readSmallJson:service.readSmallJson,personalReply:service.personalReply,serviceConfig:()=>({origin:audience}),callService:async(_:string,input:{actor:unknown;owner:unknown})=>{assert.equal(input.actor,actor);assert.equal(input.owner,actor);forwarded++;return{status:'complete'};}},
    '@/modules/partner-access/authority':{PartnerAccessDenied,validCallerId,withPartnerRequest,partnerTransaction:()=>assert.fail('No browser account provision')},
  });
  const invoke=(body:unknown,origin='https://production.example')=>route.POST(new Request('https://production.example/api/developer-settings/credentials',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}));
  assert.equal((await invoke({environment:'sandbox',action:'overview'})).status,200);assert.equal(forwarded,1);assert.equal(local,0);
  assert.equal((await invoke({environment:'sandbox',action:'overview',callerId:'forged'})).status,403);
  assert.equal((await invoke({environment:'sandbox',action:'overview'},'https://foreign.example')).status,403);
  active=false;assert.equal((await invoke({environment:'sandbox',action:'overview'})).status,403);assert.equal(forwarded,1);
}
async function namingCommandTests(){
  const contract=load<typeof import('@/modules/partner-access/personal-contract')>('modules/partner-access/personal-contract.ts',{});
  let provisioned: boolean | undefined, issuedName: unknown, renamedName: unknown, issuePurpose: boolean | undefined;
  const commands=load<typeof import('@/modules/partner-access/personal-credentials')>('modules/partner-access/personal-credentials.ts',{
    './credential-name':naming,'./personal-contract':contract,'./authority':{PartnerAccessDenied,validCallerId},
    './runtime':{getPartnerRuntime:()=>({environment:'production'})},
    './personal-identity':{isPrincipal:()=>true,authorizePersonal:async(_a:unknown,_o:unknown,_c:unknown,issue:boolean)=>{issuePurpose=issue;return {approved:false};}},
    './personal-provisioning':{personalIntegration:async(_r:unknown,canProvision:boolean)=>{provisioned=canProvision;return 'caller';}},
    './personal-manager':{personalCredentialManager:()=>({})},
    './credentials':{issueCredential:async(_c:unknown,_a:unknown,_p:unknown,_m:unknown,name:unknown)=>{issuedName=name;return {status:'complete'};},renameCredential:async(_c:unknown,_a:unknown,name:unknown)=>{renamedName=name;return {status:'renamed'};}},
  });
  const attemptId='33333333-3333-4333-8333-333333333333';
  const parse=(value:unknown)=>commands.parsePersonalCommand(value);
  assert.equal(parse({action:'issue',attemptId}).name,undefined,'Old unnamed callers remain compatible');
  assert.equal(parse({action:'rename',attemptId,name:'  New  '}).name,'New');
  assert.equal(parse({action:'rename',attemptId,name:'  '}).name,null);
  for(const invalid of [{action:'rename',attemptId},{action:'rename',attemptId,name:'ok',page:1},{action:'revoke',attemptId,name:'bad'},{action:'rename',attemptId,name:'ok',callerId:'foreign'}])assert.throws(()=>parse(invalid),PartnerAccessDenied);
  for(const name of ['a\nb','🚀'.repeat(101),true])assert.throws(()=>parse({action:'rename',attemptId,name}),naming.InvalidCredentialName);
  await commands.executePersonalCredential({actor,owner:actor,cleanup:false,command:parse({action:'rename',attemptId,name:'New'})});
  assert.equal(renamedName,'New');assert.equal(provisioned,false,'Rename never provisions integration');assert.equal(issuePurpose,false,'Approval withdrawal does not prevent metadata edit');
  await assert.rejects(()=>commands.executePersonalCredential({actor:other,owner:actor,cleanup:true,command:parse({action:'rename',attemptId,name:'Forbidden'})}),PartnerAccessDenied);
  await commands.executePersonalCredential({actor,owner:actor,cleanup:false,command:parse({action:'issue',attemptId,name:'  Named  '})});assert.equal(issuedName,'Named');
}
async function main(){
  await namingCommandTests();await transportTests();await identityTests();await provisioningTests();await routeTests();
  for(const path of ['/api/developer-settings/credentials','/api/internal/developer-credentials','/api/internal/developer-eligibility']) {
    const value=sanitizeSentryEvent({type:undefined,message:'SENSITIVE_KEY',extra:{secret:'SENSITIVE_KEY'},request:{url:path,data:'SENSITIVE_KEY'}},path);
    assert.equal(JSON.stringify(value).includes('SENSITIVE_KEY'),false);
  }
  console.log('915 focused proof passed: real service/identity/provisioning/gateway modules with synthetic external seams; no live provider or DB writes.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
