import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ModuleKind, transpileModule } from "typescript";

// Exercise the actual action boundary; the writer and effect transports are
// isolated so this test cannot mutate shared data or call providers.
const actor = { organizationId: "synthetic-org", userId: "synthetic-user" };
const id = "synthetic-opportunity", input = { operationId: "same-operation" };
let result: Record<string, unknown>;
const calls: string[] = [];
const retiredProducers: string[] = [];
const allowed: Record<string, unknown> = {
  getCurrentAppContext: async () => ({ organization: { id: actor.organizationId }, user: { id: actor.userId, name: "QA", email: "qa@example.test" } }),
  writeOpportunityField: async (received: Record<string, unknown>) => {
    assert.equal(received.opportunityId, id); assert.equal(received.input, input);
    assert.deepEqual(received.actor, { ...actor, name: "QA" });
    calls.push("write"); return result;
  },
  scheduleOpportunityInference: () => retiredProducers.push("inference"),
  scheduleWebsiteAnalysis: () => retiredProducers.push("website"),
  revalidatePath: (path: string) => calls.push(path),
};
const { outputText } = transpileModule(readFileSync("modules/opportunities/actions.ts", "utf8"), { compilerOptions: { module: ModuleKind.CommonJS } });
const exported: Record<string, (id: string, input: unknown) => Promise<unknown>> = {};
new Function("require", "exports", outputText)(() => new Proxy({}, { get: (_, name) => allowed[String(name)] ?? (() => { throw new Error(`Unexpected dependency: ${String(name)}`); }) }), exported);

async function main() {
  for (const outcome of [
    { ok: true, changed: true, revision: 2, editable: true },
    // Recovered operations invalidate current authority both before and after handoff.
    { ok: true, changed: true, revision: 4, editable: true },
    { ok: true, changed: true, revision: 4, editable: false },
    { ok: true, changed: false, revision: 4, editable: true },
    ...["conflict", "denied", "invalid", "unconfirmed"].map((error) => ({ ok: false, error })),
  ]) {
    calls.length = 0; retiredProducers.length = 0; result = outcome;
    assert.equal(await exported.changeOpportunityFieldAction(id, input), result);
    assert.deepEqual(calls, outcome.ok
      ? ["write", "/opportunities", `/opportunities/${id}`, `/opportunities/${id}/details`]
      : ["write"]);
    assert.deepEqual(retiredProducers, [], "Field saves cannot schedule retired Website/AI work");
  }
  console.log("PASS: successful changed, reconciled/frozen and unchanged receipts invalidate list, Overview and Level 2 paths; rejected/unconfirmed saves do not; retired Website/AI scheduling is never called and writer results are preserved.");
}
void main();
