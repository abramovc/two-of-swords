import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { ModuleKind, ScriptTarget, transpileModule } from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
require.extensions[".css"] = (module) => { module.exports = {}; };
const { ApplicationInternalSettings } = require("@/components/applications/application-pricing-section");
import { getFiservSetupData, validateFiservSetupPayload } from "@/modules/applications/fiserv-setup";
import { getApplicationRecordRows, getApplicationSupportCopy } from "@/modules/applications/record-details";
import { overviewFixture } from "./application-overview-fixture";

const setup = { adminDefaults: { discount: "Legacy quarterly", cardAcceptance: "Credit only", pciProgramBilled: "Annual", additionalCardTypes: "Historical custom" }, equipment: { equipmentUsed: "Existing", equipmentProvidedBy: "Merchant", equipmentType: "Terminal", salesPrice: "0" } };
const before = JSON.stringify(setup);
const historical = getFiservSetupData({ fiservSetup: setup });
assert.deepEqual(historical, setup);
const markup = renderToStaticMarkup(<ApplicationInternalSettings setup={historical} />);
for (const value of ["Credit only", "Annual", "Historical custom"]) assert(markup.includes(value));
assert(!markup.includes("Legacy quarterly"));
assert(!/<input|<select|<button/.test(markup));
assert.equal(renderToStaticMarkup(<ApplicationInternalSettings setup={null} />), "", "Withheld setup cannot become invented defaults");
assert.equal(JSON.stringify(setup), before);

const app = overviewFixture();
app.sourceLabel = "Individual packet";
app.originLabel = "Opportunity";
app.opportunityPath = "/opportunities/authorized";
app.supportReferences = [{ label: "Application UUID", value: "full-application-id", displayValue: "short" }, { label: "Public session", value: "full-session-id", displayValue: "short-session" }];
app.operationalDetails = { middeskUrl: "https://example.test/middesk", hubspotUrl: "https://example.test/hubspot", processor: "Operational processor", gateway: "Gateway" };
app.merchantPath = "/merchants/authorized";
const copy = getApplicationSupportCopy(app, "https://example.test/applications/authorized");
for (const value of ["Origin: Opportunity", "Completion channel: Individual packet", "full-application-id", "full-session-id", "Originating Opportunity: /opportunities/authorized", "Linked Merchant: /merchants/authorized", "Operational processor", "https://example.test/middesk"]) assert(copy.includes(value));
assert.equal(getApplicationRecordRows(app).filter(([label]) => label === "Application reference").length, 1);
app.opportunityPath = null;
app.merchantPath = null;
app.supportReferences = [];
app.operationalDetails = { middeskUrl: null, hubspotUrl: null, processor: null, gateway: null };
const restricted = getApplicationSupportCopy(app, "https://example.test/inspection");
assert(!restricted.includes("/opportunities/"));
assert(!restricted.includes("/merchants/"));
assert(!restricted.includes("full-session-id"));
assert(!restricted.includes("https://example.test/middesk"));

// Execute the real exported Equipment action body with transport/auth/data seams.
// Database atomicity is separately proved by the real writer integration suite.
const actions = readFileSync("modules/applications/actions.ts", "utf8");
assert(!/export async function updateApplicationFiservSetup\(/.test(actions));
const action = actions.slice(actions.indexOf("export async function updateApplicationFiservEquipment("), actions.indexOf("\nfunction getOptionalFormText"));
const compiled = transpileModule(action, { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText;
let allowed = true;
let stale = false;
const writes: Record<string, unknown>[] = [];
const mod = { exports: {} as { updateApplicationFiservEquipment: (input: Record<string, unknown>) => Promise<{ error: string | null }> } };
runInNewContext(compiled, {
  exports: mod.exports,
  getCurrentAppContext: async () => ({ user: { id: "owner" }, organization: { id: "org" } }),
  getApplicationForOrganization: async () => allowed ? { draftData: { fiservSetup: setup }, archivedAt: null } : null,
  assertActiveApplicationForMutation: async () => ({ ok: allowed }),
  getFiservSetupData, validateFiservSetupPayload, getDb: () => ({}), isAdmin: () => false,
  updateFiservApplicationSetupForContext: async (_db: unknown, input: Record<string, unknown>) => { writes.push(input); return stale ? { ok: false, code: "stale_source" } : { ok: true }; },
  revalidatePath: () => {}, Date,
});
async function main() {
  const save = mod.exports.updateApplicationFiservEquipment;
  const input = { applicationId: app.id, equipment: { ...setup.equipment, equipmentUsed: "New terminal" }, expectedSetup: setup, expectedSigningAuthority: "captured-authority" };
  for (const invalid of [{ ...input, expectedSetup: undefined }, { ...input, expectedSigningAuthority: undefined }, { ...input, equipment: undefined }]) assert((await save(invalid)).error);
  assert.equal(writes.length, 0);
  allowed = false; assert((await save(input)).error); assert.equal(writes.length, 0); allowed = true;
  assert.equal((await save({ ...input, setup: { adminDefaults: { discount: "Injected" } } })).error, null);
  assert.deepEqual((writes[0].setup as typeof setup).adminDefaults, setup.adminDefaults);
  assert.equal((writes[0].setup as typeof setup).equipment.equipmentUsed, "New terminal");
  assert.equal(writes[0].expectedSetup, setup);
  assert.equal(writes[0].expectedSigningAuthority, "captured-authority");
  stale = true; assert.match((await save(input)).error!, /changed while you were editing/);
  assert.equal(JSON.stringify(setup), before);
  console.log("850 historical read-only settings, authorized copy projection, retired action and guarded Equipment action seams passed; no browser/database claim.");
}
void main();
