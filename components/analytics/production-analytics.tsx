"use client";

import {
  Analytics,
  type BeforeSendEvent as AnalyticsEvent,
} from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

import { canonicalizeProtectedPublicLink } from "@/lib/protected-public-link";

type SpeedInsightsEvent = {
  type: "vital";
  url: string;
  route?: string;
};

export function sanitizeVercelAnalyticsEvent(event: AnalyticsEvent) {
  return {
    ...event,
    url: canonicalizeProtectedPublicLink(event.url),
  };
}

export function sanitizeSpeedInsightsEvent(event: SpeedInsightsEvent) {
  return {
    ...event,
    url: canonicalizeProtectedPublicLink(event.url),
    ...(event.route === undefined
      ? {}
      : { route: canonicalizeProtectedPublicLink(event.route) }),
  };
}

export function ProductionAnalytics() {
  return (
    <>
      <Analytics beforeSend={sanitizeVercelAnalyticsEvent} />
      <SpeedInsights beforeSend={sanitizeSpeedInsightsEvent} />
    </>
  );
}
