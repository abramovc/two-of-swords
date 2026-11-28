import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { intakeMachineFromAuth, MAX_INTAKE_BYTES, OPPORTUNITY_INTAKE_SCOPE, parseApiIntake } from "@/modules/opportunities/api-intake";
import { createOrRecoverApiOpportunity } from "@/modules/opportunities/api-create";
import { handleOpportunityIntake } from "@/modules/opportunities/api-handler";
import type { OpportunityDb } from "@/modules/opportunities/queries";
import { changeOpportunityField, effectiveOpportunityFields, parseOpportunityWorkingState, workingOpportunityReference } from "@/modules/opportunities/working-state";
import { projectOpportunityApplication } from "@/modules/opportunities/application-projection";
import { sanitizeSentryEvent } from "@/modules/observability/sentry-privacy";

const callerId = randomUUID(), submissionId = randomUUID(), opportunityId = randomUUID();
const auth = { isAuthenticated: true, tokenType: "api_key", subject: "org_synthetic760",
  scopes: [OPPORTUNITY_INTAKE_SCOPE], claims: { tennickelsIntakeCallerId: callerId } };
const machine = intakeMachineFromAuth(auth)!;
assert.deepEqual(machine, { callerId, clerkOrganizationId: auth.subject });
for (const change of [
  { isAuthenticated: false }, { tokenType: "session_token" }, { tokenType: "m2m_token" },
  { subject: "user_synthetic760" }, { scopes: [] }, { scopes: "opportunities:intake" },
  { claims: null }, { claims: { tennickelsIntakeCallerId: "not-a-uuid" } },
]) assert.equal(intakeMachineFromAuth({ ...auth, ...change }), null);
const replacementAuth = { ...auth, id: "replacement-key" };
assert.deepEqual(intakeMachineFromAuth(replacementAuth), machine, "Key ID is not recovery identity");

const input = { submissionId, intake: { business_email: " lead@example.test ", business_phone: " " },
  autocomplete: { candidateReference: " candidate-760 ", selectedCandidate: { name: " Candidate ", state: "AZ" } } };
const accepted = parseApiIntake(input)!;
const sanitized = sanitizeSentryEvent({ type: undefined, request: { url: "https://example.test/api/opportunities/intake?token=EXCLUDED_CANARY",
  method: "POST", data: { tin: "EXCLUDED_CANARY" }, headers: { Authorization: "EXCLUDED_CANARY" } },
  extra: { input: "EXCLUDED_CANARY" }, breadcrumbs: [{ message: "EXCLUDED_CANARY" }],
  tags: { url: "EXCLUDED_CANARY" }, contexts: { trace: { span_id: "0123456789abcdef", trace_id: "0123456789abcdef0123456789abcdef", data: { body: "EXCLUDED_CANARY" } } },
  message: "EXCLUDED_CANARY", exception: { values: [{ type: "Error", value: "EXCLUDED_CANARY",
    stacktrace: { frames: [{ filename: "route.ts", lineno: 10, vars: { body: "EXCLUDED_CANARY" } }] } }] } });
assert.ok(!JSON.stringify(sanitized).includes("EXCLUDED_CANARY"));
assert.equal(sanitized.exception?.values?.[0].stacktrace?.frames?.[0].filename, "route.ts");
assert.deepEqual(accepted.intake, { business_email: "lead@example.test" });
assert.deepEqual(accepted.autocomplete, { candidateReference: "candidate-760", selectedCandidate: { name: "Candidate", state: "AZ" } });
assert.deepEqual(parseApiIntake({ submissionId }), { submissionId, intake: {}, autocomplete: null });
assert.deepEqual(parseApiIntake({ submissionId: submissionId.toUpperCase(), intake: {} }), parseApiIntake({ submissionId }));
const excluded = { ...input, autocomplete: { ...input.autocomplete, tin: { malformed: true }, businessId: "not-an-account-business",
  selectedCandidate: { ...input.autocomplete.selectedCandidate, tin: "EXCLUDED_CANARY", ssn: "EXCLUDED_CANARY", bank: {} } } };
assert.deepEqual(parseApiIntake(excluded), accepted, "Excluded provider fields cannot affect accepted-payload equivalence");
for (const bad of [
  null, [], {}, { ...input, submissionId: "bad" }, { ...input, organizationId: randomUUID() },
  { ...input, source: "internal_manual" }, { ...input, ownerUserId: randomUUID() },
  { ...input, assigneeUserId: randomUUID() }, { ...input, status: "application_created" },
  { ...input, intake: { owner_ssn: "EXCLUDED_CANARY" } }, { ...input, intake: { business_email: 42 } },
  { ...input, intake: { business_email: "x".repeat(2001) } },
  { ...input, autocomplete: { candidateReference: "" } },
  { ...input, autocomplete: { candidateReference: "ok", selectedCandidate: { name: {} } } },
]) assert.equal(parseApiIntake(bad), null);

// Run the product writer with controlled database results. These checks prove
// query guards and orchestration, NOT PostgreSQL locks, uniqueness or commit.
const dialect = new PgDialect();
async function writer(mode: "created" | "recovered" | "lost" | "conflict" | "denied" | "absent" | "unavailable") {
  const queries: { sql: string; params: unknown[] }[] = [];
  const db = { execute: async (query: SQL) => {
    const statement = dialect.sqlToQuery(query); queries.push(statement);
    if (queries.length === 1) {
      if (mode === "lost" || mode === "absent" || mode === "unavailable") throw new Error("Unknown acknowledgement");
      return { rows: mode === "created" ? [{ id: opportunityId }] : [] };
    }
    if (mode === "unavailable") throw new Error("Read unavailable");
    return { rows: mode === "denied" ? [] : [{ id: mode === "absent" ? null : opportunityId, equivalent: mode !== "conflict" }] };
  } } as unknown as OpportunityDb;
  const result = await createOrRecoverApiOpportunity({ machine, input: excluded, db });
  assert.equal(queries.length, 2, "Recovery uses a fresh statement after the insert");
  for (const query of queries) {
    assert.match(query.sql, /clerk_organization_id = \$/);
    assert.match(query.sql, /and enabled and source = 'payline_website'/);
    assert.match(query.sql, /for share/);
    assert.ok(query.params.includes(callerId) && query.params.includes(auth.subject));
    assert.ok(!JSON.stringify(query.params).includes("EXCLUDED_CANARY"));
  }
  assert.match(queries[0].sql, /on conflict \(organization_id, created_by_intake_caller_id, start_operation_id\) do nothing/);
  assert.match(queries[0].sql, /target_user.email = \$/);
  assert.match(queries[0].sql, /for share of membership, target_user/);
  assert.match(queries[0].sql, /caller.organization_id = membership.organization_id/);
  assert.match(queries[0].sql, /case when status = 'active' then user_id else null end/);
  assert.match(queries[0].sql, /\(select user_id from initial_responsibility\), \(select user_id from initial_responsibility\)/);
  assert.match(queries[1].sql, /opportunity.organization_id = caller.organization_id/);
  assert.match(queries[1].sql, /opportunity.created_by_intake_caller_id = caller.id/);
  assert.ok(!/update |delete |applications|created_by_user_id/i.test(queries.map((q) => q.sql).join("\n")));
  assert.ok(!/organization_memberships|target_user|initial_responsibility/.test(queries[1].sql), "Recovery is independent of default eligibility");
  return result;
}

async function main() {
  assert.deepEqual(await writer("created"), { ok: true, submissionId, opportunityId, disposition: "created" });
  for (const mode of ["recovered", "lost"] as const) assert.deepEqual(await writer(mode), { ok: true, submissionId, opportunityId, disposition: "recovered" });
  for (const error of ["conflict", "denied"] as const) assert.deepEqual(await writer(error), { ok: false, error });
  for (const mode of ["absent", "unavailable"] as const) assert.deepEqual(await writer(mode), { ok: false, error: "unconfirmed" });

  let calls = 0;
  const create: typeof createOrRecoverApiOpportunity = async ({ machine: actual, input: payload }) => {
    calls++; assert.deepEqual(actual, machine); assert.deepEqual(payload, input);
    return { ok: true, submissionId, opportunityId, disposition: "created" };
  };
  const request = (body = JSON.stringify(input), headers: Record<string, string> = { "Content-Type": "application/json" }) =>
    new Request("https://example.test/api/opportunities/intake", { method: "POST", headers, body });
  const success = await handleOpportunityIntake(request(), { authenticate: async () => auth, create });
  assert.equal(success.status, 201); assert.equal(success.headers.get("cache-control"), "no-store");
  assert.deepEqual(await success.json(), { submissionId, opportunityId, disposition: "created" });
  assert.equal((await handleOpportunityIntake(request(), { authenticate: async () => ({ ...auth, isAuthenticated: false }), create })).status, 401);
  assert.equal((await handleOpportunityIntake(request(), { authenticate: async () => ({ ...auth, scopes: [] }), create })).status, 403);
  assert.equal((await handleOpportunityIntake(request(), { authenticate: async () => { throw new Error("secret-canary"); }, create })).status, 503);
  assert.equal((await handleOpportunityIntake(request("{broken"), { authenticate: async () => auth, create })).status, 400);
  assert.equal((await handleOpportunityIntake(request("{}", {}), { authenticate: async () => auth, create })).status, 415);
  assert.equal((await handleOpportunityIntake(request("x".repeat(MAX_INTAKE_BYTES + 1)), { authenticate: async () => auth, create })).status, 413);
  assert.equal((await handleOpportunityIntake(request("{}", { "Content-Type": "application/json", "Content-Length": String(MAX_INTAKE_BYTES + 1) }), { authenticate: async () => auth, create })).status, 413);
  assert.equal(calls, 1, "Rejected requests never reach the writer");
  for (const [error, status] of [["invalid", 400], ["denied", 403], ["conflict", 409], ["unconfirmed", 503]] as const) {
    const result = await handleOpportunityIntake(request(), { authenticate: async () => auth, create: async () => ({ ok: false, error }) });
    assert.equal(result.status, status); assert.deepEqual(await result.json(), { error });
  }
  const recovered = await handleOpportunityIntake(request(), { authenticate: async () => auth,
    create: async () => ({ ok: true, submissionId, opportunityId, disposition: "recovered" }) });
  assert.equal(recovered.status, 200);
  const failure = await handleOpportunityIntake(request(), { authenticate: async () => auth, create: async () => { throw new Error("secret-canary"); } });
  assert.equal(await failure.text(), '{"error":"unconfirmed"}');

  const context = { intake: accepted.intake, creatorName: null, creatorEmail: null, source: "payline_website" };
  const empty = { fields: {} };
  const fields = effectiveOpportunityFields(context, empty);
  assert.deepEqual(fields.business_email?.origin, { class: "intake", source: "payline_website" });
  assert.equal(workingOpportunityReference(context, empty).Business.find((r) => r.id === "business_email")?.provenance.label, "Two of Swords website");
  assert.deepEqual(projectOpportunityApplication(context, empty), { business: { email: "lead@example.test" } });
  const actor = { id: randomUUID(), name: "Actual editor" };
  const edit = changeOpportunityField({ context, state: empty, actor, now: new Date().toISOString(), currentRevision: 0,
    request: { kind: "edit", fieldId: "business_email", value: "changed@example.test", operationId: randomUUID(), expectedRevision: 0 } });
  const parsed = parseOpportunityWorkingState(edit.state);
  assert.equal(parsed.fields.business_email?.history[0].before.current.origin.class, "intake");
  assert.equal(parsed.fields.business_email?.current.origin.class, "internal");
  assert.equal(effectiveOpportunityFields(context, parsed).business_email?.value, "changed@example.test");
  console.log("PASS: API auth/input/response boundaries, writer orchestration, safe intake attribution and human-edit/materialization projection. Database concurrency, live Clerk route and Preview remain Thread B proof.");
}
void main();
