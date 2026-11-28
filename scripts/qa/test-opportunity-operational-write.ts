import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { writeOpportunityOperation } from "@/modules/opportunities/operational-write";
import type { OpportunityDb } from "@/modules/opportunities/queries";

// Author-side statement inspection only. This does not simulate Postgres locks,
// enforce schema, or establish durable authorization/concurrency correctness.
const actor = { organizationId: randomUUID(), userId: randomUUID() };
const opportunityId = randomUUID();
const dialect = new PgDialect();
const queries: { sql: string; params: unknown[] }[] = [];
const db = { execute: async (query: SQL) => {
  queries.push(dialect.sqlToQuery(query));
  return { rows: [{ eligible: true, changed: true }] };
} } as unknown as OpportunityDb;
async function main() {
  for (const change of [
    { kind: "status", status: "Closed", reason: "Not a fit" },
    { kind: "status", status: "Researching" },
    { kind: "waiting", waiting: "None" },
    { kind: "owner", userId: null },
    { kind: "assignee", userId: randomUUID() },
    { kind: "archive" }
  ]) {
    assert.deepEqual(await writeOpportunityOperation({ actor, opportunityId, input: { expectedRevision: 4, change }, db }), { ok: true, changed: true });
    const query = queries.at(-1)!;
    assert.match(query.sql, /for share/); assert.match(query.sql, /for update of opportunity/);
    assert.match(query.sql, /opportunity\.operational_revision = \$/);
    assert.match(query.sql, /membership\.role = 'admin'/);
    const update = query.sql.slice(query.sql.indexOf("update opportunities"));
    assert.ok(!/intake|working_state|working_revision|delete|insert/i.test(update));
    assert.match(update, /updated_at = greatest/);
    assert.ok(query.params.includes(actor.organizationId)); assert.ok(query.params.includes(actor.userId));
  }
  const count = queries.length;
  assert.equal((await writeOpportunityOperation({ actor, opportunityId, input: { expectedRevision: 4, change: { kind: "status", status: "Application created" } }, db })).ok, false);
  assert.equal(queries.length, count, "System-only input cannot reach SQL");
  const lostDb = { execute: async () => { throw new Error("response lost"); } } as unknown as OpportunityDb;
  assert.deepEqual(await writeOpportunityOperation({ actor, opportunityId, input: { expectedRevision: 4, change: { kind: "archive" } }, db: lostDb }), { ok: false, error: "unconfirmed", message: "Couldn’t confirm the change. Reload the queue to check its current state." });
  const deniedDb = { execute: async () => ({ rows: [{ eligible: false, changed: false }] }) } as unknown as OpportunityDb;
  const denied = await writeOpportunityOperation({ actor, opportunityId, input: { expectedRevision: 4, change: { kind: "owner", userId: null } }, db: deniedDb });
  assert.equal(denied.ok, false);
  console.log("PASS: actual writer statement construction, independent revision predicate, operational-only column whitelist, system-state rejection, denied/uncertain outcomes. No database execution proof claimed.");
}
void main();
