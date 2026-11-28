import "./software-intelligence-env";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as jsxRuntime from "react/jsx-runtime";
import path from "node:path";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  JourneyEvidenceGroup,
  JourneyInspection,
  SoftwareIntelligence,
} from "@/components/software-intelligence/software-intelligence";
import { interactiveInkProps } from "@/components/software-intelligence/interactive-ink";
import type {
  SoftwareIntelligenceExperience,
  SoftwareIntelligenceJourneys,
  SoftwareIntelligenceProductionChanges,
  SoftwareIntelligenceReadModel,
  SoftwareIntelligenceReliability,
  SoftwareIntelligenceSourceResult,
  SoftwareIntelligenceUsage,
} from "@/modules/software-intelligence/contracts";

const fixedNow = new Date("2026-09-06T18:00:00.000Z");

function source<T>(data: T): SoftwareIntelligenceSourceResult<T> {
  return {
    data,
    availability: "complete",
    freshness: "fresh",
    outcome: "zero",
    asOf: fixedNow.toISOString(),
    fetchedAt: fixedNow.toISOString(),
    limitations: [],
  };
}

const experience = source<SoftwareIntelligenceExperience>({
  source: "posthog",
  environment: "production",
  host: "app.example.invalid",
  comparisonWindow: "current_7d_vs_previous_7d",
  contextWindow: "30d",
  minimumSamples: 10,
  metrics: [],
});

const usage = source<SoftwareIntelligenceUsage>({
  source: "posthog",
  environment: "production",
  host: "app.example.invalid",
  comparisonWindow: "current_30d_vs_previous_30d",
  authenticatedRoutePageviews: { current: 0, previous: 0 },
  approvedCapabilityEvents: { current: 0, previous: 0 },
  identifiedRouteStaff: null,
  identifiedCapabilityStaff: null,
  identifiedCountsAreLowerBounds: true,
  routes: [],
  capabilities: [],
});

const journeys = source<SoftwareIntelligenceJourneys>({
  source: "runtime",
  environment: "production",
  unit: "durable_records",
  families: [],
});

const reliability = source<SoftwareIntelligenceReliability>({
  source: "sentry",
  environment: "vercel-production",
  window: "14d_split_7d",
  issueLimit: 20,
  issues: [],
});

const productionChanges = source<SoftwareIntelligenceProductionChanges>({
  source: "vercel",
  environment: "production",
  window: "30d",
  projectId: "prj_example",
  deployments: [],
  cadence: [],
  deploymentCount: 0,
  readyCount: 0,
  failedCount: 0,
  currentDeploymentId: null,
});

function render(overrides: Partial<SoftwareIntelligenceReadModel> & { usage?: typeof usage } = {}) {
  const model = { generatedAt: fixedNow.toISOString(), experience, usage, journeys, reliability, productionChanges, ...overrides };
  const element = createElement(SoftwareIntelligence, {
    readModel: {
      generatedAt: model.generatedAt,
      experience: model.experience,
      usageWhere: overrides.usageWhere ?? model.usage,
      usageCapabilities: overrides.usageCapabilities ?? model.usage,
      journeys: model.journeys,
      reliability: model.reliability,
      productionChanges: model.productionChanges,
    },
  });
  return renderToStaticMarkup(element).replace(/<!-- -->/g, "");
}

function renderWithTimezoneParity(renderMarkup: () => string) {
  const originalTimezone = process.env.TZ;
  let serverMarkup = "";
  try {
    for (const timezone of ["UTC", "America/Phoenix", "Asia/Tokyo"]) {
      process.env.TZ = timezone;
      assert.equal(new Intl.DateTimeFormat().resolvedOptions().timeZone, timezone);
      const markup = renderMarkup();
      if (timezone === "UTC") serverMarkup = markup;
      else assert.ok(markup === serverMarkup, `SI markup must match UTC server output in ${timezone}.`);
    }
    return serverMarkup;
  } finally {
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  }
}

function section(html: string, label: string) {
  // Completed streamed sections follow their initial Suspense placeholders.
  const labelIndex = html.lastIndexOf(`aria-label="${label}`);
  assert.notEqual(labelIndex, -1, `Missing section ${label}`);
  const start = html.lastIndexOf("<section", labelIndex);
  const end = html.indexOf("</section>", labelIndex);
  assert.notEqual(start, -1, `Missing section start for ${label}`);
  assert.notEqual(end, -1, `Missing section end for ${label}`);
  return html.slice(start, end + "</section>".length);
}

function assertInOrder(text: string, values: string[]) {
  let previous = -1;
  for (const value of values) {
    const next = text.indexOf(value, previous + 1);
    assert.notEqual(next, -1, `Missing ${value}`);
    assert.ok(next > previous, `${value} is out of order`);
    previous = next;
  }
}

function occurrenceCount(text: string, value: string) {
  return text.split(value).length - 1;
}

function assertSourceLink(html: string, source: string, href: string) {
  assert.match(
    html,
    new RegExp(`<a[^>]*href="${href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>${source}\\s`),
  );
}

async function testSnapshotRoute() {
  // Execute the actual page module with only its external imports substituted.
  // The real loader's authorization/source invocation mechanics are covered by the server suite.
  const pagePath = path.join(process.cwd(), "app/(workspace)/software-intelligence/page.tsx");
  const compiled = ts.transpileModule(readFileSync(pagePath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  class AuthorizationError extends Error {}
  const notFound = new Error("not-found");
  let load: () => Promise<SoftwareIntelligenceReadModel>;
  const exports: { default?: () => Promise<ReactElement<{ readModel: SoftwareIntelligenceReadModel }>> } = {};
  runInNewContext(compiled, {
    exports,
    require(id: string) {
      switch (id) {
        case "react/jsx-runtime": return jsxRuntime;
        case "next/navigation": return { notFound() { throw notFound; } };
        case "@/components/software-intelligence/software-intelligence": return { SoftwareIntelligence };
        case "@/modules/software-intelligence/read-model.server": return {
          getSoftwareIntelligenceReadModel: () => load(),
          SoftwareIntelligenceAuthorizationError: AuthorizationError,
        };
        default: throw new Error(`Unexpected page import: ${id}`);
      }
    },
  });
  const page = exports.default!;
  const model: SoftwareIntelligenceReadModel = {
    generatedAt: fixedNow.toISOString(), experience, usageWhere: usage,
    usageCapabilities: usage, journeys, reliability, productionChanges,
  };
  load = async () => model;
  const element = await page();
  assert.equal(element.type, SoftwareIntelligence);
  assert.equal(element.props.readModel, model, "Preserve the authorized resolved snapshot.");
  load = async () => { throw new AuthorizationError(); };
  await assert.rejects(page(), (error) => error === notFound);
  const unexpected = new Error("Unexpected loader failure");
  load = async () => { throw unexpected; };
  await assert.rejects(page(), (error) => error === unexpected);
  assert.equal(existsSync(path.join(path.dirname(pagePath), "loading.tsx")), false);
}

async function main() {
  await testSnapshotRoute();
  const freshZeroHtml = await render();
  assert.doesNotMatch(freshZeroHtml, /aria-busy="true"|Live sources/);
  assert.match(freshZeroHtml, /Hourly report/);
  const failedRefreshHtml = await render({ experience: { ...experience, refreshFailed: true } });
  assert.match(failedRefreshHtml, /Refresh failed/);
  assert.match(failedRefreshHtml, /showing last-known-good evidence/);
  assert.doesNotMatch(freshZeroHtml, />Fresh</);
  assert.doesNotMatch(freshZeroHtml, /as of Sep/);
  assert.doesNotMatch(freshZeroHtml, /Other observed routes/);
  assert.match(freshZeroHtml, /No Web Vital observations in the bounded window/);
  assert.match(freshZeroHtml, /No unresolved issue groups were observed in the bounded Sentry window/);
  assert.match(freshZeroHtml, /No Production deployments were observed in the bounded window/);
  assert.match(freshZeroHtml, /This durable family was not returned/);
  assert.match(freshZeroHtml, /flex items-center justify-end text-\[11\.5px\]/);

  const experienceHtml = section(freshZeroHtml, "Experience");
  assertInOrder(experienceHtml, [
    "Applications",
    "Public Forms &amp; Packets",
    "Documents",
    "Merchants",
    "Workspace &amp; Access",
    "Online Forms Administration",
  ]);
  const postHogSourceUrl = "https://us.posthog.com/project/12345/dashboard/67890";
  assertSourceLink(experienceHtml, "PostHog", postHogSourceUrl);

  for (const label of ["Internal Usage — Where", "Internal Usage — Capabilities"]) {
    const usageHtml = section(freshZeroHtml, label);
    assertInOrder(usageHtml, [
      "Applications",
      "Workspace",
      "Documents",
      "Merchants",
      "Online Forms Administration",
    ]);
    assertSourceLink(usageHtml, "PostHog", postHogSourceUrl);
    const observedFamilies = label.endsWith("Capabilities") ? 4 : 5;
    assert.equal(occurrenceCount(usageHtml, 'aria-label="Current 0"'), observedFamilies);
    assert.equal(occurrenceCount(usageHtml, 'aria-label="Previous 0"'), observedFamilies);
  }

  const completeReliabilityHtml = section(freshZeroHtml, "Reliability");
  assertSourceLink(
    completeReliabilityHtml,
    "Sentry",
    "https://example.sentry.io/projects/example-app/",
  );
  assert.doesNotMatch(completeReliabilityHtml, />Fresh</);
  assert.doesNotMatch(completeReliabilityHtml, />Partial</);
  assert.doesNotMatch(completeReliabilityHtml, /as of Sep/);

  const reliabilityDegradation =
    "Current/prior occurrence series was unavailable for one or more issues.";
  const partialReliabilityHtml = section(
    await render({
      reliability: {
        ...reliability,
        availability: "partial",
        limitations: [reliabilityDegradation],
      },
    }),
    "Reliability",
  );
  assert.match(partialReliabilityHtml, />Partial</);
  assert.match(partialReliabilityHtml, new RegExp(reliabilityDegradation.replace("/", "\\/")));

  const staleReliabilityHtml = section(
    await render({
      reliability: {
        ...reliability,
        freshness: "stale",
        limitations: ["Cached Sentry evidence remains within the allowed stale window."],
      },
    }),
    "Reliability",
  );
  assert.match(staleReliabilityHtml, />Stale</);
  assert.match(
    staleReliabilityHtml,
    /Cached Sentry evidence remains within the allowed stale window/,
  );

  const staleHtml = await render({
    experience: {
      ...experience,
      freshness: "stale",
      limitations: ["Cached observations remain within the allowed stale window."],
    },
  });
  assert.match(staleHtml, />Stale</);
  assert.match(staleHtml, /Cached observations remain within the allowed stale window/);

  const partialUsageHtml = await render({
    usage: {
      ...usage,
      availability: "partial",
      data: {
        ...usage.data!,
        identifiedRouteStaff: 2,
        identifiedCapabilityStaff: 2,
      },
      limitations: ["Identified staff counts are lower bounds."],
    },
  });
  assert.doesNotMatch(partialUsageHtml, /Staff attribution partial/);
  assert.doesNotMatch(partialUsageHtml, /Observed totals are complete for admitted Production events/);
  assert.doesNotMatch(partialUsageHtml, /Identified staff counts are lower bounds/);
  assert.equal(occurrenceCount(partialUsageHtml, "≥2 identified users observed · current 30d"), 2);
  const capabilityHtml = section(partialUsageHtml, "Internal Usage — Capabilities");
  assert.match(capabilityHtml, /Unmeasured/);
  assert.doesNotMatch(capabilityHtml, /historical coverage incomplete/);
  assert.doesNotMatch(capabilityHtml, /Occurrences of approved capability events/);
  assert.doesNotMatch(partialUsageHtml, /Totals include anonymous observations|not a verified staff census/);
  assert.doesNotMatch(capabilityHtml, /Usage rows do not reconcile/);
  assert.doesNotMatch(partialUsageHtml, /Route-based Production pageviews|historical root traffic also includes its earlier redirect behavior/);
  assert.doesNotMatch(partialUsageHtml, /Authenticated pageviews/);
  const remainderHtml = section(await render({ usage: {
    ...usage, outcome: "data", data: {
      ...usage.data!, approvedCapabilityEvents: { current: 2, previous: 3 },
      capabilities: [{ event: "workflow_completion_link_copied", label: "Completion link copied",
        current: 2, previous: 3, identifiedStaff: 1, workflowContext: null }],
    },
  } }), "Internal Usage — Capabilities");
  assert.match(remainderHtml, /Unclassified/);
  assert.match(remainderHtml, /aria-label="Current 2"/);
  assert.doesNotMatch(remainderHtml, /Usage rows do not reconcile/);

  const calculatedAt = "2026-09-06T16:00:00.000Z";
  const agedUsage = { ...usage, freshness: "stale" as const,
    calculation: { calculatedAt, isCached: true, cacheTargetAge: null, nextAllowedClientRefresh: null } };
  const unavailableUsage = { ...usage, data: null, availability: "unavailable" as const,
    freshness: "unknown" as const, outcome: "unknown" as const };
  for (const whereFailed of [true, false]) {
    const split = await render({
      usageWhere: whereFailed ? unavailableUsage : agedUsage,
      usageCapabilities: whereFailed ? agedUsage : unavailableUsage,
    });
    const failed = section(split, whereFailed ? "Internal Usage — Where" : "Internal Usage — Capabilities");
    const successful = section(split, whereFailed ? "Internal Usage — Capabilities" : "Internal Usage — Where");
    assert.match(failed, /This source is unavailable/);
    assert.doesNotMatch(failed, /aria-label="Current 0"|No observations in this bounded Usage register/);
    assert.match(successful, /aria-label="Current 0"/);
    assert.match(successful, />Stale</);
    assert.match(successful, /calculated /);
    assert.doesNotMatch(successful, /as of /, "Latest event time must not substitute for calculation time.");
    const newerCalculation = await render({
      usageWhere: { ...agedUsage, calculation: { ...agedUsage.calculation, calculatedAt: "2026-09-06T15:00:00.000Z" } },
    });
    if (!whereFailed) assert.notEqual(section(newerCalculation, "Internal Usage — Where"), successful,
      "Changing only calculation time must change the rendered age label.");
  }

  const unavailableUsageHtml = await render({
    usage: {
      data: null,
      availability: "unavailable",
      freshness: "unknown",
      outcome: "unknown",
      asOf: null,
      fetchedAt: fixedNow.toISOString(),
      limitations: ["PostHog Usage read failed."],
    },
  });
  for (const label of ["Internal Usage — Where", "Internal Usage — Capabilities"]) {
    const usageHtml = section(unavailableUsageHtml, label);
    assertInOrder(usageHtml, [
      "Applications",
      "Workspace",
      "Documents",
      "Merchants",
      "Online Forms Administration",
    ]);
    assert.equal(occurrenceCount(usageHtml, 'aria-label="Current —"'), 5);
    assert.equal(occurrenceCount(usageHtml, 'aria-label="Previous —"'), 5);
  }

  const unavailableHtml = await render({
    reliability: {
      data: null,
      availability: "unavailable",
      freshness: "unknown",
      outcome: "unknown",
      asOf: null,
      fetchedAt: fixedNow.toISOString(),
      limitations: ["Sentry Reliability read failed."],
    },
  });
  const unavailableReliabilityHtml = section(unavailableHtml, "Reliability");
  assert.match(unavailableReliabilityHtml, /This source is unavailable/);
  assert.match(unavailableReliabilityHtml, />Unavailable</);
  assert.match(unavailableReliabilityHtml, /Sentry Reliability read failed/);

  const vercelInspectorUrl = "https://vercel.com/example/example-app/deployment-id";
  // Near UTC midnight catches date rollover as well as time/zone differences.
  // Exercise all three real SI formatters through report, footer, row and cadence markup.
  const linkedProductionHtml = renderWithTimezoneParity(() => render({
    generatedAt: "2026-09-16T00:06:00.000Z",
    usageWhere: agedUsage,
    reliability: { ...reliability, freshness: "stale" },
    productionChanges: { ...source<SoftwareIntelligenceProductionChanges>({
      ...productionChanges.data!,
      deploymentCount: 1,
      readyCount: 1,
      currentDeploymentId: "deployment-id",
      deployments: [
        {
          deploymentId: "deployment-id",
          state: "READY",
          createdAt: "2026-09-06T00:06:00.000Z",
          buildingAt: "2026-09-06T00:06:00.000Z",
          readyAt: "2026-09-06T00:06:12.000Z",
          durationSeconds: 12,
          gitSha: "abcdef1234567890",
          shortSha: "abcdef1",
          branch: "main",
          title: "Current deployment",
          deploymentUrl: "https://example-app.example.vercel.app",
          inspectorUrl: vercelInspectorUrl,
          current: true,
          redeployCount: 1,
        },
      ],
    }), outcome: "data" },
  }));
  assert.match(linkedProductionHtml, /Hourly report · generated Sep 15, 2026, 5:06 PM MST/);
  assert.match(linkedProductionHtml, /calculated Sep 6, 2026, 9:00 AM MST/);
  assert.match(linkedProductionHtml, /as of Sep 6, 2026, 11:00 AM MST/);
  const productionHtml = section(linkedProductionHtml, "Production Changes");
  assert.match(productionHtml, />Sep 5 MST</, "Deployment instant uses Phoenix date.");
  const cadenceStart = productionHtml.indexOf("Production cadence · 30 days");
  const cadenceHtml = productionHtml.slice(cadenceStart);
  assert.match(cadenceHtml, />Aug 8</);
  assert.match(cadenceHtml, />Aug 22</);
  assert.match(cadenceHtml, />Sep 6</, "UTC calendar bucket keeps September 6.");
  assert.match(productionHtml, />5:06 PM MST</);
  assertSourceLink(productionHtml, "Vercel", vercelInspectorUrl);
  assert.doesNotMatch(productionHtml, /github\.com/);

  // Operational list headings follow Phoenix days in both boundary directions.
  // Cadence remains a separately supplied calendar aggregation.
  for (const { instants, headings, cadence } of [
    {
      instants: ["2026-09-01T07:00:00.000Z", "2026-09-01T06:59:59.000Z"],
      headings: ["Sep 1 MST", "Aug 31 MST"],
      cadence: [{ date: "2026-09-01", deployments: 2, ready: 2, failed: 0 }],
    },
    {
      instants: ["2026-09-01T00:00:00.000Z", "2026-08-31T23:59:59.000Z"],
      headings: ["Aug 31 MST"],
      cadence: [
        { date: "2026-08-31", deployments: 1, ready: 1, failed: 0 },
        { date: "2026-09-01", deployments: 1, ready: 1, failed: 0 },
      ],
    },
  ]) {
    const boundaryHtml = section(renderWithTimezoneParity(() => render({
      productionChanges: {
        ...source<SoftwareIntelligenceProductionChanges>({
          ...productionChanges.data!,
          deploymentCount: 2,
          readyCount: 2,
          failedCount: 0,
          currentDeploymentId: null,
          cadence,
          deployments: instants.map((createdAt, index) => ({
            deploymentId: `boundary-${index}`,
            state: "READY",
            createdAt, buildingAt: null, readyAt: null, durationSeconds: null,
            gitSha: null, shortSha: null, branch: "main",
            title: `Boundary deployment ${index}`,
            deploymentUrl: "https://example-app.example.vercel.app",
            inspectorUrl: null, current: false, redeployCount: 1,
          })),
        }),
        outcome: "data",
      },
    })), "Production Changes");
    assert.deepEqual(
      Array.from(boundaryHtml.matchAll(/>((?:Aug 31|Sep 1) MST)</g), (match) => match[1]),
      headings,
      `Deployment-list headings must use Phoenix day boundaries for ${instants.join(", ")}`,
    );
    for (const day of cadence) {
      assert.ok(boundaryHtml.includes(`${day.date} · ${day.deployments} deployments · ${day.ready} READY · 0 error/canceled`));
    }
  }

  const insufficientHtml = await render({
    experience: source<SoftwareIntelligenceExperience>({
      source: "posthog",
      environment: "production",
      host: "app.example.invalid",
      comparisonWindow: "current_7d_vs_previous_7d",
      contextWindow: "30d",
      minimumSamples: 10,
      metrics: [
        {
          route: "/applications",
          metric: "LCP",
          currentP75: null,
          previousP75: 2400,
          currentP90: 3000,
          currentSamples: 4,
          previousSamples: 16,
          context30dP75: 2500,
          context30dSamples: 28,
          quality: "insufficient",
          limitation: "Current sample count is below 10.",
        },
      ],
    }),
  });
  assert.match(insufficientHtml, /Insufficient evidence/);

  const thresholdHtml = await render({ experience: {
    ...experience,
    data: { ...experience.data!, metrics: [
      { route: "/applications", metric: "LCP", currentP75: null, currentP90: 9000,
        previousP75: 200, currentSamples: 9, previousSamples: 11, context30dP75: 9000,
        context30dSamples: 20, quality: "insufficient", limitation: "Current sample count is below 10." },
      { route: "/applications/:id", metric: "LCP", currentP75: 100, currentP90: 200,
        previousP75: 150, currentSamples: 10, previousSamples: 11, context30dP75: 125,
        context30dSamples: 21, quality: "complete", limitation: null },
    ] },
  } });
  const thresholdExperience = section(thresholdHtml, "Experience");
  assert.match(thresholdExperience, /n 10 · prev n 11/);
  assert.doesNotMatch(thresholdExperience, /n 9 · prev n/);
  assert.match(thresholdExperience, /100ms/);

  const evidence = Array.from({ length: 5 }, (_, index) => ({
    id: `evidence-${index + 1}`,
    residualKey: "notStarted",
    applicationId: `application-${index + 1}`,
    label: index === 0 ? "Copper State Coffee" : `Business ${index + 1}`,
    status: "draft",
    occurredAt: new Date(fixedNow.getTime() - index * 60_000).toISOString(),
    initiatedBy: "Example Administrator",
    destination: `/applications/application-${index + 1}`,
  }));
  const journeyFamily = {
    key: "applications" as const,
    label: "Internally initiated Applications",
    cohortWindow: "30d" as const,
    stages: [],
    residuals: [{ key: "notStarted", label: "Opened, session not yet started", current: 5, previous: 2 }],
    fallout: [],
    evidence,
    evidenceLimit: 25,
    evidenceTruncated: false,
  };
  const inspectionHtml = renderToStaticMarkup(
    createElement(JourneyInspection, {
      family: journeyFamily,
      residualKey: "notStarted",
      onClose() {},
    }),
  );
  assertInOrder(inspectionHtml, [
    "Business / Application",
    "Current status",
    "Created",
    "Example Administrator",
    "Copper State Coffee",
    "application-1",
    "View →",
  ]);
  assert.match(inspectionHtml, />Show 2 more</);
  assert.doesNotMatch(inspectionHtml, />Business 4</);
  assert.doesNotMatch(inspectionHtml, />Business 5</);

  const expandedGroupHtml = renderWithTimezoneParity(() => renderToStaticMarkup(
    createElement(JourneyEvidenceGroup, {
      group: { label: "Example Administrator", items: evidence },
      showHeading: true,
      initiallyExpanded: true,
    }),
  ));
  assert.match(expandedGroupHtml, />Business 4</);
  assert.match(expandedGroupHtml, />Business 5</);
  assert.match(expandedGroupHtml, />Show less</);

  const interactiveTarget = { style: { color: "" } };
  const interactiveEvent = { currentTarget: interactiveTarget };
  const interactiveProps = interactiveInkProps("resting", "active");
  interactiveProps.onMouseEnter(interactiveEvent);
  assert.equal(interactiveTarget.style.color, "active");
  interactiveProps.onMouseLeave(interactiveEvent);
  assert.equal(interactiveTarget.style.color, "resting");
  interactiveProps.onFocus(interactiveEvent);
  assert.equal(interactiveTarget.style.color, "active");
  interactiveProps.onBlur(interactiveEvent);
  assert.equal(interactiveTarget.style.color, "resting");

  const componentSource = readFileSync(
    path.join(process.cwd(), "components/software-intelligence/software-intelligence.tsx"),
    "utf8",
  );
  assert.equal(
    (componentSource.match(/\.\.\.interactiveInkProps\(/g) ?? []).length,
    8,
    "Every scoped source, row-exit, and disclosure affordance must restore interactive color.",
  );

  for (const forbidden of [
    "api.posthog.com",
    "api.vercel.com",
    "Authorization",
    "Bearer ",
    "phc_",
    "sntrys_",
  ]) {
    assert.equal(freshZeroHtml.includes(forbidden), false);
  }

  console.log("Software Intelligence rendered state checks passed.");
}

void main();
