import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { writeApplicationNote } from "@/modules/applications/notes";
import type { OpportunityDb } from "@/modules/opportunities/queries";
import type { OpportunityNote } from "@/modules/opportunities/note-view";

const actor = { userId: randomUUID(), organizationId: randomUUID() };
const applicationId = randomUUID();
const input = { id: randomUUID(), body: "  Original\napplication note  " };
const original: OpportunityNote = { id: input.id, body: input.body.trim(), author: "Original author", createdByUserId: actor.userId, createdAt: "2026-10-13T12:34:56.123456+00:00" };
const dialect = new PgDialect();
async function exercise({ writeThrows = false, readThrows = false, visible = true, note = original as OpportunityNote | null } = {}) {
  const queries: ReturnType<typeof dialect.sqlToQuery>[] = [];
  const db = { execute: async (query: SQL) => {
    queries.push(dialect.sqlToQuery(query));
    if (queries.length === 1) {
      if (writeThrows) throw Error("Response lost");
      return { rows: [] };
    }
    if (readThrows) throw Error("Recovery unavailable");
    return { rows: visible ? [{ note }] : [] };
  } } as unknown as OpportunityDb;
  return { result: await writeApplicationNote({ actor, applicationId, input, db }), queries };
}
async function main() {
  const first = await exercise();
  assert.deepEqual(first.result, { ok: true, note: original, editable: true });
  assert.deepEqual((await exercise({ writeThrows: true })).result, first.result, "Response loss returns the original row, not a replacement attribution/time");
  for (const setup of [{ readThrows: true }, { writeThrows: true, note: null }]) {
    const { result } = await exercise(setup);
    assert.equal(!result.ok && result.error, "unconfirmed");
  }
  for (const setup of [{ visible: false }, { note: null }, { writeThrows: true, visible: false }]) {
    const { result } = await exercise(setup);
    assert.equal(!result.ok && result.error, "denied");
  }
  const [write, read] = first.queries;
  assert.match(write.sql, /for share[\s\S]*for update of application/);
  assert.match(write.sql, /membership.status = 'active'/);
  assert.match(write.sql, /membership.role = 'admin' or \(application.archived_at is null and/);
  assert.match(write.sql, /application.owner_user_id[\s\S]*application.assignee_user_id/);
  assert.match(write.sql, /on conflict \(id\) do nothing/);
  assert.match(write.sql, /update applications[\s\S]*from inserted/);
  assert.doesNotMatch(write.sql, /on conflict.*do update|update application_notes|insert into .*history|revision\s*=/);
  assert.match(read.sql, /note.application_id = application.id/);
  assert.match(read.sql, /note.organization_id = application.organization_id/);
  assert.match(read.sql, /note.created_by_user_id = \$\d+::uuid and note.body =/);
  assert.match(read.sql, /application.organization_id = \$\d+::uuid/);
  assert.match(read.sql, /membership.status = 'active'/);
  assert.match(read.sql, /membership.role = 'admin' or \(application.archived_at is null/);
  for (const query of [write, read]) for (const value of [actor.organizationId, actor.userId, applicationId, input.id, original.body]) assert.ok(query.params.includes(value));
  const noDb = { execute: async () => { throw Error("Validation must not query"); } } as unknown as OpportunityDb;
  for (const invalid of [{ ...input, id: "bad" }, { ...input, body: " " }, { ...input, body: "x".repeat(2001) }]) {
    const result = await writeApplicationNote({ actor, applicationId, input: invalid, db: noDb });
    assert.equal(!result.ok && result.error, "invalid");
  }
  console.log("PASS: actual Application writer orchestration, ambiguous recovery, payload/actor/source binding, membership/archive predicates and insert-only recency. Simulated SQL responses; real database concurrency remains Profile 3.");
}
void main();
