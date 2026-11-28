import assert from "node:assert/strict";
import { replacementDecisions, allocationReplacementReviews } from "@/modules/residuals/replacement-decisions";
import { calculateResiduals, type CalculationInput } from "@/modules/residuals/calculator";
import { sourceFingerprint, sourceReview, OTHER_POLICY } from "@/modules/residuals/other-processors";
import { emptyTerms } from "@/modules/residuals/economics-contracts";
import { decisionScope } from "@/modules/residuals/resolution-contracts";
import { normalizeReport } from "@/modules/residuals/report-adapters";
import { compareReplacement } from "@/modules/residuals/replacement-comparison";
import { standardRows, standardCsv, standardXlsx } from "./residual-standard-fixture-data";
type Line = CalculationInput["lines"][number];
type Decision = CalculationInput["decisions"][number];
function line(id: string, source: string, value: string | null, account = "a"): Line {
  const other = source === "catchall";
  return {id, source_id: source, coordinate: `CSV!${id}:Revenue`, adapter_version: "v1", amount: value,
    account_id: account, merchant_id: account, disposition: "ready", sourcePeriod: {month:"2026-09-01"},
    sourceIdentity: { family: other ? "other-processors" : "maverick", provider:"Maverick", checksum:source,
      arrival:other ? "2026-09-02" : "2026-09-01", identifiers:[{namespace:other ? "other-processors:maverick:mid":"mid",value:account,eligible:true}],
      ...(other ? {other:{version:1,reportedProcessor:"Maverick",processorKey:"maverick",policy:OTHER_POLICY,dba:"Synthetic",volume:"",transactions:""}} : {})}};
}
function input(lines: Line[], decisions: Decision[] = []): CalculationInput {
  return {month:"2026-09-01",lines,decisions,accounts:[...new Set(lines.map(l=>l.account_id!))].map(id=>({id,merchant_id:id})),
    scopes:[],terms:[],risk:[],changes:[],adjustments:[]};
}
function duplicate(i: CalculationInput, own: Line, authority: Line, action="duplicate"): Decision {
  return {id:`review-${own.id}`,contribution_id:own.id,source_id:null,kind:"allocation",reason:"Recorded synthetic review",evidence:{scope:"overlap",sourceReview:{version:1,action,fingerprint:sourceFingerprint(own,i.decisions),counterparts:sourceReview(own,i.lines,i.decisions)!.counterparts,authority:sourceFingerprint(authority,i.decisions)}}};
}
function transition(before: CalculationInput, source: string, mutate: (l: Line)=>void = ()=>{}) {
  const after=structuredClone(before);
  for (const l of after.lines.filter(l=>l.source_id===source)) {
    l.id="new-"+l.id; l.source_id="candidate"; l.coordinate=l.coordinate.replace(":Revenue",":Payline Residual");
    l.sourceIdentity!.checksum="candidate"; l.sourceIdentity!.arrival="2026-09-03";
    mutate(l);
  }
  const plan=replacementDecisions(before,after,source,"candidate",(prior,row)=>`${prior}:${row}`);
  return {after,plan,result:calculateResiduals(after)};
}
const mav=line("2","maverick","23229.96"), other=line("22","catchall","0");
const before=input([mav,other]); before.decisions.push(duplicate(before,other,mav));
for (const source of ["maverick","catchall"]) {
  const {after,plan,result}=transition(before,source);
  assert.equal(result.summary.knownRevenue,"23229.96");
  assert.equal(result.summary.contributions.filter(c=>c.sourceTreatment?.duplicate).length,1);
  assert.equal(result.summary.contributions.some(c=>c.sourceTreatment?.pending),false);
  assert.equal(plan.carried.length,1);
  assert.equal(plan.superseded.length,source==="maverick"?1:0);
  assert.equal(after.decisions.filter(d=>d.evidence.sourceReview).length,1);
  assert.ok(plan.carried[0].evidence.replacement);
  assert.deepEqual(before.decisions[0].evidence.sourceReview,(plan.carried[0].evidence.replacement as {priorDecision:Decision}).priorDecision.evidence.sourceReview);
}
// Positive distinct and nonzero duplicate decisions, on either recorded side.
for (const value of ["0","45.6789"]) for (const action of ["distinct","duplicate"]) for (const own of ["maverick","catchall"]) {
  const b=input([line("2","maverick","100"),line("22","catchall",value)]);
  const a=b.lines.find(l=>l.source_id===own)!,peer=b.lines.find(l=>l!==a)!;
  b.decisions.push(duplicate(b,a,peer,action));
  for (const replaced of ["maverick","catchall"]) {
    const t=transition(b,replaced);
    assert.equal(t.result.summary.knownRevenue,calculateResiduals(b).summary.knownRevenue);
    assert.ok(!t.result.summary.contributions.some(c=>c.sourceTreatment?.pending));
  }
}
// Changes to supporting amount, identifier, association, period and source payout
// cannot acquire new authority merely because the source checksum is replaced.
const changes: ((l:Line)=>void)[] = [
  l=>{l.amount="1";}, l=>{l.account_id="other";},l=>{l.merchant_id="other";},
  l=>{l.sourceIdentity!.identifiers[0].value="changed";},
  l=>{l.sourceIdentity!.identifiers[0].namespace="changed";},
  l=>{l.sourcePeriod={month:"2026-08-01"};},
  l=>{l.source_payout={version:"cardconnect-payouts-v1",field:"Payouts",rawAmount:"5",amount:"5",coordinate:"CSV!2:Payouts",artifactId:"new",sha256:"new"};},
];
for (const source of ["maverick","catchall"]) for (const mutate of changes) {
  const t=transition(before,source,mutate);
  assert.ok(t.result.summary.contributions.some(c=>c.sourceTreatment?.pending),`renew ${source}`);
}
const removed=structuredClone(before);removed.lines=removed.lines.filter(l=>l!==removed.lines.find(l=>l.source_id==="maverick"));
replacementDecisions(before,removed,"maverick","candidate",(d,l)=>`${d}:${l}`);
assert.ok(calculateResiduals(removed).summary.contributions.some(c=>c.sourceTreatment?.pending));
// Do not launder already invalid review evidence.
const stale=structuredClone(before);(stale.decisions[0].evidence.sourceReview as {fingerprint:string}).fingerprint="stale";
assert.ok(transition(stale,"maverick").result.summary.contributions.some(c=>c.sourceTreatment?.pending));
// Identity/no-residual decisions do not require a sourceReview or Catchall row.
const sports=line("25","maverick","6.30","sports");
const direct=input([sports],[
  {id:"identity",contribution_id:sports.id,source_id:null,kind:"allocation",reason:"Explicit identity",evidence:{scope:"identity",accountId:"sports",merchantId:"sports"}},
  {id:"retained",contribution_id:sports.id,source_id:null,kind:"no_residual",reason:"This month only",evidence:{scope:"allocation"}},
]);
const kept=transition(direct,"maverick");
assert.equal(kept.result.summary.knownRevenue,"6.3");assert.equal(kept.result.summary.contributions[0].noResidual,true);
assert.equal(kept.plan.carried.length,2);assert.equal(kept.result.summary.issues.length,0);
const changed=transition(direct,"maverick",l=>{l.amount="7";});
assert.equal(changed.plan.carried.find(d=>decisionScope(d)==="identity")!.evidence.replacementReview,undefined);
assert.ok(changed.plan.carried.find(d=>decisionScope(d)==="allocation")!.evidence.replacementReview);
assert.ok(changed.result.summary.issues.some(i=>i.reason.includes("Allocation decision")));
assert.equal(allocationReplacementReviews(changed.after,"sports").length,1);
assert.equal(allocationReplacementReviews(changed.after,"unrelated").length,0);
const unresolvedIdentity=structuredClone(changed.after);
unresolvedIdentity.decisions.push({id:"identity-review",contribution_id:unresolvedIdentity.lines[0].id,source_id:null,kind:"allocation",reason:"Renew identity",evidence:{replacementReview:{version:1,scope:"identity"}}});
assert.equal(allocationReplacementReviews(unresolvedIdentity,"sports").length,0,"Allocation save cannot waive an identity review");
const unselected=structuredClone(changed.after);unselected.lines=[];
assert.equal(allocationReplacementReviews(unselected,"sports").length,0,"Historical/unselected decisions cannot be renewed by a current save");
// Unknown source amount + reviewed correction persists only while its basis does.
const corrected=input([line("2","maverick",null)],[{id:"amount",contribution_id:"2",source_id:null,kind:"amount",reason:"Exact correction",evidence:{scope:"revenue",amount:"12.3456"}}]);
assert.equal(transition(corrected,"maverick").result.summary.knownRevenue,"12.3456");
const known=transition(corrected,"maverick",l=>{l.amount="8";});
assert.equal(known.result.summary.unknownRevenueCount,1);assert.equal(decisionScope(known.plan.carried[0]),"revenue");
// Repeated fee lines cannot inherit decisions by array order or coordinate.
const repeated=structuredClone(direct);repeated.lines.push({...structuredClone(sports),id:"26",coordinate:"CSV!26:Revenue"});
assert.ok(transition(repeated,"maverick").plan.carried.every(d=>d.evidence.replacementReview));
// A different account in the same replacement does not reset the reviewed pair.
const mixed=structuredClone(before);mixed.lines.push(line("35","maverick","156.30","unrelated"));
const mixedT=transition(mixed,"maverick",l=>{if(l.account_id==="unrelated")l.amount="0";});
assert.ok(!mixedT.result.summary.contributions.some(c=>c.sourceTreatment?.pending));
assert.equal(mixedT.result.summary.knownRevenue,"23229.96");
// Month-effective payout arithmetic, including per-recipient rounding, is real
// calculator behavior, not a revenue-delta percentage assertion.
const august=input([line("7","maverick","94.45"),line("12","maverick","24","b"),line("rest","other","171.6228571428571428571428571","c")]);
august.scopes=[{id:"terms",payee_id:"recipient",name:"Synthetic",component:"primary",merchant_id:"a",account_id:null,agreement_schedule_id:null,generation:1}];
for(const l of august.lines){l.merchant_id="a";}
for(const a of august.accounts){a.merchant_id="a";}
august.terms=[{...emptyTerms("no_residual"),id:"version",schedule_id:"terms",generation:1,effective_month:"2026-01-01",cancelled:false,actor:"Synthetic",reason:"Historical",mode:"percent",basis:"payline_top_line",rate:"0.7"}];
assert.equal(calculateResiduals(august).summary.earningsCents,"20305");
assert.equal(transition(august,"maverick",l=>{l.amount="0";}).result.summary.earningsCents,"12014");
// Use the actual normalizer's persisted shape: its period object also carries
// source provenance, which must not be mistaken for changed financial period.
const table=standardRows("maverick","2026-09-01",["20","30"]);
table[1][table[0].indexOf("Account ID")]="A";
table[2][table[0].indexOf("Account ID")]="B";
function normalized(rows:string[][],format:"csv"|"xlsx",source:string,family="maverick"): Line[] {
  return normalizeReport(family,format,format==="csv"?standardCsv(rows):standardXlsx(rows),"2026-09-01").lines.map((n,i)=>({
    ...line(`${source}-${i}`,source,n.amount,n.identifiers[0].value),coordinate:n.coordinate,sourcePeriod:n.sourcePeriod,
    sourceIdentity:{family,provider:family==="nmi"?"NMI":"Maverick",checksum:source,arrival:source==="old"?"2026-09-01":"2026-09-03",identifiers:n.identifiers}}));
}
const oldPrepared=normalized(table,"csv","old");
const duplicatePeer=line("peer","catchall","0","A");
const prepared=input([...oldPrepared,duplicatePeer]);
prepared.decisions=[duplicate(prepared,duplicatePeer,oldPrepared[0]),
  {id:"prepared-retained",contribution_id:oldPrepared[0].id,source_id:null,kind:"no_residual",reason:"Recorded retention",evidence:{scope:"allocation"}},
  {id:"prepared-amount",contribution_id:oldPrepared[1].id,source_id:null,kind:"amount",reason:"Recorded correction",evidence:{scope:"revenue",amount:"52"}}];
const moved=[table[0],[...table[2]],[...table[1]]];
for(const [i,row] of moved.slice(1).entries()) {
  row[table[0].indexOf("Source File")]="renamed-original.csv";
  row[table[0].indexOf("Source Sheet")]="Reordered detail";
  row[table[0].indexOf("Source Row")]=String(90+i);
}
for(const format of ["csv","xlsx"] as const) {
  const next={...structuredClone(prepared),lines:[...normalized(moved,format,"candidate"),structuredClone(duplicatePeer)]};
  const plan=replacementDecisions(prepared,next,"old","candidate",(d,l)=>`${d}:${l}`);
  assert.equal(calculateResiduals(next).summary.knownRevenue,"72");
  assert.equal(plan.reviews.length,0);
  assert.equal(plan.carried.length,3);
  assert.equal(next.lines.find(l=>l.source_id==="candidate")!.sourcePeriod && (next.lines[0].sourcePeriod as Record<string,string>).sourceFile,"renamed-original.csv");
}
const changedPeriod=structuredClone(moved);
changedPeriod[1][table[0].indexOf("Source Period")]="Aug 2026";
assert.throws(()=>normalized(changedPeriod,"csv","candidate"),/period/i);
const differentBasis={...structuredClone(prepared),lines:[...normalized(moved,"csv","candidate"),structuredClone(duplicatePeer)]};
differentBasis.lines.find(l=>l.account_id==="B")!.sourcePeriod={basis:"not_supplied"};
assert.ok(replacementDecisions(prepared,differentBasis,"old","candidate",(d,l)=>`${d}:${l}`).reviews.length);
// NMI origin section is established financial scope, not a freely movable label.
const nmiTable=standardRows("nmi","2026-09-01",["10"]);
const nmiOld=normalized(nmiTable,"csv","old","nmi");
const nmiBefore=input(nmiOld,[{id:"nmi-retained",contribution_id:nmiOld[0].id,source_id:null,kind:"no_residual",reason:"Recorded source treatment",evidence:{scope:"allocation"}}]);
const adjustment=structuredClone(nmiTable);
adjustment[1][adjustment[0].indexOf("Source Sheet")]="Adjustment";
adjustment[1][adjustment[0].indexOf("Source Revenue Field")]="Amount";
const nmiAfter={...structuredClone(nmiBefore),lines:normalized(adjustment,"xlsx","candidate","nmi")};
assert.equal(replacementDecisions(nmiBefore,nmiAfter,"old","candidate",(d,l)=>`${d}:${l}`).reviews.length,1);
// The specific transition reason and calculator issue share the existing detail
// projection; render each issue once, without suppressing distinct blockers.
const replacementDetails=changed.after.lines.map(l=>({contributionId:l.id,coordinate:l.coordinate,identifiers:[],accountId:l.account_id,merchantId:l.merchant_id,amount:l.amount,sourcePeriod:l.sourcePeriod,calculationIssues:["Allocation decision requires review after replacement"]}));
const detailsProjection=compareReplacement(direct,changed.after,[],replacementDetails,false);
const issues=detailsProjection.rows.flatMap(r=>r.after.flatMap(l=>l.calculationIssues??[]));
assert.equal(issues.filter(i=>i==="Allocation decision requires review after replacement").length,1);
console.log("PASS replacement both-side continuity, actual CSV/XLSX normalizer provenance/reorder, affected scope invalidation, unknowns, recipient rounding and unique issue projection");
