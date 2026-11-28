// Local-only HTTP fixture boundary for the actual compiled runtime page/controller.
// No product imports/changes, provider calls, database writes, or real secrets.
// Browser path: http://localhost:3017/settings/developer; fixture selector: /__916.
import http from "node:http";
const port=Number(process.env.FIXTURE_PORT||3017);
const upstream = process.env.FIXTURE_UPSTREAM||"http://localhost:3016";
const modes = ["named", "name-rejected", "name-unconfirmed-saved", "name-unconfirmed-unsaved", "name-metadata-failed", "name-slow", "ready", "loading", "empty", "error", "denied", "approval", "unavailable", "review", "revoked", "long", "refresh-failed", "delivery-review", "interrupted", "revoke-review"];
let mode = "ready", rows = [], calls = [], failRefresh = false;
const row = (i, extra = {}) => ({attemptId:`00000000-0000-4000-8000-${String(i).padStart(12,"0")}`, keyId:`cred_test_01JCA4Z61R9Q5M2HZDWAS7P4K${i}G`, createdAt:["2026-10-24T11:18:00Z","2026-10-14T14:30:00Z","2026-09-28T10:01:00Z"][i-1] || "2026-10-24T11:18:00Z", state:"delivered",status:"Active",predecessorKeyId:null, scopes:["applications:read"],...extra});
function reset(next) {
  mode = next; failRefresh = false; calls = [];
  rows = next === "empty" ? [] : Array.from({length:next === "long" ? 12 : 3},(_,i)=>row(i+1));
  if(next.startsWith('name')||next==='approval'||next==='revoked') rows.forEach((r,i)=>{r.name=i===0?'Local development':i===1?null:'CI pipeline';});
  if (next === "review") rows = [row(1,{state:"reserved",status:"Needs review",keyId:null}), row(2,{state:"issued",status:"Needs review"}),row(3,{state:"revoking",status:"Needs review"})];
  if (next === "revoked") rows = [row(1,{state:"revoked",status:"Revoked"}),row(2,{status:"Expired"}),row(3,{state:"abandoned",status:"Not issued",keyId:null})];
}
reset("ready");
const send = (res,data,status=200) => {res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify(data));};
const server = http.createServer(async(req,res)=>{
  const url = new URL(req.url,"http://localhost:3017");
  if(["/__916","/__918"].includes(url.pathname)) {
    if(modes.includes(url.searchParams.get("state"))) reset(url.searchParams.get("state"));
    res.writeHead(200,{"Content-Type":"text/html","Cache-Control":"no-store"});
    return res.end(`<h1>916/918 synthetic response boundary</h1><p>No provider or database writes. Current: ${mode}</p><form><label>State <select name="state">${modes.map(m=>`<option ${m===mode?"selected":""}>${m}</option>`).join("")}</select></label><button>Set fixture</button></form><a href="/settings/developer">Open runtime page</a><pre>${JSON.stringify(calls,null,2)}</pre>`);
  }
  if(url.pathname === "/api/developer-settings/credentials" && req.method === "POST") {
    let body="";for await (const chunk of req)body+=chunk;
    const input=JSON.parse(body); calls.push({action:input.action,environment:input.environment,attemptId:input.attemptId,predecessorKeyId:input.predecessorKeyId,page:input.page,name:input.name});
    if(mode==="denied")return send(res,{status:"denied"},403);
    if(input.action==="overview") {
      if(mode==="loading")await new Promise(resolve=>setTimeout(resolve,15000));
      if(mode==="error"||failRefresh)return send(res,{status:"review"},503);
      const page=input.page||0;
      return send(res,{organization:"Synthetic 916",callerId:"00000000-0000-4000-8000-000000000916",environment:input.environment,canIssue:!["approval","unavailable","review"].includes(mode)&&!rows.some(r=>!["delivered","revoked","abandoned"].includes(r.state)),approvalRequired:mode==="approval",apiBaseUrl:`https://api.${input.environment==="sandbox"?"test.":""}payline.example/v1`,credentials:rows.slice(page*5,page*5+5),hasMore:rows.length>(page+1)*5});
    }
    if(input.action==='rename') {
      const capturedMode=mode, found=rows.find(r=>r.attemptId===input.attemptId);
      await new Promise(resolve=>setTimeout(resolve,capturedMode==='name-slow'?8000:1400));
      if(capturedMode==='name-rejected')return send(res,{status:'invalid-name',message:'Synthetic name rejection'},400);
      if(found&&capturedMode!=='name-unconfirmed-unsaved')found.name=input.name;
      if(capturedMode==='name-metadata-failed')failRefresh=true;
      if(capturedMode.startsWith('name-unconfirmed')||capturedMode==='name-metadata-failed')return send(res,{status:'review'},409);
      return send(res,{status:'renamed',attemptId:input.attemptId,name:input.name});
    }
    await new Promise(resolve=>setTimeout(resolve,1400));
    if(input.action==="issue") {
      const created=row(rows.length+1,{attemptId:input.attemptId,name:input.predecessorKeyId?(rows.find(r=>r.keyId===input.predecessorKeyId)?.name??null):(input.name??null),state:"issued",status:"Needs review",predecessorKeyId:input.predecessorKeyId||null});if(!rows.some(r=>r.attemptId===input.attemptId))rows.unshift(created);
      if(mode==="interrupted"){res.writeHead(200,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end('{"status":');return;}
      return send(res,{status:"issued",attemptId:input.attemptId,secret:"SYNTHETIC_916_SHOW_ONCE_NOT_A_CREDENTIAL"});
    }
    const found=rows.find(r=>r.attemptId===input.attemptId);
    if(input.action==="acknowledge") {
      if(mode==="delivery-review")return send(res,{status:"review"},409);
      if(found){found.state="delivered";found.status="Active";}
      if(mode==="refresh-failed")failRefresh=true;
    }
    if(input.action==="check" && mode==="review")return send(res,{status:"review"},409);
    if(input.action==="revoke"||input.action==="check") {
      if(mode==="revoke-review"){if(found){found.state="revoking";found.status="Needs review";}return send(res,{status:"review"},409);}
      if(found){found.state=found.keyId?"revoked":"abandoned";found.status=found.keyId?"Revoked":"Not issued";}
    }
    return send(res,{status:"complete"});
  }
  // Proxy only the local application. Preserve server auth; never bypass middleware.
  const proxy=http.request(upstream+req.url,{method:req.method,headers:{...req.headers,"x-forwarded-host":`localhost:${port}`}},up=>{res.writeHead(up.statusCode,up.headers);up.pipe(res);});
  proxy.on("error",()=>{res.writeHead(502);res.end("Local runtime unavailable");}); req.pipe(proxy);
});
server.listen(port,"127.0.0.1",()=>console.log(`916/918 fixture boundary on http://localhost:${port}/__918 → ${upstream}; no external mutations`));
