import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { level2Fixture } from "./application-level2-fixture";
import { PgDialect } from "drizzle-orm/pg-core";
import { DEFAULT_FISERV_SETUP } from "@/modules/applications/fiserv-setup";
const require = createRequire(import.meta.url);
require.cache[require.resolve("server-only")] = {
  exports: {},
} as NodeJS.Module;
let writable = true;
let signed = false;
let archived = false;
let denied = false;
let result: Record<string, unknown> = { error: null };
const calls: { kind: string; input: Record<string, unknown> }[] = [];
const application = {
  ...level2Fixture,
  detailSections: level2Fixture.rows,
  completionLinkLabel: "",
  completionLinkUnavailable: true,
};
require.cache[
  require.resolve("@/modules/applications/application-detail-data")
] = {
  exports: {
    loadApplicationDetail: async () => {
      if (denied) throw new Error("Application not found");
      return {
        application: {
          ...application,
          canEditApplicationAnswers: writable,
          signedInputsLocked: signed,
          archivedAt: archived ? new Date() : null,
        },
      };
    },
  },
} as NodeJS.Module;
require.cache[require.resolve("@/modules/applications/actions")] = {
  exports: Object.fromEntries(
    [
      ["updateStandardPreApplicationDraftSection", "answers"],
      ["updateApplicationFiservPricing", "pricing"],
      ["updateApplicationFiservEquipment", "equipment"],
    ].map(([name, kind]) => [
      name,
      async (input: Record<string, unknown>) => {
        calls.push({ kind, input });
        return result;
      },
    ]),
  ),
} as NodeJS.Module;
async function main() {
  const {
    saveApplicationLevel2Section: save,
  } = require("@/modules/applications/application-level2-actions");
  const input = {
    applicationId: application.id,
    subject: "Business",
    rows: application.rows.business,
    expectedAnswers: application.currentAnswers,
    expectedSubmissionId: "captured-occurrence",
    expectedSigningAuthority: "captured-signing",
  };
  await save(input);
  assert.equal(calls[0].kind, "answers");
  assert.equal(calls[0].input.expectedSubmissionId, "captured-occurrence");
  assert.equal(calls[0].input.expectedSigningAuthority, "captured-signing");
  assert.equal(calls[0].input.expectedAnswers, input.expectedAnswers);
  result = { error: null, fieldErrors: { business_tax_id: "invalid" } };
  const invalid = await save(input);
  assert.deepEqual(invalid.fieldErrors, { business_tax_id: "invalid" });
  assert.equal(invalid.data, undefined);
  result = { error: "stale" };
  assert.equal((await save(input)).error, "stale");
  const before = calls.length;
  await save({ ...input, expectedAnswers: undefined });
  await save({ ...input, expectedSigningAuthority: undefined });
  await save({ ...input, expectedSubmissionId: undefined });
  assert.equal(calls.length, before);
  signed = true;
  await save(input);
  signed = false;
  archived = true;
  await save(input);
  archived = false;
  writable = false;
  await save(input);
  writable = true;
  await save({ ...input, subject: "Bank" });
  assert.equal(calls.length, before);
  denied = true;
  await assert.rejects(() => save(input));
  denied = false;
  assert.equal(calls.length, before);
  result = { error: null };
  application.fiservSetup = {
    ...DEFAULT_FISERV_SETUP,
    adminDefaults: {
      ...DEFAULT_FISERV_SETUP.adminDefaults,
      discount: "Latest admin value",
    },
  };
  await save({
    ...input,
    subject: "Equipment",
    equipment: { ...DEFAULT_FISERV_SETUP.equipment, equipmentUsed: "Terminal" },
    expectedSetup: DEFAULT_FISERV_SETUP,
  });
  const equipment = calls.at(-1)!;
  assert.equal(equipment.kind, "equipment");
  assert.deepEqual(equipment.input.equipment, { ...DEFAULT_FISERV_SETUP.equipment, equipmentUsed: "Terminal" });
  assert.equal(equipment.input.setup, undefined, "The client action cannot supply admin defaults");
  assert.equal(
    equipment.input.expectedSigningAuthority,
    input.expectedSigningAuthority,
  );
  assert.deepEqual(equipment.input.expectedSetup, DEFAULT_FISERV_SETUP);
  // Exercise actual SQL construction/result classification; no claim of DB interleaving proof.
  const {
    updateFiservApplicationSetupForContext: write,
  } = require("@/modules/applications/application-signed-input-write");
  const statements: ReturnType<PgDialect["sqlToQuery"]>[] = [];
  let updated = false;
  const db = {
    execute: (query: Parameters<PgDialect["sqlToQuery"]>[0]) => {
      statements.push(new PgDialect().sqlToQuery(query));
      return query;
    },
    batch: async () => [
      { rows: [] },
      { rows: [{ id: application.id, packetPackage: "fiserv", updated }] },
    ],
  };
  const ctx = {
    applicationId: application.id,
    organizationId: "synthetic-org",
    actorUserId: "synthetic-user",
    actorIsAdmin: false,
    setup: DEFAULT_FISERV_SETUP,
    expectedSetup: DEFAULT_FISERV_SETUP,
    expectedSigningAuthority: "captured-signing",
  };
  assert.deepEqual(await write(db, ctx), { ok: false, code: "stale_source" });
  assert.match(statements[0].sql, /for update of application/);
  assert.match(statements[1].sql, /source_current is true/);
  assert.match(
    statements[1].sql,
    /draft_data -> 'fiservSetup' is not distinct from/,
  );
  assert.match(statements[1].sql, /archived_at is null/);
  assert.ok(
    statements[1].params.includes(JSON.stringify(DEFAULT_FISERV_SETUP)),
  );
  assert.ok(statements[1].params.includes("captured-signing"));
  updated = true;
  assert.equal((await write(db, ctx)).ok, true);
  console.log(
    "Level 2 action routing, denied/locked no-write paths, captured authority, validation/conflict propagation and Equipment SQL guard passed (mocked reads/writers; no database writes).",
  );
}
void main();
