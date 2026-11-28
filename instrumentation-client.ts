import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import { sanitizePostHogEvent } from "@/modules/analytics/posthog-privacy";
import { sanitizeSentryEvent } from "@/modules/observability/sentry-privacy";

const sentryDsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    sendDefaultPii: false,
    enableLogs: false,
    enableMetrics: false,
    sendClientReports: false,
    integrations: (defaultIntegrations) => [
      ...defaultIntegrations.filter(
        ({ name }) => name !== "BrowserSession" && name !== "Breadcrumbs",
      ),
      Sentry.breadcrumbsIntegration({ history: false }),
    ],
    beforeSend: (event) =>
      sanitizeSentryEvent(event, window.location.pathname),
  });
}

const posthogKey = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const posthogHost = process.env.NEXT_PUBLIC_POSTHOG_HOST;

if (posthogKey && typeof window !== "undefined") {
  posthog.init(posthogKey, {
    api_host: posthogHost,
    defaults: "2026-01-30",
    before_send: sanitizePostHogEvent,
    autocapture: false,
    capture_pageview: "history_change",
    capture_pageleave: false,
    capture_performance: {
      web_vitals: true,
      network_timing: false,
      web_vitals_attribution: false,
    },
    person_profiles: "identified_only",
    capture_dead_clicks: false,
    capture_exceptions: false,
    capture_heatmaps: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_surveys_automatic_display: true,
    disable_product_tours: true,
    advanced_disable_flags: true,
  });
}
