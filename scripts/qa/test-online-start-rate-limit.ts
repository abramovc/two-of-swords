import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { config } from "dotenv";
import { eq } from "drizzle-orm";
import { Pool } from "@neondatabase/serverless";
import { journeyRequest } from "./canonical-unsigned-journey-request";
import { verifyFullStandardSetupIntegrationTarget } from "./full-standard-setup-integration-target";
import { cleanupJourney, createJourneyOrganization, newJourneyState, scopedCounts } from "./canonical-unsigned-journey-fixture";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";

// Actual writer/action + SDK on verified Development. Only the provider HTTP
// response is substituted; this does not certify native Vercel counting.
async function main() {
  config({ path: ".env.local", quiet: true });
  const verified = await verifyFullStandardSetupIntegrationTarget({
    ...process.env, FULL_STANDARD_SETUP_INTEGRATION_DATABASE_URL: process.env.DATABASE_URL,
  });
  console.log("885 Development target", verified.target);
  const db = getDb(), pool = new Pool({ connectionString: verified.databaseUrl, max: 2 });
  const { state, path } = await newJourneyState("online");
  const { getFullStandardDraftDefaultPricing } = await import("@/modules/applications/full-standard-draft-pilot");
  const { startCanonicalOnlineApplication } = await import("@/modules/online-forms/canonical-online-start");
  const { startPublicSubmissionSessionWithEmail } = await import("@/modules/online-forms/actions");
  const { isOnlineStartRateLimited, OnlineStartRateLimited, ONLINE_START_RETRY_MESSAGE } = await import("@/modules/online-forms/start-rate-limit");
  const originalFetch = globalThis.fetch, originalWarn = console.warn;
  const originalEnv = { VERCEL: process.env.VERCEL, VERCEL_ENV: process.env.VERCEL_ENV, VERCEL_URL: process.env.VERCEL_URL, NODE_ENV: process.env.NODE_ENV };
  const buckets = new Map<string, number>(), warnings: unknown[][] = [];
  let mode: "count" | "403" | "404" | "throw" | "timeout" = "count", calls = 0;
  const input = (slug: string) => ({ slug, operationId: randomUUID(), email: "qa885@example.test", utmParams: {}, referrer: null, landingPageUrl: null, embedOrigin: null });
  const request = <T>(task: () => Promise<T>, ip = "192.0.2.1", extra: Record<string, string> = {}) =>
    journeyRequest("/forms/qa885", task, "", { "x-vercel-forwarded-for": ip, ...extra });
  try {
    await createJourneyOrganization(state);
    const sources = await db.insert(schema.onlineApplicationForms).values([0, 1, 2].map(i => ({
      organizationId: state.organizationId, createdByUserId: state.userId, assignedAgentUserId: state.userId,
      name: `885 synthetic ${i}`, publicTitle: `885 synthetic ${i}`, slug: `qa885-${randomUUID()}`,
      packetPackage: "fiserv", processorTarget: "fiserv", signatureRequired: false,
      ...getFullStandardDraftDefaultPricing("fiserv_v3"), status: "published" as const,
    }))).returning();
    Object.assign(process.env, { VERCEL: "1", VERCEL_ENV: "preview", VERCEL_URL: "qa885.invalid", NODE_ENV: "production" });
    console.warn = (...args) => { warnings.push(args); };
    globalThis.fetch = async (url, init) => {
      if (String(url).startsWith("https://qa885.invalid/.well-known/vercel/rate-limit-api/")) {
        calls++;
        const h = new Headers(init?.headers);
        assert.equal(h.get("x-vercel-rate-limit-api"), "online-form-start");
        assert.equal(h.get("x-rr-cookie"), null, "no cookie forwarding");
        assert.ok(init?.signal, "SDK has an abort deadline");
        if (mode === "throw") throw new Error("private provider body must not be reported");
        if (mode === "timeout") return new Promise((_resolve, reject) => {
          init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason), { once: true });
        });
        if (mode !== "count") return new Response(null, { status: Number(mode) });
        const key = h.get("x-vercel-rate-limit-key")!;
        const count = (buckets.get(key) ?? 0) + 1; buckets.set(key, count);
        return new Response(null, { status: count > 3 ? 429 : 204 });
      }
      return originalFetch(url, init);
    };
    const firstInput = input(sources[0].slug!);
    const first = await request(() => startCanonicalOnlineApplication(firstInput)); assert.ok(first);
    for (let i = 0; i < 2; i++) assert.ok(await request(() => startCanonicalOnlineApplication(input(sources[0].slug!))));
    const beforeDenial = await scopedCounts(state);
    assert.equal(beforeDenial.applications, 3); assert.equal(beforeDenial.individual_packet_completion_links, 3); assert.equal(beforeDenial.public_submission_sessions, 3);
    await assert.rejects(() => request(() => startCanonicalOnlineApplication(input(sources[0].slug!))), OnlineStartRateLimited);
    const data = new FormData(); data.set("slug", sources[0].slug!); data.set("email", firstInput.email); data.set("startOperationId", randomUUID());
    const operation = data.get("startOperationId");
    for (let i = 0; i < 2; i++) assert.equal((await request(() => startPublicSubmissionSessionWithEmail(undefined, data))).error, ONLINE_START_RETRY_MESSAGE);
    assert.equal(data.get("email"), firstInput.email); assert.equal(data.get("startOperationId"), operation);
    assert.deepEqual(await scopedCounts(state), beforeDenial, "all scoped tables unchanged on denial");
    const beforeRecoveryCalls = calls;
    await db.update(schema.onlineApplicationForms).set({ status: "draft" }).where(eq(schema.onlineApplicationForms.id, sources[0].id));
    const recovered = await request(() => startCanonicalOnlineApplication(firstInput));
    assert.equal(recovered?.publicPath, first.publicPath); assert.equal(recovered?.sessionToken, null);
    assert.equal(calls, beforeRecoveryCalls, "committed recovery bypasses provider even after unpublication");
    assert.deepEqual(await scopedCounts(state), beforeDenial);
    assert.equal(await request(() => startCanonicalOnlineApplication(input(sources[0].slug!))), null, "existing eligibility still denies");
    assert.equal(calls, beforeRecoveryCalls);
    assert.ok(await request(() => startCanonicalOnlineApplication(input(sources[1].slug!))), "form isolation");
    assert.equal(await request(() => isOnlineStartRateLimited(sources[0].id), "192.0.2.2"), false, "IP isolation");
    process.env.VERCEL_ENV = "development";
    assert.equal(await request(() => isOnlineStartRateLimited(sources[0].id)), false, "environment isolation");
    process.env.VERCEL_ENV = "preview";
    assert.equal(await request(() => isOnlineStartRateLimited(sources[0].id), "192.0.2.1", { "x-forwarded-for": "192.0.2.99", "x-real-ip": "192.0.2.99" }), true, "arbitrary forwarded headers cannot select bucket");

    const hold = await pool.connect();
    await hold.query("begin");
    await hold.query("select id from online_application_forms where id=$1 for update", [sources[2].id]);
    const concurrent = Array.from({ length: 4 }, () => request(() => startCanonicalOnlineApplication(input(sources[2].slug!))));
    const settled = Promise.allSettled(concurrent);
    try {
      let waiting = 0;
      for (let i = 0; i < 150; i++) {
        const r = await pool.query("select count(*)::int n from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and query like '%online_application_forms%' and pid <> pg_backend_pid()");
        waiting = r.rows[0].n; if (waiting >= 4) break;
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      assert.ok(waiting >= 4, "four independent writers reached the controlled lock barrier");
    } finally { await hold.query("commit"); hold.release(); await settled; }
    const outcomes = await settled;
    assert.equal(outcomes.filter(r => r.status === "fulfilled" && r.value).length, 3);
    assert.equal(outcomes.filter(r => r.status === "rejected" && r.reason instanceof OnlineStartRateLimited).length, 1);
    assert.equal((await scopedCounts(state)).applications, 7);

    for (const failure of ["403", "404", "throw", "timeout"] as const) {
      mode = failure;
      const started = Date.now();
      assert.ok(await request(() => startCanonicalOnlineApplication(input(sources[1].slug!))), `${failure} fails open at writer`);
      if (failure === "timeout") assert.ok(Date.now() - started < 4000, "bounded provider wait");
    }
    mode = "count";
    const beforeMissing = calls;
    assert.equal(await request(() => isOnlineStartRateLimited(sources[0].id), ""), false);
    assert.equal(calls, beforeMissing, "missing trusted IP never falls back to user input");
    const report = JSON.stringify(warnings);
    for (const secret of [firstInput.email, firstInput.operationId, "192.0.2.1", "private provider body"]) assert.ok(!report.includes(secret));
    console.log("885 writer/action: 3/4, zero denied writes, receipt recovery, isolation, independent concurrency and bounded fail-open passed; provider HTTP substituted.");
  } finally {
    globalThis.fetch = originalFetch; console.warn = originalWarn;
    for (const [key, value] of Object.entries(originalEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await pool.end();
    await db.delete(schema.onlineApplicationForms).where(eq(schema.onlineApplicationForms.organizationId, state.organizationId));
    await cleanupJourney(path);
  }
}
main().catch(error => { console.error(error instanceof Error ? error.message.split("\n")[0] : "885 proof failed"); process.exitCode = 1; });
