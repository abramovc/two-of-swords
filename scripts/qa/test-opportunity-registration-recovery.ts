/** Author persistence proof. Ephemeral PostgreSQL, real native reconciliation,
 * publication, field writer and report reader; synthetic provider, no network. */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { sql, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { legacyMiddeskRecoverySql } from "@/modules/opportunities/activation";
import { reconcileOpportunityProviders } from "@/modules/opportunities/reconciliation";
import { publishAvailableOpportunityValues } from "@/modules/opportunities/working-publication";
import { writeOpportunityField } from "@/modules/opportunities/working-write";
import { getOpportunityForActor, type OpportunityDb } from "@/modules/opportunities/queries";
import { readReportedEvidence } from "@/modules/opportunities/reported-evidence-read";
import { acquisitionResumeSql } from "@/modules/opportunities/middesk-acquisition-progress";
import { businessConnections, MIDDESK_SELECTION_REVISION } from "@/modules/opportunities/middesk-snapshot-query";

async function main() {
  const modulePath = process.env.OPPORTUNITY_QA_PGLITE_MODULE;
  assert.ok(modulePath?.startsWith("/"));
  const { PGlite } = createRequire(import.meta.url)(modulePath!);
  const prior = { ...process.env }, originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("Unmocked network forbidden"); };
  process.env.VERCEL_ENV = "development";
  process.env.OPPORTUNITY_AI_ENABLED = "0";
  process.env.MIDDESK_BUSINESS_ENRICHMENT_ACCOUNT = "payline-data";
  process.env.MIDDESK_BUSINESS_ENRICHMENT_TEST_KEY = "mk_test_synthetic";
  try {
    for (const scenario of ["traffic", "cursor"] as const) {
      const pg = new PGlite(), dialect = new PgDialect();
      try {
        const db = { execute: async (statement: SQL) => {
          const q = dialect.sqlToQuery(statement); return pg.query(q.sql, q.params);
        } } as OpportunityDb;
        const fixture = JSON.parse(readFileSync(`scripts/qa/fixtures/prior-snapshot-v1/v1-${scenario}.json`, "utf8"));
        assert.equal(fixture.sourceCommit, "prior-snapshot-v1");
        const journal = JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8"));
        for (const entry of journal.entries.filter((e: { idx: number }) => e.idx < 65))
          await pg.exec("BEGIN;" + readFileSync(`db/migrations/${entry.tag}.sql`, "utf8") + "COMMIT;");
        for (const statement of fixture.statements) {
          // Rebind generated identity and DB-clock CAS values for deterministic
          // replay. Query/response bodies, progress and publication stay verbatim.
          if (statement.sql.includes("research_settled_at = clock_timestamp()")) continue;
          let replay = statement.sql;
          const params = [...statement.params];
          if (replay.includes("insert into opportunity_business_enrichments (organization_id")) {
            replay = replay.replace("(organization_id, opportunity_id, account", "(id, organization_id, opportunity_id, account")
              .replace("select organization_id, id,", `select '${fixture.executionId}'::uuid, organization_id, id,`);
          }
          const started = replay.match(/execution\.started_at = \$(\d+)::timestamptz/);
          if (started) params[Number(started[1]) - 1] = (await pg.query("select started_at::text as at from opportunity_business_enrichments where id=$1", [fixture.executionId])).rows[0].at;
          await pg.query(replay, params);
        }
        const id = fixture.opportunityId, executionId = fixture.executionId;
        const actor = { organizationId: fixture.org, userId: fixture.user, name: "Synthetic reviewer" };
        const authority = { actor };
        assert.equal(await publishAvailableOpportunityValues({ authority, opportunityId: id, db }), true);
        const initial = (await getOpportunityForActor(actor, id, db))!;
        assert.ok(initial.research?.settled);
        const edit = await writeOpportunityField({ actor, opportunityId: id, db, input: {
          operationId: randomUUID(), expectedRevision: initial.workingRevision,
          fieldId: "products_services_sold", kind: "edit", value: "Human corrected services",
        } });
        assert.equal(edit.ok, true);
        const retained = async () => (await pg.query("select * from opportunity_middesk_responses where acquisition_id=$1 order by id", [executionId])).rows;
        const frozen = async () => ({
          opportunity: (await pg.query("select working_state,working_revision,research_settled_at,intake from opportunities where id=$1", [id])).rows[0],
          publication: (await pg.query("select evidence,published_at,outcome,business_id,order_id from opportunity_business_enrichments where id=$1", [executionId])).rows[0],
        });
        const original = await frozen(), originalResponses = await retained();
        const before = await readReportedEvidence(actor, id, db); assert.ok(before);
        const partialReport = structuredClone(before);
        let acquisition = (await pg.query("select * from opportunity_middesk_acquisitions where id=$1", [executionId])).rows[0];
        assert.equal(acquisition.query_version, 1);
        assert.equal(acquisition.progress.recoveryQueryVersion, undefined);
        assert.ok(originalResponses.some((r: { request: unknown }) => JSON.stringify(r.request).includes("traffic")));
        const oldProgress = structuredClone(acquisition.progress);
        await pg.exec("BEGIN;" + readFileSync("db/migrations/0065_opportunity_registration_recovery.sql", "utf8") + "COMMIT;");
        const beforeCorrection = (await pg.query("select * from opportunity_middesk_acquisitions where id=$1", [executionId])).rows;
        await pg.exec("BEGIN;" + readFileSync("db/migrations/0066_opportunity_optional_website_completion.sql", "utf8") + "COMMIT;");
        assert.deepEqual((await pg.query("select * from opportunity_middesk_acquisitions where id=$1", [executionId])).rows, beforeCorrection);
        assert.deepEqual(await frozen(), original, "Migrations cannot rewrite historical evidence or values");
        assert.deepEqual(await retained(), originalResponses);
        const calls: { connection: string; after: string | null }[] = [];
        let failPage = scenario === "traffic";
        const business = fixture.businesses[0];
        const transport: typeof fetch = async (input, init) => {
          const path = new URL(String(input)).pathname;
          if (path === "/graphql") {
            const { query, variables } = JSON.parse(String(init?.body));
            assert.doesNotMatch(query, /\btraffic\b|SnapshotWebsite/);
            const connection = businessConnections.find(c => query.includes(`${c}(first:`)) ?? "business";
            calls.push({ connection, after: variables.after ?? null });
            if (connection === "registrations" && variables.after && failPage)
              return Response.json({ errors: [{ message: "Synthetic registration failure" }] });
            return Response.json({ data: { business: { id: business.id, externalId: business.external_id,
              ...(connection === "business" ? { formation: { state: "CA", date: "2025-01-01" } } : {
                [connection]: { nodes: connection === "registrations" ? Array.from({ length: 3 }, (_, i) => ({
                  id: `recovered-${variables.after ?? "first"}-${i}`, name: "Synthetic business",
                  state: variables.after ? "NY" : "CT", jurisdiction: variables.after ? "FOREIGN" : "DOMESTIC",
                  status: i === 2 ? "unknown" : variables.after ? "active" : "inactive",
                  subStatus: !variables.after && i === 0 ? "dissolved" : null,
                  fileNumber: `synthetic-${variables.after ?? "first"}-${i}`, source: "Secretary of State",
                  officers: [{ name: "Must not supplement people", title: "Manager", ssn: "PRIVATE_CANARY" }],
                })) : [], pageInfo: { hasNextPage: connection === "registrations" && !variables.after, endCursor: connection === "registrations" && !variables.after ? "page-two" : null } },
              }),
            } } });
          }
          assert.equal(init?.method, "GET", "No provider Business or order creation on recovery");
          assert.ok(path.startsWith(`/v1/businesses/${business.id}`));
          return Response.json(path.includes("/orders/") ? business.orders[0] : path.endsWith("/website") ? { object: "website", business_id: business.id, submitted: true, url: "https://example.com", status: "online" } : business);
        };
        const recover = async () => {
          await pg.query("update opportunity_business_enrichments set next_check_at=now()-interval '1 second' where id=$1", [executionId]);
          await reconcileOpportunityProviders({ opportunityId: id, db, request: transport });
        };
        await recover();
        let report = await readReportedEvidence(actor, id, db); assert.ok(report);
        assert.ok(report.groups.registrations.rows.some(r => r.source.includes("Middesk recovery · Retrieved")));
        assert.doesNotMatch(JSON.stringify(report), /PRIVATE_CANARY/);
        assert.doesNotMatch(JSON.stringify(report.groups.people), /Must not supplement people/);
        for (const group of ["activities", "formation", "people", "addresses"] as const) assert.deepEqual(report.groups[group], before.groups[group]);
        assert.deepEqual(report.summary, before.summary);
        assert.deepEqual(await frozen(), original, "Native recovery preserves human history, settlement, evidence and provider identities");
        for (const row of originalResponses) assert.deepEqual((await retained()).find((r: { id: string }) => r.id === row.id), row);
        if (scenario === "traffic") {
          assert.match(report.groups.registrations.notice, /incomplete/i);
          const partialKey = report.key;
          Object.assign(partialReport, report);
          failPage = false;
          await recover();
          assert.equal(await readReportedEvidence(actor, id, db, { key: partialKey, group: "registrations", offset: 0 }), null);
          report = (await readReportedEvidence(actor, id, db))!;
          assert.equal(report.groups.registrations.total, 6);
          assert.equal(report.groups.registrations.notice, "", "Exhausted registrations are complete without a website request");
          const next = await readReportedEvidence(actor, id, db, { key: report.key, group: "registrations", offset: 5 });
          assert.equal(next?.groups.registrations.rows.length, 1);
          assert.match(JSON.stringify(report.groups.registrations), /CT|Connecticut/);
          assert.match(JSON.stringify(report.groups.registrations), /inactive/i);
          assert.match(JSON.stringify(report.groups.registrations), /unknown/i);
          if (process.env.OPPORTUNITY_RECOVERY_REPORT_OUTPUT) writeFileSync(process.env.OPPORTUNITY_RECOVERY_REPORT_OUTPUT, JSON.stringify({ complete: report, partial: partialReport, next: next! }));
        } else {
          assert.equal(calls[0].connection, "registrations");
          assert.equal(calls[0].after, oldProgress.connections.registrations.after);
          assert.ok(!calls.some(c => c.connection === "business"), "Successful v1 core remains complete");
        }
        acquisition = (await pg.query("select * from opportunity_middesk_acquisitions where id=$1", [executionId])).rows[0];
        assert.equal(acquisition.query_version, 1, "Never relabel the old acquisition");
        assert.equal(acquisition.progress.recoveryQueryVersion, 2);
        assert.equal(acquisition.progress.connections.registrations.complete, true);
        for (const r of (await retained()).filter((r: { id: string }) => !originalResponses.some((o: { id: string }) => o.id === r.id))) {
          if (r.surface !== "graphql") continue;
          assert.equal(r.request.queryVersion, 1, "Retain original acquisition version on corrected requests");
          assert.equal(r.request.selectionRevision, MIDDESK_SELECTION_REVISION);
          assert.equal(r.request.queryHash, createHash("sha256").update(r.request.query).digest("hex"));
        }
        const registrationsBefore = calls.filter(c => c.connection === "registrations").length;
        assert.equal(acquisition.status, "complete");
        assert.equal(acquisition.progress.website, oldProgress.website, "Do not fabricate or rewrite website progress");
        const callsBefore = calls.length;
        await recover(); await recover();
        assert.equal(calls.length, callsBefore, "Completed acquisition makes no further GraphQL requests");
        assert.equal(calls.filter(c => c.connection === "registrations").length, registrationsBefore);
        assert.equal((await pg.query("select status from opportunity_middesk_acquisitions where id=$1", [executionId])).rows[0].status, "complete");
        assert.deepEqual(await frozen(), original);
        assert.equal(await readReportedEvidence({ ...actor, organizationId: randomUUID() }, id, db), null);
        await pg.query("update organization_memberships set status='disabled' where organization_id=$1 and user_id=$2", [fixture.org, fixture.user]);
        assert.equal(await readReportedEvidence(actor, id, db), null);
        await pg.query("update organization_memberships set status='active' where organization_id=$1 and user_id=$2", [fixture.org, fixture.user]);
        await pg.query("update opportunities set archived_at=now() where id=$1", [id]);
        const archived = await readReportedEvidence(actor, id, db);
        if (archived) assert.deepEqual(archived.groups.registrations, before.groups.registrations);

        // The same SQL gate used in locked claims and cron selection is evaluated
        // by PostgreSQL. Production mode here never permits network or a live DB.
        process.env.VERCEL_ENV = "production";
        const permitted = async (opportunityId = id) => {
          const q = dialect.sqlToQuery(sql`select ${legacyMiddeskRecoverySql(sql`${fixture.org}::uuid`, sql`${opportunityId}::uuid`)} as allowed`);
          return (await pg.query(q.sql, q.params)).rows[0].allowed;
        };
        delete process.env.OPPORTUNITY_PRODUCTION_SCOPE;
        delete process.env.OPPORTUNITY_PRODUCTION_MIDDESK_RECOVERY_ENABLED;
        assert.equal(await permitted(), false);
        const resumable = async (version: number, settled: boolean, marked: boolean, complete = false) => {
          const q = dialect.sqlToQuery(sql`select ${acquisitionResumeSql(sql`a`, sql`o`)} as allowed
            from (select ${version}::int as query_version, ${complete ? "complete" : "partial"}::text as status,
              ${JSON.stringify(marked ? { selectionRevision: MIDDESK_SELECTION_REVISION } : {})}::jsonb as progress) a
            cross join (select ${fixture.org}::uuid as organization_id, ${id}::uuid as id,
              ${settled ? "2026-11-18T00:00:00Z" : null}::timestamptz as research_settled_at) o`);
          return (await pg.query(q.sql, q.params)).rows[0].allowed;
        };
        for (const version of [1, 2, 3, 99]) for (const settled of [false, true]) for (const marked of [false, true]) {
          assert.equal(await resumable(version, settled, marked), version === 2 && (!settled || marked),
            `Incomplete version ${version}, settled=${settled}, marked=${marked}: no implicit historical or unsupported-version reads`);
          assert.equal(await resumable(version, settled, marked, true), true, "Sealed completed evidence remains readable without provider work");
        }
        const scope = { expiresAt: new Date(Date.now() + 60000).toISOString(), autocomplete: [], opportunities: [{ organizationId: fixture.org, opportunityId: id, enrichment: true, reconciliation: true }] };
        process.env.OPPORTUNITY_PRODUCTION_SCOPE = JSON.stringify(scope);
        process.env.OPPORTUNITY_PRODUCTION_ENRICHMENT_ENABLED = "1";
        process.env.OPPORTUNITY_PRODUCTION_RECONCILIATION_ENABLED = "1";
        assert.equal(await permitted(), false, "Existing containment is not recovery authorization");
        process.env.OPPORTUNITY_PRODUCTION_MIDDESK_RECOVERY_ENABLED = "1";
        assert.equal(await permitted(), true); assert.equal(await permitted(randomUUID()), false);
        for (const version of [1, 2, 3, 99]) assert.equal(await resumable(version, true, false), version === 1 || version === 2,
          "Separate recovery authority permits supported legacy versions only");
        process.env.OPPORTUNITY_PRODUCTION_SCOPE = JSON.stringify({ ...scope, expiresAt: "2000-01-01T00:00:00Z" });
        assert.equal(await permitted(), false);
        process.env.VERCEL_ENV = "development";
        console.log(`PASS genuine v1 ${scenario}: pre-migration replay, native idempotent continuation, immutable historical state, supplemental report, scoped Production gate (ephemeral SQL).`);
      } finally { await pg.close(); }
    }
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in prior)) delete process.env[key];
    Object.assign(process.env, prior);
  }
}
main().catch(error => { console.error(error instanceof assert.AssertionError ? error : "Registration recovery author proof failed", error instanceof Error ? error.message : ""); process.exitCode = 1; });
