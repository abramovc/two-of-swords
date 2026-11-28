/** Native action + adapter, synthetic auth/annotation and intercepted HTTP only. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { ModuleKind, transpileModule } from "typescript";
import * as autocomplete from "../../modules/opportunities/autocomplete";
import type { CorrelationSearch } from "../../modules/opportunities/correlation";

async function main() {
  const prior = { ...process.env }, originalFetch = globalThis.fetch;
  const organizationId = randomUUID(), userId = randomUUID();
  let authorized = true, requests = 0, annotations = 0, fail = false;
  const exported: { searchOpportunityBusinessesAction?: (query: string) => Promise<CorrelationSearch> } = {};
  const { outputText } = transpileModule(readFileSync("modules/opportunities/actions.ts", "utf8"), { compilerOptions: { module: ModuleKind.CommonJS } });
  new Function("require", "exports", outputText)((id: string) => {
    if (id === "./autocomplete") return autocomplete;
    if (id === "@/lib/app-context") return { getCurrentAppContext: async () => {
      if (!authorized) throw new Error("Synthetic unauthenticated request");
      return { organization: { id: organizationId }, user: { id: userId } };
    } };
    if (id === "./queries") return { annotateCorrelations: async (actor: unknown, candidates: unknown[]) => {
      annotations++; assert.deepEqual(actor, { organizationId, userId }); return candidates;
    } };
    return {};
  }, exported);
  try {
    process.env.VERCEL_ENV = "production";
    delete process.env.OPPORTUNITY_PRODUCTION_SCOPE; delete process.env.OPPORTUNITY_PRODUCTION_STOPPED;
    delete process.env.OPPORTUNITY_PRODUCTION_AUTOCOMPLETE_ENABLED;
    process.env.MIDDESK_AUTOCOMPLETE_LIVE_KEY = "pk_live_synthetic";
    globalThis.fetch = async (url, init) => {
      requests++; assert.equal(String(url), "https://api.middesk.com/v1/identities/autocomplete");
      assert.deepEqual(JSON.parse(String(init?.body)), { name: "Arbitrary query" });
      return fail ? new Response(null, { status: 503 }) : Response.json({ data: [] });
    };
    const search = () => exported.searchOpportunityBusinessesAction!("Arbitrary query");
    assert.deepEqual(await search(), { ok: true, matches: [] });
    fail = true;
    assert.deepEqual(await search(), { ok: false }, "Real provider failure keeps existing fallback result");
    assert.equal(requests, 2); assert.equal(annotations, 1);
    process.env.OPPORTUNITY_PRODUCTION_STOPPED = "1";
    assert.deepEqual(await search(), { ok: false, reason: "paused" });
    delete process.env.OPPORTUNITY_PRODUCTION_STOPPED;
    for (const scope of ["", "malformed", JSON.stringify({ expiresAt: "2000-01-01", opportunities: [], autocomplete: [] })]) {
      process.env.OPPORTUNITY_PRODUCTION_SCOPE = scope;
      assert.deepEqual(await search(), { ok: false, reason: "paused" });
    }
    authorized = false;
    assert.deepEqual(await search(), { ok: false }, "Authenticate before reporting operational state");
    assert.equal(requests, 2, "Denied execution never contacts the registry");
    assert.equal(annotations, 1);
    console.log("PASS native Autocomplete action distinguishes provider failure from operational pause, authenticates first, and makes no denied requests. HTTP/auth synthetic; browser proof remains independent QA.");
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in prior)) delete process.env[key];
    Object.assign(process.env, prior);
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
