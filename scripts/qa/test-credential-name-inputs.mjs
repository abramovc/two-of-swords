import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {transpileModule,ModuleKind,JsxEmit} from 'typescript';
// Actual input components at explicit React/event seams. Browser proof is separate.
let states=[],cursor=0;
const react={useRef:()=>({current:null}),useState:initial=>{const i=cursor++;if(!(i in states))states[i]=initial;return[states[i],v=>states[i]=v];}};
const jsx=(type,props)=>({type,props});
function load(file,seams){const output={exports:{}};runInNewContext(transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ModuleKind.CommonJS,target:9,jsx:JsxEmit.ReactJSX}}).outputText,{exports:output.exports,require:n=>{assert.ok(n in seams,n);return seams[n];}});return output.exports;}
const rules=load('modules/partner-access/credential-name.ts',{});
const ui=load('components/dashboard/developer-settings/key-name.tsx',{'react':react,'react/jsx-runtime':{jsx,jsxs:jsx},'lucide-react':{},'@/lib/utils':{cn:(...a)=>a.filter(Boolean).join(' ')},'./button':{Button:'Button'},'@/modules/partner-access/credential-name':rules});
const nodes=n=>!n?[]:Array.isArray(n)?n.flatMap(nodes):typeof n==='object'?[n,...nodes(n.props?.children)]:[];
for(const value of ['','  ','ordinary punctuation / + 🚀','重複','🚀'.repeat(100)]) assert.equal(rules.nameError(value),null);
for(const value of ['a\nb','a\rb','a\tb','\u0000','\u007f','\u0085','\u2028','\u2029','🚀'.repeat(101)]) assert.ok(rules.nameError(value));
assert.equal(rules.credentialName('  CI 🚀  '),'CI 🚀');assert.equal(rules.credentialName('  '),null);
for(const component of ['CreateKeyPanel','InlineNameEditor']) {
  states=[];let saves=0,cancels=0,checks=0,invalid=0;
  const props=component==='CreateKeyPanel'?{environmentLabel:'Test',name:'',submitted:false,onNameChange(){},onSubmit(){saves++;},onInvalidSubmit(){invalid++;},onCancel(){cancels++;}}:{credential:{attemptId:'fixture',keyId:'key',name:'Old'},rename:{status:'editing',draft:'New'},onDraftChange(){},onSave(){saves++;},onCancel(){cancels++;},onCheck(){checks++;}};
  const render=()=>{cursor=0;return ui[component](props);};
  const field=()=>nodes(render()).find(n=>n.type==='input').props;
  for(const nativeEvent of [{isComposing:true},{isComposing:false}]){
    let prevented=false;
    field().onKeyDown({key:'Enter',nativeEvent,keyCode:nativeEvent.isComposing?13:229,preventDefault(){prevented=true;}});
    assert.equal(prevented,true);assert.equal(saves,0,'IME Enter does not save');
  }
  let prevented=false;
  field().onPaste({clipboardData:{getData:()=> 'first\nsecond'},preventDefault(){prevented=true;}});
  assert.equal(prevented,true,'Reject raw paste before native input can strip newline');
  assert.equal(field()['aria-invalid'],true);
  if(component==='CreateKeyPanel'){render().props.onSubmit({preventDefault(){}});assert.equal(invalid,1);}
  else field().onKeyDown({key:'Enter',nativeEvent:{},preventDefault(){}});
  assert.equal(saves,0,'Rejected paste cannot silently submit old input');
  field().onChange({target:{value:'Valid'}});
  if(component==='CreateKeyPanel')render().props.onSubmit({preventDefault(){}});
  else field().onKeyDown({key:'Enter',nativeEvent:{},preventDefault(){}});
  assert.equal(saves,1);
  field().onKeyDown({key:'Escape',nativeEvent:{},preventDefault(){}});assert.equal(cancels,1);
  if(component==='InlineNameEditor'){
    props.rename={status:'unconfirmed',draft:'Uncertain'};
    field().onKeyDown({key:'Escape',nativeEvent:{},preventDefault(){}});assert.equal(checks,1,'Unconfirmed Escape reconciles instead of assuming old metadata');
    props.rename={status:'editing',draft:'  '};
    field().onBlur({currentTarget:{closest:()=>null},relatedTarget:null});assert.equal(saves,2,'Blank blur clears existing name');
  }
}
console.log('918 actual input/validator checks passed: trim, optional/clear, Unicode limit, raw controls/paste, IME Enter, Escape and uncertainty reconciliation. No live browser claim.');
