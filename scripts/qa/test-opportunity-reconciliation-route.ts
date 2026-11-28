import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ModuleKind, transpileModule } from "typescript";
import { productionActivationEnabled } from "../../modules/opportunities/activation";
import { isOpportunityUuid } from "../../modules/opportunities/intake";

const original = { ...process.env };
let calls = 0, scope: unknown;
const { outputText } = transpileModule(readFileSync("app/api/cron/opportunities/route.ts", "utf8"), { compilerOptions: { module: ModuleKind.CommonJS } });
const exported: { GET?: (request: Request) => Promise<Response> } = {};
new Function("require", "exports", outputText)((id: string) => id.endsWith("/activation") ? { productionActivationEnabled } : id.endsWith("/intake") ? { isOpportunityUuid } : {
  reconcileOpportunityProviders: async (input: unknown) => { calls++; scope = input; return { selected: { website: 1, enrichment: 0 } }; },
}, exported);
async function main() {
  try {
    delete process.env.CRON_SECRET; delete process.env.VERCEL_ENV;
    delete process.env.OPPORTUNITY_PRODUCTION_SCOPE; delete process.env.OPPORTUNITY_PRODUCTION_STOPPED;
    const invoke = (token?: string, query = "") => exported.GET!(new Request(`http://localhost/api/cron/opportunities${query}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }));
    assert.equal((await invoke()).status, 401);
    process.env.CRON_SECRET = "synthetic-test-only";
    assert.equal((await invoke("wrong")).status, 401);
    process.env.VERCEL_ENV = "production";
    process.env.OPPORTUNITY_PRODUCTION_SCOPE = "";
    assert.equal((await invoke("synthetic-test-only")).status, 503);
    delete process.env.OPPORTUNITY_PRODUCTION_SCOPE;
    process.env.OPPORTUNITY_PRODUCTION_STOPPED = "1";
    assert.equal((await invoke("synthetic-test-only")).status, 503);
    delete process.env.OPPORTUNITY_PRODUCTION_STOPPED;
    assert.equal((await invoke("synthetic-test-only", "?opportunityId=invalid")).status, 400);
    assert.equal(calls, 0);
    const id = "12345678-1234-4234-8234-123456789012";
    const response = await invoke("synthetic-test-only", `?opportunityId=${id}`);
    assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(scope, { opportunityId: id }); assert.equal(calls, 1);
    assert.equal((await invoke("synthetic-test-only")).status, 200); assert.deepEqual(scope, { opportunityId: undefined });
    process.env.VERCEL_ENV = "preview";
    assert.equal((await invoke("synthetic-test-only")).status, 200);
    console.log("PASS guarded route: missing/wrong secret, explicit containment, emergency stop and invalid scope reject before service; normal Production and Preview pass exact optional scope and no-store.");
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in original)) delete process.env[key];
    Object.assign(process.env, original);
  }
}
void main();
