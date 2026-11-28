import { ActivityLog } from "@/components/activity/activity-log";
import { projectOpportunityActivity, type OpportunityActivityReceipt } from "@/modules/opportunities/activity";
import assert from "node:assert/strict";
import React from "react";
import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { workspaceFixture } from "./opportunity-workspace-fixture";
import { reportedEvidenceFixture } from "./reported-evidence-fixture";
import { reportedEvidence } from "@/modules/opportunities/reported-evidence";
import type { OpportunityWorkspaceData } from "@/modules/opportunities/workspace-view";
Object.assign(globalThis, { React });
const require = createRequire(import.meta.url);
require.extensions[".css"] = (module) => { module.exports = {}; };
const { OpportunityWorkspace } = require("@/components/opportunities/workspace") as typeof import("@/components/opportunities/workspace");
let calls = 0;
const unexpected = async () => { calls++; throw new Error("Overview render must remain passive"); };
function render(data: OpportunityWorkspaceData) {
  return renderToStaticMarkup(<AppRouterContext.Provider value={{ back(){}, forward(){}, refresh(){}, push(){}, replace(){}, prefetch:async()=>{} }}>
    <OpportunityWorkspace initial={data} actions={{read:unexpected,save:unexpected,create:unexpected,check:unexpected,operate:unexpected,note:unexpected,evidence:unexpected}} />
  </AppRouterContext.Provider>);
}
for (const scenario of ["settled", "enriching", "taking-longer", "failed", "manual", "unconfirmed", "historical"]) {
  const data = workspaceFixture(scenario);
  const html = render(data);
  const header = html.slice(html.indexOf("<header"), html.indexOf("</header>"));
  assert.match(header, new RegExp(`href="/opportunities/${data.id}/details"[^>]*>Review details`), scenario);
  assert(!html.includes(">Create application"), `${scenario}: creation remains on Level 2`);
  assert(!html.includes(">Business details</h2>"));
  assert.match(html, /aria-expanded="false"[^>]*>Activity/);
  assert.match(html, /aria-expanded="false"[^>]*>Record details/);
  assert(html.indexOf(">Business summary</h2>") < html.indexOf(">Activity"));
  assert(html.indexOf(">Activity") < html.indexOf(">Record details"));
}
const historical = workspaceFixture("historical");
let html = render(historical);
assert.match(html, new RegExp(`href="/applications/${historical.application!.id}"[^>]*>View application`));
assert(html.indexOf(">View application") < html.indexOf(">Assignee</dt>"));
assert(!html.includes("Status: Application created. Change"));
assert(!html.includes(">Add note"));
historical.application!.accessible = false;
html = render(historical);
assert(html.includes("Application linked · Access unavailable"));
assert(!html.includes(`href="/applications/${historical.application!.id}"`));
const failed = workspaceFixture("failed");
assert.equal((render(failed).match(/>Review details/g) ?? []).length, 2, "Failed-state recovery points to Details");
failed.editable = false;
assert.equal((render(failed).match(/>Review details/g) ?? []).length, 1, "Read-only retains review navigation without the recovery CTA");
const partial = workspaceFixture();
partial.research!.enrichment = "partial";
partial.enrichment.evidence = reportedEvidenceFixture();
partial.reported = reportedEvidence(partial.enrichment.evidence, "synthetic-publication");
html = render(partial);
assert(html.includes("could not establish all details"));
assert(html.includes("Source: AZ Registry"));
assert(html.includes("Reported business evidence"));
assert(html.includes("Registration standing"));
assert(html.includes(">Next</button>"), "Reports beyond the first page remain reachable");
assert(html.includes("Reported roles do not establish ownership"));
assert.equal(calls, 0);
console.log("PASS: persistent Overview review navigation, authorized historical links, collapsed order, failed recovery destination, passive evidence and pagination.");

// Real renderers, synthetic safe receipts; browser interactions remain Profile 3.
const lifecycle = workspaceFixture("historical");
const receipt: OpportunityActivityReceipt = {
  sourceType: "opportunity_created", sourceId: lifecycle.id, opportunityId: lifecycle.id,
  recordLabel: "Synthetic business", occurredAt: lifecycle.createdAt,
  actorUserId: "creator", actorName: "Original creator", intakeSource: "internal_manual", outcome: null,
};
lifecycle.activity = [
  projectOpportunityActivity(receipt),
  projectOpportunityActivity({ ...receipt, sourceType: "opportunity_enrichment_settled", sourceId: "execution-a", outcome: "partial" }),
  projectOpportunityActivity({ ...receipt, sourceType: "application_created", sourceId: lifecycle.application!.id, applicationAccessible: true, actorName: "Actual materializer" }),
];
lifecycle.notes = [{ id: "note-a", createdAt: lifecycle.createdAt, createdByUserId: "original-author", author: "Original author", body: "Authorized original history" }];
html = render(lifecycle);
assert.equal((html.match(/>Note added</g) ?? []).length, 1);
assert.equal((html.match(/>Application created from Opportunity</g) ?? []).length, 1);
assert.match(html, /Business Enrichment completed — partial results/);
assert.match(html, /Actual materializer/);
assert.match(html, /Original author/);
assert.match(html, /Authorized original history/);
assert.doesNotMatch(html, /execution started|Business research settled/);
lifecycle.application!.accessible = false;
lifecycle.activity = lifecycle.activity.map(row => row.sourceType === "application_created" ? { ...row, destination: null } : row);
assert.equal((render(lifecycle).match(/>Application created from Opportunity</g) ?? []).length, 1, "Removing destination authority must not erase Opportunity-owned materialization history");
assert(!render(lifecycle).includes(`href="/applications/${lifecycle.application!.id}"`));
const globalCreation = { ...lifecycle.activity[0], id: "application_created:app-a", sourceType: "application_created" as const,
  activityLabel: "Application created from Opportunity", destination: "/applications/app-a", opportunityHref: `/opportunities/${lifecycle.id}` };
const renderGlobal = (item: import("@/modules/activity/read-model").WorkspaceActivityRow) => renderToStaticMarkup(<ActivityLog asOf={lifecycle.createdAt} isTruncated={false} items={[item]} />);
assert.match(renderGlobal(globalCreation), /href="\/applications\/app-a"/);
assert.match(renderGlobal(globalCreation), new RegExp(`href="/opportunities/${lifecycle.id}"`));
assert(!renderGlobal({ ...globalCreation, opportunityHref: undefined }).includes(`/opportunities/${lifecycle.id}`));
assert.equal(calls, 0);
console.log("PASS: lifecycle receipts render once with original actors, note content only in history, and server-authorized record links.");
