/** Passive actual-component rendering of the synthetic Development before/after snapshots. */
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { WorkspaceActions } from "@/components/opportunities/use-workspace";
import type { OpportunityWorkspaceData } from "@/modules/opportunities/workspace-view";
Object.assign(globalThis, { React });
const require = createRequire(import.meta.url);
require.extensions[".css"] = module => { module.exports = {}; };
const { OpportunityWorkspace } = require("@/components/opportunities/workspace") as typeof import("@/components/opportunities/workspace");
const { OpportunityLevel2 } = require("@/components/opportunities/level2") as typeof import("@/components/opportunities/level2");
const input = JSON.parse(readFileSync(process.argv[2], "utf8")) as { comparisons: { slot: string; beforeView: OpportunityWorkspaceData; afterView: OpportunityWorkspaceData }[] };
let calls = 0;
const forbidden = async () => { calls++; throw new Error("No mutation or provider operation in presentation proof"); };
const actions = { read: forbidden, evidence: forbidden, save: forbidden, create: forbidden, check: forbidden, operate: forbidden, note: forbidden } as unknown as WorkspaceActions;
const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch: async () => {} };
const render = (data: OpportunityWorkspaceData, details = false) => renderToStaticMarkup(<AppRouterContext.Provider value={router}>{details ? <OpportunityLevel2 initial={data} actions={actions} /> : <OpportunityWorkspace initial={data} actions={actions} />}</AppRouterContext.Provider>);
const output: string[] = [];
for (const row of input.comparisons) {
  const before = render(row.beforeView), after = render(row.afterView), details = render(row.afterView, true);
  if (["alpha", "gannon", "target"].includes(row.slot)) {
    assert.ok(details.includes("1 Example St")); assert.ok(details.includes("Selected from Autocomplete"));
  }
  if (["alpha", "gannon"].includes(row.slot)) assert.ok(after.includes("Products / services: Synthetic freight services"));
  if (row.slot === "trip") assert.ok(!details.includes("2 Agent St"));
  if (row.slot === "gannon") { assert.ok(after.includes("Inferred from ownership roles")); assert.ok(after.includes("Reported: Alex Example")); assert.equal(row.afterView.state.fields.owner_first_name?.current.value, null); }
  if (row.slot === "portillos") {
    assert.notEqual(row.afterView.id, row.beforeView.id, "Render the persisted replacement, not the archived original");
    assert.ok(after.includes("Synthetic portillos LLC")); assert.ok(details.includes("1 Example St"));
    assert.ok(details.includes("Selected from Autocomplete"));
    assert.ok(after.includes("Business Enrichment has not started")); assert.ok(after.includes("No enrichment execution"));
    assert.equal(row.afterView.execution, null); assert.equal(row.afterView.application, null);
    assert.equal(row.afterView.owner, row.beforeView.owner); assert.equal(row.afterView.assignee, row.beforeView.assignee);
    assert.ok(after.includes("Synthetic original assignee"));
    assert.equal(Object.keys(row.afterView.state.fields).length, 5);
    for (const [field, value] of Object.entries({ business_legal_name: "Synthetic portillos LLC", legal_address: "1 Example St", legal_city: "Dover", legal_state: "DE", legal_zip: "19901" })) {
      assert.equal(row.afterView.state.fields[field as keyof typeof row.afterView.state.fields]?.current.value, value);
    }
  }
  if (["unlockt", "summit", "pds"].includes(row.slot)) { assert.ok(after.includes("Open application")); assert.ok(!/>Edit<|>Create application</.test(details)); }
  output.push(`<article><h2>${row.slot}</h2><div class="pair"><section><h3>Development BEFORE</h3>${before}</section><section><h3>Development AFTER</h3>${after}</section></div><details><summary>Actual Details component AFTER</summary>${details}</details></article>`);
}
assert.equal(calls, 0);
if (process.argv[3]) writeFileSync(process.argv[3], `<!doctype html><html><head><meta charset="utf-8"><title>Opportunity repair synthetic Development proof</title><style>body{font:14px system-ui;margin:24px;color:#172033}h1,h2,h3{margin-top:24px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:24px}section{border:1px solid #ddd;padding:16px}svg{width:16px;height:16px}button{pointer-events:none}article{border-bottom:2px solid #888;padding-bottom:24px}p{margin:8px 0}</style></head><body><h1>Opportunity repair synthetic Development proof</h1><p>Actual components, captured Development states. Passive render; controls inert. This is not Production AFTER.</p>${output.join("\n")}</body></html>`, { flag: "wx", mode: 0o600 });
console.log("PASS: actual persisted workspace Overview/Details render corrected fields and real replacement identity/legal values, no-enrichment state and restored assignments; historical read-only UI; zero action calls.");
