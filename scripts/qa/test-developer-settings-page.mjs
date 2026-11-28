import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transpileModule, ModuleKind, JsxEmit } from "typescript";

// Execute the actual page, keyed child and shared controller. UI leaves and
// external boundaries are explicit seams. Browser/DB proof remains separate.
async function test(mode) {
  const frames = new Map(), listeners = new Map(), calls = [], timers = [];
  let frame, cursor, changed = true, effects = [], tree, controllerTree;
  let identity = {userId:"user_one",sessionId:"session_one",isLoaded:false};
  let failMetadata=mode==='refresh-recovery', section="credentials", searchParams=new URLSearchParams();
  let release, releaseRecovery, acknowledgment = 0, nextId = 0;
  const delayed = new Promise(resolve => {release = resolve;});
  const delayedRecovery = new Promise(resolve => {releaseRecovery = resolve;});
  const overview = {organization:"Synthetic",callerId:"fixture",environment:"sandbox",canIssue:true,credentials:[],hasMore:false};
  if(mode.startsWith('name-')||['navigation','refresh-recovery'].includes(mode)) overview.credentials=[{attemptId:'existing',keyId:'key_fixture',name:'Old name',state:'delivered',status:'Active'}];
  const same = (a,b) => a && b && a.length===b.length && a.every((v,i)=>v===b[i]);
  const react = {
    useState(initial) {const f=frame,i=cursor++; if(!(i in f)) f[i]=initial; return [f[i],v=>{f[i]=typeof v==='function'?v(f[i]):v;changed=true;}];},
    useRef(initial) {const i=cursor++;return frame[i]??(frame[i]={current:initial});},
    useCallback(fn,deps) {const i=cursor++;if(!same(frame[i]?.deps,deps))frame[i]={fn,deps};return frame[i].fn;},
    useEffect(fn,deps) {const f=frame,i=cursor++;if(!same(f[i]?.deps,deps)){const old=f[i];f[i]={deps};effects.push(()=>{old?.cleanup?.();f[i].cleanup=fn();});}},
  };
  const jsx = (type,props,key)=>({type,props,key});
  const response = (data,status=200)=>({status,ok:status===200,json:async()=>structuredClone(data)});
  const document = {visibilityState:"visible",addEventListener:(k,fn)=>listeners.set(k,fn),removeEventListener:k=>listeners.delete(k),getElementById:()=>null,querySelector:()=>null};
  const changeUrl = url => {searchParams=new URLSearchParams(url.search);section=url.pathname.endsWith("/logs")?"logs":"credentials";window.location.href=url.href;changed=true;};
  const window = {location:{href:"http://fixture/developers/credentials"},history:{replaceState(_state,_title,url){changeUrl(url);},pushState(_state,_title,url){changeUrl(url);}},addEventListener:(k,fn)=>listeners.set(k,fn),removeEventListener:k=>listeners.delete(k)};
  const fetch = async(_url,{body})=>{
    const input=JSON.parse(body);calls.push(input);
    if(input.action==='overview'){if(failMetadata)throw Error('Metadata unavailable');return response(overview);}
    if(input.action==='rename')return delayed;
    if(input.action==='issue')return delayed;
    if(input.action==='acknowledge'){acknowledgment++;return response({status:mode==='ack-review'?'review':'complete'});}
    if(input.action==='revoke')return delayedRecovery;
    throw Error('Unexpected action');
  };
  const common = {react,"react-dom":{flushSync:fn=>fn()},"react/jsx-runtime":{jsx,jsxs:jsx,Fragment:"Fragment"},"@clerk/nextjs":{useAuth:()=>identity},"lucide-react":{Plus:"Plus",Copy:"Copy",Loader2:"Loader2"},"@/lib/utils":{cn:(...a)=>a.filter(Boolean).join(' ')}};
  function load(path,seams) {
    const loaded={exports:{}};
    const source=transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ModuleKind.CommonJS,target:9,jsx:JsxEmit.ReactJSX}}).outputText;
    runInNewContext(source,{exports:loaded.exports,require:n=>{assert.ok(n in seams,n);return seams[n];},fetch,document,window,crypto:{randomUUID:()=>`attempt-${++nextId}`},AbortSignal,AbortController,URL,setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout(){},requestAnimationFrame:fn=>fn()});return loaded.exports;
  }
  const modalSeams={...common,"./settings-modal":{SettingsModal:'SettingsModal'}};
  for(const name of ['Button','Input','Label','Badge','Card','Separator'])modalSeams[`@/components/ui/${name.toLowerCase()}`]={[name]:name};
  const controller=load('components/dashboard/developer-settings-modal.tsx',modalSeams);
  const nameRules=load('modules/partner-access/credential-name.ts',{});
  const names=load('components/dashboard/developer-settings/use-credential-names.ts',{...common,'@/modules/partner-access/credential-name':nameRules});
  const environment=load("components/dashboard/developer-settings/environment.ts",{});
  const page=load('components/dashboard/developer-settings/page.tsx',{...common,"next/navigation":{useSearchParams:()=>searchParams,usePathname:()=>`/developers/${section}`},"./developers-header":{DevelopersHeader:"DevelopersHeader"},"./environment":environment,"./use-credential-names":names,"./key-name":{CreateKeyPanel:"CreateKeyPanel"},"@/modules/partner-access/credential-name":nameRules,"../developer-settings-modal":controller,"./button":{Button:'Button'},"@/components/lists/list-page-header":{ListPageHeader:'ListPageHeader'},"./credential-list":{CredentialEmpty:'CredentialEmpty',CredentialList:'CredentialList',CredentialSkeleton:'CredentialSkeleton'},"./notices":Object.fromEntries(['AccessNotice','DeniedNotice','EnvironmentSummary','IssuingNotice','ResultNotice','SecretPanel','ServiceError'].map(n=>[n,n]))});
  const nodes=n=>!n?[]:Array.isArray(n)?n.flatMap(nodes):typeof n==='object'?[n,...nodes(n.props?.children)]:[];
  const render=()=>{
    changed=false;frame=frames.get('root')??[];frames.set('root',frame);cursor=0;tree=page.DeveloperSettingsPage({apiBaseUrls:{sandbox:"https://sandbox.example/api/v1",production:"https://api.example/api/v1"}});
    const child=nodes(tree).find(n=>typeof n.type==='function');
    for(const [key,old] of frames)if(key!=='root'&&key!==child?.key){old.forEach(v=>v?.cleanup?.());frames.delete(key);}
    controllerTree=null;
    if(child){frame=frames.get(child.key)??[];frames.set(child.key,frame);cursor=0;controllerTree=child.type(child.props);}
    const pending=effects;effects=[];pending.forEach(fn=>fn());
  };
  const flush=async()=>{for(let i=0;i<50;i++){if(changed)render();await Promise.resolve();}};
  const find=type=>nodes(controllerTree).find(n=>n.type===type);
  const create=()=>nodes(controllerTree).find(n=>n.type==='Button'&&n.props.children?.some?.(v=>v==='Create '));
  const orphanCheck=()=>nodes(controllerTree).find(n=>n.type==='Button'&&n.props.children==='Check status');
  await flush();assert.equal(calls.length,0,'No request before Clerk hydration');
  assert.equal(find('CredentialSkeleton'),undefined,'No initial skeleton');
  assert.equal(find('CredentialEmpty'),undefined,'Unresolved is not empty');
  assert.equal(create().props.disabled,true,'Unresolved cannot issue');
  assert.equal(nodes(tree).find(n=>n.type==='DevelopersHeader').props.environment,'sandbox','Test default');
  identity={...identity,isLoaded:true};changed=true;await flush();assert.equal(calls.length,1);
  if(mode==='refresh-recovery') {
    assert.ok(find('ServiceError'),'Initial read failure is visible');
    assert.equal(find('CredentialList'),undefined);assert.equal(find('CredentialEmpty'),undefined);
    assert.ok(nodes(controllerTree).some(n=>n.type==='h2'&&n.props.children==='Your API keys'),'Error retains heading');
    timers.splice(0).forEach(fn=>fn());await flush();
    find('ServiceError').props.onReload();await flush();
    assert.ok(find('ServiceError'),'A second failed read must not dismiss the error');
    timers.splice(0).forEach(fn=>fn());await flush();
    failMetadata=false;find('ServiceError').props.onReload();await flush();
    assert.equal(calls.length,3,'Each retry performs an authoritative overview');
    assert.ok(find('CredentialList'));assert.equal(create().props.disabled,false);
    assert.equal(find('ServiceError'),undefined,'Successful reload removes the obsolete read error');
    assert.equal(find('ResultNotice').props.kind,null);
    return;
  }
  if(mode==='navigation') {
    assert.equal(find('EnvironmentSummary').props.baseUrl,'https://sandbox.example/api/v1');
    find('CredentialList').props.onPageChange(2);await flush();
    const prior=calls.length;
    nodes(tree).find(n=>n.type==='DevelopersHeader').props.onSectionChange('logs');await flush();
    assert.equal(section,'logs');assert.equal(calls.length,prior,'Logs makes no overview request');
    nodes(tree).find(n=>n.type==='DevelopersHeader').props.onSectionChange('credentials');await flush();
    assert.equal(calls.length,prior+1,'Returning always reads fresh authority and metadata');
    assert.equal(calls.at(-1).page,2,'Only pagination survives section changes');
    nodes(tree).find(n=>n.type==='DevelopersHeader').props.onEnvironmentChange('production');await flush();
    assert.equal(calls.at(-1).environment,'production');assert.equal(calls.at(-1).page,0,'Environment pagination isolated');
    assert.equal(find('EnvironmentSummary').props.baseUrl,'https://api.example/api/v1');
    identity={...identity,userId:'two',sessionId:'two'};changed=true;await flush();
    nodes(tree).find(n=>n.type==='DevelopersHeader').props.onEnvironmentChange('sandbox');await flush();
    assert.equal(calls.at(-1).page,0,'Identity transition clears presentation state');
    return;
  }
  if(mode.startsWith('name-')) {
    const list=()=>find('CredentialList');
    list().props.onStartRename('existing');await flush();
    list().props.onRenameDraftChange('  Submitted A  ');await flush();
    list().props.onSaveRename();list().props.onSaveRename();await flush();
    assert.equal(calls.filter(c=>c.action==='rename').length,1,'Enter/blur shares synchronous guard');
    assert.equal(calls.at(-1).name,'Submitted A');
    assert.equal(create().props.disabled,true,'Create visibly disabled while saving');
    assert.equal(list().props.disabled,true,'Existing actions guarded');
    const stale=['name-environment','name-identity','name-history'].includes(mode);
    if(mode==='name-environment')nodes(tree).find(n=>n.type==='DevelopersHeader').props.onEnvironmentChange('production');
    if(mode==='name-identity'){identity={...identity,userId:'two',sessionId:'two'};changed=true;}
    if(mode==='name-history'){listeners.get('pagehide')();await flush();listeners.get('pageshow')();}
    await flush();
    release(response(mode==='name-rejected'?{status:'invalid-name',message:'Rejected fixture'}:mode==='name-uncertain'?{status:'review'}:{status:'renamed',attemptId:'existing',name:'Submitted A'}));await flush();
    if(stale){
      assert.equal(list().props.rename,null,'Stale response cannot restore editor');
      assert.equal(list().props.credentials[0].name,'Old name','Stale response cannot alter new context');
      list().props.onStartRename('existing');await flush();
      list().props.onRenameDraftChange('New context');await flush();
      list().props.onSaveRename();await flush();
      assert.equal(calls.filter(c=>c.action==='rename').length,2,'New context operation guard reset');
    } else if(mode==='name-rejected') {
      assert.equal(list().props.rename.status,'rejected');
      assert.equal(list().props.credentials[0].name,'Old name');
      assert.equal(create().props.disabled,false);
    } else if(mode==='name-uncertain') {
      assert.equal(list().props.rename.status,'unconfirmed');
      assert.equal(create().props.disabled,true,'Unconfirmed save blocks Create visibly');
      assert.equal(create().props['aria-describedby'],'issue-blocked');
      list().props.onRenameDraftChange('Never submitted B');await flush();
      assert.equal(list().props.rename.submitted,'Submitted A');
      failMetadata=true;
      list().props.onCheckRename(true);await flush();
      assert.equal(list().props.rename.status,'unconfirmed','Discard after failed check preserves uncertainty');
      assert.equal(list().props.rename.draft,'Never submitted B');
      assert.equal(list().props.credentials[0].name,'Old name');
      failMetadata=false;
      const canonicalRow=overview.credentials[0];overview.credentials=[];
      list().props.onCheckRename(true);await flush();
      assert.equal(list().props.rename.status,'unconfirmed','Missing row preserves unresolved editor');
      assert.equal(list().props.credentials[0].name,'Old name','Missing metadata must not hide the editing row');
      overview.credentials=[{...canonicalRow,name:'Submitted A'}];
      list().props.onCheckRename(false);await flush();
      assert.equal(list().props.credentials[0].name,'Submitted A','Only server metadata adopted');
      assert.equal(list().props.rename.draft,'Never submitted B','Newer editable draft remains separate');
      assert.equal(list().props.rename.submitted,'Submitted A');
      assert.equal(list().props.rename.status,'editing');
    } else {
      assert.equal(list().props.rename,null);assert.equal(list().props.credentials[0].name,'Submitted A');
    }
    return;
  }
  create().props.onClick();await flush();find('CreateKeyPanel').props.onSubmit();await flush();assert.equal(create().props.disabled,true,'Issue guard');
  assert.ok(find('IssuingNotice'),'Issuing state remains visible');
  assert.equal(orphanCheck(),undefined,'No orphan recovery action while issuance is in flight');
  if(mode==='environment') nodes(tree).find(n=>n.type==='DevelopersHeader').props.onEnvironmentChange('production');
  if(mode==='route'){section='logs';changed=true;}
  if(mode==='url-history'){searchParams=new URLSearchParams('env=production');changed=true;}
  if(mode==='identity'){identity={...identity,userId:'user_two',sessionId:'session_two'};changed=true;}
  if(mode==='history')listeners.get('pagehide')();
  await flush();
  release(response({status:'issued',attemptId:'attempt-1',secret:'SYNTHETIC_916_NOT_A_CREDENTIAL'}));await flush();
  if(['environment','identity','history','route','url-history'].includes(mode)){
    assert.equal(find('SecretPanel'),undefined);assert.equal(acknowledgment,0,'Stale issue never acknowledged');
    if(mode==='history'){listeners.get('pageshow')();await flush();assert.equal(find('SecretPanel'),undefined);}
    if(mode==='route'){assert.equal(calls.filter(c=>c.action==='overview').length,1,'Logs does not load credential metadata');section='credentials';changed=true;await flush();assert.equal(find('SecretPanel'),undefined,'Returning from Logs cannot restore secret');}
  }else if(mode==='ack-review'){
    assert.equal(find('SecretPanel'),undefined);assert.equal(find('ResultNotice').props.kind,'delivery-review');assert.equal(create().props.disabled,true);
    assert.ok(orphanCheck(),'Orphan recovery remains available after acknowledgment uncertainty');
    find('ResultNotice').props.onReload();await flush();
    assert.equal(find('ResultNotice').props.kind,'delivery-review','Successful read must not dismiss lifecycle uncertainty');
    assert.ok(orphanCheck(),'Fresh metadata does not resolve an unknown delivery');
    orphanCheck().props.onClick();await flush();
    assert.equal(orphanCheck(),undefined,'No duplicate orphan action while recovery is in flight');
    releaseRecovery(response({status:'complete'}));await flush();
    assert.equal(calls.at(-2).action,'revoke','Undelivered attempt is discarded, never re-issued');
  }else{
    assert.ok(find('SecretPanel'));assert.equal(acknowledgment,1);assert.equal(create().props.disabled,true);
    if(mode==='hidden'){document.visibilityState='hidden';listeners.get('visibilitychange')();}
    else find('SecretPanel').props.onDone();
    await flush();assert.equal(find('SecretPanel'),undefined);
  }
  assert.equal(calls.filter(c=>c.action==='issue').length,1);
}
for(const mode of ['refresh-recovery','navigation','done','hidden','environment','route','url-history','identity','history','ack-review','name-saved','name-rejected','name-uncertain','name-environment','name-identity','name-history'])await test(mode);
console.log('916 actual page/controller seams passed: hydration, issue guards, acknowledgment, Done/hide, late environment/identity/history responses, undelivered recovery. No DB/provider/browser claim.');

console.log('918 page/controller proof passed: canonical/submitted/draft separation, failed discard uncertainty, visible Create guard, stale rejection and fresh guards after environment/identity/history changes.');
console.log('964 navigation/recovery proof passed: fresh context reads, isolated pagination, failed retries remain truthful, successful reload clears only read errors and preserves delivery uncertainty.');
