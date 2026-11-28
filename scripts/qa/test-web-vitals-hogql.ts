import "./software-intelligence-env";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { CaptureResult } from "posthog-js";
import { sanitizePostHogEvent } from "@/modules/analytics/posthog-privacy";
import { POSTHOG_EXPERIENCE_HOGQL, postHogAdapterTestSupport } from "@/modules/software-intelligence/adapters/posthog.server";
import { buildExperienceFamilies } from "@/components/software-intelligence/view-model";

// No ingestion or saved insights. Substitute only the events table and clock;
// all production extraction, selection, normalization and aggregates run in HogQL.
const cutoff = Date.parse("2026-09-16T12:00:00Z");
const day = 86_400_000;
const rows: Array<{ uuid: string; timestamp: number; event: string; properties: Record<string, unknown> }> = [];
function add(metric: string, id: unknown, value: unknown, url: unknown, age = day,
  options: { pathname?: string; currentUrl?: string; reportedAt?: unknown; host?: string; identified?: boolean; event?: string } = {}) {
  const row = {
    uuid: `synthetic-${rows.length}`, timestamp: cutoff - age, event: options.event ?? "$web_vitals",
    properties: {
      $host: options.host ?? "app.example.invalid", $pathname: options.pathname ?? "/dashboard",
      $current_url: options.currentUrl, $is_identified: options.identified ?? false,
      [`$web_vitals_${metric}_value`]: value,
      [`$web_vitals_${metric}_event`]: { id, value, $current_url: url, timestamp: options.reportedAt },
    },
  };
  const sanitized = sanitizePostHogEvent(row as unknown as CaptureResult);
  assert.ok(sanitized);
  rows.push({ ...row, properties: sanitized.properties });
}

// Ten independent LCPs on A, flushed on B; over-report one old high value.
for (let i = 0; i < 10; i++) add("LCP", `lcp-${i}`, 100, "https://app.example.invalid/applications?private=x#fragment", day, { identified: i % 2 === 0 });
for (let i = 0; i < 12; i++) add("LCP", "lcp-0", 9000, "/dashboard", 2 * day);
add("LCP", "lcp-0", "invalid", "/dashboard", 0);
add("LCP", "lcp-1", 100, "/applications");
// Same ID string across metric names is independent; callback time beats flush order.
add("INP", "lcp-0", 300, "/dashboard", day, { reportedAt: cutoff - 4 * day });
add("INP", "lcp-0", 50, "/applications", 2 * day, { reportedAt: cutoff - 3 * day });
// Nine vs ten distinct identities, with valid zero and numeric-string values.
for (let i = 0; i < 9; i++) add("CLS", `nine-${i}`, 0, "/merchants");
for (let i = 0; i < 5; i++) add("CLS", "nine-0", 0, "/merchants");
for (let i = 0; i < 10; i++) add("CLS", `ten-${i}`, "0", "/documents");
for (let i = 1; i <= 10; i++) add("LCP", `distribution-${i}`, i, "/online-forms/example");
// Missing, empty, whitespace and malformed IDs do not collapse.
for (const id of [undefined, "", "   ", 123]) add("INP", id, 75, "/online-forms");
rows.push({ ...rows.at(-1)! }); // Redelivery of the same fallback event remains one.
// Thread B's counterexample: coercion and whitespace must not merge nine events.
for (const [index, id] of [123, 123, "123", "\t\n", "\t\n", true, true, {}, {}].entries()) {
  add("LCP", id, 100 + index, "/sign-in");
}
// Repeated nonstrings cannot collide with string forms. Whitespace-only strings
// fall back, but nonblank strings retain their exact leading/trailing whitespace.
const malformedStart = rows.length;
for (const id of [123, 123, "123", true, true, "true", {}, {}, "{}", [], [], "[]",
  "\t\n", "\t\n", "\u00a0", "\u00a0", "\ufeff", "\ufeff",
  " x ", " x ", "x", "x", "\tvalue\n", "\tvalue\n", "value", "value", null, null]) {
  add("INP", id, 75, "/sign-up");
}
rows.push({ ...rows[malformedStart] }); // Malformed-ID event redelivery stays one.
// Route fallback only for unusable evidence; a valid unknown path stays unknown.
add("FCP", "fallback-path", 200, undefined, day, { pathname: "/activity?tab=x#fragment" });
add("FCP", "fallback-url", 200, "not a URL", day, { pathname: "bad", currentUrl: "https://app.example.invalid/software-intelligence?x=1" });
add("FCP", "unknown-path", 200, "/not-in-taxonomy");
add("FCP", "root", 200, "https://app.example.invalid?x=1");
add("FCP", "redacted", 200, "https://app.example.invalid/forms/packet/synthetic-secret/review?credential=x#secret");
// Two metrics in the same envelope retain their own route evidence.
Object.assign(rows.at(-1)!.properties, {
  $web_vitals_INP_value: 80,
  $web_vitals_INP_event: { id: "mixed-envelope", $current_url: "/applications/private-id", value: 80 },
});
assert.doesNotMatch(JSON.stringify(rows), /synthetic-secret|credential=x/);
// Shared acceptance rejects invalid values before both selection and aggregation.
for (const value of [null, "", "bad", "NaN", "Infinity", "-Infinity", -1, true, {}, []]) add("LCP", `invalid-${rows.length}`, value, "/dashboard");
add("LCP", "preview", 9999, "/dashboard", day, { host: "preview.example" });
add("LCP", "wrong-event", 9999, "/dashboard", day, { event: "$pageview" });
// Inclusive cutoff/lower bounds and disjoint current/previous windows.
for (const age of [0, 7 * day]) add("FCP", `current-${age}`, 10, "/residuals", age);
for (const age of [7 * day + 1, 14 * day]) add("FCP", `previous-${age}`, 20, "/residuals", age);
for (const age of [14 * day + 1, 30 * day]) add("FCP", `context-${age}`, 30, "/residuals", age);
for (const age of [-1, 30 * day + 1]) add("FCP", `outside-${age}`, 9999, "/residuals", age);
add("FCP", "cross-window", 40, "/residuals", 8 * day);
add("FCP", "cross-window", 10, "/residuals", day);
// Unusable callback timestamps fall back to event time, including future time.
add("INP", "timestamp-fallback", 500, "/dashboard", 2 * day, { reportedAt: cutoff + day });
add("INP", "timestamp-fallback", 5, "/documents", day);
// Ties resolve by event UUID, selecting a whole report rather than mixing fields.
add("FCP", "tie", 9999, "/dashboard", day, { reportedAt: cutoff - day });
rows.at(-1)!.uuid = "tie-a";
add("FCP", "tie", 250, "/documents", day, { reportedAt: cutoff - day });
rows.at(-1)!.uuid = "tie-z";

const quote = (value: string) => `'${value.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`;
const input = `SELECT tupleElement(row, 1) AS uuid,
  toTimeZone(fromUnixTimestamp64Milli(tupleElement(row, 2)), 'UTC') AS timestamp,
  tupleElement(row, 3) AS event, tupleElement(row, 4) AS properties
FROM (SELECT arrayJoin([${rows.map((row) => `tuple(${quote(row.uuid)}, ${row.timestamp}, ${quote(row.event)}, ${quote(JSON.stringify(row.properties))})`).join(",\n")}]) AS row)`;
assert.equal(POSTHOG_EXPERIENCE_HOGQL.match(/FROM events/g)?.length, 1);
assert.equal(POSTHOG_EXPERIENCE_HOGQL.match(/now\(\)/g)?.length, 1);
const query = POSTHOG_EXPERIENCE_HOGQL
  .replace("now()", "toDateTime('2026-09-16 12:00:00', 'UTC')")
  .replace("FROM events", `FROM (${input})`);

if (process.argv.includes("--query")) {
  process.stdout.write(query);
} else {
  const resultPath = process.argv[2];
  assert.ok(resultPath, "Use --query to execute in PostHog, then pass its pipe-delimited MCP result or Query API JSON file here.");
  const text = readFileSync(resultPath, "utf8");
  const result = text.trimStart().startsWith("{") ? JSON.parse(text) : (() => {
    const [header, ...lines] = text.trim().split("\n");
    return { columns: header.split("|"), results: lines.map((line) => line.split("|").map((cell) =>
      cell === "(null)" ? null : /^-?\d+(\.\d+)?$/.test(cell) ? Number(cell) : cell)) };
  })();
  // The actual provider result goes through the production aggregate validator.
  const normalized = postHogAdapterTestSupport.normalizeExperience({ ...result, last_refresh: new Date(cutoff).toISOString() });
  function expect(route: string, metric: string, current: number, previous: number, context: number, p75: number, previousP75: number | null = null, p90 = p75) {
    const raw = result.results.find((row: unknown[]) => row[0] === route);
    assert.ok(raw, route);
    const get = (field: string) => raw[result.columns.indexOf(`${metric}_${field}`)];
    assert.deepEqual([get("current_samples"), get("previous_samples"), get("context_30d_samples")], [current, previous, context], `${route} ${metric} counts`);
    assert.equal(get("current_p75"), p75, `${route} ${metric} p75`);
    assert.ok(Math.abs(get("current_p90") - p90) < 0.000001, `${route} ${metric} p90`);
    assert.equal(get("previous_p75"), previousP75);
    if (context === current) assert.equal(get("context_30d_p75"), p75);
    const observation = normalized.data.metrics.find((row) => row.route === route && row.metric === metric)!;
    assert.ok(observation);
    assert.equal(observation.currentSamples, current);
    assert.equal(observation.currentP75, current >= 10 ? p75 : null);
    assert.equal(observation.quality, current < 10 ? "insufficient" : "partial");
  }
  expect("/applications", "LCP", 10, 0, 10, 100);
  expect("/applications", "INP", 1, 0, 1, 50);
  expect("/applications/:id", "INP", 1, 0, 1, 80);
  expect("/merchants", "CLS", 9, 0, 9, 0);
  expect("/documents", "CLS", 10, 0, 10, 0);
  expect("/online-forms/:id", "LCP", 10, 0, 10, 7.75, null, 9.1);
  expect("/online-forms", "INP", 4, 0, 4, 75);
  expect("/sign-in", "LCP", 9, 0, 9, 106, null, 107.2);
  expect("/sign-up", "INP", 24, 0, 24, 75);
  for (const route of ["/activity", "/software-intelligence", "/(unclassified)", "/", "/forms/packet/:token"]) expect(route, "FCP", 1, 0, 1, 200);
  expect("/residuals", "FCP", 3, 2, 7, 10, 20);
  expect("/documents", "INP", 1, 0, 1, 5);
  expect("/documents", "FCP", 1, 0, 1, 250);
  assert.equal(normalized.data.metrics.length, 17);
  assert.equal(normalized.asOf, new Date(cutoff).toISOString());
  const residuals = normalized.data.metrics.find((row) => row.route === "/residuals")!;
  assert.equal(residuals.context30dP75, 25);
  assert.ok(!normalized.data.metrics.some((row) => row.route === "/dashboard"));
  assert.doesNotMatch(JSON.stringify(normalized), /synthetic-secret|private-id|credential=x/);
  const families = buildExperienceFamilies(normalized.data.metrics);
  assert.equal(families.find((family) => family.name === "Applications")?.cells.LCP.kind, "value");
  console.log(`Web Vitals generated HogQL proof passed (${rows.length} synthetic reports, 17 route/metric populations).`);
}
