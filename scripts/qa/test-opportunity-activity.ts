import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { projectOpportunityActivity, type OpportunityActivityReceipt } from "@/modules/opportunities/activity";
import { readOpportunityActivity } from "@/modules/opportunities/activity-read";
import { opportunityActivitySource } from "@/modules/applications/opportunity-activity-source";
import { mergeWorkspaceActivitySources } from "@/modules/activity/read-model";
import type { OpportunityDb } from "@/modules/opportunities/queries";

// Author proof: real projectors and compiled reader SQL, simulated DB results.
// No producer/persistence changes. Existing unique domain IDs, immutable settlement
// and source links own retry/concurrency behavior; Profile 3 must prove those
// actual operations and denied reads on synthetic non-Production records.
const actor = { organizationId: "org-a", userId: "viewer" };
const receipt: OpportunityActivityReceipt = {
  sourceType: "opportunity_created", sourceId: "opportunity-a", opportunityId: "opportunity-a",
  occurredAt: "2026-10-13T08:00:00Z", actorUserId: "original-creator", actorName: "Original creator",
  intakeSource: "internal_manual", recordLabel: "Example business", outcome: null,
};
const created = projectOpportunityActivity(receipt);
assert.equal(created.id, "opportunity_created:opportunity-a");
assert.equal(created.actorDisplay, "Original creator");
assert.equal(created.destination, "/opportunities/opportunity-a");
assert.match(created.activityLabel, /Created in Two of Swords/);
assert.equal(projectOpportunityActivity({ ...receipt, actorName: null }).actorDisplay, "Former user");
const website = projectOpportunityActivity({ ...receipt, actorUserId: null, actorName: null, intakeSource: "payline_website" });
assert.equal(website.actorKind, "payline");
assert.equal(website.actorDisplay, "Two of Swords lead form");
assert.match(website.activityLabel, /Two of Swords lead form/);
assert.equal(projectOpportunityActivity({ ...receipt, actorUserId: null, actorName: null, intakeSource: "unknown" }).actorKind, "unknown");
const settlements = ["completed", "partial", "no_result", "failed"].map(outcome => projectOpportunityActivity({
  ...receipt, sourceType: "opportunity_enrichment_settled", sourceId: "execution-a", outcome,
  occurredAt: "2026-10-13T09:00:00Z", actorUserId: null, actorName: null,
}));
assert.equal(new Set(settlements.map(row => row.activityLabel)).size, 4);
assert.deepEqual(settlements.map(row => row.result), ["success", null, null, "failure"]);
assert(settlements.every(row => row.id === "opportunity_enrichment_settled:execution-a" && row.actorDisplay === "Two of Swords"));
assert.match(settlements[1].activityLabel, /partial results/);
assert.match(settlements[2].activityLabel, /no usable results/);
const noteReceipt = { ...receipt, sourceType: "note_added" as const, sourceId: "original-note", actorName: "Original author", actorUserId: "author" };
const note = projectOpportunityActivity({ ...noteReceipt, body: "NOTE_BODY_SECRET", evidence: "PROVIDER_SECRET", ownerUserId: "NOT_THE_ACTOR" } as OpportunityActivityReceipt);
assert.equal(note.id, "note_added:original-note");
assert.equal(note.actorDisplay, "Original author");
assert.equal(note.occurredAt, created.occurredAt);
assert.doesNotMatch(JSON.stringify(note), /SECRET|NOT_THE_ACTOR|body|evidence/);
const materialized = projectOpportunityActivity({ ...receipt, sourceType: "application_created", sourceId: "application-a", applicationAccessible: true, actorUserId: "materializer", actorName: "Actual materializer" });
assert.equal(materialized.id, "application_created:application-a");
assert.equal(materialized.actorDisplay, "Actual materializer");
assert.equal(materialized.destination, "/applications/application-a");
assert.equal(materialized.recordKey, "application:application-a");
const inaccessible = projectOpportunityActivity({ ...receipt, sourceType: "application_created", sourceId: "application-a", actorName: "Actual materializer", applicationAccessible: false });
assert.equal(inaccessible.destination, null);
assert.equal(inaccessible.id, materialized.id);
assert.equal(inaccessible.actorDisplay, materialized.actorDisplay);
assert.equal(inaccessible.occurredAt, materialized.occurredAt);
const merged = mergeWorkspaceActivitySources([[created, note], [settlements[1]]]);
assert.equal(merged.rows[0].id, settlements[1].id);
assert.equal(new Set(merged.rows.map(row => row.id)).size, 3);
assert.deepEqual(mergeWorkspaceActivitySources([[note, created], [settlements[1]]]), merged);

async function main() {
  const dialect = new PgDialect();
  const queries: ReturnType<PgDialect["sqlToQuery"]>[] = [];
  let rows: OpportunityActivityReceipt[] = [receipt, noteReceipt];
  const db = { execute: async (query: SQL) => { queries.push(dialect.sqlToQuery(query)); return { rows }; } } as unknown as OpportunityDb;
  const first = await readOpportunityActivity(actor, {}, db);
  assert.deepEqual(await readOpportunityActivity(actor, {}, db), first, "Repeated passive reads retain original IDs, actors and dates");
  rows = [];
  assert.deepEqual(await readOpportunityActivity(actor, { opportunityId: "opportunity-a" }, db), []);
  const global = queries[0].sql;
  const detail = queries.at(-1)!.sql;
  for (const query of [global, detail]) {
    assert.match(query, /opportunity.organization_id = \$\d+/);
    assert.match(query, /membership.organization_id = opportunity.organization_id/);
    assert.match(query, /membership.user_id = \$\d+[\s\S]*membership.status = 'active'/);
    assert.match(query, /membership.role = 'admin'[\s\S]*opportunity.owner_user_id = membership.user_id[\s\S]*opportunity.assignee_user_id = membership.user_id/);
    assert.match(query, /be.opportunity_id = o.id and be.organization_id = o.organization_id/);
    assert.match(query, /o.research_settled_at is not null\s+and \(be.outcome = 'failed' or \(be.published_at is not null and be.outcome in \('completed', 'partial', 'no_result'\)\)\)/);
    assert.match(query, /o.research_settled_at, null::uuid/);
    assert.match(query, /left join users author on author.id = event.actor_id/);
    assert.doesNotMatch(query, /\b(insert|update|delete)\b|checked_at|started_at|updated_at|diagnostic|\.evidence|\.body|author.*status/i);
    assert.doesNotMatch(query, /opportunity.archived_at is null|opportunity.linked_application_id is null/);
  }
  assert.match(global, /note.opportunity_id = o.id and note.organization_id = o.organization_id/);
  assert.doesNotMatch(global, /select 'application_created'/, "Global materialization must use the existing Application-created reader only");
  assert.match(global, /order by event.occurred_at desc, event.kind, event.source_id\s+limit/);
  assert.equal(queries[0].params.at(-1), 501);
  assert.match(detail, /application.id = o.linked_application_id and application.organization_id = o.organization_id/);
  assert.match(detail, /application.created_at,\s+application.created_by_user_id/);
  assert.match(detail, /membership.organization_id = application.organization_id[\s\S]*membership.status = 'active'[\s\S]*membership.role = 'admin' or \(application.archived_at is null[\s\S]*application.owner_user_id[\s\S]*application.assignee_user_id/);
  assert.doesNotMatch(detail, /where exists|limit|select 'note_added'/, "Record history retains all lifecycle events; Notes keeps its existing reader");
  const source = opportunityActivitySource(actor);
  const exists = dialect.sqlToQuery(source.fromOpportunity);
  const destination = dialect.sqlToQuery(source.activityOpportunityId);
  assert.match(exists.sql, /opportunity.linked_application_id = "applications"."id"[\s\S]*opportunity.organization_id = "applications"."organization_id"/);
  assert.match(destination.sql, /membership.status = 'active'[\s\S]*opportunity.owner_user_id[\s\S]*opportunity.assignee_user_id/);
  assert(destination.params.includes(actor.userId) && destination.params.includes(actor.organizationId));
  assert.doesNotMatch(exists.sql, /membership/, "Application-scoped link existence does not grant access to source contents");
  const reader = readFileSync("modules/activity/read-model.ts", "utf8");
  const creation = reader.slice(reader.indexOf("async function listApplicationCreatedActivity"), reader.indexOf("async function listApplicationSubmittedActivity"));
  assert.match(creation, /getApplicationDirectVisibilityWhere\(appContext\)/);
  assert.match(creation, /sourceId: applications.id/);
  assert.match(creation, /occurredAt: applications.createdAt/);
  assert.match(creation, /actorUserId: applications.createdByUserId/);
  assert.equal((reader.match(/listApplicationCreatedActivity\(appContext\)/g) ?? []).length, 1);
  console.log("PASS: Opportunity Activity metadata, qualified outcomes, stable identities/chronology and compiled permission/settlement predicates. Simulated DB; live isolation and writer/retry proof remain Thread B Profile 3.");
}
void main();
