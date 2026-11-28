import assert from "node:assert/strict";
import {
  defaultMonthView,
  monthBackHref,
  monthMerchantHref,
  parseMerchantOrigin,
  parseMonthView,
} from "../../modules/residuals/merchant-return";

const id = "00000000-0000-4000-8000-000000000001";
const view = {
  ...defaultMonthView("results", "published", 1),
  query: "Synthetic & / ? merchant",
  provider: "Authorize.Net",
  partner: id,
  show: "attention" as const,
  sort: { key: "revenue" as const, dir: "desc" as const },
  limit: 100,
  scroll: 1234,
};
// Exercise the actual outbound -> Merchant parser -> Back URL -> month parser chain.
for (const state of [
  view,
  { ...view, tab: "files" as const, basis: "draft" as const, revision: 2 },
]) {
  const outbound = new URL(
    monthMerchantHref(id, "2026-10", state),
    "https://example.test",
  );
  assert.equal(outbound.pathname, `/merchants/${id}`);
  const origin = parseMerchantOrigin(
    outbound.searchParams.get("from"),
    outbound.searchParams.get("view"),
  );
  assert.ok(origin?.kind === "month");
  const back = new URL(
    monthBackHref(origin.month, origin.view),
    outbound.origin,
  );
  assert.equal(back.origin, outbound.origin);
  assert.equal(back.pathname, "/residuals/2026-10");
  assert.deepEqual(parseMonthView(back.searchParams.get("view")), state);
}
for (const tab of ["economics", "earnings", "merchants", "agreements"]) {
  assert.deepEqual(parseMerchantOrigin(`partner:${id}:${tab}`), {
    kind: "partner",
    id,
    tab,
  });
}
assert.deepEqual(parseMerchantOrigin(`partner:${id}`), {
  kind: "partner",
  id,
  tab: "economics",
});
assert.deepEqual(parseMerchantOrigin("month:2026-10"), {
  kind: "month",
  month: "2026-10",
  view: undefined,
});
for (const raw of [
  undefined,
  null,
  [],
  ["month:2026-10"],
  "",
  "https://evil.test",
  "//evil.test",
  "javascript:alert(1)",
  "month:2026-13",
  "month:2026-00",
  "month:2026-1",
  "month:2026-10:extra",
  "month:2026-10/../../evil",
  `partner:${id}:unknown`,
  `partner:${id}:earnings:extra`,
  `partner:${id}:`,
  "partner:missing:earnings",
]) {
  assert.equal(parseMerchantOrigin(raw), null, String(raw));
}
for (const change of [
  { revision: -1 },
  { revision: "1" },
  { basis: "other" },
  { tab: "other" },
  { query: "a".repeat(501) },
  { provider: "\n" },
  { partner: "foreign" },
  { show: "other" },
  { limit: 0 },
  { limit: 51 },
  { limit: 100050 },
  { scroll: -1 },
  { scroll: 2.5 },
  { sort: { key: "other", dir: "asc" } },
  { sort: { key: "name", dir: "other" } },
  { sort: { key: "name", dir: "asc", url: "//evil.test" } },
  { url: "//evil.test" },
]) {
  const invalid = JSON.stringify({ ...view, ...change });
  assert.equal(parseMonthView(invalid), null, invalid);
  assert.equal(parseMerchantOrigin("month:2026-10", invalid), null);
}
for (const raw of [
  "{",
  "null",
  "[]",
  "{}",
  [JSON.stringify(view)],
  "https://evil.test",
]) {
  assert.equal(parseMonthView(raw), null);
}
assert.equal(
  parseMerchantOrigin(`partner:${id}:earnings`, JSON.stringify(view)),
  null,
);
console.log(
  "PASS 977: complete view round trips, legacy origins, allowed tabs, malformed/external origin rejection",
);
