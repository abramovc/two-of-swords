# Installation guide

[Back to the README](../README.md#getting-started) · [Configuration](configuration.md) ·
[Installation verification record](installation-verification.md)

Use your own isolated Development/Preview resources. Setup does not create external
services. Read [configuration](configuration.md), including the fresh Vercel project
caveat, before configuring a hosted environment. Production setup or deployment
requires separate authorization.

## Install and sign in

1. Use Node `22.22.0` (`.nvmrc`) and npm, then run `npm ci`.
2. Copy `.env.example` to `.env.local`. Supply your own Clerk instance and empty
   Neon database: pooled `DATABASE_URL` for the app and direct `DATABASE_URL_UNPOOLED`
   for migration transactions. Set `APP_BASE_URL` to the actual local/Preview origin. Configure Clerk email sign-in and localhost redirects; verified
   email and an enabled, required first name are needed. Last name may be optional.
   Never copy another installation's environment or data.
3. Follow [database initialization](database-migrations.md) to verify the
   target and run `npm run db:migrate` on the empty isolated database.
4. Set the `SETUP_*` identity values and `BOOTSTRAP_ADMIN_EMAIL`,
   `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ORGANIZATION_NAME`. Run
   `npm run setup:first-admin`. This creates an invited local admin, not a Clerk
   identity. Invite/sign in with that exact verified email in your Clerk instance.
   Existing first-login handling binds the identity, synchronizes its Clerk name
   and activates membership. Ensure an existing Clerk account has a nonblank name;
   the bootstrap name is not an override for an unnamed provider profile.
   Supply your own legal-policy URLs for working sign-in footer links; see
   [configuration](configuration.md).
5. Before protected data/documents/signing, generate a fresh 32-byte encryption key,
   configure your own **private** Blob store/token, and install the Python requirements
   into an isolated virtual environment. Set `FISERV_PDF_PYTHON` to that interpreter.
   The release snapshot omits the two processor PDFs. Supply your own authorized
   exact versions and run `npm run setup:processor-assets`; see
   [operator assets](operator-processor-assets.md). Build success without them
   does not establish PDF/signing readiness.
   For Vercel PDF execution also configure a fresh worker HMAC secret and your own
   project automation bypass while preserving Preview protection.
6. Run `npm run dev`, then open the reported localhost URL. The application works
   with empty business tables. Optionally set `SAMPLE_DATA_ALLOW=1` and run
   `npm run setup:sample` after first login for two synthetic merchants.

Bootstrap is repeatable for the same invited/active admin. It refuses to rebind
an existing identity, add a different admin to an initialized workspace, or
reactivate disabled access. Sensitive reveal, residual approval and partner
Production grants remain separate capabilities; admin role does not grant them.

## Integrations and requirements

| Capability | Operator configuration |
| --- | --- |
| Internal access and data | Clerk and Neon `DATABASE_URL`; standalone arbitrary PostgreSQL transport is not supported by the current Neon adapter |
| Protected values/documents | Fresh `FORM_SENSITIVE_DATA_KEY`, private Blob token |
| PDF/signing | Python 3.11+ and `python3 -m pip install -r requirements.txt`, `FISERV_PDF_PYTHON` when needed; existing Vercel Python worker plus HMAC secret when deployed; processor PDFs are operator-supplied and omitted from distributable history |
| Operational mail | Resend, verified sender, reply-to, recipient list and application URL; both notification flows use the configured list |
| Opportunities research/enrichment | Middesk autocomplete and Business Enrichment test/live keys, matching account markers and webhook HMAC secret; manual opportunity entry does not require Middesk. See [provider configuration](configuration.md#optional-provider-capabilities) |
| Assistant | `OPENAI_API_KEY` for the application assistant; independent of Middesk research/enrichment |
| Telemetry/Software Intelligence | Optional Sentry/PostHog configuration, read tokens, own project IDs/production host and expected Blob store for each environment |
| Partner sandbox | Optional independent paired Clerk/database/deployment plus service and readiness configuration; see [configuration](configuration.md) |
| Scheduled processing | Scheduled processing is disabled: no cron declarations or `CRON_SECRET` are installed; Python packaging remains |

Unconfigured optional services retain existing unavailable/skipped states. Running
without their credentials does not make those capabilities operational.

## Checks and maintenance

`npm run typecheck`, `npm run lint`, `npm run build`, and `npm run test:extraction`.
The extraction test replays all migrations into disposable in-memory PostgreSQL
and exercises bootstrap plus the actual first-login writer using synthetic
identities. It does not certify Neon concurrency, live Clerk, browser behavior,
Blob, mail, provider APIs or deployed PDF execution.

The [installation verification record](installation-verification.md) distinguishes
completed isolated Development/Preview proof from optional capabilities and a new
operator's own setup. Source publication does not certify a hosted installation.

See [verification scope](extraction.md), [QA process](qa-process.md),
and [distribution boundaries](publication-blockers.md).

