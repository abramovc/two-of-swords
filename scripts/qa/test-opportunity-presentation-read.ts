import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { transpileModule, ModuleKind } from "typescript";
import { parseOpportunityWorkingState } from "@/modules/opportunities/working-state";
import type { ResearchState } from "@/modules/opportunities/research";

// Exercise the real server-action body with transports that reject any producer,
// recovery, write, revalidation, or unexpected call. No shared DB or credentials.
const actor = { organizationId: "synthetic-org", userId: "synthetic-user" };
const settled: ResearchState = { enrichment: "completed",
  settled: true };
const base = {
  workingState: { fields: {} }, workingRevision: 4,
  research: settled,
};
let authenticated = true;
let records: (Record<string, unknown> | null)[] = [];
let linkAccessible = true;
const calls: string[] = [];
const read = (name: string, value: () => unknown) => async (received: unknown, id: string) => {
  assert.deepEqual(received, actor); assert.equal(id, "synthetic-opportunity"); calls.push(name); return value();
};
const application = { id: "linked", reference: "QA-779", status: "Draft", accessible: true };
const allowed: Record<string, unknown> = {
  getCurrentAppContext: async () => { if (!authenticated) throw new Error("unauthenticated"); return { organization: { id: actor.organizationId }, user: { id: actor.userId } }; },
  readBusinessEnrichment: read("enrichment", () => ({ outcome: "failed", evidence: null })),
  getOpportunityForActor: read("record", () => { assert.ok(records.length, "Unexpected additional record read"); return records.shift(); }),
  checkOpportunityApplication: read("application", () => ({ kind: linkAccessible ? "linked" : "inaccessible", application })),
  parseOpportunityWorkingState,
};
const { outputText } = transpileModule(readFileSync("modules/opportunities/actions.ts", "utf8"), { compilerOptions: { module: ModuleKind.CommonJS } });
const exported: Record<string, (...args: unknown[]) => Promise<import("@/modules/opportunities/working-view").OpportunityPresentation | null>> = {};
new Function("require", "exports", outputText)(() => new Proxy({}, { get: (_, name) => allowed[String(name)] ?? (() => { throw new Error(`Forbidden action dependency: ${String(name)}`); }) }), exported);
async function main() {
  const order = ["record", "enrichment", "record"];
  async function run(before: Record<string, unknown> | null = base, after: Record<string, unknown> | null = before) {
    calls.length = 0;
    records = before ? [structuredClone(before), structuredClone(after)] : [null];
    const result = await exported.readOpportunityPresentationAction("synthetic-opportunity");
    assert.equal(records.length, 0);
    return result;
  }
  const result = await run();
  assert.ok(result);
  assert.equal(result.revision, 4);
  assert.deepEqual(result.research, settled);
  assert.deepEqual(calls, order);
  const linked = { ...base, linkedApplicationId: "linked" };
  assert.deepEqual((await run(linked))?.application, application);
  assert.deepEqual(calls, [...order, "application"]);
  linkAccessible = false;
  assert.equal(await run(linked), null);
  assert.deepEqual(calls, [...order, "application"]);
  linkAccessible = true;
  assert.equal(await run(null), null);
  assert.deepEqual(calls, ["record"]);
  assert.equal(await run(linked, null), null);
  assert.deepEqual(calls, order, "Lost access must not reach Application lookup");
  for (const field of ["workingRevision"] as const) {
    assert.equal(await run(linked, { ...linked, [field]: linked[field] + 1 }), null, `${field} drift`);
    assert.deepEqual(calls, order, "Revision drift must not reach Application lookup");
  }
  const active = { ...settled, enrichment: "pending", settled: false };
  const degraded = { ...settled, enrichment: "failed" };
  for (const [before, after] of [
    [active, settled], [settled, active], [degraded, settled], [settled, degraded],
  ]) {
    assert.equal(await run({ ...linked, research: before }, { ...linked, research: after }), null,
      "Readiness drift must reject even when Working Value revisions do not change");
    assert.deepEqual(calls, order, "Readiness drift must not reach Application lookup");
  }
  for (const research of [active, degraded]) {
    assert.deepEqual((await run({ ...base, research }))?.research, research, "Stable active/degraded state stays truthful");
    assert.deepEqual(calls, order);
  }
  const before = calls.length; authenticated = false;
  await assert.rejects(exported.readOpportunityPresentationAction("synthetic-opportunity"), /unauthenticated/);
  assert.equal(calls.length, before);
  console.log("PASS: actual reference-return action authenticates, fences revisions/readiness/access before and after reads, preserves active/terminal states and handoff, and invokes no producer, recovery, write or revalidation.");
}
void main();
