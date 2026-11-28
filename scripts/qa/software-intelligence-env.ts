// Synthetic isolated adapter identities, never provider credentials.
process.env.SOFTWARE_INTELLIGENCE_HOST = "app.example.invalid";
process.env.SOFTWARE_INTELLIGENCE_VERCEL_PROJECT_ID = "prj_example";
process.env.SOFTWARE_INTELLIGENCE_POSTHOG_PROJECT_ID = "12345";
process.env.SENTRY_ORG = "example";
process.env.SENTRY_PROJECT = "example-app";
process.env.SOFTWARE_INTELLIGENCE_BLOB_STORE_DEVELOPMENT = "exampledevelopment";
process.env.SOFTWARE_INTELLIGENCE_BLOB_STORE_PREVIEW = "exampledevelopment";
process.env.SOFTWARE_INTELLIGENCE_BLOB_STORE_PRODUCTION = "exampleproduction";
process.env.NEXT_PUBLIC_SOFTWARE_INTELLIGENCE_POSTHOG_URL = "https://us.posthog.com/project/12345/dashboard/67890";
process.env.NEXT_PUBLIC_SOFTWARE_INTELLIGENCE_SENTRY_URL = "https://example.sentry.io/projects/example-app/";
