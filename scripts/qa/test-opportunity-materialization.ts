import { initialOpportunityWorkingState } from "@/modules/opportunities/initial-working-state";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { projectOpportunityApplication } from "@/modules/opportunities/application-projection";
import { materializeOpportunity, checkOpportunityApplication } from "@/modules/opportunities/materialization";
import { fullStandardInitialDraft, type FullStandardDraftWriteDb } from "@/modules/applications/full-standard-draft-write";
import { changeOpportunityField, type OpportunityWorkingState } from "@/modules/opportunities/working-state";
import { getFiservDraftData } from "@/modules/applications/fiserv-draft";

const actor = { userId: randomUUID(), organizationId: randomUUID() }, id = randomUUID();
const context = { intake: { business_legal_name: "Original", business_email: "old@example.test" }, creatorName: "Creator", creatorEmail: "creator@example.test" };
let state: OpportunityWorkingState = initialOpportunityWorkingState({ candidateReference: "synthetic", selectedCandidate: { name: "Current" } }), revision = 0;
function edit(fieldId: string, value: string) {
  state = changeOpportunityField({ context, state, actor: { id: actor.userId, name: "Editor" }, now: new Date().toISOString(), currentRevision: revision,
    request: { operationId: randomUUID(), expectedRevision: revision++, kind: "edit", fieldId: fieldId as Parameters<typeof changeOpportunityField>[0]["request"]["fieldId"], value } }).state;
}
assert.throws(() => edit("business_legal_name", "Changed"), /fixed/);
revision = 0; edit("business_email", "");
edit("processing_average_ticket", "$0"); edit("currently_processing_credit_cards", "false");
edit("current_processor", "Not an established active processor");
edit("has_additional_owners_25_pct", "No"); edit("owner_ownership_pct", "0");
edit("owner_first_name", "Primary"); edit("business_address", "1 Synthetic Street");
const before = JSON.stringify(state);
const projected = projectOpportunityApplication(context, state);
assert.deepEqual(projected, {
  business: { legalName: "Current", businessAddress: { street: "1 Synthetic Street" } },
  ownersMeta: { hasAdditionalOwners25Pct: "No" }, owners: [{ firstName: "Primary", ownershipPct: "0" }],
  processing: { currentlyProcessesCreditCards: false, averageTicket: "0" },
});
assert.equal(JSON.stringify(state), before);
assert.deepEqual(projectOpportunityApplication({ ...context, intake: {} }, { fields: {} }), {});
edit("legal_address", "2 Source Street");
edit("legal_address_same_as_business", "true");
const mirrored = projectOpportunityApplication(context, state);
assert.deepEqual((mirrored.business as Record<string, unknown>).legalAddress, { street: "2 Source Street" });
assert.deepEqual((mirrored.business as Record<string, unknown>).businessAddress, { street: "2 Source Street" });
edit("legal_address_same_as_business", "false"); edit("legal_address", "2 Legal Street");
edit("billing_address_source", "legal"); edit("currently_processing_credit_cards", "true");
const roundTrip = getFiservDraftData(fullStandardInitialDraft(projectOpportunityApplication(context, state)));
assert.equal(roundTrip.business.legalAddressSameAsBusiness, false);
assert.equal(roundTrip.business.legalAddress.street, "2 Legal Street");
assert.equal(roundTrip.business.billingAddressSource, "legal");
assert.equal(roundTrip.processing.currentProcessor, "Not an established active processor");
assert.equal(roundTrip.processing.averageTicket, "0");
assert.equal(roundTrip.owners[0].ownershipPct, "0");
assert.equal(roundTrip.business.email, "");
const poisoned = structuredClone(state);
poisoned.fields.business_email!.current = { value: "bad-email", origin: { class: "provider", source: "Middesk" } };
assert.ok(!JSON.stringify(projectOpportunityApplication(context, poisoned)).includes("bad-email"));
assert.throws(() => projectOpportunityApplication(context, { fields: { owner_ssn: {} } }));
assert.ok(!JSON.stringify(projectOpportunityApplication(context, { ...state, banking: "protected-canary" })).includes("protected-canary"));

const richValues = {
  business_legal_name: "Synthetic LLC", business_dba: "Synthetic", business_tax_id: "123456789",
  business_start_date: "2020-01-02", business_industry: "5411", business_email: "business@example.test",
  business_phone: "6025550123", business_website: "https://example.test", company_structure: "LLC",
  state_filed: "AZ", products_services_sold: "Groceries", has_additional_owners_25_pct: "Yes",
  business_address: "1 Business St", business_city: "Tempe", business_state: "AZ", business_zip: "85281",
  legal_address_same_as_business: false, legal_address: "2 Legal St", legal_city: "Phoenix", legal_state: "AZ", legal_zip: "85001",
  billing_address_source: "legal", owner_first_name: "Synthetic", owner_last_name: "Owner", owner_email: "owner@example.test",
  owner_phone: "6025550124", owner_home_address: "3 Home St", owner_home_city: "Mesa", owner_home_state: "AZ", owner_home_zip: "85201",
  owner_title: "Member", owner_ownership_pct: "25", currently_processing_credit_cards: true, current_processor: "Synthetic processor",
  card_acceptance_method: "in_person_only", gross_monthly_sales_volume: "10000", processing_average_ticket: "50", highest_ticket_amount: "200",
  transaction_to_delivery_timeframe: "0-7 days", refund_policy_type: "Refund within 30 days",
};
const richState = { fields: Object.fromEntries(Object.entries(richValues).map(([id, value]) => [id, {
  current: { value, origin: { class: "provider", source: "Middesk" } }, decision: null, alternatives: [], history: [],
}])) };
const rich = projectOpportunityApplication({ ...context, intake: {} }, richState);
assert.deepEqual(rich, {
  business: { legalName: "Synthetic LLC", dba: "Synthetic", taxId: "123456789", businessStartDate: "2020-01-02", industry: "5411",
    email: "business@example.test", phone: "6025550123", website: "https://example.test", companyStructure: "LLC", stateFiled: "AZ",
    productsServicesSold: "Groceries", businessAddress: { street: "1 Business St", city: "Tempe", state: "AZ", zip: "85281" },
    legalAddressSameAsBusiness: false, legalAddress: { street: "2 Legal St", city: "Phoenix", state: "AZ", zip: "85001" }, billingAddressSource: "legal" },
  ownersMeta: { hasAdditionalOwners25Pct: "Yes" },
  owners: [{ firstName: "Synthetic", lastName: "Owner", email: "owner@example.test", phone: "6025550124",
    homeAddress: { street: "3 Home St", city: "Mesa", state: "AZ", zip: "85201" }, title: "Member", ownershipPct: "25" }],
  processing: { currentlyProcessesCreditCards: true, currentProcessor: "Synthetic processor", cardAcceptanceMethod: "in_person_only",
    grossMonthlySalesVolume: "10000", averageTicket: "50", highestTicketAmount: "200", averageTransactionToDeliveryTimeframe: "0-7 days", refundPolicyType: "Refund within 30 days" },
});
assert.equal(Object.keys(richValues).length, 40);
assert.ok(Object.values(richState.fields).every((field) => field.current.origin.class === "provider"), "Projection never promotes source provenance");

// Drive the real writer with lazy database commands. This proves orchestration,
// SQL guards and result classification, NOT PostgreSQL locking/rollback behavior.
const dialect = new PgDialect();
async function exercise(mode: "commit" | "lost" | "rollback" | "stale" | "denied" | "read_failure", linkedInitially = false, displayedRevision = revision) {
  let linkedId: string | null = linkedInitially ? randomUUID() : null;
  let batches = 0;
  const statements: { sql: string; params: unknown[] }[] = [];
  const record = { ...context, id, workingState: state, workingRevision: revision, operationalRevision: 7, linkedApplicationId: linkedId };
  const db = {
    execute: (query: SQL) => ({ query, then: (resolve: (value: unknown) => void, reject: (reason: unknown) => void) => {
      const text = dialect.sqlToQuery(query).sql;
      if (mode === "read_failure") return reject(new Error("read unavailable"));
      const rows = mode === "denied" ? [] : text.includes('as "workingState"') ? [record]
        : text.includes('as "linkedId"') ? [{ linkedId, id: linkedId, externalReference: null, status: "draft" }] : [{ id }];
      return resolve({ rows });
    } }),
    batch: async (commands: { query: SQL }[]) => {
      batches++;
      statements.push(...commands.map((command) => dialect.sqlToQuery(command.query)));
      if (mode === "rollback") throw new Error("Unknown transport result");
      if (mode !== "stale") linkedId = statements[0].params.find((value) => typeof value === "string" && value !== actor.userId && value !== actor.organizationId && value !== id && /^[\da-f]{8}-/.test(value)) as string;
      if (mode === "lost") throw new Error("Committed, response lost");
      return [];
    },
  } as unknown as FullStandardDraftWriteDb;
  return { result: await materializeOpportunity({ actor, opportunityId: id, expectedWorkingRevision: displayedRevision, db }), statements, batches, db };
}
async function main() {
  const changedSinceDisplay = await exercise("commit", false, revision - 1);
  assert.equal(changedSinceDisplay.result.kind, "changed"); assert.equal(changedSinceDisplay.batches, 0, "Stale displayed values cannot start a handoff");
  const success = await exercise("commit");
  assert.equal(success.result.kind, "linked"); assert.equal(success.batches, 1); assert.equal(success.statements.length, 5);
  const [insert, setup, pricing, documents, link] = success.statements;
  assert.match(insert.sql, /for share/); assert.match(insert.sql, /for update of opportunity/);
  assert.match(insert.sql, /working_revision =/); assert.match(insert.sql, /operational_revision =/);
  assert.match(insert.sql, /linked_application_id is null/); assert.match(insert.sql, /membership.status = 'active'/);
  assert.match(insert.sql, /membership.role = 'admin'.*owner_user_id.*assignee_user_id/);
  assert.match(insert.sql, /coalesce\(eligible.owner_user_id/); assert.match(insert.sql, /coalesce\(eligible.assignee_user_id/);
  assert.match(setup.sql, /insert into application_packet_setups/); assert.ok(setup.params.includes(false));
  assert.match(pricing.sql, /insert into application_pricing/); assert.ok(pricing.params.some((v) => String(v).includes('"fiserv_v3"')));
  assert.match(documents.sql, /insert into document_request_rows/);
  assert.match(link.sql, /status = 'application_created'/); assert.match(link.sql, /waiting_on = 'application', closure_reason = null/);
  assert.match(link.sql, /operational_revision \+ 1/); assert.ok(!/working_state\s*=|working_revision\s*=/.test(link.sql));
  assert.equal((await exercise("lost")).result.kind, "linked");
  assert.equal((await exercise("rollback")).result.kind, "indeterminate");
  assert.equal((await exercise("stale")).result.kind, "changed");
  const recovered = await exercise("commit", true); assert.equal(recovered.batches, 0); assert.equal(recovered.result.kind, "linked");
  const denied = await exercise("denied"); assert.equal(denied.batches, 0); assert.equal(denied.result.kind, "denied");
  assert.equal((await exercise("read_failure")).result.kind, "indeterminate");
  assert.equal((await checkOpportunityApplication(actor, "bad-id", success.db)).kind, "denied");
  console.log("PASS: sparse effective projection, clears/false/zero, canonical round trip, exclusions, real writer orchestration and recovery classifications. Database concurrency/migration proof remains pending.");
}
void main();
