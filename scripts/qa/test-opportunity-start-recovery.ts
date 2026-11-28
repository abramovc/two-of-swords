import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { checkOpportunityStart } from "@/modules/opportunities/start-recovery";
import type { OpportunityDb } from "@/modules/opportunities/queries";

async function main() {
  const actor = { organizationId: randomUUID(), userId: randomUUID() };
  const operationId = randomUUID(), id = randomUUID();
  const intake = { business_legal_name: "Synthetic LLC" };
  const correlation = { candidateReference: "candidate-836", selectedCandidate: { name: "Synthetic LLC", address: "1 Test St" } };
  const statements: ReturnType<PgDialect["sqlToQuery"]>[] = [];
  let rows: { id: string }[] = [{ id }], fail = false;
  const db = { execute: async (query: SQL) => {
    statements.push(new PgDialect().sqlToQuery(query));
    if (fail) throw new Error("read unavailable");
    return { rows };
  } } as unknown as OpportunityDb;
  const input = { actor, operationId, intake, correlation, db };
  assert.deepEqual(await checkOpportunityStart(input), { kind: "found", opportunityId: id });
  const query = statements[0];
  assert.match(query.sql, /created_by_user_id/);
  assert.match(query.sql, /start_operation_id/);
  assert.match(query.sql, /internal_autocomplete is not distinct from/);
  assert.match(query.sql, /membership.status = 'active'/);
  assert.match(query.sql, /organization_id/);
  for (const value of [actor.userId, actor.organizationId, operationId, JSON.stringify(intake), JSON.stringify(correlation)]) assert.ok(query.params.includes(value));
  assert.doesNotMatch(query.sql, /\b(insert|update|delete)\b/i, "Checking cannot write or acquire work");
  rows = [];
  assert.deepEqual(await checkOpportunityStart(input), { kind: "absent" });
  fail = true;
  assert.deepEqual(await checkOpportunityStart(input), { kind: "unconfirmed" }, "Failed read never establishes absence");
  const count = statements.length;
  assert.deepEqual(await checkOpportunityStart({ ...input, operationId: "invalid" }), { kind: "invalid" });
  assert.deepEqual(await checkOpportunityStart({ ...input, correlation: {} }), { kind: "invalid" });
  assert.equal(statements.length, count, "Invalid receipts never query");
  fail = false;
  await checkOpportunityStart({ ...input, correlation: undefined });
  assert.ok(statements.at(-1)!.params.includes(null), "Manual recovery matches a null correlation");
  console.log("836 passive start receipt query and outcome checks passed (controlled DB adapter, not durable/isolation proof).");
}
void main();
