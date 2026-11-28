import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { PgDialect, getTableConfig } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { applicationNotes } from "@/db/schema";
import { validateNoteBody } from "@/modules/applications/note-body";
import { applicationNoteSource } from "@/modules/applications/note-source";
import { writeOpportunityNote, readOpportunityNotes, countOpportunityNotes } from "@/modules/opportunities/notes";
import type { OpportunityDb } from "@/modules/opportunities/queries";
import type { OpportunityNote } from "@/modules/opportunities/note-view";

const actor = { userId: randomUUID(), organizationId: randomUUID() };
const opportunityId = randomUUID(), noteId = randomUUID();
const input = { id: noteId, body: "  Original context\nSecond line  " };
const original: OpportunityNote = { id: noteId, body: input.body.trim(), createdByUserId: actor.userId, author: "Original author", createdAt: "2026-09-25T12:34:56.123456+00:00" };
const dialect = new PgDialect();
const compile = (query: SQL) => dialect.sqlToQuery(query);

assert.equal(validateNoteBody(" \n ").error, "Add a note before saving.");
assert.equal(validateNoteBody(null).body, null);
assert.equal(validateNoteBody("x".repeat(2001)).body, null);
assert.equal(validateNoteBody("x".repeat(2000)).error, null);
assert.equal(validateNoteBody(input.body).body, original.body);

// Actual writer, simulated SQL responses. This proves orchestration and payload
// binding, not PostgreSQL locks, constraint enforcement or concurrent execution.
async function exercise({ writeThrows = false, readThrows = false, visible = true, editable = true, saved = original as OpportunityNote | null } = {}) {
  const commands: ReturnType<typeof compile>[] = [];
  const db = {
    execute: async (query: SQL) => {
      commands.push(compile(query));
      if (commands.length === 1) {
        if (writeThrows) throw new Error("Transport unavailable");
        return { rows: [] };
      }
      if (readThrows) throw new Error("Reconciliation unavailable");
      return { rows: visible ? [{ editable, note: saved }] : [] };
    },
  } as unknown as OpportunityDb;
  return { result: await writeOpportunityNote({ actor, opportunityId, input, db }), commands };
}

async function main() {
  const first = await exercise();
  assert.deepEqual(first.result, { ok: true, note: original, editable: true });
  const retry = await exercise({ writeThrows: true, editable: false });
  assert.deepEqual(retry.result, { ok: true, note: original, editable: false }, "Recover original save after a lost response and materialization");
  for (const writeThrows of [false, true]) {
    const frozen = await exercise({ saved: null, editable: false, writeThrows });
    assert.equal(!frozen.result.ok && frozen.result.error, "read_only");
    const denied = await exercise({ visible: false, writeThrows });
    assert.equal(!denied.result.ok && denied.result.error, "denied");
  }
  for (const options of [{ writeThrows: true, saved: null }, { readThrows: true }]) {
    const unknown = await exercise(options);
    assert.equal(!unknown.result.ok && unknown.result.error, "unconfirmed");
  }
  const conflict = await exercise({ saved: null });
  assert.equal(!conflict.result.ok && conflict.result.error, "denied", "A mismatched UUID is not a successful save");
  const [write, recovery] = first.commands;
  assert.match(write.sql, /for share[\s\S]*for update of opportunity/);
  assert.match(write.sql, /membership.status = 'active'/);
  assert.match(write.sql, /membership.role = 'admin'.*owner_user_id.*assignee_user_id/);
  assert.match(write.sql, /linked_application_id is null/);
  assert.match(write.sql, /on conflict \(id\) do nothing/);
  assert.match(write.sql, /from inserted where opportunity.id = inserted.opportunity_id/);
  assert.doesNotMatch(write.sql, /working_state\s*=|revision\s*=|insert into applications\b|application_id\s*=/);
  assert.ok(write.params.includes(input.id) && write.params.includes(original.body));
  assert.match(recovery.sql, /note.opportunity_id = opportunity.id/);
  assert.match(recovery.sql, /note.organization_id = opportunity.organization_id/);
  assert.match(recovery.sql, /note.created_by_user_id = \$\d+::uuid and note.body =/);
  assert.ok(recovery.params.includes(actor.userId) && recovery.params.includes(original.body));
  assert.match(recovery.sql, /membership.status = 'active'/);
  let queried = false;
  const noDb = { execute: async () => { queried = true; throw new Error("Must not query"); } } as unknown as OpportunityDb;
  for (const bad of [{ ...input, body: " " }, { ...input, body: "x".repeat(2001) }, { ...input, id: "invalid" }]) {
    assert.equal((await writeOpportunityNote({ actor, opportunityId, input: bad, db: noDb })).ok, false);
  }
  assert.equal(queried, false);

  const reads: ReturnType<typeof compile>[] = [];
  const readDb = { execute: async (query: SQL) => { reads.push(compile(query)); return { rows: reads.length === 1 ? [original] : [{ count: 1 }] }; } } as unknown as OpportunityDb;
  assert.deepEqual(await readOpportunityNotes(actor, opportunityId, readDb), [original]);
  assert.equal(await countOpportunityNotes(actor, opportunityId, readDb), 1);
  for (const read of reads) {
    assert.match(read.sql, /note.opportunity_id = opportunity.id and note.organization_id = opportunity.organization_id/);
    assert.match(read.sql, /membership.status = 'active'/);
    assert.doesNotMatch(read.sql, /archived_at is null/);
  }
  assert.match(reads[0].sql, /order by note.created_at desc, note.id desc/);
  const source = compile(applicationNoteSource).sql;
  assert.match(source, /"application_notes"\."application_id" = "applications"\."id"/);
  assert.match(source, /exists \([\s\S]*note_opportunity.linked_application_id = "applications"\."id"/);
  assert.match(source, /note_opportunity.organization_id = "applications"\."organization_id"/);
  assert.doesNotMatch(source, /owner_user_id|assignee_user_id/, "Application readers must use their own access rules, not inherited Opportunity access");

  const config = getTableConfig(applicationNotes);
  assert.equal(config.columns.find((column) => column.name === "application_id")?.notNull, false);
  assert.equal(config.columns.find((column) => column.name === "opportunity_id")?.notNull, false);
  assert.equal(config.columns.find((column) => column.name === "merchant_id")?.notNull, false);
  assert.match(compile(config.checks.find((check) => check.name === "application_notes_one_source_check")!.value).sql, /num_nonnulls\("application_notes"\."application_id", "application_notes"\."opportunity_id", "application_notes"\."merchant_id"\) = 1/);
  const foreign = config.foreignKeys.find((key) => key.getName() === "application_notes_opportunity_scope_fk")!.reference();
  assert.deepEqual(foreign.columns.map((column) => column.name), ["opportunity_id", "organization_id"]);
  assert.deepEqual(foreign.foreignColumns.map((column) => column.name), ["id", "organization_id"]);
  const migration = readFileSync("db/migrations/0051_overconfident_banshee.sql", "utf8");
  assert.ok(migration.indexOf('CREATE UNIQUE INDEX "opportunities_id_organization_idx"') < migration.indexOf('ADD CONSTRAINT "application_notes_opportunity_scope_fk"'), "Referenced tenant key must exist before FK creation");
  assert.doesNotMatch(migration, /INSERT INTO|UPDATE\s+"application_notes"|DELETE FROM/i);
  console.log("PASS: Notes validation, actual writer/recovery orchestration, source/actor/body binding, read predicates, schema shape and migration ordering. Simulated DB only; Profile 4 remains pending.");
}
void main();
