import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createRequire } from "node:module";
import type { OpportunityWorkingState, WorkingContext } from "@/modules/opportunities/working-state";
import type { EnrichmentView } from "@/modules/opportunities/enrichment-view";
import { unavailableResearch } from "@/modules/opportunities/research";
Object.assign(globalThis, { React });
const require = createRequire(import.meta.url);
require.extensions[".css"] = (module) => { module.exports = {}; };
const { OpportunityWorkingDetails } = require("@/components/opportunities/working-details") as typeof import("@/components/opportunities/working-details");
const base: WorkingContext = { intake: { business_legal_name: "Synthetic Structures", business_website: "synthetic.example" }, creatorName: "QA reviewer", creatorEmail: null, research: unavailableResearch };
const empty: OpportunityWorkingState = { fields: {} };
let calls=0;
const noCall=async()=>{ calls++; throw new Error("Render cannot run operations"); };
function render(outcome="pending", settled=false, editable=true, enrichment: EnrichmentView={outcome:"unavailable",message:"",evidence:null}) {
  return renderToStaticMarkup(<AppRouterContext.Provider value={{ back(){},forward(){},refresh(){},push(){},replace(){},prefetch:async()=>{} }}><OpportunityWorkingDetails context={{...base,research:{enrichment:outcome,settled}}} initialState={empty} initialRevision={0} editable={editable} startedNote="Started manually" saveAction={noCall} application={editable?null:{id:"qa",reference:"QA-807",status:"Draft",accessible:true}} createApplication={noCall} checkApplication={noCall} enrichment={{initial:enrichment}} /></AppRouterContext.Provider>);
}
for(const outcome of ["unavailable","reserved","pending","uncertain","completed","partial","no_result","failed"]) {
  const html=render(outcome);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Create application/, `${outcome} alone cannot enable handoff`);
  assert.ok(!/AI generation|Web Analysis|Check analysis|Suggestions and supporting evidence/.test(html));
}
const settled=render("completed",true);
assert.ok(settled.includes("Create application") && settled.includes("Review details"));
assert.equal((settled.match(/href="https:\/\/synthetic.example"/g)??[]).length,1);
const frozen=render("completed",true,false);
assert.ok(frozen.includes("Open application") && !frozen.includes("Create application"));
const partial: EnrichmentView={outcome:"partial",message:"",evidence:{version:1,observations:[{kind:"registration",attributes:{status:"active",state:"NY"},sources:[]}],limitations:["Middesk acquisition is incomplete"]}};
const partialHtml=render("partial",true,true,partial);
assert.ok(partialHtml.includes("Active · NY registration"));
assert.ok(partialHtml.includes("could not complete all research"));
assert.equal(calls,0);
console.log("PASS Business-only receipt readiness, passive rendering, settled link, partial disclosure and handoff freeze.");
