# Two of Swords

A standalone merchant application and intake workspace.
Two of Swords is source-available under a custom license from Under, Inc.; it is
not open source. See [LICENSE](LICENSE) for the exact terms and
[distribution boundaries](docs/publication-blockers.md) for third-party rights
that the project license does not grant.

[Website](https://www.twoofswords.dev/) ·
[Source repository](https://github.com/abramovc/two-of-swords)

The application retains Next.js/React, Clerk authentication, Neon/Drizzle,
private Vercel Blob storage, applications, public completion, document collection,
signing/PDF generation, opportunities, merchant operations, partner APIs and residuals.

## Setup

1. Use Node `22.22.0` (`.nvmrc`) and npm, then run `npm ci`.
2. Copy `.env.example` to `.env.local`. Supply your own Clerk instance and empty
   Neon database: pooled `DATABASE_URL` for the app and direct `DATABASE_URL_UNPOOLED`
   for migration transactions. Set `APP_BASE_URL` to the actual local/Preview origin. Configure Clerk email sign-in and localhost redirects; verified
   email and an enabled, required first name are needed. Last name may be optional.
   Never copy another installation's environment or data.
3. Follow [database initialization](docs/database-migrations.md) to verify the
   target and run `npm run db:migrate` on the empty isolated database.
4. Set the `SETUP_*` identity values and `BOOTSTRAP_ADMIN_EMAIL`,
   `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ORGANIZATION_NAME`. Run
   `npm run setup:first-admin`. This creates an invited local admin, not a Clerk
   identity. Invite/sign in with that exact verified email in your Clerk instance.
   Existing first-login handling binds the identity, synchronizes its Clerk name
   and activates membership. Ensure an existing Clerk account has a nonblank name;
   the bootstrap name is not an override for an unnamed provider profile.
   Supply your own legal-policy URLs for working sign-in footer links; see
   [configuration](docs/configuration.md).
5. Before protected data/documents/signing, generate a fresh 32-byte encryption key,
   configure your own **private** Blob store/token, and install the Python requirements
   into an isolated virtual environment. Set `FISERV_PDF_PYTHON` to that interpreter.
   The release snapshot omits the two processor PDFs. Supply your own authorized
   exact versions and run `npm run setup:processor-assets`; see
   [operator assets](docs/operator-processor-assets.md). Build success without them
   does not establish PDF/signing readiness.
   For Vercel PDF execution also configure a fresh worker HMAC secret and the own
   project automation bypass while preserving Preview protection.
6. Run `npm run dev`, then open the reported localhost URL. The application works
   with empty business tables. Optionally set `SAMPLE_DATA_ALLOW=1` and run
   `npm run setup:sample` after first login for two synthetic merchants.

Bootstrap is repeatable for the same invited/active admin. It refuses to rebind
an existing identity, add a different admin to an initialized workspace, or
reactivate disabled access. Sensitive reveal, residual approval and partner
Production grants remain separate capabilities; admin role does not grant them.

## Services

| Capability | Operator configuration |
| --- | --- |
| Internal access and data | Clerk and Neon `DATABASE_URL`; standalone arbitrary PostgreSQL transport is not supported by the current Neon adapter |
| Protected values/documents | Fresh `FORM_SENSITIVE_DATA_KEY`, private Blob token |
| PDF/signing | Python 3.11+ and `python3 -m pip install -r requirements.txt`, `FISERV_PDF_PYTHON` when needed; existing Vercel Python worker plus HMAC secret when deployed; processor PDFs are operator-supplied and omitted from distributable history |
| Operational mail | Resend, verified sender, reply-to, recipient list and application URL; both notification flows use the configured list |
| Assistant/research | OpenAI key; Middesk keys and webhook secret for provider-backed features |
| Telemetry/Software Intelligence | Optional Sentry/PostHog configuration, read tokens, own project IDs/production host and expected Blob store for each environment |
| Partner sandbox | Optional independent paired Clerk/database/deployment plus service and readiness configuration; see [configuration](docs/configuration.md) |
| Scheduled processing | Scheduled processing is disabled: no cron declarations or `CRON_SECRET` are installed; Python packaging remains |

Unconfigured optional services retain existing unavailable/skipped states. Running
without their credentials does not make those capabilities operational.

## Checks and maintenance

`npm run typecheck`, `npm run lint`, `npm run build`, and `npm run test:extraction`.
The extraction test replays all migrations into disposable in-memory PostgreSQL
and exercises bootstrap plus the actual first-login writer using synthetic
identities. It does not certify Neon concurrency, live Clerk, browser behavior,
Blob, mail, provider APIs or deployed PDF execution.

The [installation verification record](docs/installation-verification.md) distinguishes
completed isolated Development/Preview proof from optional capabilities and a new
operator's own setup. Source publication does not certify a hosted installation.

See [verification scope](docs/extraction.md), [QA process](docs/qa-process.md),
and [distribution boundaries](docs/publication-blockers.md).

## License in practice

- Permitted free: a business runs and modifies its own workspace, gives agents
  access, and serves merchants/customers through forms, portals and APIs, including
  when its underlying business services generate revenue.
- Permitted paid work: a consultant installs, customizes and supports a customer's
  own or customer-controlled installation; the customer can retain and operate it
  independently. Recurring support is allowed.
- Separate Under, Inc. commercial license required: reselling framework copies or
  licenses, selling hosted platform access for other businesses, or embedding
  substantial framework functionality in a commercial software product, including
  one monetized through advertising or bundles rather than an access fee.

The restrictions do not expire or automatically convert to an open-source license.
The exact LICENSE controls these examples; no legal review is claimed.
Third-party notices remain separate. Outside code contributions
are not accepted until [contribution terms](CONTRIBUTING.md) are established.

No general source redistribution right is granted. Customers obtain the base
software directly from an Under, Inc.-authorized repository; contractors may work
within the customer-controlled installation/private repository solely to provide
permitted services. Necessary client-code delivery for forms/portals/APIs remains
permitted. Public hosting platforms may independently require service-scoped copy
or fork rights; see [publication boundaries](docs/publication-blockers.md).
