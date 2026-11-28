/** Thread A: actual route/receiver/native writers and migration on ephemeral SQL.
 * Controlled interleavings, not independent-session PostgreSQL or provider proof. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHmac, randomUUID } from "node:crypto";
import { ModuleKind, transpileModule } from "typescript";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { checkBusinessEnrichment } from "@/modules/opportunities/enrichment";
import { receiveMiddeskWebhook } from "@/modules/opportunities/middesk-webhook";
import { processOpportunityNotifications } from "@/modules/opportunities/notification-worker";
import { releaseProviderCheck, type NotificationTarget } from "@/modules/opportunities/provider-notifications";
import { reconcileOpportunityProviders } from "@/modules/opportunities/reconciliation";
import { businessConnections } from "@/modules/opportunities/middesk-snapshot-query";
import type { OpportunityDb } from "@/modules/opportunities/queries";

async function main() {
  const modulePath = process.env.OPPORTUNITY_QA_PGLITE_MODULE;
  assert.ok(modulePath?.startsWith("/"));
  const { PGlite } = createRequire(import.meta.url)(modulePath!);
  const pg = new PGlite(), dialect = new PgDialect(), prior = { ...process.env }, originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("Unmocked network forbidden"); };
  const db = { execute: async (statement: SQL) => { const q = dialect.sqlToQuery(statement); return pg.query(q.sql, q.params); } } as OpportunityDb;
  try {
    process.env.VERCEL_ENV = "development"; process.env.OPPORTUNITY_AI_ENABLED = "0";
    process.env.MIDDESK_WEBHOOK_ACCOUNT = "payline-data";
    process.env.MIDDESK_WEBHOOK_TEST_SECRET = "synthetic-signing-secret";
    process.env.MIDDESK_WEBHOOK_LIVE_SECRET = "different-synthetic-live-secret";
    for (const prefix of ["BUSINESS_ENRICHMENT"]) {
      process.env[`MIDDESK_${prefix}_TEST_KEY`] = "mk_test_synthetic";
      process.env[`MIDDESK_${prefix}_ACCOUNT`] = "payline-data";
    }
    const entries = JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8")).entries;
    assert.equal(entries.at(-1).tag, "0063_opportunity_business_only");
    for (const entry of entries) await pg.exec("BEGIN;" + readFileSync(`db/migrations/${entry.tag}.sql`, "utf8") + "COMMIT;");
    const org = randomUUID(), user = randomUUID(), authority = { actor: { organizationId: org, userId: user } };
    await pg.query("insert into organizations(id,name,slug) values($1,'Synthetic webhook',$2)", [org, `webhook-${org}`]);
    await pg.query("insert into users(id,clerk_user_id,email,name) values($1,$2,'webhook@example.test','Synthetic')", [user, `user_${user}`]);
    await pg.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,'admin','active')", [org, user]);
    const opportunity = async () => {
      const id = randomUUID();
      await pg.query("insert into opportunities(id,organization_id,created_by_user_id,owner_user_id,start_operation_id,intake,internal_autocomplete) values($1,$2,$3,$3,$4,$5,$6)",
        [id, org, user, randomUUID(), JSON.stringify({ business_legal_name: "Synthetic Webhooks", business_website: "https://example.com" }),
          JSON.stringify({ candidateReference: "synthetic", selectedCandidate: { name: "Synthetic Webhooks", address: "1 Example St" } })]);
      return id;
    };
    let posts = 0, reads = 0;
    const statuses = new Map<string, string>();
    const businesses = new Map<string, { id: string; external_id: string; orders: { id: string; business_id: string; product: string; subproducts: string[]; object: string; status: string }[] }>();
    let barrier: (() => Promise<void>) | undefined;
    const transport: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === "/v1/businesses") {
        posts++; const body = JSON.parse(String(init?.body)), id = randomUUID();
        const business = { object: "business", id, external_id: body.external_id,
          names: [{ name: "Synthetic Webhooks" }],
          orders: [{ ...body.orders[0], object: "order", id: randomUUID(), business_id: id, status: "pending" }] };
        businesses.set(id, business); statuses.set(id, "pending"); return Response.json(business);
      }
      reads++;
      if (url.pathname === "/graphql") {
        const { query, variables } = JSON.parse(String(init?.body)), business = businesses.get(variables.id)!;
        const connection = businessConnections.find(c => query.includes(`${c}(first:`));
        return Response.json({ data: { business: { id: business.id, externalId: business.external_id,
          ...(connection ? { [connection]: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } : {}) } } });
      }
      const id = url.pathname.split("/businesses/")[1]?.split("/")[0], business = businesses.get(id)!;
      assert.ok(business, "Only known provider resources may be retrieved");
      const order = { ...business.orders[0], status: statuses.get(id) };
      let value: unknown = { ...business, orders: [order] };
      if (url.pathname.includes("/orders/")) value = order;
      if (url.pathname.endsWith("/website")) value = { object: "website", business_id: id, submitted: true, url: "https://example.com", status: "online", title: "Synthetic site" };
      const response = Response.json(value);
      if (barrier) { const callback = barrier; barrier = undefined; await callback(); }
      return response;
    };
    const row = async (id: string) => (await pg.query("select * from opportunity_business_enrichments where opportunity_id=$1", [id])).rows[0];
    const tasks: (() => Promise<void>)[] = [];
    let receiverDb = db;
    const route: { POST?: (request: Request) => Promise<Response> } = {};
    new Function("require", "exports", transpileModule(readFileSync("app/api/webhooks/middesk/route.ts", "utf8"), { compilerOptions: { module: ModuleKind.CommonJS } }).outputText)(
      (name: string) => name === "next/server" ? { after: (task: () => Promise<void>) => tasks.push(task) }
        : name.endsWith("/middesk-webhook") ? { receiveMiddeskWebhook: (request: Request, options: Parameters<typeof receiveMiddeskWebhook>[1]) => receiveMiddeskWebhook(request, { ...options, db: receiverDb }) }
          : { processOpportunityNotifications: ({ target }: { target: NotificationTarget }) => processOpportunityNotifications({ target, db, request: transport }) }, route);
    const event = (execution: Awaited<ReturnType<typeof row>>, type = "order.updated") => ({ object: "event", id: randomUUID(), type,
      data: { object: type === "business.updated" ? { object: "business", id: execution.business_id } : { object: "order", id: execution.order_id, business_id: execution.business_id, product: execution.revision ? "website" : "business_enrichment", status: "completed" } } });
    const send = async (value: unknown, secret = "synthetic-signing-secret", bodyOverride?: string) => {
      const body = bodyOverride ?? JSON.stringify(value), signature = createHmac("sha256", secret).update(JSON.stringify(value)).digest("hex");
      return route.POST!(new Request("https://example.test/api/webhooks/middesk", { method: "POST", body, headers: { "x-middesk-signature-256": signature, "x-correlation-id": `tennickels-enrichment:${randomUUID()}` } }));
    };
    const drain = async () => { while (tasks.length) await tasks.shift()!(); };
    const id = await opportunity(); await checkBusinessEnrichment({ authority, opportunityId: id, db, request: transport });
    const be = await row(id), notification = event(be), startPosts = posts;
    assert.equal((await send(notification, "wrong-secret")).status, 401);
    assert.equal((await send(notification, undefined, JSON.stringify(notification) + " ")).status, 401, "Raw bytes are authenticated before parsing");
    process.env.VERCEL_ENV = "production";
    assert.equal((await send(notification)).status, 401, "Test signature cannot authorize Live");
    process.env.VERCEL_ENV = "development";
    assert.equal((await send({ ...notification, type: "run.completed" })).status, 204);
    assert.equal((await send(event({ ...be, business_id: randomUUID() }))).status, 503);
    const disabledAccount = process.env.MIDDESK_WEBHOOK_ACCOUNT;
    process.env.MIDDESK_WEBHOOK_ACCOUNT = "wrong-account";
    assert.equal((await send(notification)).status, 503);
    process.env.MIDDESK_WEBHOOK_ACCOUNT = disabledAccount;
    const secret = process.env.MIDDESK_WEBHOOK_TEST_SECRET; delete process.env.MIDDESK_WEBHOOK_TEST_SECRET;
    assert.equal((await send(notification)).status, 503); process.env.MIDDESK_WEBHOOK_TEST_SECRET = secret;
    assert.equal((await send({ object: "event", id: randomUUID(), type: "business.updated", data: { object: {} } })).status, 400);
    assert.equal(tasks.length, 0); assert.equal((await row(id)).webhook_generation, 0);
    assert.equal((await send(notification)).status, 202);
    assert.equal((await row(id)).webhook_generation, 1, "Acceptance commits before response");
    await drain();
    assert.equal((await row(id)).published_at, null, "Payload completion never overrides authoritative pending");
    assert.equal((await row(id)).webhook_handled_generation, 1);
    statuses.set(be.business_id, "completed");
    assert.equal((await send(notification)).status, 202); await drain();
    assert.ok((await row(id)).published_at); assert.equal((await row(id)).evidence.canonical.status, "complete");
    const revision = (await pg.query("select working_revision from opportunities where id=$1", [id])).rows[0].working_revision;
    assert.equal((await send(notification)).status, 202); await drain();
    assert.equal((await pg.query("select working_revision from opportunities where id=$1", [id])).rows[0].working_revision, revision);
    assert.equal((await send({ ...notification, data: { object: { ...notification.data.object, product: "website" } } })).status, 204, "Retired Website signals cannot dispatch work");
    assert.equal((await pg.query("select (opportunity_research_state(o)->>'settled')::boolean as ready from opportunities o where id=$1", [id])).rows[0].ready, true);
    assert.equal(posts, startPosts, "Notifications never create provider work");

    // Acceptance commit succeeds, response is lost, retry uses the same execution.
    const lost = await opportunity(); await checkBusinessEnrichment({ authority, opportunityId: lost, db, request: transport });
    const lostRow = await row(lost); statuses.set(lostRow.business_id, "completed");
    receiverDb = { execute: async (statement: SQL) => { const q = dialect.sqlToQuery(statement); const result = await pg.query(q.sql, q.params); if (q.sql.includes("set webhook_generation =")) throw new Error("Synthetic lost DB acknowledgement"); return result; } } as OpportunityDb;
    assert.equal((await send(event(lostRow))).status, 503); receiverDb = db;
    assert.equal((await row(lost)).webhook_generation, 1);
    await reconcileOpportunityProviders({ opportunityId: lost, db, request: transport });
    assert.ok((await row(lost)).published_at, "Cron recovers committed acceptance even without dispatch/retry");
    assert.equal((await row(lost)).webhook_handled_generation, 1, "Business publication is the only terminal handoff");
    await send(event(lostRow)); await drain();
    assert.equal((await row(lost)).webhook_generation, (await row(lost)).webhook_handled_generation);

    // A notification arrives after a worker's pending response was obtained.
    const overlap = await opportunity(); await checkBusinessEnrichment({ authority, opportunityId: overlap, db, request: transport });
    const overlapRow = await row(overlap); await send(event(overlapRow));
    barrier = async () => {
      assert.equal((await send(event(overlapRow))).status, 202);
      const held = await row(overlap), beforeReads = reads;
      assert.ok(held.check_id); assert.ok(new Date(held.next_check_at).getTime() > Date.now());
      await drain(); assert.equal(reads, beforeReads, "Competing receiver cannot steal active native lease");
      await releaseProviderCheck({ capability: "enrichment", id: held.id, opportunityId: overlap }, authority, randomUUID(), db, transport, true);
      assert.equal((await row(overlap)).check_id, held.check_id, "Stale release cannot clear winner token");
      statuses.set(held.business_id, "completed");
    };
    await drain();
    assert.ok((await row(overlap)).published_at, "Overlapping generation gets another authoritative pass before cron");
    assert.equal((await row(overlap)).webhook_generation, (await row(overlap)).webhook_handled_generation);

    // Native-worker release dispatches durable pending work; the after scheduler
    // is controlled here, while the release SQL and notification worker are real.
    const releaseModule: { releaseProviderCheck?: typeof releaseProviderCheck } = {};
    const moduleRequire = createRequire(resolve("modules/opportunities/provider-notifications.ts"));
    new Function("require", "exports", transpileModule(readFileSync("modules/opportunities/provider-notifications.ts", "utf8"), { compilerOptions: { module: ModuleKind.CommonJS } }).outputText)(
      (name: string) => name === "next/server" ? { after: (task: () => Promise<void>) => tasks.push(task) }
        : name === "./notification-worker" ? { processOpportunityNotifications: (input: Parameters<typeof processOpportunityNotifications>[0]) => processOpportunityNotifications({ ...input }) }
          : moduleRequire(name), releaseModule);
    const handoff = await opportunity(); await checkBusinessEnrichment({ authority, opportunityId: handoff, db, request: transport });
    const handoffRow = await row(handoff), claim = randomUUID();
    await pg.query("update opportunity_business_enrichments set check_id=$2,next_check_at=now()+interval '120 seconds' where id=$1", [handoffRow.id, claim]);
    await send(event(handoffRow)); await drain(); assert.equal((await row(handoff)).webhook_handled_generation, 0);
    statuses.set(handoffRow.business_id, "completed");
    await releaseModule.releaseProviderCheck!({ capability: "enrichment", id: handoffRow.id, opportunityId: handoff }, authority, claim, db, transport, false);
    assert.equal(tasks.length, 1); await drain(); assert.ok((await row(handoff)).published_at);
    assert.equal((await row(handoff)).webhook_generation, (await row(handoff)).webhook_handled_generation);

    // Simulated abandoned claim: no work before expiry, same resource after expiry.
    const crash = await opportunity(); await checkBusinessEnrichment({ authority, opportunityId: crash, db, request: transport });
    const crashRow = await row(crash); statuses.set(crashRow.business_id, "completed");
    await pg.query("update opportunity_business_enrichments set check_id=$2,next_check_at=now()+interval '120 seconds' where id=$1", [crashRow.id, randomUUID()]);
    await send(event(crashRow)); const beforeCrashReads = reads; await drain(); assert.equal(reads, beforeCrashReads);
    await pg.query("update opportunity_business_enrichments set next_check_at=now()-interval '1 second' where id=$1", [crashRow.id]);
    await reconcileOpportunityProviders({ opportunityId: crash, db, request: transport }); assert.ok((await row(crash)).published_at);

    // Transport failure must not consume the signal; successful replay does.
    const fault = await opportunity(); await checkBusinessEnrichment({ authority, opportunityId: fault, db, request: transport });
    const faultRow = await row(fault); await send(event(faultRow)); tasks.length = 0;
    await processOpportunityNotifications({ target: { capability: "enrichment", id: faultRow.id, opportunityId: fault }, db,
      request: async () => { throw new Error("Synthetic network failure"); } });
    assert.equal((await row(fault)).webhook_handled_generation, 0);
    statuses.set(faultRow.business_id, "completed"); await send(event(faultRow)); await drain();
    assert.ok((await row(fault)).published_at);

    // Revocation and freeze are checked again after durable acceptance.
    const denied = await opportunity(); await checkBusinessEnrichment({ authority, opportunityId: denied, db, request: transport });
    const deniedRow = await row(denied); await send(event(deniedRow));
    await pg.query("update organization_memberships set status='disabled' where organization_id=$1", [org]);
    const deniedReads = reads; await drain(); assert.equal(reads, deniedReads); assert.equal((await row(denied)).published_at, null);
    await pg.query("update organization_memberships set status='active' where organization_id=$1", [org]);
    await pg.query("update opportunities set archived_at=now() where id=$1", [denied]);
    assert.equal((await send(event(deniedRow))).status, 204); assert.equal(tasks.length, 0);
    console.log("PASS Business-only migration; signed real route, raw-body/Test-Live denial, durable acceptance and lost acknowledgement, authoritative reads, publication settlement and dedup, active-claim overlap/stale release, crash expiry/cron, revoked/frozen authority. Ephemeral SQL and controlled transports only.");
  } finally { globalThis.fetch = originalFetch; process.env = prior; await pg.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
