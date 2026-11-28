import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApplicationEntryCore } from "@/modules/applications/new-application-entry-core";
import { applicationEntryQuery, applicationStartStorageKey, readApplicationStartIntent, validateApplicationEntryName } from "@/modules/applications/new-application-entry";
import { fullStandardInitialDraft, createFullStandardDraftForContext, type FullStandardDraftWriteDb } from "@/modules/applications/full-standard-draft-write";
import { applicationStartReference } from "@/modules/applications/application-start-operation";

async function main() {
  assert.deepEqual(applicationEntryQuery({ name: "  Example LLC  ", signature: "required" }), { name: "Example LLC", signature: true });
  assert.equal(applicationEntryQuery({ name: "x".repeat(130) }).name.length, 120);
  assert.deepEqual(applicationEntryQuery({ name: ["one", "two"], signature: ["required"] }), { name: "", signature: false });
  for (const value of [undefined, null, {}, 12, "", "   "]) assert.ok(validateApplicationEntryName(value).error);
  assert.deepEqual(validateApplicationEntryName("  Example LLC  "), { value: "Example LLC", error: null });

  const intent = { operationId: randomUUID(), name: "Example LLC", signature: true };
  assert.deepEqual(readApplicationStartIntent(JSON.stringify(intent)), intent);
  assert.equal(readApplicationStartIntent(null), null);
  for (const value of ["{", "null", "{}", JSON.stringify({ ...intent, complete: true }), JSON.stringify({ ...intent, signature: "required" })]) {
    assert.throws(() => readApplicationStartIntent(value));
  }
  assert.notEqual(applicationStartStorageKey("org1", "user"), applicationStartStorageKey("org2", "user"));
  assert.notEqual(applicationStartStorageKey("org", "user1"), applicationStartStorageKey("org", "user2"));
  assert.equal(applicationStartReference(intent.operationId, "internal:user"), applicationStartReference(intent.operationId.toUpperCase(), "internal:user"));
  assert.throws(() => applicationStartReference("bad", "internal:user"));

  // Exercise the real orchestrator with a controlled durable-boundary substitute.
  // This proves ordering/recovery decisions, not Postgres transactions or locking.
  let id: string | null = null, acquired = false, creates = 0, acquisitions = 0, links = 0;
  let fail: "before" | "create-response" | "signature-before" | "signature-response" | "link-before" | "link-response" | null = "before";
  const actions = {
    async ensureLink(applicationId: string) {
      assert.equal(applicationId, id);
      if (fail === "link-before") return { error: "unavailable", publicPath: null };
      if (!links) links++;
      if (fail === "link-response") throw new Error("link committed; response lost");
      return { error: null, publicPath: "/forms/packet/same-link" };
    },
    async create(input: { signatureRequired: boolean; startOperationId: string; legalBusinessName: string }) {
      assert.equal(input.signatureRequired, false);
      assert.equal(input.startOperationId, intent.operationId);
      assert.equal(input.legalBusinessName, intent.name);
      if (fail === "before") throw new Error("before commit");
      if (!id) { id = randomUUID(); creates++; }
      if (fail === "create-response") throw new Error("response lost after commit");
      return { applicationId: id, error: null, signatureAcquired: acquired };
    },
    async addSignature(applicationId: string) {
      assert.equal(applicationId, id);
      if (fail === "signature-before") return { error: "Signature unavailable" };
      if (!acquired) { acquired = true; acquisitions++; }
      if (fail === "signature-response") throw new Error("signature committed; response lost");
      return { error: null };
    },
  };
  assert.ok((await createApplicationEntryCore({ ...intent, name: " " }, actions)).error);
  assert.ok((await createApplicationEntryCore({ ...intent, signature: "required" as unknown as boolean }, actions)).error);
  assert.equal(creates, 0);
  assert.equal((await createApplicationEntryCore(intent, actions)).applicationId, null);
  fail = "create-response";
  assert.equal((await createApplicationEntryCore(intent, actions)).applicationId, null);
  assert.equal(creates, 1);
  fail = "signature-before";
  const partial = await createApplicationEntryCore(intent, actions);
  assert.equal(partial.applicationId, id);
  assert.ok(partial.error);
  fail = "signature-response";
  assert.equal((await createApplicationEntryCore(intent, actions)).applicationId, id);
  // A replay after a successful but unacknowledged acquisition must not call Add
  // Signature again (the record may have progressed beyond its eligibility).
  fail = "signature-before";
  assert.deepEqual(await createApplicationEntryCore(intent, actions), { applicationId: id, error: null });
  assert.equal(creates, 1);
  assert.equal(acquisitions, 1);
  assert.deepEqual(await createApplicationEntryCore({ ...intent, signature: false }, actions), { applicationId: id, error: null });
  assert.equal(acquired, true, "unsigned intent never reverses acquisition");
  for (const failure of ["link-before", "link-response"] as const) {
    fail = failure;
    const result = await createApplicationEntryCore(intent, actions);
    assert.equal(result.applicationId, id);
    assert.ok(result.error);
  }
  fail = null;
  assert.deepEqual(await createApplicationEntryCore(intent, actions), { applicationId: id, error: null });
  assert.equal(creates, 1);
  assert.equal(links, 1);
  assert.equal(acquisitions, 1);

  // Exercise the actual writer's receipt interpretation and insert-only name
  // seeding. The controlled adapter does not claim SQL/concurrency proof.
  let inserted: Record<string, unknown> = {};
  let receipt: Record<string, unknown> = { id: randomUUID(), archivedAt: null, signatureRequired: false, signatureAddedAt: null, signatureAddedByUserId: null };
  let batches = 0;
  const selection = { from: () => selection, innerJoin: () => selection, where: async () => [receipt] };
  const database = {
    insert: () => ({ values: (value: Record<string, unknown>) => { inserted = value; return { onConflictDoNothing: () => ({}) }; } }),
    execute: () => ({}), batch: async () => { batches++; }, select: () => selection,
  } as unknown as FullStandardDraftWriteDb;
  const writerInput = { organizationId: randomUUID(), userId: randomUUID(), signatureRequired: false, startOperationId: randomUUID(), legalBusinessName: "  Original LLC  ", db: database };
  assert.ok((await createFullStandardDraftForContext({ ...writerInput, legalBusinessName: " " })).error);
  assert.equal(batches, 0);
  assert.equal((await createFullStandardDraftForContext(writerInput)).applicationId, receipt.id);
  assert.deepEqual(inserted.draftData, fullStandardInitialDraft({ business: { legalName: "Original LLC" } }));
  receipt = { ...receipt, signatureRequired: true };
  assert.equal((await createFullStandardDraftForContext(writerInput)).applicationId, null, "bare fixture flag is not acquisition authority");
  receipt = { ...receipt, signatureAddedAt: new Date(), signatureAddedByUserId: writerInput.userId };
  assert.deepEqual(await createFullStandardDraftForContext(writerInput), { applicationId: receipt.id, error: null, signatureAcquired: true });
  receipt = { ...receipt, archivedAt: new Date() };
  assert.equal((await createFullStandardDraftForContext(writerInput)).applicationId, null);
  console.log("Application entry validation, orchestration, partial-response recovery, and receipt interpretation passed (controlled adapters; no persistent DB writes).");
}
void main();
