# Installation configuration

`.env.example` lists the standalone settings. Copy it to `.env.local`; never commit
credentials. Keys and database URLs are server-only unless explicitly `NEXT_PUBLIC_`.
No external service is created by setup. Use independently owned nonproduction resources for Development/Preview. They may
share an explicitly isolated nonproduction database/store; Production, if later
authorized, must be separate. No Production resource is required for core setup.
Optional partner sandbox has its own isolation requirements. Use only explicitly verified operator-owned targets.

## Protected values

Use a fresh 32-byte `FORM_SENSITIVE_DATA_KEY` for server-side protected-value
encryption. Vercel Preview stores it as a Secret; the `PUBLIC_`-prefixed legacy
name is rejected by Vercel Secret configuration. `PUBLIC_FORM_SENSITIVE_DATA_KEY`
remains a compatibility fallback only when the canonical variable is absent.
Keep the same key bytes when renaming an existing configuration: encryption
metadata and stored ciphertext do not change. Neither name is exposed to clients.

## Identity and routing

Enable Clerk's first-name profile field and require it at signup; last name may
remain optional. Existing admitted users must also have a nonblank Clerk name.
The normal first-login writer synchronizes `users.name` from Clerk `fullName`;
a blank provider profile can replace the local bootstrap display name. Merchant
completion links intentionally require a named, active internal owner for their
assigned-agent contact snapshot. Correct the own Clerk profile and refresh the
normal session; do not bypass link readiness or patch around the name sync in SQL.

`two-of-swords-internal` is the shared internal workspace selector across admission,
partner eligibility and Software Intelligence. The bootstrap selects its name and
first admin email. `DEFAULT_MERCHANT_ASSIGNEE_EMAIL` selects an existing active member
in the promoted application's organization; absence retains the existing fallback.
The four `OPPORTUNITY_INTAKE_*` values bind an existing enabled caller, local organization,
Clerk organization and active member. Missing/unmatched assignment leaves incoming
opportunities unassigned; it does not bypass caller authorization or grant access.

## Email and URLs

`PAYLINE_EMAIL_*` and `PAYLINE_INTERNAL_NOTIFICATION_TO` are legacy configuration
names, not default destinations. Both submitted-application and document-completion
mail use the operator recipient list. Configure `APP_BASE_URL` and an optional
logo URL (`/email/two-of-swords@2x.png` on your host). Configure
`NEXT_PUBLIC_DEVELOPER_DOCS_URL` to an operator-owned HTTPS destination when hosting
the retained developer docs. Missing, malformed, non-HTTPS or credential-bearing
values leave the existing docs affordances inactive; there is no repository fallback.
This public build-time variable requires a rebuild after changing it. Supply
operator-owned HTTPS `LEGAL_PRIVACY_POLICY_URL` and `LEGAL_TERMS_OF_SERVICE_URL`
for the sign-in footer. Unconfigured/invalid values retain plain labels with no
link; no policy routes or legal content are supplied by this project. Working
legal destinations and their content remain operator prerequisites before a hosted
launch. They are distinct from the project license and rights needed to publish source.

## Optional provider capabilities

Middesk uses the operator's test/live keys. `payline-data` is retained solely as
local partition metadata in SQL and webhook/execution matching; it does not select
a provider account. Keep `MIDDESK_BUSINESS_ENRICHMENT_ACCOUNT` and
`MIDDESK_WEBHOOK_ACCOUNT` at that marker. Account keys and HMAC secret must be yours.
Legacy CSV headers (`Payline Residual`/`Payline Residuals`) and wire tokens remain
compatible; visible product identity is Two of Swords.

Software Intelligence requires its production hostname, Vercel project, PostHog
project and Sentry organization/project plus the matching read tokens. Missing or
invalid configuration produces existing unavailable states. Host validation prevents
HogQL string injection. Each environment's expected Blob store ID is configured
separately; the token/store mismatch check is retained. Optional public provider URLs
control source links; no private provider project is shipped.

The optional partner feature treats an absent/blank `PARTNER_ACCESS_ENVIRONMENT`
as unconfigured. Nonempty invalid values still fail closed for internal admission;
active Clerk organizations never fall back internally. Configured partner access
uses `PARTNER_ACCESS_ENVIRONMENT` and the issuer from your Clerk
publishable key. Paired services use `DEVELOPER_SANDBOX_ORIGIN`,
`DEVELOPER_PRODUCTION_ORIGIN`, `DEVELOPER_PRODUCTION_ISSUER`,
`DEVELOPER_CREDENTIAL_SERVICE_SECRET` and `DEVELOPER_ELIGIBILITY_SERVICE_SECRET`.
Readiness additionally needs the `SANDBOX_*` SQL/deployment/issuer identities and
the dedicated `PARTNER_SANDBOX_AUTOMATION_BYPASS_SECRET`. Missing fields fail closed.
The existing signed service envelope, nonce and approval boundaries are unchanged.

The Vercel Python PDF worker requires `FISERV_PDF_WORKER_SIGNING_SECRET`; local
Python uses `FISERV_PDF_PYTHON`. Protected Preview worker calls also require the
new project’s `VERCEL_AUTOMATION_BYPASS_SECRET`; keep deployment protection on.
The retained Cron routes fail closed without `CRON_SECRET`. Scheduled processing
is disabled: `vercel.json` contains no cron declarations. Optional provider
integrations remain unconfigured for the Development/Preview installation.

## Testing targets

Synthetic integration tests require `FULL_STANDARD_SETUP_INTEGRATION_ALLOW=1`, a
dedicated URL and explicit `QA_NEON_PROJECT_ID`, `QA_NEON_BRANCH_ID`, `QA_DATABASE_NAME`.
Set `QA_PRODUCTION_NEON_BRANCH_ID` to reject your Production branch explicitly.
Document Blob tests additionally verify `QA_VERCEL_PROJECT_ID`, `QA_VERCEL_TEAM_ID`,
`QA_BLOB_STORE_ID` and the live `QA_VERCEL_ENVIRONMENT` assignment (`development`
by default, or `preview`). A verified absent Production Blob assignment is valid;
if any Production assignments exist, every store must differ from the QA store.
Never provision Production to satisfy a test or use another installation's credentials.

The live `test:software-intelligence-blob` suite requires `SI_BLOB_QA_ALLOW=1`,
`QA_VERCEL_PROJECT_ID`, `QA_VERCEL_TEAM_ID`, `SOFTWARE_INTELLIGENCE_HOST`, matching
`SOFTWARE_INTELLIGENCE_VERCEL_PROJECT_ID`, distinct
`SOFTWARE_INTELLIGENCE_BLOB_STORE_DEVELOPMENT` and
`SOFTWARE_INTELLIGENCE_BLOB_STORE_PRODUCTION`, and the Development
`BLOB_READ_WRITE_TOKEN`. Authenticate the Vercel CLI to your own project/team.
The suite verifies both live environment assignments before its isolated synthetic
Development writes and scoped cleanup. Production environments, same-store bindings,
missing identities and token mismatches are denied. Its data collectors are synthetic;
the host/project fixture follows configuration without replacing operator store IDs.
`test:software-intelligence-blob-target` exercises those guards with no network.

The Software Intelligence live Blob suite is optional and has stronger two-environment
prerequisites than core document QA. Do not create Production solely to run it.

## Fresh Vercel projects

Vercel can classify the first deployment of a new project as Production even when
the CLI requests Preview. A Preview flag is not sufficient evidence. Under a
Development/Preview-only authorization, stop before deploying into an uninitialized
project; use a separately authorized provider initialization process, then verify
the actual deployment target is Preview (`target: null`), protection is enabled,
and only the intended environment bindings are present. This document grants no
Production exception. Do not connect automatic Git Production deployments or add
cron schedules as part of standalone setup.

## Operator processor assets

The distributable snapshot excludes the two processor PDFs. Follow
[operator asset setup](operator-processor-assets.md) and run
`npm run setup:processor-assets` before enabling PDF/signing journeys. Both exact
files must be supplied privately; the repository ignores them and the release
exporter omits them. Build/bootstrap do not require these assets, while new signing
and PDF/resource workflows retain their strict availability and checksum checks.
