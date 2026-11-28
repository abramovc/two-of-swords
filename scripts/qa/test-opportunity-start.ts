import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { parseOpportunityIntake } from "@/modules/opportunities/intake";
import { opportunityStartStorageKey, readOpportunityStartIntent } from "@/components/opportunities/start-intent";
import { getSafeClerkRedirectUrl } from "@/lib/auth-redirects";

assert.deepEqual(parseOpportunityIntake({}), {}, "No name or other field is mandatory");
assert.deepEqual(parseOpportunityIntake({ business_legal_name: "  ", business_email: "contact@example.test" }), { business_email: "contact@example.test" });
assert.deepEqual(parseOpportunityIntake({ business_legal_name: "Partial name" }), { business_legal_name: "Partial name" });
for (const input of [{ ssn: "excluded" }, { bank: {} }, { ownerUserId: randomUUID() }, { business_legal_name: 12 }, []]) {
  assert.equal(parseOpportunityIntake(input), null);
}
const intent = { operationId: randomUUID(), intake: { business_phone: "555-0100" } };
assert.deepEqual(readOpportunityStartIntent(JSON.stringify(intent)), { ...intent, opportunityId: undefined });
assert.equal(readOpportunityStartIntent(null), null);
assert.throws(() => readOpportunityStartIntent('{"operationId":"broken"}'));
assert.notEqual(opportunityStartStorageKey("org-a", "user"), opportunityStartStorageKey("org-b", "user"));
assert.notEqual(opportunityStartStorageKey("org", "user-a"), opportunityStartStorageKey("org", "user-b"));
assert.equal(getSafeClerkRedirectUrl({ redirect_url: "/opportunities/record" }), "/opportunities/record");
console.log("Opportunity partial-intake, receipt and auth-return checks passed.");
