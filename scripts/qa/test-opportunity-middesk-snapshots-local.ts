/** Focused author SQL proof in ephemeral PGlite. No DATABASE_URL, shared database,
 * provider network, or model execution. Not independent-session/Preview proof. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { readEnrichmentEvidence } from "@/modules/opportunities/enrichment-view";
import { checkBusinessEnrichment } from "@/modules/opportunities/enrichment";
import { reconcileOpportunityProviders } from "@/modules/opportunities/reconciliation";
import { snapshotStages, stageHash, stageComplete, stageBlocked, acquisitionWorkSql } from "@/modules/opportunities/middesk-acquisition-progress";
import { sql } from "drizzle-orm";
import { parseOpportunityWorkingState } from "@/modules/opportunities/working-state";
import { businessConnections } from "@/modules/opportunities/middesk-snapshot-query";
import { publishAvailableOpportunityValues } from "@/modules/opportunities/working-publication";
import { readReportedEvidence } from "@/modules/opportunities/reported-evidence-read";
import type { OpportunityDb } from "@/modules/opportunities/queries";

async function main() {
  const modulePath = process.env.OPPORTUNITY_QA_PGLITE_MODULE;
  assert.ok(modulePath?.startsWith("/"), "Set the existing local PGlite installation path");
  const { PGlite } = createRequire(import.meta.url)(modulePath!);
  const pg = new PGlite();
  const prior = { ...process.env }, originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("Unmocked network forbidden"); };
  try {
    process.env.VERCEL_ENV = "development"; process.env.OPPORTUNITY_AI_ENABLED = "0";
    for (const prefix of ["BUSINESS_ENRICHMENT", "WEBSITE_ANALYSIS"]) {
      process.env[`MIDDESK_${prefix}_TEST_KEY`] = "mk_test_synthetic";
      process.env[`MIDDESK_${prefix}_ACCOUNT`] = "payline-data";
    }
    const journal = JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8"));
    for (const entry of journal.entries) await pg.exec("BEGIN;" + readFileSync(`db/migrations/${entry.tag}.sql`, "utf8") + "COMMIT;");
    const org = randomUUID(), user = randomUUID();
    await pg.query("insert into organizations(id,name,slug) values($1,'Synthetic snapshots',$2)", [org, `snapshot-${org}`]);
    await pg.query("insert into users(id,clerk_user_id,email,name) values($1,$2,'snapshot@example.test','Synthetic')", [user, `user_${user}`]);
    await pg.query("insert into organization_memberships(organization_id,user_id,role,status) values($1,$2,'admin','active')", [org, user]);
    const opportunity = async () => {
      const id = randomUUID();
      await pg.query("insert into opportunities(id,organization_id,created_by_user_id,owner_user_id,start_operation_id,intake,internal_autocomplete) values($1,$2,$3,$3,$4,$5,$6)",
        [id, org, user, randomUUID(), JSON.stringify({ business_legal_name: "Synthetic Snapshot", business_website: "https://example.com" }),
          JSON.stringify({ candidateReference: "synthetic-candidate", selectedCandidate: { name: "Synthetic Snapshot", address: "1 Example St, Phoenix AZ 85001" } })]);
      return id;
    };
    const dialect = new PgDialect();
    const db = { execute: async (statement: SQL) => {
      const q = dialect.sqlToQuery(statement);
      return pg.query(q.sql, q.params);
    } } as OpportunityDb;
    const authority = { actor: { organizationId: org, userId: user } };
    let posts = 0, fault = true, assertBarrier = false;
    const businesses = new Map<string, Record<string, unknown>>();
    const transport: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === "/v1/businesses") {
        assert.equal(init?.method, "POST"); posts++;
        const body = JSON.parse(String(init?.body));
        const id = randomUUID(), order = { object: "order", id: randomUUID(), business_id: id, ...body.orders[0], status: "completed" };
        const business = { object: "business", id, external_id: body.external_id, unique_external_id: body.unique_external_id, orders: [order], names: [{ name: "Synthetic Snapshot" }], tin: { value: "SYNTHETIC_RETAINED_TAX_FIELD" }, future: [null, {}, []] };
        businesses.set(id, business); return Response.json(business);
      }
      if (url.pathname === "/graphql") {
        const { query, variables } = JSON.parse(String(init?.body)), business = businesses.get(variables.id)!;
        assert.doesNotMatch(query, /SnapshotWebsite|\btraffic\b/);
        const connection = businessConnections.find(c => query.includes(`${c}(first:`));
        if (assertBarrier) {
          const executionId = String(business.external_id).split(":")[1];
          const pending = (await pg.query("select published_at,evidence from opportunity_business_enrichments where id=$1", [executionId])).rows[0];
          assert.equal(pending.published_at, null, "Every GraphQL page precedes initial publication");
          assert.equal(pending.evidence, null);
        }
        if (fault) return Response.json({ data: { business: { id: business.id, formation: null } }, errors: [{ message: "Synthetic partial response" }] });
        return Response.json({ data: { business: { id: business.id, externalId: business.external_id,
          ...(connection ? { [connection]: { nodes: connection === "registrations" ? [{ id: variables.after ? "foreign-filing" : "domestic-filing", state: variables.after ? "NY" : "CT", jurisdiction: variables.after ? "FOREIGN" : "DOMESTIC", status: variables.after ? "active" : "inactive", subStatus: variables.after ? null : "dissolved", fileNumber: "123456789", source: "Secretary of State", officers: [{ name: "Synthetic Officer", title: "Manager" }] }] : [], pageInfo: { hasNextPage: connection === "registrations" && !variables.after, endCursor: connection === "registrations" && !variables.after ? "page-two" : null } } } : { formation: { state: "CT", date: "2020-01-01", entityType: "LLC" }, futureBusinessField: { noUiConsumer: "FULL_GRAPHQL_CANARY" } }) } } });
      }
      const id = url.pathname.split("/")[3], business = businesses.get(id)!;
      if (url.pathname.endsWith("/website")) return Response.json({ object: "website", business_id: id, submitted: true, url: "https://example.com", status: "online", pages: [{ text: "Synthetic long page ".repeat(1000) }] });
      return Response.json(url.pathname.includes("/orders/") ? (business.orders as unknown[])[0] : business);
    };
    const id = await opportunity();
    await checkBusinessEnrichment({ authority, opportunityId: id, db, request: transport });
    const execution = (await pg.query("select * from opportunity_business_enrichments where opportunity_id=$1", [id])).rows[0];
    assert.equal(posts, 1, "First claim and acquisition insert must commit before one POST");
    assert.ok(execution.published_at, "Partial GraphQL must not prevent existing evidence publication");
    let acquisition = (await pg.query("select * from opportunity_middesk_acquisitions where id=$1", [execution.id])).rows[0];
    assert.equal(acquisition.status, "partial"); assert.equal(acquisition.business_id, execution.business_id);
    assert.ok((await pg.query("select body from opportunity_middesk_responses where acquisition_id=$1 and surface='rest'", [execution.id])).rows.some((r: { body: unknown }) => JSON.stringify(r.body).includes("SYNTHETIC_RETAINED_TAX_FIELD")));
    assert.ok(!JSON.stringify(execution.evidence).includes("SYNTHETIC_RETAINED_TAX_FIELD"));
    assert.equal(execution.outcome, "partial", "GraphQL errors cannot be reported as completed/no result");
    assert.equal(execution.evidence.canonical.status, "partial");
    assert.ok(execution.evidence.limitations.includes("Middesk acquisition is incomplete"));
    assert.ok(!JSON.stringify(readEnrichmentEvidence(execution.evidence)).includes("canonical"), "Pin stays server-only");
    // Existing unfinished v2 rows may carry website=false. Resume without
    // rewriting that historical progress or inventing a successful website read.
    await pg.query("update opportunity_middesk_acquisitions set progress=progress || '{\"website\":false}'::jsonb where id=$1", [execution.id]);
    const published = (await pg.query("select working_state,working_revision from opportunities where id=$1", [id])).rows;
    fault = false;
    await pg.query("update opportunity_business_enrichments set next_check_at=now()-interval '1 second' where id=$1", [execution.id]);
    await reconcileOpportunityProviders({ opportunityId: id, db, request: transport });
    acquisition = (await pg.query("select * from opportunity_middesk_acquisitions where id=$1", [execution.id])).rows[0];
    assert.equal(acquisition.status, "complete"); assert.equal(posts, 1);
    assert.equal(acquisition.progress.website, false);
    assert.deepEqual((await pg.query("select working_state,working_revision from opportunities where id=$1", [id])).rows, published, "Canonical-only recovery cannot republish Working Values or inference");
    assert.deepEqual((await pg.query("select evidence,published_at from opportunity_business_enrichments where id=$1", [execution.id])).rows[0], { evidence: execution.evidence, published_at: execution.published_at });
    await assert.rejects(pg.query("update opportunity_middesk_acquisitions set business_id=$2 where id=$1", [execution.id, randomUUID()]));
    await assert.rejects(pg.query("update opportunity_middesk_responses set body='{}' where acquisition_id=$1", [execution.id]));
    // Commit the native claim but lose its returned row: recovery never POSTs.
    const lost = await opportunity(); let injected = false;
    const lostDb = { execute: async (statement: SQL) => {
      const q = dialect.sqlToQuery(statement), result = await pg.query(q.sql, q.params);
      if (q.sql.includes("claimed as (") && !injected) { injected = true; throw new Error("Synthetic lost claim response"); }
      return result;
    } } as OpportunityDb;
    await checkBusinessEnrichment({ authority, opportunityId: lost, db: lostDb, request: transport });
    assert.equal(posts, 1);
    assert.equal((await pg.query("select count(*)::int as n from opportunity_middesk_acquisitions where opportunity_id=$1", [lost])).rows[0].n, 1);
    await pg.query("update opportunity_business_enrichments set next_check_at=now()-interval '1 second' where opportunity_id=$1", [lost]);
    await checkBusinessEnrichment({ authority, opportunityId: lost, db, request: transport }); assert.equal(posts, 1);
    // Revocation during POST must still retain the acknowledged provider IDs,
    // without granting canonical/evidence publication or a second provider call.
    const revoked = await opportunity();
    await checkBusinessEnrichment({ authority, opportunityId: revoked, db, request: async (input, init) => {
      const response = await transport(input, init);
      if (init?.method === "POST") await pg.query("update organization_memberships set status='disabled' where organization_id=$1 and user_id=$2", [org, user]);
      return response;
    } });
    const acknowledgement = (await pg.query("select * from opportunity_business_enrichments where opportunity_id=$1", [revoked])).rows[0];
    assert.ok(acknowledgement.business_id); assert.ok(acknowledgement.order_id); assert.equal(acknowledgement.evidence, null); assert.equal(posts, 2);
    assert.equal((await pg.query("select status from opportunity_middesk_acquisitions where id=$1", [acknowledgement.id])).rows[0].status, "pending");
    await pg.query("update organization_memberships set status='active' where organization_id=$1 and user_id=$2", [org, user]);
    await assert.rejects(pg.query("update opportunity_middesk_acquisitions set opportunity_id=$2 where id=$1", [acknowledgement.id, id]));
    await assert.rejects(pg.query("update opportunity_middesk_acquisitions set status='complete',rest_complete=true,business_id=$2,order_id=$3,completed_at=now() where id=$1", [acknowledgement.id, acknowledgement.business_id, acknowledgement.order_id]));
    const insertResponse = "insert into opportunity_middesk_responses(id,acquisition_id,check_id,surface,path,method,body,started_at,byte_length) values($1,$2,$3,'rest','/v1/businesses/synthetic','GET','{}',now(),2)";
    await assert.rejects(pg.query(insertResponse, [randomUUID(), acknowledgement.id, randomUUID()]), "Stale check cannot attach a response");
    await pg.query("update opportunities set archived_at=now() where id=$1", [revoked]);
    await assert.rejects(pg.query(insertResponse, [randomUUID(), acknowledgement.id, acknowledgement.check_id]), "Freeze blocks even the formerly owning check");
    await reconcileOpportunityProviders({ opportunityId: revoked, db, request: transport }); assert.equal(posts, 2);
    // A new complete pass uses graph formation/registrations before publication.
    const complete = await opportunity(); assertBarrier = true;
    await checkBusinessEnrichment({ authority, opportunityId: complete, db, request: transport });
    assertBarrier = false;
    const completeExecution = (await pg.query("select * from opportunity_business_enrichments where opportunity_id=$1", [complete])).rows[0];
    assert.ok(completeExecution.published_at);
    assert.equal(completeExecution.evidence.canonical.status, "complete");
    assert.equal(completeExecution.evidence.observations.filter((o: { kind: string }) => o.kind === "registration").length, 2);
    const completeState = (await pg.query("select working_state from opportunities where id=$1", [complete])).rows[0];
    assert.equal(completeState.working_state.fields.state_filed.current.value, "CT");
    assert.equal(completeState.working_state.fields.state_filed.current.origin.class, "provider");
    assert.equal(completeState.working_state.fields.owner_first_name, undefined);
    const beforeDuplicate = posts;
    await checkBusinessEnrichment({ authority, opportunityId: complete, db, request: transport });
    assert.equal(posts, beforeDuplicate);
    await pg.query("update opportunities set archived_at=now() where id=$1", [complete]);
    // Website is not requested separately. Returned optional data remains intact,
    // but absence/defects cannot prevent core completion, reporting or settlement.
    for (const website of [undefined, null, { status: "unavailable" },
      { url: "https://example.test", description: 42, sources: [{ id: "bad" }] },
      { url: "https://example.test", pages: [{ text: "RETAINED_WEBSITE_CANARY" }] },
    ]) {
      const optional = await opportunity();
      let websiteCalls = 0;
      await checkBusinessEnrichment({ authority, opportunityId: optional, db, request: async (input, init) => {
        if (String(input).endsWith("/website") || String(init?.body).includes("SnapshotWebsite")) {
          websiteCalls++; throw new Error("Standalone website request forbidden");
        }
        const response = await transport(input, init);
        const body = await response.json();
        if (body.object === "business" && website !== undefined) body.website = website;
        return Response.json(body);
      } });
      assert.equal(websiteCalls, 0);
      const optionalAcquisition = (await pg.query("select * from opportunity_middesk_acquisitions where opportunity_id=$1", [optional])).rows[0];
      assert.equal(optionalAcquisition.query_version, 2);
      assert.equal(optionalAcquisition.status, "complete");
      assert.equal(optionalAcquisition.progress.website, undefined, "No fabricated website completion");
      assert.equal(optionalAcquisition.progress.connections.registrations.complete, true);
      const optionalExecution = (await pg.query("select * from opportunity_business_enrichments where opportunity_id=$1", [optional])).rows[0];
      assert.equal(optionalExecution.outcome, "completed");
      assert.equal(await publishAvailableOpportunityValues({ authority, opportunityId: optional, db }), true);
      assert.ok((await pg.query("select research_settled_at from opportunities where id=$1", [optional])).rows[0].research_settled_at);
      const optionalReport = (await readReportedEvidence(authority.actor, optional, db))!;
      assert.equal(optionalReport.groups.registrations.total, 2);
      assert.equal(optionalReport.groups.registrations.notice, "");
      assert.ok(optionalReport.groups.registrations.rows.every(r => !r.source.includes("Middesk recovery")), "Original publication is not mislabeled as later recovery");
      if (website !== undefined) {
        const raw = (await pg.query("select body from opportunity_middesk_responses where acquisition_id=$1 and surface='rest' and body->>'object'='business'", [optionalAcquisition.id])).rows;
        assert.ok(raw.length);
        for (const row of raw) assert.deepEqual(row.body.website, website, "Intentionally requested responses retain complete website data");
        if (website?.url) assert.ok(optionalExecution.evidence.observations.some((o: { kind: string; attributes: { url?: string } }) => o.kind === "website" && o.attributes.url === website.url));
      }
    }
    // Controlled interleaves on the real writer: losing the claim or freezing
    // during GraphQL must defeat the eventual publication, even after valid REST.
    for (const mode of ["archive", "stale"] as const) {
      const fenced = await opportunity(); let interrupted = false;
      await checkBusinessEnrichment({ authority, opportunityId: fenced, db, request: async (input, init) => {
        const response = await transport(input, init);
        if (new URL(String(input)).pathname === "/graphql" && !interrupted) {
          interrupted = true;
          if (mode === "archive") await pg.query("update opportunities set archived_at=now() where id=$1", [fenced]);
          else await pg.query("update opportunity_business_enrichments set check_id=$2 where opportunity_id=$1", [fenced, randomUUID()]);
        }
        return response;
      } });
      const fencedExecution = (await pg.query("select evidence,published_at,business_id,order_id from opportunity_business_enrichments where opportunity_id=$1", [fenced])).rows[0];
      assert.equal(fencedExecution.evidence, null); assert.equal(fencedExecution.published_at, null);
      assert.ok(fencedExecution.business_id && fencedExecution.order_id, "Publication fencing cannot erase acknowledged identities");
    }
    // A request timeout is a bounded partial result, never affirmative absence.
    const timedOut = await opportunity();
    await checkBusinessEnrichment({ authority, opportunityId: timedOut, db, request: async (input, init) => {
      if (new URL(String(input)).pathname === "/graphql") throw new DOMException("Synthetic timeout", "TimeoutError");
      return transport(input, init);
    } });
    const timedExecution = (await pg.query("select * from opportunity_business_enrichments where opportunity_id=$1", [timedOut])).rows[0];
    assert.ok(timedExecution.published_at); assert.equal(timedExecution.outcome, "partial");
    assert.ok((await pg.query("select diagnostic from opportunity_middesk_responses where acquisition_id=$1 and surface='graphql'", [timedExecution.id])).rows.some((r: { diagnostic: string }) => r.diagnostic === "request_timeout"));
    // Permanent errors are isolated and suppressed in the real claim/selector.
    // A successful minimal People query can publish despite rich-risk failures.
    const isolated = await opportunity();
    await pg.query("update opportunities set working_state='{\"ownerDefaultsVersion\":2,\"fields\":{}}'::jsonb where id=$1", [isolated]);
    let policyCalls = 0, riskCalls = 0, allCalls = 0, invalid = true;
    const isolatedTransport: typeof fetch = async (input, init) => {
      allCalls++;
      if (new URL(String(input)).pathname === "/graphql") {
        const { query, variables } = JSON.parse(String(init?.body));
        if (query.includes("policyResults(first:")) {
          policyCalls++;
          if (invalid) return Response.json({ errors: [{ message: "Field 'businessId' doesn't exist on type 'PolicyResultConnection'", extensions: { code: "undefinedField" } }] });
        }
        if (query.includes("people(first:") && query.includes("kyc")) {
          riskCalls++;
          if (invalid) return Response.json({ errors: [{ extensions: { code: "GRAPHQL_VALIDATION_FAILED" } }] }, { status: 400 });
        }
        if (query.includes("people(first:") && !query.includes("kyc")) return Response.json({ data: { business: { id: variables.id, people: {
          nodes: [{ id: "first", name: "Alex B. Sample", titles: [{ title: "Manager" }] }, { id: "second", name: "Sam Other", titles: [{ title: "Director" }] }],
          pageInfo: { hasNextPage: false, endCursor: null },
        } } } });
      }
      return transport(input, init);
    };
    await checkBusinessEnrichment({ authority, opportunityId: isolated, db, request: isolatedTransport });
    const isolatedExecution = (await pg.query("select * from opportunity_business_enrichments where opportunity_id=$1", [isolated])).rows[0];
    let isolatedAcquisition = (await pg.query("select * from opportunity_middesk_acquisitions where opportunity_id=$1", [isolated])).rows[0];
    assert.equal(isolatedAcquisition.query_version, 2); assert.equal(isolatedAcquisition.status, "partial");
    assert.equal(isolatedAcquisition.progress.businessCore, true);
    assert.notEqual(isolatedAcquisition.progress.business, true, "Core success cannot complete the aggregate Business read");
    assert.equal(isolatedAcquisition.progress.connections.peopleCore.complete, true);
    assert.equal(isolatedAcquisition.progress.invalidQueries.policyResults.hash, stageHash("policyResults"));
    assert.equal(isolatedAcquisition.progress.invalidQueries.people.hash, stageHash("people"));
    assert.equal(await publishAvailableOpportunityValues({ authority, opportunityId: isolated, db }), true);
    const firstWorking = (await pg.query("select working_state from opportunities where id=$1", [isolated])).rows[0].working_state;
    const firstFields = parseOpportunityWorkingState(firstWorking).fields;
    assert.deepEqual([firstFields.owner_first_name?.current.value, firstFields.owner_last_name?.current.value, firstFields.owner_title?.current.value], ["Alex B.", "Sample", "Manager"]);
    await pg.query("update opportunity_business_enrichments set next_check_at=now()-interval '1 second' where id=$1", [isolatedExecution.id]);
    const beforeInvalidRetry = allCalls;
    await reconcileOpportunityProviders({ opportunityId: isolated, db, request: isolatedTransport });
    await checkBusinessEnrichment({ authority, opportunityId: isolated, reconcileExecutionId: isolatedExecution.id, db, request: isolatedTransport });
    assert.equal(allCalls, beforeInvalidRetry, "Cron and direct native claims cannot repeat unchanged invalid requests");
    // Simulate the prior retained fingerprint. Corrected documents resume, and
    // retained response rows and the original publication remain immutable.
    const responseBaseline = (await pg.query("select id,body,request from opportunity_middesk_responses where acquisition_id=$1 order by id", [isolatedExecution.id])).rows;
    await pg.query("update opportunity_middesk_acquisitions set progress=jsonb_set(jsonb_set(progress,'{invalidQueries,people,hash}','\"previous-query\"'),'{invalidQueries,policyResults,hash}','\"previous-query\"') where id=$1", [isolatedExecution.id]);
    invalid = false;
    await reconcileOpportunityProviders({ opportunityId: isolated, db, request: isolatedTransport });
    isolatedAcquisition = (await pg.query("select * from opportunity_middesk_acquisitions where opportunity_id=$1", [isolated])).rows[0];
    assert.equal(isolatedAcquisition.status, "complete"); assert.equal(policyCalls, 2); assert.equal(riskCalls, 2);
    assert.deepEqual((await pg.query("select working_state from opportunities where id=$1", [isolated])).rows[0].working_state, firstWorking);
    assert.deepEqual((await pg.query("select evidence from opportunity_business_enrichments where id=$1", [isolatedExecution.id])).rows[0].evidence, isolatedExecution.evidence);
    for (const response of responseBaseline) assert.deepEqual((await pg.query("select id,body,request from opportunity_middesk_responses where id=$1", [response.id])).rows[0], response);
    // Compare SQL and request-loop decisions on genuine old/new progress shapes,
    // including completion-only crash recovery, not merely matching source text.
    for (const progress of [{}, { business: true, connections: { people: { complete: true, after: "old-cursor" } } },
      isolatedAcquisition.progress,
      { ...isolatedAcquisition.progress, business: false, connections: { ...isolatedAcquisition.progress.connections, policyResults: { complete: false, after: "policy-page" } }, invalidQueries: { policyResults: { hash: stageHash("policyResults") } } },
    ]) {
      const statement = sql`select ${acquisitionWorkSql(sql`a`)} as work from (select 'partial' as status, ${JSON.stringify(progress)}::jsonb as progress) a`;
      const q = dialect.sqlToQuery(statement), actual = (await pg.query(q.sql, q.params)).rows[0].work;
      const expected = snapshotStages.every(stage => stageComplete(progress, stage)) || snapshotStages.some(stage => !stageComplete(progress, stage) && !stageBlocked(progress, stage));
      assert.equal(actual, expected);
    }
    // An acknowledged progress write with a lost response stops this attempt;
    // a later claim reads that persisted progress and completes without replay.
    const lostState = await opportunity(); let ackLost = false, callsAfterLoss = 0;
    const stateDb = { execute: async (statement: SQL) => {
      const q = dialect.sqlToQuery(statement), result = await pg.query(q.sql, q.params);
      if (!ackLost && q.sql.includes("update opportunity_middesk_acquisitions set progress =") && q.params.some(p => typeof p === "string" && p.includes('"businessCore":true'))) {
        ackLost = true; throw new Error("Synthetic committed state acknowledgement lost");
      }
      return result;
    } } as OpportunityDb;
    await checkBusinessEnrichment({ authority, opportunityId: lostState, db: stateDb, request: async (input, init) => { if (ackLost) callsAfterLoss++; return transport(input, init); } });
    assert.equal(ackLost, true); assert.equal(callsAfterLoss, 0);
    const afterLoss = (await pg.query("select * from opportunity_business_enrichments where opportunity_id=$1", [lostState])).rows[0];
    assert.equal(afterLoss.published_at, null);
    await pg.query("update opportunity_business_enrichments set next_check_at=now()-interval '1 second' where id=$1", [afterLoss.id]);
    await checkBusinessEnrichment({ authority, opportunityId: lostState, reconcileExecutionId: afterLoss.id, db, request: transport });
    assert.equal((await pg.query("select status from opportunity_middesk_acquisitions where id=$1", [afterLoss.id])).rows[0].status, "complete");
    console.log("PASS native Business acquisition: pinned partial/complete evidence, storage-only recovery, lost-claim no-POST, revoked acknowledgement, canonical immutability, stale-check/archive fencing and timeout outcomes (ephemeral SQL).");
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in prior)) delete process.env[key];
    Object.assign(process.env, prior); await pg.close();
  }
}
main().catch(error => { console.error(error instanceof assert.AssertionError ? error : "Local snapshot SQL proof failed"); process.exitCode = 1; });
