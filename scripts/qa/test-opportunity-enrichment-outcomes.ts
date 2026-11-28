import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { classifyCanonicalEnrichment, projectCanonicalEnrichment, projectCanonicalReports, type CanonicalPublication } from "@/modules/opportunities/middesk-evidence";
import { readEnrichmentEvidence } from "@/modules/opportunities/enrichment-view";
import { reportedEvidence } from "@/modules/opportunities/reported-evidence";

const acquisitionId = randomUUID(), businessId = randomUUID(), responseId = randomUUID();
function publication(fields: Record<string, unknown>, graphql = false): CanonicalPublication {
  return { pin: { version: 1, acquisitionId, responseIds: [responseId], status: "complete", diagnostic: null, queryVersion: 1, progress: {} },
    responses: [{ id: responseId, surface: graphql ? "graphql" : "rest", path: graphql ? "/graphql" : `/v1/businesses/${businessId}`,
      request: {}, body: graphql ? { data: { business: { id: businessId, ...fields } } } : { object: "business", id: businessId, ...fields },
      httpStatus: 200, diagnostic: null, receivedAt: "2026-10-13T12:00:00Z" }] };
}
const classify = (p: CanonicalPublication) => classifyCanonicalEnrichment(p, businessId);
const names = Array.from({ length: 210 }, (_, i) => ({ name: `Reported business ${i}` }));
const observationLimited = { names: names.slice(0, 80), addresses: Array.from({ length: 80 }, () => ({ city: "Dover" })), registrations: Array.from({ length: 80 }, () => ({ state: "DE" })) };
for (const fields of [
  { names },
  { registrations: [{ file_number: "F".repeat(161) }] },
  observationLimited,
  { names: [{ name: "N".repeat(3001) }] },
  { website: { url: "https://example.test", description: "D".repeat(3001) } },
  { people: [{ name: "Alex Sample", titles: Array.from({ length: 30 }, () => ({ title: "Manager" })) }] },
  { names: [{ name: "Synthetic", sources: Array.from({ length: 30 }, () => ({ id: "registry", type: "sos" })) }] },
  { registrations: [{ name: "Synthetic", officers: [{ name: "N".repeat(3001), title: "T".repeat(3001) }] }] },
]) {
  const p = publication(fields), before = JSON.stringify(p);
  assert.equal(classify(p), "completed");
  assert.equal(JSON.stringify(p), before, "Classification does not mutate canonical input");
}
assert.equal(projectCanonicalEnrichment(publication({ names: [{ name: "N".repeat(3001) }] }), businessId).observations.length, 0);
assert.equal(projectCanonicalEnrichment(publication(observationLimited), businessId).observations.length, 200);
assert.equal(projectCanonicalEnrichment(publication(observationLimited), businessId, true).observations.length, 240);
const byteLimited = publication({ names: names.slice(0, 100).map(n => ({ ...n,
  sources: [{ id: "registry", type: "sos", metadata: { labels: Array.from({ length: 20 }, () => "L".repeat(140)) } }] })) });
assert.equal(classify(byteLimited), "completed");
const byteView = projectCanonicalEnrichment(byteLimited, businessId);
assert.ok(byteView.observations.length < 100);
assert.ok(byteView.limitations.includes("Observation limit reached"));
assert.ok(Buffer.byteLength(JSON.stringify(byteView)) <= 240 * 1024);
for (const fields of [
  { names: [...names, { name: 42 }] },
  { addresses: [{ full_address: "1 Synthetic Ave", labels: [...Array(30).fill("business"), 42] }] },
  { names: [{ name: "Synthetic", sources: [{ id: "sos", type: "registry", metadata: { labels: [...Array(30).fill("business"), 42] } }] }] },
  { names: [{ name: "Synthetic", sources: [{ id: "sos", type: "registry", metadata: { labels: 42 } }] }] },
  { people: [{ name: "Alex Sample", email_addresses: [...Array(30).fill({ email: "qa@example.test" }), { email: 42 }] }] },
  { people: [{ name: "Alex Sample", phone_numbers: [{ phone: {} }] }] },
  { people: [{ name: "Alex Sample", email_addresses: 42 }] },
  { people: [{}] },
  { people: [{ name: "Alex Sample" }, {}] },
  { people: [{ name: "Alex Sample", titles: [...Array.from({ length: 30 }, () => ({ title: "Manager" })), { title: 42 }] }] },
  { names: [{ name: "Synthetic", sources: [...Array.from({ length: 30 }, () => ({ id: "registry", type: "sos" })), { id: "bad" }] }] },
  { industry_classification: { status: "pending", categories: [] } },
  { industry_classification: { categories: [...Array.from({ length: 30 }, () => ({ name: "Activity" })), { mcc_codes: ["bad"] }] } },
  { registrations: [{ officers: [{ name: "Alex Sample", title: 42 }] }] },
]) assert.equal(classify(publication(fields)), "partial");
// Supplemental website defects cannot downgrade otherwise successful core data,
// including generic source warnings shared with non-website observations.
for (const website of [undefined, null, 42, {}, { status: "unavailable" },
  { url: "https://example.test", description: { invalid: true } },
  { url: "https://example.test", sources: [{ id: "bad" }] },
  { url: "https://example.test", sources: 42 },
  { url: "https://example.test", sources: [{ id: "web", type: "website", metadata: { labels: [42] } }] },
]) {
  const p = publication({ names: [{ name: "Synthetic" }], registrations: [{ state: "CT", status: "active" }], website });
  const before = JSON.stringify(p);
  assert.equal(classify(p), "completed");
  const projected = projectCanonicalReports(p, businessId);
  assert.equal(reportedEvidence(projected.evidence, "test").groups.registrations.notice, "");
  assert.equal(JSON.stringify(p), before);
  const badRegistration = publication({ names: [{ name: "Synthetic" }], registrations: [{ status: 42 }], website });
  assert.equal(classify(badRegistration), "partial", "Website exception cannot suppress core defects");
  assert.equal(classify(publication({ names: [{ name: "Synthetic", sources: [{ id: "bad" }] }], website })), "partial", "Identical source warnings from core evidence must remain blocking");
}
const websiteWarning = publication({ website: { status: "unavailable" } });
assert.ok(projectCanonicalEnrichment(websiteWarning, businessId).limitations.includes("Business website is unavailable"), "Display projection retains website warning");
const longPerson = publication({ people: [{ name: "N".repeat(3001), titles: [{ title: "Manager" }] }] });
assert.ok(projectCanonicalEnrichment(longPerson, businessId, true).limitations.includes("People evidence is malformed"), "851 resolver safeguards unchanged");
const display = projectCanonicalReports(longPerson, businessId);
const reports = reportedEvidence(display.evidence, "test", undefined, display.displayLimitedKinds);
assert.match(reports.groups.people.notice, /for display/);
assert.doesNotMatch(reports.groups.people.notice, /incomplete|malformed/);
assert.ok(!JSON.stringify(reports).includes("N".repeat(3001)), "No expanded read values");
const genuinelyMalformed = projectCanonicalReports(publication({ people: [{ name: "Alex Sample", titles: [{ title: 42 }] }] }), businessId);
assert.match(reportedEvidence(genuinelyMalformed.evidence, "test", undefined, genuinelyMalformed.displayLimitedKinds).groups.people.notice, /incomplete/);
const privateNested = publication({ people: [{ name: "Alex Sample", email_addresses: [{ email: "123-45-6789" }] }],
  addresses: [{ full_address: "1 Synthetic Ave", labels: ["123-45-6789"] }] });
assert.equal(classify(privateNested), "completed", "Privacy omission is not a malformed-value diagnostic");
assert.ok(!JSON.stringify(projectCanonicalReports(privateNested, businessId)).includes("123-45-6789"));
assert.equal(classify(publication({ registrations: [{ file_number: "F".repeat(161) + " 123-45-6789" }] })), "no_result", "Long filing numbers keep protected-string exclusions");
assert.equal(classify(publication({ people: { nodes: 42 } }, true)), "partial");
assert.equal(classify(publication({ registrations: { nodes: [...names, { officers: [null] }] } }, true)), "partial");
for (const fields of [{}, { names: [], people: [], registrations: [] },
  { industry_classification: { status: "completed", categories: [{ status: "completed", naics_codes: [], mcc_codes: [] }] } },
  { tin: { tin: "PRIVATE_CANARY" }, names: [{ name: "N".repeat(3001) + " 123-45-6789" }] },
]) assert.equal(classify(publication(fields)), "no_result");
for (const fields of [{}, { names }]) {
  for (const diagnostic of ["graphql_errors", "acquisition_timeout", "page_budget_exhausted", "retention_unconfirmed"]) {
    const p = publication(fields); p.pin.status = "partial"; p.pin.diagnostic = diagnostic;
    assert.equal(classify(p), "partial");
  }
}
// Actual persisted shapes stay unchanged on ordinary reads; legacy partial is
// never recomputed from today's canonical classifier by a browser/read path.
for (const version of [1, 2] as const) {
  const stored = { version, observations: [{ kind: "name", attributes: { name: "Synthetic" }, sources: [] }], limitations: ["Observation limit reached"] };
  assert.deepEqual(readEnrichmentEvidence(stored), stored);
}
console.log("PASS canonical outcome classification: pre-cap facts, late semantic defects, empty/partial distinction, privacy and unchanged evidence reads.");
