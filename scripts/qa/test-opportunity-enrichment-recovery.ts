/** Focused Development regression for the related implementation acknowledgement retention.
 * Uses the native service/database with injected provider transport. No provider
 * traffic. The forced due time models a delayed acknowledgement past 30 seconds.
 */
import { config } from "dotenv";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { getDb } from "@/db/client";
import { createOrRecoverOpportunity } from "@/modules/opportunities/create";
import { checkBusinessEnrichment } from "@/modules/opportunities/enrichment";
import { businessConnections, snapshotQuery } from "@/modules/opportunities/middesk-snapshot-query";
import type { OpportunityDb } from "@/modules/opportunities/queries";
config({ path: ".env.local", quiet: true });

async function main() {
  assert.equal(process.env.OPPORTUNITY_ENRICHMENT_RECOVERY_QA_ALLOW, "1");
  assert.notEqual(process.env.VERCEL_ENV, "production");
  const db = getDb();
  const target = await db.execute(sql`select current_database() as database,
    current_setting('neon.project_id', true) as project, current_setting('neon.branch_id', true) as branch`);
  assert.deepEqual(target.rows, [{ database: "neondb", project: process.env.QA_NEON_PROJECT_ID, branch: process.env.QA_NEON_BRANCH_ID }]);
  // This suite must not use any real credential or real provider transport.
  process.env.MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY = "mk_test_synthetic";
  process.env.MIDDESK_BUSINESS_ENRICHMENT_ACCOUNT = "payline-data";
  process.env.OPPORTUNITY_AI_ENABLED = "0";
  const organizationId = randomUUID(), owner = randomUUID(), admin = randomUUID();
  const actor = { organizationId, userId: owner }, authority = { actor };
  const adminAuthority = { actor: { organizationId, userId: admin } };
  const dialect = new PgDialect();
  try {
    await db.execute(sql`insert into organizations(id, name, slug) values(${organizationId}::uuid, '768 A recovery regression', ${`qa-768-${organizationId}`})`);
    for (const userId of [owner, admin]) {
      await db.execute(sql`insert into users(id, email, name) values(${userId}::uuid, ${`${userId}@example.test`}, '768 synthetic')`);
      await db.execute(sql`insert into organization_memberships(organization_id, user_id, status, role)
        values(${organizationId}::uuid, ${userId}::uuid, 'active', ${userId === admin ? "admin" : "standard"})`);
    }
    for (const mode of ["superseded", "reassigned", "disabled", "archived", "conflicting"] as const) {
      const created = await createOrRecoverOpportunity({ actor, operationId: randomUUID(), intake: {}, correlation: {
        candidateReference: `synthetic-${mode}`, selectedCandidate: { name: "768 synthetic recovery", address: "1 Example St, Phoenix, AZ 85001" },
      } });
      assert.ok(created.opportunityId);
      const opportunityId = created.opportunityId;
      const row = async () => (await db.execute<Record<string, unknown>>(sql`select * from opportunity_business_enrichments where opportunity_id = ${opportunityId}::uuid`)).rows[0];
      const due = () => db.execute(sql`update opportunity_business_enrichments set next_check_at = null where opportunity_id = ${opportunityId}::uuid`);
      const businessId = randomUUID(), orderId = randomUUID(); let reference = "", posts = 0;
      const queries = new Set<string>();
      const order = { object: "order", id: orderId, business_id: businessId, product: "business_enrichment", subproducts: [], status: "completed" };
      const request: typeof fetch = async (url, init) => {
        const path = new URL(String(url)).pathname;
        if (path === "/graphql") {
          assert.equal(init?.method, "POST");
          const { query, variables } = JSON.parse(String(init.body));
          const connection = businessConnections.find(name => query.includes(`${name}(first:`));
          assert.equal(query, snapshotQuery(connection));
          assert.equal(variables.id, businessId); assert.ok(reference);
          assert.equal(variables.after ?? null, null);
          queries.add(connection ?? "business");
          return Response.json({ data: { business: { id: businessId, externalId: reference, uniqueExternalId: reference,
            ...(connection ? { [connection]: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } }
              : { formation: null }) } } });
        }
        if (path === "/v1/businesses") {
          assert.equal(init?.method, "POST"); posts++;
          const body = JSON.parse(String(init.body)); reference = body.external_id;
          assert.equal(body.unique_external_id, reference);
        } else {
          assert.equal(init?.method ?? "GET", "GET");
          assert.ok([`/v1/businesses/${businessId}`, `/v1/businesses/${businessId}/orders/${orderId}`].includes(path), `Unexpected synthetic provider path: ${path}`);
        }
        return Response.json(path.includes("/orders/") ? order : { object: "business", id: businessId,
          external_id: reference, unique_external_id: reference, orders: [order], names: [{ name: "Allowed sibling", tin: "EXCLUDED_CANARY" }] });
      };
      let release!: () => void, arrived!: () => void, held = false;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const ready = new Promise<void>((resolve) => { arrived = resolve; });
      // Hold BEFORE the first actual identity statement after successful POST,
      // independently of how identity and publication statements are arranged.
      const delayed = { execute: async (statement: Parameters<PgDialect["sqlToQuery"]>[0]) => {
        const text = dialect.sqlToQuery(statement).sql;
        if (!held && text.includes("business_id = coalesce")) { held = true; arrived(); await gate; }
        return db.execute(statement);
      } } as unknown as OpportunityDb;
      const running = checkBusinessEnrichment({ authority, opportunityId, request, db: delayed });
      let releaseSuccessor!: () => void, successorArrived!: () => void;
      const successorGate = new Promise<void>((resolve) => { releaseSuccessor = resolve; });
      const successorReady = new Promise<void>((resolve) => { successorArrived = resolve; });
      let successor: Promise<unknown> = Promise.resolve();
      try {
        await Promise.race([ready, running.then(() => { throw new Error("Identity barrier not reached"); })]);
        const originalCheckId = (await row()).check_id;
        assert.equal(typeof originalCheckId, "string");
        if (mode === "superseded") {
          await due();
          // Keep the successor's real claim active while the stale worker finishes.
          const successorDb = { execute: async (statement: Parameters<PgDialect["sqlToQuery"]>[0]) => {
            if (dialect.sqlToQuery(statement).sql.includes("set check_id = null")) {
              successorArrived(); await successorGate;
            }
            return db.execute(statement);
          } } as unknown as OpportunityDb;
          successor = checkBusinessEnrichment({ authority, opportunityId, request, db: successorDb });
          await Promise.race([successorReady, successor.then(() => { throw new Error("Successor release barrier not reached"); })]);
        }
        if (mode === "reassigned") await db.execute(sql`update opportunities set owner_user_id = ${admin}::uuid, assignee_user_id = ${admin}::uuid where id = ${opportunityId}::uuid`);
        if (mode === "disabled") await db.execute(sql`update organization_memberships set status = 'disabled' where organization_id = ${organizationId}::uuid and user_id = ${owner}::uuid`);
        if (mode === "archived") await db.execute(sql`update opportunities set archived_at = clock_timestamp() where id = ${opportunityId}::uuid`);
        if (mode === "conflicting") await db.execute(sql`update opportunity_business_enrichments set business_id = ${randomUUID()}::uuid, order_id = ${randomUUID()}::uuid where opportunity_id = ${opportunityId}::uuid`);
        const before = await row();
        assert.equal(typeof before.check_id, "string");
        if (mode === "superseded") assert.notEqual(before.check_id, originalCheckId);
        else assert.equal(before.check_id, originalCheckId);
        const workingBefore = (await db.execute(sql`select working_state, working_revision from opportunities where id = ${opportunityId}::uuid`)).rows;
        release(); await running;
        const after = await row();
        assert.equal(posts, 1); assert.equal(after.evidence, null); assert.equal(after.published_at, null);
        // A still-authorized worker releases its own claim even when publication
        // is denied. Stale or revoked workers must preserve the current token.
        assert.equal(after.check_id, mode === "archived" || mode === "conflicting" ? null : before.check_id);
        assert.deepEqual((await db.execute(sql`select working_state, working_revision from opportunities where id = ${opportunityId}::uuid`)).rows, workingBefore);
        assert.equal(after.business_id, mode === "conflicting" ? before.business_id : businessId);
        assert.equal(after.order_id, mode === "conflicting" ? before.order_id : orderId);
        releaseSuccessor(); await successor;
        if (mode === "superseded") assert.equal((await row()).check_id, null);
        if (mode === "disabled") await db.execute(sql`update organization_memberships set status = 'active' where organization_id = ${organizationId}::uuid and user_id = ${owner}::uuid`);
        if (mode !== "archived" && mode !== "conflicting") {
          await due(); await checkBusinessEnrichment({ authority: adminAuthority, opportunityId, request });
          assert.equal((await row()).outcome, "completed"); assert.equal(posts, 1);
          assert.ok(!JSON.stringify(await row()).includes("EXCLUDED_CANARY"));
          const published = await row();
          const acquisition = (await db.execute<{ status: string; rest_complete: boolean; diagnostic: string | null;
            progress: { business: boolean; website?: boolean; connections: Record<string, { complete: boolean }> } }>(sql`
            select status, rest_complete, diagnostic, progress from opportunity_middesk_acquisitions where id = ${published.id}::uuid`)).rows[0];
          assert.equal(acquisition.status, "complete"); assert.equal(acquisition.rest_complete, true);
          assert.equal(acquisition.diagnostic, null); assert.equal(acquisition.progress.business, true);
          assert.equal(acquisition.progress.website, undefined);
          for (const connection of businessConnections) assert.equal(acquisition.progress.connections[connection]?.complete, true);
          assert.deepEqual([...queries].sort(), ["business", ...businessConnections].sort());
          assert.equal((published.evidence as { canonical: { status: string } }).canonical.status, "complete");
          const retained = await db.execute<{ retained: boolean }>(sql`select exists(select 1 from opportunity_middesk_responses
            where acquisition_id = ${published.id}::uuid and surface = 'rest' and body::text like '%EXCLUDED_CANARY%') as retained`);
          assert.equal(retained.rows[0].retained, true, "Raw retention remains complete while execution evidence excludes protected fields");
          await checkBusinessEnrichment({ authority: adminAuthority, opportunityId, request });
          assert.deepEqual(await row(), published);
        }
        console.log(`${mode}: identity retained, stale publication blocked, no recreated provider work`);
      } finally { release(); releaseSuccessor(); await Promise.all([running, successor]); }
    }
  } finally {
    await db.execute(sql`delete from opportunities where organization_id = ${organizationId}::uuid`);
    await db.execute(sql`delete from organization_memberships where organization_id = ${organizationId}::uuid`);
    await db.execute(sql`delete from organizations where id = ${organizationId}::uuid`);
    await db.execute(sql`delete from users where id in (${owner}::uuid, ${admin}::uuid)`);
    const residue = await db.execute<{ count: number }>(sql`select count(*)::int as count from opportunity_business_enrichments where organization_id = ${organizationId}::uuid`);
    assert.equal(residue.rows[0].count, 0);
    console.log("Scoped Development fixtures removed; zero enrichment residue; no provider traffic.");
  }
}
main().catch(() => { console.error("Enrichment recovery regression failed; inspect scoped fixture cleanup before repeating."); process.exitCode = 1; });
