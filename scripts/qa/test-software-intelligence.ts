import "./software-intelligence-env";
import { validSource } from "@/modules/software-intelligence/snapshot";
import { snapshotFixture, fixtureCollectors } from "./software-intelligence-snapshot-fixture";
import { refreshSoftwareIntelligence } from "@/modules/software-intelligence/refresh.server";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  POSTHOG_EXPERIENCE_HOGQL,
  POSTHOG_USAGE_CAPABILITIES_HOGQL,
  POSTHOG_USAGE_ROUTES_HOGQL,
  postHogAdapterTestSupport,
  readPostHogExperience,
  readPostHogUsageWhere,
  readPostHogUsageCapabilities,
} from "@/modules/software-intelligence/adapters/posthog.server";
import {
  readRuntimeJourneys,
  runtimeJourneyTestSupport,
} from "@/modules/software-intelligence/adapters/runtime-journeys.server";
import {
  readSentryReliability,
  SENTRY_ISSUES_PATH,
  sentryAdapterTestSupport,
} from "@/modules/software-intelligence/adapters/sentry.server";
import {
  createVercelDeploymentListPath,
  readVercelProductionChanges,
  vercelAdapterTestSupport,
} from "@/modules/software-intelligence/adapters/vercel.server";
import {
  HOGQL_ROUTE_FAMILY_EXPRESSION,
  isInternalUsageRoute,
  normalizeSoftwareIntelligenceRoute,
} from "@/modules/software-intelligence/normalization/routes";
import { normalizeProductionChanges } from "@/modules/software-intelligence/normalization/production-changes";
import {
  createSoftwareIntelligenceReadModelLoader,
  SoftwareIntelligenceAuthorizationError,
} from "@/modules/software-intelligence/read-model.server";
import { createCachedSourceReader, type SoftwareIntelligenceSourceTiming } from "@/modules/software-intelligence/source-state.server";
import {
  buildCapabilityUsageGroups,
  buildExperienceFamilies,
  buildRouteUsageGroups,
  EXPERIENCE_FAMILY_NAMES,
  INTERNAL_USAGE_FAMILIES,
  usageGroupsReconcile,
} from "@/components/software-intelligence/view-model";

const fixedNow = new Date("2026-09-06T18:00:00.000Z");

function context(role: "admin" | "standard", status: "active" | "invited") {
  return {
    user: { id: "user-1", email: "user@example.com", name: "User" },
    organization: { id: "organization-1", name: "Example Workspace" },
    membership: {
      id: "membership-1",
      role,
      status,
      canRevealSensitiveData: false,
    },
  } as const;
}

async function testAuthorizationAndIsolation() {
  for (const deniedContext of [null, context("standard", "active"), context("admin", "invited")]) {
    let reads = 0;
    const denied = createSoftwareIntelligenceReadModelLoader({
      getContext: async () => deniedContext,
      storage: { read: async () => { reads++; return null; } },
    });
    await assert.rejects(denied(), SoftwareIntelligenceAuthorizationError);
    assert.equal(reads, 0, "Denied contexts must trigger zero Blob reads.");
  }
  const identity = { environment: "development", organizationId: "organization-1" } as const;
  const snapshot = snapshotFixture(identity, fixedNow);
  const organizations: string[] = [];
  const admin = createSoftwareIntelligenceReadModelLoader({
    getContext: async () => context("admin", "active"),
    environment: () => "development",
    storage: { read: async (target) => {
      organizations.push(target.organizationId);
      return { value: snapshot, etag: '"one"' };
    } },
    now: () => fixedNow,
  });
  const model = await admin();
  assert.deepEqual(organizations, ["organization-1"]);
  assert.equal(model.experience.availability, "complete");
  assert.equal(model.reliability.availability, "complete");
}

async function testSourceStateSemantics() {
  const reader = createCachedSourceReader<{ value: number }>({
    source: "experience",
    onTiming: () => {},
    ttlMs: 1_000,
    maxStaleMs: 10_000,
    failureTtlMs: 500,
    defaultFailureLimitation: "Refresh failed.",
  });
  let loads = 0;
  const first = await reader.read(async () => {
    loads += 1;
    return {
      data: { value: 1 },
      availability: "complete",
      outcome: "data",
      asOf: fixedNow.toISOString(),
    };
  }, fixedNow);
  assert.equal(first.freshness, "fresh");

  const cached = await reader.read(async () => {
    loads += 1;
    throw new Error("must not run");
  }, new Date(fixedNow.getTime() + 500));
  assert.equal(cached.freshness, "fresh");
  assert.equal(loads, 1);

  const stale = await reader.read(async () => {
    throw new Error("secret provider detail");
  }, new Date(fixedNow.getTime() + 2_000));
  assert.equal(stale.freshness, "stale");
  assert.deepEqual(stale.data, { value: 1 });
  assert.equal(stale.outcome, "data");
  assert.deepEqual(stale.limitations, ["Refresh failed."]);

  reader.clear();
  const unavailable = await reader.read(async () => {
    throw new Error("secret provider detail");
  }, fixedNow);
  assert.equal(unavailable.availability, "unavailable");
  assert.equal(unavailable.freshness, "unknown");
  assert.equal(unavailable.outcome, "unknown");
  assert.equal(unavailable.data, null);

  reader.clear();
  const zero = await reader.read(async () => ({
    data: { value: 0 },
    availability: "complete",
    outcome: "zero",
    asOf: fixedNow.toISOString(),
  }), fixedNow);
  assert.equal(zero.outcome, "zero");
  assert.equal(zero.freshness, "fresh");
}

const experienceColumns = ["route", ...["LCP", "INP", "CLS", "FCP"].flatMap((metric) =>
  ["current_p75", "previous_p75", "current_p90", "current_samples", "previous_samples", "context_30d_p75", "context_30d_samples", "latest_at"].map((field) => `${metric}_${field}`))];
const routeColumns = ["route", "current_count", "previous_count", "identified_staff", "latest_at"];
const capabilityColumns = ["event", ...routeColumns.slice(1), "workflow_context"];
function queryFixture(query: string, rows: readonly (readonly unknown[])[]) {
  return { columns: query === POSTHOG_EXPERIENCE_HOGQL ? experienceColumns
      : query === POSTHOG_USAGE_ROUTES_HOGQL ? routeColumns : capabilityColumns,
    results: rows, last_refresh: new Date().toISOString(), is_cached: false, hasMore: false };
}
function wideExperience(rows: unknown[][]) {
  const wide = new Map<unknown, unknown[]>();
  for (const row of rows) {
    const target = wide.get(row[0]) ?? [row[0], ...Array.from({ length: 4 }, () =>
      [null, null, null, 0, 0, null, 0, "1970-01-01T00:00:00Z"]).flat()];
    target.splice(1 + ["LCP", "INP", "CLS", "FCP"].indexOf(row[1] as string) * 8, 8, ...row.slice(2));
    wide.set(row[0], target);
  }
  return [...wide.values()];
}

async function testPostHog() {
  assert.equal(normalizeSoftwareIntelligenceRoute("/applications/private-id?x=1"), "/applications/:id");
  assert.equal(normalizeSoftwareIntelligenceRoute("/forms/packet/secret-token"), "/forms/packet/:token");
  assert.equal(normalizeSoftwareIntelligenceRoute("/activity"), "/activity");
  assert.equal(normalizeSoftwareIntelligenceRoute("/software-intelligence?view=current"), "/software-intelligence");
  assert.equal(normalizeSoftwareIntelligenceRoute("/products/international"), "/products/:slug");
  assert.equal(normalizeSoftwareIntelligenceRoute("https://bad.example/path"), "/(unclassified)");
  assert.equal(isInternalUsageRoute("/"), true);
  assert.equal(isInternalUsageRoute("/activity"), true);
  assert.equal(isInternalUsageRoute("/software-intelligence"), true);
  assert.equal(isInternalUsageRoute("/products/:slug"), true);
  assert.match(HOGQL_ROUTE_FAMILY_EXPRESSION, /'\/activity'/);
  assert.match(HOGQL_ROUTE_FAMILY_EXPRESSION, /'\/software-intelligence'/);

  for (const query of [
    POSTHOG_EXPERIENCE_HOGQL,
    POSTHOG_USAGE_ROUTES_HOGQL,
    POSTHOG_USAGE_CAPABILITIES_HOGQL,
  ]) {
    assert.match(query, /app\.example\.invalid/);
    assert.match(query, /LIMIT (100|400)/);
    assert.equal(query.includes("person.properties"), false);
  }
  assert.match(POSTHOG_EXPERIENCE_HOGQL, /INTERVAL 30 DAY/);
  for (const query of [
    POSTHOG_USAGE_ROUTES_HOGQL,
    POSTHOG_USAGE_CAPABILITIES_HOGQL,
  ]) {
    assert.equal(
      query.match(/properties\.\$is_identified = true/g)?.length,
      1,
      "Identification must constrain distinct-staff counts, not aggregate Usage totals.",
    );
    assert.match(
      query,
      /uniqIf\(person_id, timestamp >= now\(\) - INTERVAL 30 DAY AND properties\.\$is_identified = true\)/,
    );
    assert.doesNotMatch(
      query,
      /AND timestamp >= now\(\) - INTERVAL 60 DAY\s+AND properties\.\$is_identified = true\s+GROUP BY/,
    );
  }
  assert.equal(POSTHOG_USAGE_CAPABILITIES_HOGQL.includes("workflow_public_"), false);

  postHogAdapterTestSupport.clearCaches();
  const experienceResult = await readPostHogExperience({
    query: async () => queryFixture(POSTHOG_EXPERIENCE_HOGQL, wideExperience([
        ["/applications/:id", "LCP", 2200, 2300, 2800, 12, 11, 2250, 30, fixedNow.toISOString()],
        ["/forms/packet/:token", "INP", 100, 90, 140, 4, 12, 95, 20, fixedNow.toISOString()],
      ])),
  });
  assert.ok(validSource("experience", experienceResult));
  assert.equal(experienceResult.data?.metrics[0].route, "/applications/:id");
  assert.equal(experienceResult.data?.metrics[0].quality, "complete");
  assert.equal(experienceResult.data?.metrics[1].currentP75, null);
  assert.equal(experienceResult.data?.metrics[1].previousP75, 90);
  assert.equal(experienceResult.data?.metrics[1].currentP90, 140);
  assert.equal(experienceResult.data?.metrics[1].context30dP75, 95);
  assert.equal(experienceResult.data?.metrics[1].quality, "insufficient");

  let uncachedReads = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    const uncached = await readPostHogExperience({ uncached: true, query: async () => {
      uncachedReads++; return queryFixture(POSTHOG_EXPERIENCE_HOGQL, []);
    } });
    assert.ok(validSource("experience", uncached));
  }
  assert.equal(uncachedReads, 2, "Hourly collection bypasses warm provider caches.");
  postHogAdapterTestSupport.clearCaches();
  const usageResult = await readPostHogUsageWhere({
    query: async (query) => queryFixture(query, [["/applications/:id", 10, 6, 2, fixedNow.toISOString()]]),
  });
  const capabilityResult = await readPostHogUsageCapabilities({
    query: async (query) => queryFixture(query, [["workflow_application_opened", 8, 5, 2, fixedNow.toISOString(), ""]]),
  });
  assert.ok(validSource("usageWhere", usageResult));
  assert.ok(validSource("usageCapabilities", capabilityResult));
  assert.equal(usageResult.availability, "partial");
  assert.deepEqual(usageResult.data?.authenticatedRoutePageviews, { current: 10, previous: 6 });
  assert.equal(usageResult.data?.identifiedRouteStaff, 2);
  assert.deepEqual(capabilityResult.data?.approvedCapabilityEvents, { current: 8, previous: 5 });
  assert.equal(capabilityResult.data?.identifiedCapabilityStaff, 2);
  assert.equal(usageResult.data?.identifiedCountsAreLowerBounds, true);

  postHogAdapterTestSupport.clearCaches();
  const failedExperience = await readPostHogExperience({
    query: async () => {
      throw new Error("failed");
    },
  });
  const successfulUsage = await readPostHogUsageWhere({
    query: async (query) => queryFixture(query, []),
  });
  assert.equal(failedExperience.availability, "unavailable");
  assert.equal(successfulUsage.outcome, "zero");

  // The real adapter must preserve context and counts for the same shared event
  // in multiple families, including a previous-only unclassified remainder.
  postHogAdapterTestSupport.clearCaches();
  const contextualWhere = await readPostHogUsageWhere({
    query: async (query) => queryFixture(query, [["/", 7, 3, 1, fixedNow.toISOString()]]),
  });
  const contextual = await readPostHogUsageCapabilities({
    query: async (query) => queryFixture(query, [
          ["workflow_completion_link_copied", 4, 2, 1, fixedNow.toISOString(), "internal_application"],
          ["workflow_completion_link_copied", 3, 1, 2, fixedNow.toISOString(), "online_form"],
          ["workflow_pricing_saved", 2, 1, 1, fixedNow.toISOString(), "online_form"],
          ["workflow_pricing_saved", 1, 2, 1, fixedNow.toISOString(), "internal_application"],
          ["workflow_completion_link_copied", 0, 5, 0, fixedNow.toISOString(), "unclassified"],
        ]),
  });
  assert.deepEqual(contextualWhere.data?.authenticatedRoutePageviews, { current: 7, previous: 3 });
  assert.equal(contextual.data?.identifiedCapabilityStaff, 2);
  const contextGroups = buildCapabilityUsageGroups(contextual.data!.capabilities);
  for (const [name, current, previous] of [
    ["Applications", 5, 4], ["Online Forms Administration", 5, 2], ["Unclassified", 0, 5],
  ] as const) {
    const group = contextGroups.find((row) => row.name === name)!;
    assert.equal(group.current, current);
    assert.equal(group.previous, previous);
  }
  assert.equal(usageGroupsReconcile(contextGroups, contextual.data!.approvedCapabilityEvents), true);
  assert.equal(usageGroupsReconcile(contextGroups, { current: 11, previous: 11 }), false);
  assert.match(POSTHOG_USAGE_CAPABILITIES_HOGQL, /GROUP BY event, workflow_context/);
  assert.match(POSTHOG_USAGE_CAPABILITIES_HOGQL, /properties.workflow_area/);
  assert.doesNotMatch(POSTHOG_USAGE_CAPABILITIES_HOGQL, /'\/applications\/new'/);
}

async function testPostHogEvidenceValidation() {
  const cases = [
    [POSTHOG_EXPERIENCE_HOGQL, postHogAdapterTestSupport.normalizeExperience,
      wideExperience([["/applications", "LCP", 2200, 2300, 2800, 12, 11, 2250, 30, fixedNow.toISOString()]])],
    [POSTHOG_USAGE_ROUTES_HOGQL, postHogAdapterTestSupport.normalizeUsageWhere,
      [["/applications", 12, 11, 2, fixedNow.toISOString()]]],
    [POSTHOG_USAGE_CAPABILITIES_HOGQL, postHogAdapterTestSupport.normalizeUsageCapabilities,
      [["workflow_application_opened", 12, 11, 2, fixedNow.toISOString(), ""]]],
  ] as const;
  for (const [query, normalize, rows] of cases) {
    const valid = queryFixture(query, [...rows]);
    assert.equal(normalize(valid).outcome, "data");
    assert.equal(normalize(queryFixture(query, [])).outcome, "zero");
    for (const malformed of [
      { ...valid, results: [{}] },
      { ...valid, results: [[...rows[0], "unexpected"]] },
      { ...valid, columns: [] },
      { ...valid, results: [] , query_status: { complete: false } },
      { ...valid, results: [], query_status: { complete: true, error: "failed" } },
      { ...valid, results: [], error: "failed" },
      { ...valid, hasMore: true },
      { ...valid, results: Array.from({ length: 100 }, () => rows[0]) },
      { ...valid, last_refresh: undefined },
      { ...valid, last_refresh: "not a date" },
      { ...valid, is_cached: "false" },
      { ...valid, cache_target_age: "not a date" },
    ]) assert.throws(() => normalize(malformed), /invalid aggregate evidence/);
    const badCount = [...rows[0]];
    badCount[query === POSTHOG_EXPERIENCE_HOGQL ? 4 : 1] = "not a count";
    assert.throws(() => normalize({ ...valid, results: [badCount] }), /invalid aggregate evidence/);
  }
  const absent = postHogAdapterTestSupport.normalizeExperience(queryFixture(POSTHOG_EXPERIENCE_HOGQL,
    [["/applications", ...Array.from({ length: 4 }, () => [null, null, null, 0, 0, null, 0, "1970-01-01T00:00:00Z"]).flat()]]));
  assert.equal(absent.outcome, "zero");
  assert.equal(absent.asOf, null, "Absent metric groups must not create epoch evidence.");
  const invalidPercentile = wideExperience([["/applications", "LCP", null, 2300, 2800, 12, 11, 2250, 30, fixedNow.toISOString()]]);
  assert.throws(() => postHogAdapterTestSupport.normalizeExperience(queryFixture(POSTHOG_EXPERIENCE_HOGQL, invalidPercentile)));
}

async function testExperienceAggregateRoutes() {
  const originalNow = Date.now;
  let now = originalNow();
  Date.now = () => now;
  const good = wideExperience([["/applications/:id", "LCP", 2200, 2300, 2800, 12, 11, 2250, 30, new Date(now).toISOString()]])[0];
  const absent = ["/(unclassified)", ...Array.from({ length: 4 }, () =>
    [null, null, null, 0, 0, null, 0, "1970-01-01T00:00:00Z"]).flat()];
  const response = (rows: unknown[][]) => ({
    ...queryFixture(POSTHOG_EXPERIENCE_HOGQL, rows), last_refresh: new Date(now).toISOString(),
  });
  try {
    for (const route of ["garbage", "/unknown", "/applications/private-id", "/applications?query=1"]) {
      for (const template of [absent, good]) {
        const bad = [route, ...template.slice(1)];
        for (const rows of [[bad], [good, bad]]) {
          postHogAdapterTestSupport.clearCaches();
          const result = await readPostHogExperience({ query: async () => response(rows) });
          assert.equal(result.availability, "unavailable");
          assert.equal(result.freshness, "unknown");
          assert.equal(result.outcome, "unknown");
          assert.equal(result.data, null, "Invalid route evidence cannot be omitted as zero or relabeled as unclassified data.");
        }

        postHogAdapterTestSupport.clearCaches();
        const initial = await readPostHogExperience({ query: async () => response([good]) });
        assert.equal(initial.freshness, "fresh");
        assert.equal(initial.outcome, "data");
        now += 16 * 60_000;
        let attempts = 0;
        const query = async () => { attempts++; return response([bad]); };
        const fallback = await readPostHogExperience({ query });
        assert.equal(attempts, 1);
        assert.equal(fallback.freshness, "stale");
        assert.equal(fallback.outcome, "data");
        assert.deepEqual(fallback.data, initial.data);
        assert.deepEqual(fallback.calculation, initial.calculation);
        assert.equal(fallback.fetchedAt, initial.fetchedAt);
        await readPostHogExperience({ query });
        assert.equal(attempts, 1, "Failed route validation must use the existing cooldown.");
      }
    }

    for (const rows of [[], [absent]]) {
      postHogAdapterTestSupport.clearCaches();
      const result = await readPostHogExperience({ query: async () => response(rows) });
      assert.equal(result.freshness, "fresh");
      assert.equal(result.outcome, "zero");
      assert.deepEqual(result.data?.metrics, []);
      assert.equal(result.asOf, null);
    }
    postHogAdapterTestSupport.clearCaches();
    const unclassified = await readPostHogExperience({ query: async () => response([["/(unclassified)", ...good.slice(1)]]) });
    assert.equal(unclassified.outcome, "data");
    assert.deepEqual(unclassified.data?.metrics.map(({ route, metric }) => ({ route, metric })),
      [{ route: "/(unclassified)", metric: "LCP" }], "Keep canonical unclassified evidence and omit only its three no-sample metric groups.");
  } finally {
    Date.now = originalNow;
    postHogAdapterTestSupport.clearCaches();
  }
}

async function testUsageAggregateValidation() {
  const originalNow = Date.now;
  let now = originalNow();
  Date.now = () => now;
  try {
    for (const [sql, read, key, suffix] of [
      [POSTHOG_USAGE_ROUTES_HOGQL, readPostHogUsageWhere, "/applications", []],
      [POSTHOG_USAGE_CAPABILITIES_HOGQL, readPostHogUsageCapabilities, "workflow_application_opened", [""]],
    ] as const) {
      const row = (current: number, identified: number) => [key, current, 2, identified, new Date(now).toISOString(), ...suffix];
      const good = row(3, 1);
      const malformed = [row(0, 1)];
      if (sql === POSTHOG_USAGE_ROUTES_HOGQL) {
        for (const route of ["garbage", "/unknown", "/applications/private-id", "/applications?query=1"]) {
          malformed.push([route, ...good.slice(1)]);
        }
      }
      for (const bad of malformed) {
        for (const rows of [[bad], [good, bad]]) {
          postHogAdapterTestSupport.clearCaches();
          const failed = await read({ query: async () => queryFixture(sql, rows) });
          assert.equal(failed.availability, "unavailable");
          assert.equal(failed.outcome, "unknown");
          assert.equal(failed.freshness, "unknown");
          assert.equal(failed.data, null, "Malformed evidence must fail the entire dataset, not be filtered into zero or partial data.");
        }

        postHogAdapterTestSupport.clearCaches();
        const valid = { ...queryFixture(sql, [good]), last_refresh: new Date(now).toISOString() };
        const initial = await read({ query: async () => valid });
        assert.equal(initial.outcome, "data");
        assert.equal(initial.freshness, "fresh");
        now += 16 * 60_000;
        let attempts = 0;
        const query = async () => {
          attempts++;
          return { ...queryFixture(sql, [bad]), last_refresh: new Date(now).toISOString() };
        };
        const fallback = await read({ query });
        assert.equal(attempts, 1, "The expired cache must actually attempt validation.");
        assert.equal(fallback.outcome, "data");
        assert.equal(fallback.freshness, "stale");
        assert.deepEqual(fallback.data, initial.data);
        assert.deepEqual(fallback.calculation, initial.calculation);
        assert.equal(fallback.fetchedAt, initial.fetchedAt);
        await read({ query });
        assert.equal(attempts, 1, "Validation failure must enter the normal cooldown.");
      }

      postHogAdapterTestSupport.clearCaches();
      const previousOnly = await read({ query: async () => ({ ...queryFixture(sql, [row(0, 0)]), last_refresh: new Date(now).toISOString() }) });
      assert.equal(previousOnly.outcome, "data", "Previous-only observations with no current identified users remain valid.");
      assert.equal(previousOnly.freshness, "fresh");
      postHogAdapterTestSupport.clearCaches();
      const empty = await read({ query: async () => ({ ...queryFixture(sql, []), last_refresh: new Date(now).toISOString() }) });
      assert.equal(empty.outcome, "zero");
      assert.equal(empty.freshness, "fresh");
    }

    const excluded = ["/(unclassified)", "/login", "/sign-in", "/sign-up", "/forms/:slug", "/forms/packet/:token", "/dashboard/dev-tools/:tool"]
      .map((route) => [route, 1, 2, 1, new Date(now).toISOString()]);
    for (const included of [[], [["/applications/:id", 3, 2, 1, new Date(now).toISOString()]]]) {
      postHogAdapterTestSupport.clearCaches();
      const result = await readPostHogUsageWhere({ query: async () => ({
        ...queryFixture(POSTHOG_USAGE_ROUTES_HOGQL, [...excluded, ...included]), last_refresh: new Date(now).toISOString(),
      }) });
      assert.equal(result.outcome, included.length ? "data" : "zero");
      assert.equal(result.data?.routes.length, included.length);
      assert.equal(result.data?.authenticatedRoutePageviews.current, included.length ? 3 : 0);
    }
  } finally {
    Date.now = originalNow;
    postHogAdapterTestSupport.clearCaches();
  }
}

async function testIndependentPostHogDatasets() {
  for (const slowQuery of [POSTHOG_USAGE_ROUTES_HOGQL, POSTHOG_USAGE_CAPABILITIES_HOGQL]) {
    postHogAdapterTestSupport.clearCaches();
    const blocked = deferred<ReturnType<typeof queryFixture>>();
    let calls = 0;
    const query = async (sql: string) => {
      calls++;
      if (sql === slowQuery) return blocked.promise;
      return queryFixture(sql, sql === POSTHOG_USAGE_ROUTES_HOGQL
        ? [["/applications", 7, 3, 1, fixedNow.toISOString()]]
        : [["workflow_application_opened", 7, 3, 1, fixedNow.toISOString(), ""]]);
    };
    const where = readPostHogUsageWhere({ query });
    const capabilities = readPostHogUsageCapabilities({ query });
    const slow = slowQuery === POSTHOG_USAGE_ROUTES_HOGQL ? where : capabilities;
    const fast = slowQuery === POSTHOG_USAGE_ROUTES_HOGQL ? capabilities : where;
    let slowResolved = false;
    void slow.then(() => { slowResolved = true; });
    assert.equal((await fast).outcome, "data");
    assert.equal(slowResolved, false);
    blocked.reject(new Error("private provider failure"));
    assert.equal((await slow).availability, "unavailable");
    assert.equal((await slow).outcome, "unknown");
    const again = await Promise.all([readPostHogUsageWhere({ query }), readPostHogUsageCapabilities({ query })]);
    assert.equal(calls, 2, "Fresh sibling and failed sibling cooldown must both avoid another query.");
    assert.equal(again.filter((result) => result.outcome === "data").length, 1);
  }
}

async function testCalculationAgeAndRecovery() {
  const hour = 60 * 60_000;
  const anchor = fixedNow.getTime();
  let now = anchor;
  let attempts = 0;
  const reader = createCachedSourceReader<{ value: number }>({
    source: "experience", ttlMs: 15 * 60_000, maxStaleMs: 24 * hour,
    failureTtlMs: 60_000, wallClock: () => now, onTiming: () => {},
    defaultFailureLimitation: "Refresh failed.",
  });
  const loaded = (calculatedAt: number, value = 7) => ({
    data: { value }, availability: "complete" as const, outcome: "data" as const,
    asOf: new Date(anchor - 2 * hour).toISOString(),
    calculation: { calculatedAt: new Date(calculatedAt).toISOString(), isCached: true,
      cacheTargetAge: null as string | null, nextAllowedClientRefresh: null },
  });
  const fail = async () => { attempts++; throw new Error("private failure"); };
  const initial = await reader.read(async () => loaded(anchor));
  now += 16 * 60_000;
  const stale = await reader.read(fail);
  assert.equal(stale.freshness, "stale");
  assert.deepEqual(stale.calculation, initial.calculation);
  assert.equal(stale.fetchedAt, initial.fetchedAt);
  now += 1;
  await reader.read(fail);
  assert.equal(attempts, 1, "A stale fallback must enter the same cooldown as unavailable.");
  now += 60_000;
  const recovered = await reader.read(async () => loaded(now, 8));
  assert.equal(recovered.freshness, "fresh");
  assert.equal(recovered.data?.value, 8);
  assert.deepEqual(recovered.limitations, []);

  reader.clear();
  now = anchor + 23 * hour;
  const old = await reader.read(async () => loaded(anchor));
  assert.equal(old.freshness, "stale", "A provider cache hit does not renew calculation age.");
  assert.equal(old.calculation?.calculatedAt, fixedNow.toISOString());
  now = anchor + 24 * hour - 1;
  const blocked = deferred<ReturnType<typeof loaded>>();
  const pending = reader.read(() => blocked.promise);
  const joined = reader.read(fail);
  now = anchor + 24 * hour;
  blocked.reject(new Error("refresh crossed age boundary"));
  for (const result of await Promise.all([pending, joined])) {
    assert.equal(result.data, null, "Expired evidence must not escape through a failed refresh or join.");
    assert.equal(result.outcome, "unknown");
  }
  const before = attempts;
  now += 1;
  await reader.read(fail);
  assert.equal(attempts, before);
  now += 60_000;
  assert.equal((await reader.read(async () => loaded(now))).freshness, "fresh");

  for (const age of [24 * hour - 1, 24 * hour, 24 * hour + 1, -1]) {
    reader.clear();
    now = anchor + age;
    const result = await reader.read(async () => loaded(anchor));
    assert.equal(result.availability, age >= 0 && age < 24 * hour ? "complete" : "unavailable");
  }
  reader.clear();
  now = anchor + 24 * hour - 1;
  const lateSuccess = deferred<ReturnType<typeof loaded>>();
  const pendingSuccess = reader.read(() => lateSuccess.promise);
  now++;
  lateSuccess.resolve(loaded(anchor));
  assert.equal((await pendingSuccess).availability, "unavailable", "Validate age after a successful provider wait too.");

  reader.clear();
  now = anchor;
  const providerExpired = loaded(anchor);
  providerExpired.calculation = { ...providerExpired.calculation, cacheTargetAge: fixedNow.toISOString() };
  assert.equal((await reader.read(async () => providerExpired)).freshness, "stale");
  reader.clear();
  assert.equal((await reader.read(fail)).availability, "unavailable", "Cold state has no retention guarantee.");
}

async function testQueryApiTransport() {
  postHogAdapterTestSupport.clearCaches();
  const originalFetch = globalThis.fetch;
  const originalToken = process.env.POSTHOG_SOFTWARE_INTELLIGENCE_TOKEN;
  process.env.POSTHOG_SOFTWARE_INTELLIGENCE_TOKEN = "synthetic-test-token";
  const names: string[] = [];
  try {
    globalThis.fetch = async (input, init) => {
      assert.equal(String(input), "https://us.posthog.com/api/projects/12345/query/");
      assert.equal(init?.method, "POST");
      assert.equal(init?.cache, "no-store");
      assert.ok(init?.signal instanceof AbortSignal);
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer synthetic-test-token");
      const body = JSON.parse(init!.body as string);
      assert.equal(body.refresh, "blocking");
      assert.equal(body.query.kind, "HogQLQuery");
      names.push(body.name);
      return new Response(JSON.stringify(queryFixture(body.query.query, [])), { status: 200 });
    };
    const results = await Promise.all([readPostHogExperience(), readPostHogUsageWhere(), readPostHogUsageCapabilities()]);
    assert.ok(results.every((result) => result.outcome === "zero" && result.calculation));
    assert.equal(new Set(names).size, 3);
    assert.doesNotMatch(JSON.stringify(results), /synthetic-test-token|Bearer/);
    postHogAdapterTestSupport.clearCaches();
    globalThis.fetch = async () => new Response(JSON.stringify({ error: "private" }), { status: 429 });
    const failed = await readPostHogUsageWhere();
    assert.equal(failed.outcome, "unknown");
    assert.equal(failed.data, null);
    assert.doesNotMatch(JSON.stringify(failed), /private/);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalToken === undefined) delete process.env.POSTHOG_SOFTWARE_INTELLIGENCE_TOKEN;
    else process.env.POSTHOG_SOFTWARE_INTELLIGENCE_TOKEN = originalToken;
    postHogAdapterTestSupport.clearCaches();
  }
}

async function testQueryDeadlines() {
  // Real HTTP and native AbortSignal timers; redirect only the destination to
  // loopback. AsyncLocalStorage keeps independent concurrent requests identified.
  type Scenario = { mode: "success" | "headers" | "body"; calls: number; signal?: AbortSignal };
  const scenarios: Scenario[] = [];
  const active = new AsyncLocalStorage<number>();
  const nativeFetch = globalThis.fetch;
  const originalToken = process.env.POSTHOG_SOFTWARE_INTELLIGENCE_TOKEN;
  process.env.POSTHOG_SOFTWARE_INTELLIGENCE_TOKEN = "synthetic-timeout-token";
  postHogAdapterTestSupport.clearCaches();
  const server = createServer(async (request, response) => {
    const scenario = scenarios[Number(request.url!.slice(1))];
    let body = "";
    for await (const chunk of request) body += chunk;
    if (scenario.mode === "headers") return; // No response headers at all.
    response.writeHead(200, { "Content-Type": "application/json" });
    if (scenario.mode === "body") { response.write('{"results":'); return; }
    const payload = { ...queryFixture(JSON.parse(body).query.query, []), last_refresh: new Date().toISOString() };
    const timer = setTimeout(() => response.end(JSON.stringify(payload)), 9_000);
    response.on("close", () => clearTimeout(timer));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  // Removing the production deadline must fail this test rather than hang it.
  const watchdog = setTimeout(() => server.closeAllConnections(), 25_000);
  const address = server.address() as { port: number };
  globalThis.fetch = (input, init) => {
    assert.equal(String(input), "https://us.posthog.com/api/projects/12345/query/");
    const id = active.getStore();
    assert.notEqual(id, undefined, "No unscoped network calls in deadline proof.");
    const scenario = scenarios[id!];
    scenario.calls++;
    scenario.signal = init!.signal as AbortSignal;
    assert.equal(JSON.parse(init!.body as string).refresh, "blocking");
    return nativeFetch(`http://127.0.0.1:${address.port}/${id}`, init);
  };
  function check<T extends { data: unknown; outcome: string }>(read: () => Promise<T>, mode: Scenario["mode"], budget: number) {
    const scenario: Scenario = { mode, calls: 0 };
    const id = scenarios.push(scenario) - 1;
    return active.run(id, async () => {
      const started = performance.now();
      const result = await read();
      const elapsed = performance.now() - started;
      assert.equal(scenario.calls, 1, "Timeouts must not cause retries.");
      assert.ok(elapsed >= (mode === "success" ? 9_000 : budget) - 100, `Premature settlement after ${elapsed}ms.`);
      assert.ok(elapsed < (mode === "success" ? 20_000 : budget + 2_000), `Late settlement after ${elapsed}ms.`);
      if (mode === "success") {
        assert.notEqual(result.data, null);
        assert.equal(scenario.signal!.aborted, false);
      } else {
        assert.equal(result.data, null);
        assert.equal(result.outcome, "unknown");
        assert.equal(scenario.signal!.aborted, true);
        assert.equal(scenario.signal!.reason.name, "TimeoutError");
      }
      return result;
    });
  }
  try {
    const checks: Promise<unknown>[] = [];
    for (const read of [readPostHogUsageWhere, readPostHogUsageCapabilities]) {
      for (const mode of ["success", "headers", "body"] as const) {
        checks.push(check<Awaited<ReturnType<typeof read>>>(() => read({ uncached: true }), mode, 20_000));
      }
      checks.push(check<Awaited<ReturnType<typeof read>>>(() => read(), "body", 8_000));
    }
    checks.push(check(() => readPostHogExperience(), "headers", 8_000));
    checks.push(check(() => readPostHogExperience({ uncached: true }), "body", 8_000));

    // Exercise the actual writer with both orders of Usage success/timeout.
    for (const whereSucceeds of [true, false]) {
      const identity = { environment: "development", organizationId: "synthetic-deadline" } as const;
      const prior = snapshotFixture(identity, new Date(Date.now() - 2 * 3_600_000));
      const collectors = fixtureCollectors(snapshotFixture(identity));
      let written: typeof prior | undefined;
      checks.push(refreshSoftwareIntelligence({ identity, collectors: {
        ...collectors,
        usageWhere: () => check(() => readPostHogUsageWhere({ uncached: true }), whereSucceeds ? "success" : "body", 20_000),
        usageCapabilities: () => check(() => readPostHogUsageCapabilities({ uncached: true }), whereSucceeds ? "body" : "success", 20_000),
      }, storage: {
        read: async () => ({ value: structuredClone(prior), etag: '"prior"' }),
        write: async (snapshot, etag) => { assert.equal(etag, '"prior"'); written = snapshot; return "written"; },
      } }).then((result) => {
        assert.deepEqual(result, { result: "written", failedSources: 1 });
        const success = whereSucceeds ? "usageWhere" : "usageCapabilities";
        const failure = whereSucceeds ? "usageCapabilities" : "usageWhere";
        assert.equal(written!.refresh[success].succeeded, true);
        assert.equal(written!.refresh[failure].succeeded, false);
        assert.deepEqual(written!.report[failure].data, prior.report[failure].data);
        assert.deepEqual(written!.report[failure].calculation, prior.report[failure].calculation);
        assert.equal(written!.report[failure].asOf, prior.report[failure].asOf);
        assert.equal(written!.report[failure].fetchedAt, prior.report[failure].fetchedAt);
        assert.equal(written!.report[failure].freshness, "stale");
      }));
    }
    const results = await Promise.allSettled(checks);
    for (const result of results) if (result.status === "rejected") throw result.reason;
    console.log("PostHog real HTTP deadline checks passed: 9s success, 20s header/body abort, 8s defaults, independent writer fallback.");
  } finally {
    clearTimeout(watchdog);
    globalThis.fetch = nativeFetch;
    if (originalToken === undefined) delete process.env.POSTHOG_SOFTWARE_INTELLIGENCE_TOKEN;
    else process.env.POSTHOG_SOFTWARE_INTELLIGENCE_TOKEN = originalToken;
    postHogAdapterTestSupport.clearCaches();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function testPresentationContract() {
  const routeGroups = buildRouteUsageGroups([
    { route: "/applications", current: 4, previous: 2, identifiedStaff: 2 },
    { route: "/applications/:id", current: 6, previous: 3, identifiedStaff: 3 },
    { route: "/activity", current: 2, previous: 1, identifiedStaff: 1 },
    { route: "/products/:slug", current: 1, previous: 1, identifiedStaff: null },
    { route: "/future-safe", current: 3, previous: 2, identifiedStaff: null },
  ]);
  assert.deepEqual(
    routeGroups.map((group) => group.name),
    [...INTERNAL_USAGE_FAMILIES],
  );
  assert.equal(routeGroups.find((group) => group.name === "Workspace")?.current, 6);
  assert.equal(routeGroups.find((group) => group.name === "Documents")?.current, 0);
  assert.equal(routeGroups.find((group) => group.name === "Merchants")?.current, 0);
  assert.equal(
    usageGroupsReconcile(routeGroups, { current: 16, previous: 9 }),
    true,
  );
  const unavailableRouteGroups = buildRouteUsageGroups([], false);
  assert.deepEqual(
    unavailableRouteGroups.map((group) => group.name),
    [...INTERNAL_USAGE_FAMILIES],
  );
  assert.equal(
    unavailableRouteGroups.every(
      (group) => group.current === null && group.previous === null,
    ),
    true,
  );

  const capabilityGroups = buildCapabilityUsageGroups([
    {
      event: "workflow_application_opened",
      label: "Application opened",
      current: 4,
      previous: 2,
      identifiedStaff: 2,
    },
    {
      event: "assistant_opened",
      label: "Assistant opened",
      current: 2,
      previous: 1,
      identifiedStaff: 1,
    },
    {
      event: "workflow_online_form_opened",
      label: "Online Form opened",
      current: 1,
      previous: 0,
      identifiedStaff: null,
    },
    {
      event: "workflow_supporting_document_uploaded",
      label: "Supporting document uploaded",
      current: 3,
      previous: 4,
      identifiedStaff: 2,
    },
  ]);
  assert.deepEqual(
    capabilityGroups.map((group) => group.name),
    [...INTERNAL_USAGE_FAMILIES],
  );
  assert.equal(
    capabilityGroups
      .find((group) => group.name === "Workspace")
      ?.children.some((child) => child.key === "assistant_opened:unknown"),
    true,
  );
  assert.equal(capabilityGroups.find((group) => group.name === "Documents")?.current, 3);
  assert.equal(capabilityGroups.find((group) => group.name === "Merchants")?.current, null);
  assert.equal(capabilityGroups.find((group) => group.name === "Merchants")?.coverage, "unmeasured");
  assert.equal(capabilityGroups.find((group) => group.name === "Documents")?.coverage, "incomplete");
  const emptyCapabilities = buildCapabilityUsageGroups([]);
  assert.equal(emptyCapabilities.find((group) => group.name === "Applications")?.coverage, "measured");
  assert.equal(emptyCapabilities.find((group) => group.name === "Documents")?.coverage, "incomplete");
  assert.equal(usageGroupsReconcile(emptyCapabilities, { current: 0, previous: 0 }), true);
  assert.equal(buildCapabilityUsageGroups([], false).every((group) => group.coverage === "unavailable"), true);
  assert.equal(
    usageGroupsReconcile(capabilityGroups, { current: 10, previous: 7 }),
    true,
  );

  const experienceFamilies = buildExperienceFamilies([
    {
      route: "/applications",
      metric: "LCP",
      currentP75: 2200,
      previousP75: 2400,
      currentP90: 2800,
      currentSamples: 20,
      previousSamples: 15,
      context30dP75: 2300,
      context30dSamples: 50,
      quality: "complete",
      limitation: null,
    },
    {
      route: "/applications/:id",
      metric: "LCP",
      currentP75: 3100,
      previousP75: 2900,
      currentP90: 3600,
      currentSamples: 18,
      previousSamples: 12,
      context30dP75: 3000,
      context30dSamples: 45,
      quality: "complete",
      limitation: null,
    },
    {
      route: "/future-safe",
      metric: "INP",
      currentP75: null,
      previousP75: 120,
      currentP90: 180,
      currentSamples: 4,
      previousSamples: 12,
      context30dP75: 140,
      context30dSamples: 22,
      quality: "insufficient",
      limitation: "Current sample count is below 10.",
    },
  ]);
  const applications = experienceFamilies.find((family) => family.name === "Applications");
  assert.deepEqual(
    experienceFamilies.map((family) => family.name),
    [...EXPERIENCE_FAMILY_NAMES],
  );
  assert.equal(
    experienceFamilies.some((family) => family.name === "Other observed routes"),
    false,
  );
  assert.equal(
    applications?.cells.LCP.kind === "value"
      ? applications.cells.LCP.metric.route
      : null,
    "/applications/:id",
    "Experience family must display the worst eligible route, not an average.",
  );
  assert.equal(
    experienceFamilies.find((family) => family.name === "Workspace & Access")?.cells.INP.kind,
    "insufficient",
  );
  assert.equal(
    experienceFamilies.find((family) => family.name === "Workspace & Access")?.routeMetrics[0]
      ?.limitation,
    "Current sample count is below 10.",
  );

  const pageText = readFileSync(
    path.join(process.cwd(), "app/(workspace)/software-intelligence/page.tsx"),
    "utf8",
  );
  assert.match(pageText, /getSoftwareIntelligenceReadModel\(\)/);
  assert.match(pageText, /SoftwareIntelligenceAuthorizationError/);
  assert.match(pageText, /notFound\(\)/);
  assert.match(pageText, /throw error/);

  const componentText = readFileSync(
    path.join(
      process.cwd(),
      "components/software-intelligence/software-intelligence.tsx",
    ),
    "utf8",
  );
  assert.equal(componentText.includes("software-intelligence-fixture"), false);
  assert.match(
    componentText,
    /process\.env\.NEXT_PUBLIC_SOFTWARE_INTELLIGENCE_POSTHOG_URL/,
  );
  assert.match(
    componentText,
    /process\.env\.NEXT_PUBLIC_SOFTWARE_INTELLIGENCE_SENTRY_URL/,
  );
  assert.equal(componentText.includes("api.posthog.com"), false);
  assert.equal(componentText.includes("github.com"), false);
  assert.equal(componentText.includes("linear.app"), false);
  assert.equal(componentText.includes("?fixture="), false);
  assert.match(componentText, /identified users/);
  assert.match(componentText, /currentDeploymentId/);
  assert.match(componentText, /inspectorUrl/);
  assert.match(componentText, /aria-expanded=/);
  assert.match(componentText, /evidenceTruncated/);
}

async function testSentry() {
  assert.match(SENTRY_ISSUES_PATH, /^\/projects\/example\/example-app\/issues\//);
  assert.match(SENTRY_ISSUES_PATH, /environment=vercel-production/);
  assert.match(
    SENTRY_ISSUES_PATH,
    /query=is%3Aunresolved%20lastSeen%3A-14d/,
  );
  assert.match(SENTRY_ISSUES_PATH, /limit=20/);

  sentryAdapterTestSupport.clearCache();
  const paths: string[] = [];
  const result = await readSentryReliability({
    now: fixedNow,
    get: async (requestPath) => {
      paths.push(requestPath);
      if (requestPath === SENTRY_ISSUES_PATH) {
        return [
          {
            id: "123",
            shortId: "EXAMPLE-APP-1",
            title: "Failure at https://example.com/forms/packet/private-token",
            status: "unresolved",
            substatus: "regressed",
            firstSeen: "2026-08-01T00:00:00.000Z",
            lastSeen: "2026-09-06T17:00:00.000Z",
            userCount: "2",
            permalink: "https://example.sentry.io/issues/123/",
            stats: { "14d": [[fixedNow.getTime() / 1000 - 100, 3]] },
          },
        ];
      }
      return [{ platform: "javascript" }];
    },
  });
  assert.equal(paths.length, 2);
  assert.match(paths[1], /^\/issues\/123\/events\//);
  assert.ok(validSource("reliability", result));
  assert.equal(result.data?.issues[0].state, "regressed");
  assert.equal(result.data?.issues[0].currentOccurrences, 3);
  assert.equal(result.data?.issues[0].previousOccurrences, 0);
  assert.equal(result.data?.issues[0].surface, "javascript");
  assert.equal(result.data?.issues[0].title.includes("private-token"), false);
  assert.equal("errorRate" in (result.data ?? {}), false);
  assert.equal("release" in (result.data?.issues[0] ?? {}), false);

  const oldUnresolved = Array.from({ length: 20 }, (_, index) => ({
    id: `old-${index}`,
    shortId: `EXAMPLE-APP-OLD-${index}`,
    title: "Old unresolved issue",
    status: "unresolved",
    substatus: "ongoing",
    firstSeen: "2026-07-01T00:00:00.000Z",
    lastSeen: "2026-08-13T15:41:08.000Z",
    userCount: "0",
    stats: {
      "14d": Array.from({ length: 14 }, (_, day) => [
        fixedNow.getTime() / 1000 - day * 86_400,
        0,
      ]),
    },
  }));
  const priorWindowIssue = {
    id: "prior-window",
    shortId: "EXAMPLE-APP-PRIOR",
    title: "Prior-window issue",
    status: "unresolved",
    substatus: "ongoing",
    firstSeen: "2026-08-01T00:00:00.000Z",
    lastSeen: "2026-08-27T18:00:00.000Z",
    userCount: "1",
    stats: {
      "14d": [[fixedNow.getTime() / 1000 - 10 * 86_400, 4]],
    },
  };
  const bounded = sentryAdapterTestSupport.normalizeIssues(
    [...oldUnresolved, priorWindowIssue],
    null,
    fixedNow,
  );
  assert.deepEqual(
    bounded.data.issues.map((issue) => issue.id),
    ["EXAMPLE-APP-PRIOR"],
    "Out-of-window unresolved issues must not enter or consume the 20-row DTO bound.",
  );
  assert.equal(bounded.data.issues[0].currentOccurrences, 0);
  assert.equal(bounded.data.issues[0].previousOccurrences, 4);
}

async function testVercel() {
  const listPath = createVercelDeploymentListPath({ since: 1 });
  assert.match(listPath, /projectId=prj_example/);
  assert.match(listPath, /target=production/);
  assert.match(listPath, /limit=50/);

  const data = normalizeProductionChanges({
    currentDeploymentId: "dpl-current",
    deployments: [
      {
        uid: "dpl-current",
        target: "production",
        state: "READY",
        createdAt: fixedNow.getTime(),
        buildingAt: fixedNow.getTime() - 80_000,
        ready: fixedNow.getTime(),
        url: "current.vercel.app",
        inspectorUrl: "https://vercel.com/team/example-app/dpl-current",
        meta: { githubCommitSha: "abcdef1234567890", githubCommitRef: "main", githubCommitMessage: "Deploy change" },
      },
      {
        uid: "dpl-redeploy",
        target: "production",
        state: "READY",
        createdAt: fixedNow.getTime() - 100_000,
        url: "redeploy.vercel.app",
        meta: { githubCommitSha: "abcdef1234567890", githubCommitRef: "main" },
      },
      {
        uid: "dpl-preview",
        target: "preview",
        state: "ERROR",
        createdAt: fixedNow.getTime(),
        url: "preview.vercel.app",
      },
    ],
  });
  assert.equal(data.deploymentCount, 2);
  assert.equal(data.deployments.length, 1);
  assert.equal(data.deployments[0].redeployCount, 2);
  assert.equal(data.deployments[0].current, true);
  assert.equal(data.deployments[0].shortSha, "abcdef1");
  assert.equal(data.deployments[0].durationSeconds, 80);
  assert.equal("healthy" in data.deployments[0], false);
  assert.equal("pullRequest" in data.deployments[0], false);

  vercelAdapterTestSupport.clearCache();
  const paths: string[] = [];
  const result = await readVercelProductionChanges({
    now: fixedNow,
    get: async (requestPath) => {
      paths.push(requestPath);
      if (requestPath.startsWith("/v6/deployments")) {
        return {
          deployments: [
            {
              uid: "dpl-current",
              target: "production",
              state: "READY",
              createdAt: fixedNow.getTime(),
              ready: fixedNow.getTime(),
              url: "current.vercel.app",
              meta: { githubCommitSha: "abcdef1234567890" },
            },
          ],
          pagination: {},
        };
      }
      return { uid: "dpl-current" };
    },
  });
  assert.equal(paths.length, 2);
  assert.match(paths[1], /^\/v13\/deployments\/app\.example\.invalid/);
  assert.ok(validSource("productionChanges", result));
  assert.equal(result.data?.currentDeploymentId, "dpl-current");
  assert.equal(result.data?.deployments[0].current, true);
}

async function testRuntimeJourneyContracts() {
  const countRow = new Proxy(
    { asOf: fixedNow.toISOString() } as Record<string, string | number | null> & {
      asOf: string;
    },
    {
      get(target, property) {
        if (property in target) return target[property as string];
        return String(property).endsWith("Current") ? 2 : 1;
      },
    },
  );
  const evidenceRows = [
    {
      id: "safe-row",
      residualKey: "notLinked",
      applicationId: "application-id",
      externalReference: "public-session:must-not-display",
      applicationDisplayName: "Copper State Coffee",
      fallbackLabel: "Application",
      status: "draft",
      occurredAt: fixedNow.toISOString(),
      initiatedBy: "Internal user",
      destination: null,
      totalRows: 30,
    },
  ];
  const families = [
    runtimeJourneyTestSupport.applicationsQueries("organization-id"),
    runtimeJourneyTestSupport.onlineFormsQueries("organization-id"),
    runtimeJourneyTestSupport.documentRequestsQueries("organization-id"),
    runtimeJourneyTestSupport.signingQueries("organization-id"),
  ].map((queries) => queries.normalize(countRow, evidenceRows));
  assert.deepEqual(families.map((family) => family.key), [
    "applications",
    "online_forms",
    "document_requests",
    "signing",
  ]);
  assert.equal(families[0].evidence[0].label, "Copper State Coffee");
  assert.equal(
    runtimeJourneyTestSupport.applicationLabel({
      ...evidenceRows[0],
      applicationDisplayName: "  Desert Bloom Bakery  ",
    }),
    "Desert Bloom Bakery",
  );
  assert.equal(
    runtimeJourneyTestSupport.applicationLabel({
      ...evidenceRows[0],
      applicationDisplayName: null,
    }),
    "Application",
  );
  assert.equal(families[0].evidenceTruncated, true);
  assert.equal(families[0].stages[0].current, 2);

  const sourceText = readFileSync(
    path.join(process.cwd(), "modules/software-intelligence/adapters/runtime-journeys.server.ts"),
    "utf8",
  );
  function queryFactorySource(functionName: string, nextFunctionName: string) {
    const start = sourceText.indexOf(`function ${functionName}`);
    const end = sourceText.indexOf(`function ${nextFunctionName}`, start);
    assert.notEqual(start, -1, `Missing ${functionName}`);
    assert.notEqual(end, -1, `Missing ${nextFunctionName}`);
    return sourceText.slice(start, end);
  }
  function sharedCohortSource(querySource: string) {
    const start = querySource.indexOf("const cohort = sql`");
    const end = querySource.indexOf("`;", start);
    assert.notEqual(start, -1, "Missing shared cohort start.");
    assert.notEqual(end, -1, "Missing shared cohort end.");
    return querySource.slice(start, end);
  }
  const applicationsQuerySource = queryFactorySource(
    "applicationsQueries",
    "onlineFormsQueries",
  );
  const onlineFormsQuerySource = queryFactorySource(
    "onlineFormsQueries",
    "documentRequestsQueries",
  );
  const documentRequestsQuerySource = queryFactorySource(
    "documentRequestsQueries",
    "signingQueries",
  );
  const signingQuerySource = queryFactorySource("signingQueries", "readFamily");

  for (const querySource of [
    applicationsQuerySource,
    onlineFormsQuerySource,
    documentRequestsQuerySource,
    signingQuerySource,
  ]) {
    assert.equal(
      querySource.match(/with cohort as \(\$\{cohort\}\)/g)?.length,
      2,
      "Aggregate and evidence queries must share the source cohort.",
    );
  }
  assert.match(
    sharedCohortSource(applicationsQuerySource),
    /where application\.organization_id = \$\{organizationId\}\s+and application\.archived_at is null\s+and application\.created_at/,
  );
  assert.match(
    sharedCohortSource(onlineFormsQuerySource),
    /submission_session\.converted_application_id is null\s+or exists \(\s+select 1\s+from applications as converted_application\s+where converted_application\.id = submission_session\.converted_application_id\s+and converted_application\.organization_id = submission_session\.organization_id\s+and converted_application\.archived_at is null\s+\)/,
  );
  assert.match(
    sharedCohortSource(onlineFormsQuerySource),
    /submission_session\.converted_application_id is not null as application_created/,
    "Archived converted Applications must be excluded, not reclassified as unconverted sessions.",
  );
  assert.match(
    onlineFormsQuerySource,
    /when application\.id is not null then '\/applications\/' \|\| application\.id::text/,
    "Active converted sessions must retain their Application destination.",
  );
  assert.match(
    onlineFormsQuerySource,
    /when cohort\.online_application_form_id is not null then '\/online-forms\/' \|\| cohort\.online_application_form_id::text/,
    "Unconverted sessions must retain their Online Form destination.",
  );
  assert.match(
    sharedCohortSource(documentRequestsQuerySource),
    /join applications as owning_application\s+on owning_application\.id = request_round\.application_id\s+and owning_application\.organization_id = request_round\.organization_id\s+and owning_application\.archived_at is null\s+where request_round\.organization_id = \$\{organizationId\}/,
  );
  assert.match(
    sharedCohortSource(signingQuerySource),
    /join applications as owning_application\s+on owning_application\.id = ceremony\.application_id\s+and owning_application\.organization_id = ceremony\.organization_id\s+and owning_application\.archived_at is null\s+where ceremony\.organization_id = \$\{organizationId\}/,
  );
  assert.match(
    sharedCohortSource(signingQuerySource),
    /ceremony\.is_synthetic_fixture = false/,
  );
  assert.match(sourceText, /application\.organization_id = \$\{organizationId\}/);
  assert.match(sourceText, /submission_session\.organization_id = \$\{organizationId\}/);
  assert.match(sourceText, /request_round\.organization_id = \$\{organizationId\}/);
  assert.match(sourceText, /ceremony\.organization_id = \$\{organizationId\}/);
  assert.ok((sourceText.match(/exists \(/g) ?? []).length >= 9);
  assert.match(sourceText, /is_synthetic_fixture = false/);
  assert.match(sourceText, /application\.draft_data -> 'business' ->> 'dba'/);
  assert.match(sourceText, /cohort\.autosave_data -> 'business' ->> 'legalName'/);
  assert.doesNotMatch(sourceText, /application\.draft_data\s+as\s+"draftData"/);
  assert.doesNotMatch(sourceText, /cohort\.autosave_data\s+as\s+"autosaveData"/);
  for (const forbidden of [
    "session_token_hash",
    "token_hash",
    "storage_key",
    "safe_display_filename",
    "failure_message",
  ]) {
    assert.equal(sourceText.includes(forbidden), false, `${forbidden} must not be projected.`);
  }

  runtimeJourneyTestSupport.clearCache();
  let dbReads = 0;
  const aggregateFixture = {
    asOf: fixedNow.toISOString(),
    createdCurrent: 1,
    createdPrevious: 0,
    linkedCurrent: 1,
    linkedPrevious: 0,
    openedCurrent: 1,
    openedPrevious: 0,
    startedCurrent: 1,
    startedPrevious: 0,
    submittedCurrent: 1,
    submittedPrevious: 0,
    activatedCurrent: 1,
    activatedPrevious: 0,
    uploadedCurrent: 1,
    uploadedPrevious: 0,
    signedCurrent: 1,
    signedPrevious: 0,
  };
  const fakeDb = {
    async execute<T extends Record<string, unknown>>() {
      const isAggregate = dbReads % 2 === 0;
      dbReads += 1;
      return {
        rows: (isAggregate ? [aggregateFixture] : []) as unknown as T[],
      };
    },
  };
  const firstOrganization = await readRuntimeJourneys({
    organizationId: "organization-one",
    db: fakeDb,
  });
  const secondOrganization = await readRuntimeJourneys({
    organizationId: "organization-two",
    db: fakeDb,
  });
  await readRuntimeJourneys({ organizationId: "organization-one", db: fakeDb });
  assert.equal(firstOrganization.data?.families.length, 4);
  assert.equal(secondOrganization.data?.families.length, 4);
  assert.equal(dbReads, 16, "Runtime caches must be isolated by organization.");
  assert.ok(validSource("journeys", firstOrganization));
  await readRuntimeJourneys({ organizationId: "organization-one", db: fakeDb, uncached: true });
  await readRuntimeJourneys({ organizationId: "organization-one", db: fakeDb, uncached: true });
  assert.equal(dbReads, 32, "Hourly writer bypasses the warm runtime cache.");
}

function testSecretBoundary() {
  const moduleRoot = path.join(process.cwd(), "modules/software-intelligence");
  const files = [
    "read-model.server.ts",
    "source-state.server.ts",
    "adapters/posthog.server.ts",
    "adapters/runtime-journeys.server.ts",
    "adapters/sentry.server.ts",
    "adapters/vercel.server.ts",
  ];
  for (const file of files) {
    const sourceText = readFileSync(path.join(moduleRoot, file), "utf8");
    assert.match(sourceText, /import "server-only";/);
    assert.equal(sourceText.includes("NEXT_PUBLIC_"), false);
    assert.equal(sourceText.includes("SENTRY_AUTH_TOKEN"), false);
    assert.equal(sourceText.includes("console.log"), false);
    assert.equal(sourceText.includes("console.error"), false);
  }
  const contractText = readFileSync(path.join(moduleRoot, "contracts.ts"), "utf8");
  for (const forbidden of ["token", "authorization", "rawPayload", "errorRate", "causedBy"]) {
    assert.equal(contractText.toLowerCase().includes(forbidden.toLowerCase()), false);
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

async function testIndependentSourcesInWriter() {
  const identity = { environment: "development", organizationId: "organization-1" } as const;
  const snapshot = snapshotFixture(identity, fixedNow);
  const slow = deferred<typeof snapshot.report.experience>();
  const calls: string[] = [];
  const pending = refreshSoftwareIntelligence({ identity, now: () => fixedNow,
    storage: { read: async () => null, write: async (value) => {
      assert.equal(value.report.reliability.availability, "unavailable");
      assert.equal(value.report.experience.availability, "unavailable");
      assert.equal(value.report.usageWhere.availability, "complete");
      assert.doesNotMatch(JSON.stringify(value), /private provider/);
      return "written";
    } },
    collectors: { ...fixtureCollectors(snapshot),
      experience: () => { calls.push("experience"); return slow.promise; },
      journeys: async (organizationId) => { calls.push(organizationId); return snapshot.report.journeys; },
      reliability: async () => { calls.push("reliability"); throw new Error("private provider failure"); },
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ["experience", "organization-1", "reliability"]);
  slow.reject(new Error("private provider delayed failure"));
  assert.equal((await pending).failedSources, 2);
}

async function testCacheTiming() {
  const events: SoftwareIntelligenceSourceTiming[] = [];
  let elapsed = 0;
  let reads = 0;
  const reader = createCachedSourceReader<{ value: string }>({
    source: "experience", ttlMs: 100, maxStaleMs: 500, failureTtlMs: 50,
    defaultFailureLimitation: "Refresh failed.",
    clock: () => elapsed,
    onTiming: (event) => { events.push(event); },
  });
  const loaded = { data: { value: "private-payload" }, availability: "partial" as const,
    outcome: "data" as const, asOf: fixedNow.toISOString() };
  const read = async () => { reads++; elapsed += 7; return loaded; };
  const at = (offset: number) => new Date(fixedNow.getTime() + offset);
  await reader.read(read, at(0));
  await reader.read(read, at(20));
  assert.equal(reads, 1);
  const blocked = deferred<typeof loaded>();
  const refresh = reader.read(() => { reads++; return blocked.promise; }, at(101));
  const joined = reader.read(read, at(102));
  elapsed += 11;
  blocked.resolve(loaded);
  await Promise.all([refresh, joined]);
  const stale = await reader.read(async () => { elapsed += 3; throw new Error("private-error"); }, at(220));
  assert.equal(stale.freshness, "stale");
  const unavailable = await reader.read(async () => { throw new Error("private-error"); }, at(700));
  assert.equal(unavailable.availability, "unavailable");
  await reader.read(read, at(710));
  assert.equal(reads, 2, "Failure cache hits and joins do not invoke the loader.");
  await reader.read(read, at(751));
  assert.deepEqual(events.map((event) => event.cachePath), [
    "cold_refresh", "fresh_hit", "expired_refresh", "in_flight_join",
    "expired_refresh", "expired_refresh", "failure_cache_hit", "expired_refresh",
  ]);
  assert.deepEqual(events[0], {
    source: "experience", durationMs: 7, cachePath: "cold_refresh", refreshAttempted: true,
    refreshResult: "success", refreshDurationMs: 7, availability: "partial", freshness: "fresh", cacheAgeMs: null,
  });
  assert.equal(events[1].cacheAgeMs, 20);
  assert.equal(events[1].refreshResult, "not_attempted");
  assert.equal(events[2].refreshDurationMs, 11);
  assert.equal(events[3].refreshAttempted, false);
  assert.equal(events[3].refreshDurationMs, null);
  assert.equal(events[3].durationMs, 11);
  assert.equal(events[4].refreshResult, "failure");
  assert.equal(events[4].freshness, "stale");
  assert.equal(events[4].cacheAgeMs, 119);
  assert.equal(events[6].cacheAgeMs, 10);
  assert.equal(events[6].refreshResult, "not_attempted");
  assert.equal(events[6].availability, "unavailable");
  const keys = Object.keys(events[0]).sort();
  for (const event of events) assert.deepEqual(Object.keys(event).sort(), keys);
  assert.doesNotMatch(JSON.stringify(events), /private|payload|organization|credential|error/i);

  for (const onTiming of [
    () => { throw new Error("logger failed"); },
    async () => { throw new Error("async logger failed"); },
  ]) {
    const brokenTelemetry = createCachedSourceReader({
      source: "usageWhere", ttlMs: 100, maxStaleMs: 500, defaultFailureLimitation: "Refresh failed.", onTiming,
    });
    assert.equal((await brokenTelemetry.read(read)).availability, "partial");
    assert.equal((await brokenTelemetry.read(read)).freshness, "fresh");
  }
  const clockFailureEvents: SoftwareIntelligenceSourceTiming[] = [];
  const brokenClock = createCachedSourceReader({
    source: "usageWhere", ttlMs: 100, maxStaleMs: 500, defaultFailureLimitation: "Refresh failed.",
    clock: () => { throw new Error("clock failed"); },
    onTiming: (event) => { clockFailureEvents.push(event); },
  });
  assert.equal((await brokenClock.read(read)).availability, "partial");
  assert.equal(clockFailureEvents.length, 1);
  assert.equal(clockFailureEvents[0].durationMs, null);
  assert.equal(clockFailureEvents[0].refreshDurationMs, null);
  assert.equal(clockFailureEvents[0].refreshResult, "success");
}

async function main() {
  await testAuthorizationAndIsolation();
  await testSourceStateSemantics();
  await testIndependentSourcesInWriter();
  await testCacheTiming();
  await testPostHog();
  await testPostHogEvidenceValidation();
  await testExperienceAggregateRoutes();
  await testUsageAggregateValidation();
  await testIndependentPostHogDatasets();
  await testCalculationAgeAndRecovery();
  await testQueryApiTransport();
  await testQueryDeadlines();
  await testSentry();
  await testVercel();
  await testRuntimeJourneyContracts();
  testPresentationContract();
  testSecretBoundary();

  console.log("Software Intelligence adapter contract checks passed.");
}

void main();
