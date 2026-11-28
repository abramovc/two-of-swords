# Operational QA

Issue operational tooling adds the baseline operational tooling for error monitoring and
anonymous product analytics.

## Scope

- Sentry is used for Next.js error monitoring.
- PostHog is used for anonymous page and app usage only.
- PostHog user identification is intentionally not enabled yet.
- PostHog session replay, heatmaps, surveys, feature flags, experiments, and
  custom event taxonomy are intentionally out of scope.
- Resend and email workflows are intentionally out of scope.

## Environment Variables

Required locally and in Vercel Development, Preview, and Production:

- `NEXT_PUBLIC_SENTRY_DSN`
- `SENTRY_AUTH_TOKEN`
- `SENTRY_ORG`
- `SENTRY_PROJECT`
- `NEXT_PUBLIC_POSTHOG_KEY`
- `NEXT_PUBLIC_POSTHOG_HOST`

Existing app foundation variables remain required:

- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
- `CLERK_SECRET_KEY`
- `DATABASE_URL`

Do not commit real values. Use `.env.local` for local secrets and Vercel
environment variables for deployed environments.

## Local Verification

Run the standard checks:

```bash
npm run typecheck
npm run lint
npm run build
```

Start the app locally:

```bash
npm run dev
```

### Sentry

For local/manual verification only, temporarily throw an error from a local
client component or page, load that path in the browser, and confirm the event
appears in the Sentry project. Remove the temporary throw before committing or
deploying.

Do not add a permanent production throw-error route.

### PostHog

With the dev server running, open the app and navigate between public and
authenticated pages. In browser devtools, confirm PostHog requests are sent to
`NEXT_PUBLIC_POSTHOG_HOST`, then confirm pageview activity appears in PostHog.

Expected behavior for this issue:

- Page/app usage is captured anonymously.
- Clerk users are not identified.
- Session replay is disabled.
- Heatmaps are disabled.
- Surveys are disabled.
- Feature flags and experiments are not used by the app.
