import * as Sentry from "@sentry/nextjs";
import { sanitizeSentryEvent } from "@/modules/observability/sentry-privacy";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    sendDefaultPii: false,
    enableLogs: false,
    enableMetrics: false,
    sendClientReports: false,
    beforeSend: (event) => sanitizeSentryEvent(event)
  });
}
