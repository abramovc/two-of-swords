import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ModuleKind, transpileModule } from "typescript";
import type { MaterializationResult } from "@/modules/opportunities/materialization-result";

// Execute the actual server actions with controlled transports. This proves
// orchestration, not SQL idempotency, public access, or browser navigation.
const actor = { organizationId: "synthetic-org", userId: "synthetic-user" };
const opportunityId = "synthetic-opportunity";
const linked = {
  kind: "linked",
  application: { id: "synthetic-application", reference: "QA-840", status: "Draft", accessible: true },
} satisfies MaterializationResult;
let authenticated = true;
let result: MaterializationResult = linked;
let issuance: "success" | "unavailable" | "throw" = "success";
let releaseIssuance: (() => void) | undefined;
let delayIssuance = false;
const calls: string[] = [];
const unexpected: string[] = [];
const ensured: unknown[] = [];
const contexts: unknown[] = [];
const allowed: Record<string, unknown> = {
  getCurrentAppContext: async () => {
    calls.push("auth");
    if (!authenticated) throw new Error("unauthenticated");
    return { organization: { id: actor.organizationId }, user: { id: actor.userId } };
  },
  materializeOpportunity: async (input: unknown) => {
    assert.deepEqual(input, { actor, opportunityId, expectedWorkingRevision: 4 });
    calls.push("materialize");
    return result;
  },
  checkOpportunityApplication: async (input: unknown, id: string) => {
    assert.deepEqual(input, actor);
    assert.equal(id, opportunityId);
    calls.push("check");
    return result;
  },
  ensureFullStandardCompletionLinkActionCore: async (input: unknown, dependencies: { getCurrentAppContext: unknown }) => {
    calls.push("ensure");
    ensured.push(input);
    contexts.push(dependencies.getCurrentAppContext);
    if (delayIssuance) await new Promise<void>((resolve) => { releaseIssuance = resolve; });
    if (issuance === "throw") throw new Error("Issuance outcome unknown; commit may have succeeded");
    return issuance === "unavailable"
      ? { error: "Unavailable", publicPath: null }
      : { error: null, publicPath: "/forms/packet/synthetic-existing-grant" };
  },
  revalidatePath: (path: string) => { calls.push(path); },
};
const { outputText } = transpileModule(readFileSync("modules/opportunities/actions.ts", "utf8"), {
  compilerOptions: { module: ModuleKind.CommonJS },
});
const actions: Record<string, (id: string, revision?: number) => Promise<MaterializationResult>> = {};
new Function("require", "exports", outputText)(() => new Proxy({}, {
  get: (_, name) => allowed[String(name)] ?? (() => {
    // Record forbidden calls even if the action catches their exception.
    unexpected.push(String(name));
    throw new Error(`Unexpected dependency: ${String(name)}`);
  }),
}), actions);

function reset() {
  calls.length = 0; ensured.length = 0; contexts.length = 0;
  result = linked; issuance = "success"; delayIssuance = false; releaseIssuance = undefined;
}

async function main() {
  for (const [name, operation] of [
    ["materializeOpportunityAction", "materialize"],
    ["checkOpportunityApplicationAction", "check"],
  ]) {
    const run = () => actions[name](opportunityId, 4);
    const invalidations = operation === "materialize"
      ? ["/opportunities", `/opportunities/${opportunityId}`, `/opportunities/${opportunityId}/details`, `/opportunities/${opportunityId}/notes`, "/applications"]
      : [];
    for (const outcome of ["success", "unavailable", "throw"] as const) {
      reset(); issuance = outcome;
      assert.equal(await run(), linked, "Issuance failure must preserve the linked identity and navigation result");
      assert.deepEqual(calls, ["auth", operation, "ensure", "/applications/synthetic-application", ...invalidations]);
      assert.deepEqual(ensured, [{ applicationId: linked.application.id }]);
      assert.deepEqual(contexts, [allowed.getCurrentAppContext], "Reuse the existing authenticated guard");
      // An explicit retry/recovery must pass the SAME Application to the guard.
      assert.equal(await run(), linked);
      assert.deepEqual(ensured, [{ applicationId: linked.application.id }, { applicationId: linked.application.id }]);
    }

    for (const unavailable of [
      ...["absent", "failed", "indeterminate", "changed", "denied"].map((kind) => ({ kind }) as MaterializationResult),
      { kind: "linked", application: { ...linked.application, accessible: false } } as MaterializationResult,
    ]) {
      reset(); result = unavailable;
      assert.equal(await run(), unavailable);
      assert.deepEqual(calls, ["auth", operation, ...invalidations]);
      assert.deepEqual(ensured, [], "Only a confirmed accessible Application can reach issuance");
    }

    reset(); delayIssuance = true;
    let returned = false;
    const pending = run().then((value) => { returned = true; return value; });
    // Flush the action's awaited context and materialization/reconciliation.
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.ok(releaseIssuance);
    assert.equal(returned, false, "836's source control must stay busy until link preparation settles");
    assert.deepEqual(calls, ["auth", operation, "ensure"]);
    releaseIssuance();
    assert.equal(await pending, linked);

    reset(); authenticated = false;
    await assert.rejects(run, /unauthenticated/);
    assert.deepEqual(calls, ["auth"]);
    authenticated = true;
  }
  assert.deepEqual(unexpected, [], "No providers, other writers, or unexpected dependencies may execute");
  console.log("PASS: explicit create/recovery await guarded link preparation, preserve linked identity on failure/uncertainty, invalidate durable Overview state, and reject unconfirmed/inaccessible results (controlled transports only).");
}
void main();
