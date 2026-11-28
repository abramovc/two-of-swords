import { withSentryConfig } from "@sentry/nextjs";
import type { NextConfig } from "next";

const fiservPdfRuntimeAssets = [
  "./assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf",
  "./docs/reference/fiserv/fiserv-citizens-mpa-v2905-2026.inventory.json",
];

const fiservSignedReviewResourceRuntimeAssets = [
  "./assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf",
  "./assets/legal-resources/fiserv/fiserv-program-guide-gencp-kb-2907-pg-07.01.26.pdf",
];

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/dashboard/dev-tools/fiserv-pdf": fiservPdfRuntimeAssets,
    "/dashboard/dev-tools/fiserv-pdf/download": fiservPdfRuntimeAssets,
    "/forms/packet/[token]/review/resources/[resourceId]":
      fiservSignedReviewResourceRuntimeAssets,
    "/forms/packet/[token]/review/resources/[resourceId]/download":
      fiservSignedReviewResourceRuntimeAssets,
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  telemetry: false,
  widenClientFileUpload: true,
  suppressOnRouterTransitionStartWarning: true,
  sourcemaps: {
    disable: !process.env.SENTRY_AUTH_TOKEN
  },
  bundleSizeOptimizations: {
    excludeDebugStatements: true,
    excludeTracing: true,
    excludeReplayIframe: true,
    excludeReplayShadowDom: true
  }
});
