import assert from "node:assert/strict";

import type { CaptureResult } from "posthog-js";

import {
  sanitizeSpeedInsightsEvent,
  sanitizeVercelAnalyticsEvent,
} from "../../components/analytics/production-analytics";
import { canonicalizeProtectedPublicLink } from "../../lib/protected-public-link";
import { sanitizePostHogEvent } from "../../modules/analytics/posthog-privacy";

const credential = "synthetic-credential-10n-645";
const families = ["packet", "continue", "documents"] as const;

for (const family of families) {
  const canonicalRoute = `/forms/${family}/:token`;

  assert.equal(
    canonicalizeProtectedPublicLink(`/forms/${family}/${credential}`),
    canonicalRoute,
  );
  assert.equal(
    canonicalizeProtectedPublicLink(
      `/forms/${family}/${credential}/descendant?private=1#private`,
    ),
    canonicalRoute,
  );
  assert.equal(
    canonicalizeProtectedPublicLink(
      `https://public.example/forms/${family}/${credential}?private=1#private`,
    ),
    canonicalRoute,
  );

  assert.deepEqual(
    sanitizeVercelAnalyticsEvent({
      type: "pageview",
      url: `https://public.example/forms/${family}/${credential}/descendant`,
    }),
    { type: "pageview", url: canonicalRoute },
  );
  assert.deepEqual(
    sanitizeSpeedInsightsEvent({
      type: "vital",
      url: `/forms/${family}/${credential}?private=1`,
      route: `/forms/${family}/${credential}/descendant`,
    }),
    { type: "vital", url: canonicalRoute, route: canonicalRoute },
  );
}

assert.equal(
  canonicalizeProtectedPublicLink("/dashboard/applications?tab=active#queue"),
  "/dashboard/applications?tab=active#queue",
);

const webVitalProperties = Object.fromEntries(
  ["LCP", "CLS", "FCP", "INP"].map((metric) => [
    `$web_vitals_${metric}_event`,
    {
      $current_url: `https://public.example/forms/packet/${credential}/review`,
      id: `synthetic-${metric}-identity`,
      timestamp: 1789560000000,
      value: 0,
    },
  ]),
);

const protectedAnonymousEvent: CaptureResult = {
  uuid: "11111111-1111-4111-8111-111111111111",
  event: "$web_vitals",
  properties: {
    $is_identified: false,
    $current_url: `https://public.example/forms/packet/${credential}/review?private=1`,
    $pathname: `/forms/continue/${credential}/step`,
    $referrer: `https://public.example/forms/documents/${credential}?private=1`,
    $prev_pageview_pathname: `/forms/packet/${credential}/previous`,
    arbitrary: {
      url: `/forms/packet/${credential}/not-a-reviewed-surface`,
    },
    ...webVitalProperties,
  },
  $set_once: {
    $initial_current_url: `https://public.example/forms/continue/${credential}`,
    $initial_referrer: `/forms/documents/${credential}/upload`,
  },
};

const sanitizedAnonymousEvent = sanitizePostHogEvent(protectedAnonymousEvent);

assert.ok(sanitizedAnonymousEvent);
assert.equal(sanitizedAnonymousEvent.properties.$is_identified, false);
assert.equal(sanitizedAnonymousEvent.properties.$current_url, "/forms/packet/:token");
assert.equal(sanitizedAnonymousEvent.properties.$pathname, "/forms/continue/:token");
assert.equal(sanitizedAnonymousEvent.properties.$referrer, "/forms/documents/:token");
assert.equal(
  sanitizedAnonymousEvent.properties.$prev_pageview_pathname,
  "/forms/packet/:token",
);
assert.equal(
  (sanitizedAnonymousEvent.$set_once as Record<string, unknown>)
    .$initial_current_url,
  "/forms/continue/:token",
);
assert.equal(
  (sanitizedAnonymousEvent.$set_once as Record<string, unknown>)
    .$initial_referrer,
  "/forms/documents/:token",
);

for (const metric of ["LCP", "CLS", "FCP", "INP"]) {
  const report = sanitizedAnonymousEvent.properties[`$web_vitals_${metric}_event`] as Record<string, unknown>;
  assert.equal(report.id, `synthetic-${metric}-identity`);
  assert.equal(report.timestamp, 1789560000000);
  assert.equal(report.value, 0);
  assert.equal(
    (
      sanitizedAnonymousEvent.properties[
        `$web_vitals_${metric}_event`
      ] as Record<string, unknown>
    ).$current_url,
    "/forms/packet/:token",
  );
}

assert.deepEqual(sanitizedAnonymousEvent.properties.arbitrary, {
  url: `/forms/packet/${credential}/not-a-reviewed-surface`,
});

// SDK session-entry fields and Web Vitals 6 navigationURL are sent separately
// from $current_url, including on a first anonymous visit to a protected link.
for (const family of families) {
  const canonicalRoute = `/forms/${family}/:token`;
  const rawUrl = `https://public.example/forms/${family}/${credential}/step?private=1#private`;
  const rawPath = `/forms/${family}/${credential}/step?private=1#private`;

  for (const event of ["$pageview", "$web_vitals"]) {
    const result = sanitizePostHogEvent({
      ...protectedAnonymousEvent,
      event,
      properties: {
        $is_identified: false,
        $current_url: rawUrl,
        $pathname: rawPath,
        $session_entry_url: rawUrl,
        $session_entry_pathname: rawPath,
        $session_entry_referrer: rawUrl,
        ...Object.fromEntries(
          ["LCP", "CLS", "FCP", "INP"].map((metric) => [
            `$web_vitals_${metric}_event`,
            { $current_url: rawUrl, navigationURL: rawUrl, value: 42 },
          ]),
        ),
      },
      $set_once: undefined,
    });

    assert.ok(result);
    for (const key of ["$session_entry_url", "$session_entry_pathname", "$session_entry_referrer"]) {
      assert.equal(result.properties[key], canonicalRoute);
    }
    for (const metric of ["LCP", "CLS", "FCP", "INP"]) {
      const vital = result.properties[`$web_vitals_${metric}_event`] as Record<string, unknown>;
      assert.equal(vital.navigationURL, canonicalRoute);
      assert.equal(vital.value, 42);
    }
    assert.equal(JSON.stringify(result).includes(credential), false);
  }
}

const identifiedProtectedEvent: CaptureResult = {
  uuid: "22222222-2222-4222-8222-222222222222",
  event: "$pageview",
  properties: {
    $is_identified: true,
    $pathname: `/forms/documents/${credential}`,
  },
};
assert.equal(sanitizePostHogEvent(identifiedProtectedEvent), null);

const identifiedOrdinaryEvent: CaptureResult = {
  uuid: "33333333-3333-4333-8333-333333333333",
  event: "$pageview",
  properties: {
    $is_identified: true,
    $current_url: "https://app.example/dashboard?tab=active",
    $pathname: "/dashboard",
    $session_entry_url: "https://app.example/dashboard?tab=active#queue",
    $session_entry_pathname: "/dashboard?tab=active#queue",
    $session_entry_referrer: "https://app.example/applications",
    $web_vitals_FCP_event: {
      navigationURL: "https://app.example/dashboard?tab=active#queue",
      value: 42,
    },
  },
};
assert.deepEqual(sanitizePostHogEvent(identifiedOrdinaryEvent), identifiedOrdinaryEvent);
assert.equal(sanitizePostHogEvent(null), null);

console.log(
  "Analytics privacy QA passed (three protected families, reviewed PostHog surfaces, identified-event drop, and Vercel adapters).",
);
