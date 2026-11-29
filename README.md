# Two of Swords

A merchant onboarding and operations workspace: research businesses, collect
applications and documents, complete supported signing workflows, and track
merchant relationships and partner residuals.

[See the application](#see-the-application) · [Primitives](#primitives) ·
[Get started](#getting-started) · [Requirements](#integrations-and-requirements) ·
[License](#license-in-practice) · [Website](https://www.twoofswords.dev/)

Source-available under a custom license from Under, Inc.; **not open source**.
See [LICENSE](LICENSE) for the exact terms and [distribution boundaries](docs/publication-blockers.md)
for third-party rights the project license does not grant.

## See the application

Actual application UI, captured locally with **fictional demonstration data**.
All people, businesses, documents and financial amounts are synthetic. Research
and provider results are simulated; no live verification, order, message, upload
or payment occurred. Select an image to view it at full size.

### Opportunities

Business research, responsibility and onboarding context before creating an application.

[![Opportunities — fictional business research and assignment](docs/screenshots/opportunities-business-research.jpg)](docs/screenshots/opportunities-business-research.jpg)

### Applications

Application status, assignment, completion access and received documents in one overview.

[![Applications — fictional additional-location application overview](docs/screenshots/applications-overview.jpg)](docs/screenshots/applications-overview.jpg)

### Residuals

Monthly revenue, partner allocations and merchant-level results from synthetic inputs.

[![Residuals — illustrative monthly results and partner earnings](docs/screenshots/residuals-monthly-results.jpg)](docs/screenshots/residuals-monthly-results.jpg)

[Explore the full screenshot gallery](docs/screenshot-gallery.md) for the broader
workspace and selected account-menu tools. [Capture procedure](docs/screenshot-capture.md).

## Primitives

The [primitives documentation](https://www.twoofswords.dev/docs/primitives) describes
the connected product model. This release supports the following concrete workflows:

| Primitive | In this application |
| --- | --- |
| **Opportunities** | Enter a business manually, organize research and notes, assign responsibility, and carry supported context into an application. |
| **Applications** | Save, resume and review merchant intake, pricing, supporting documents and completion status. |
| **Documents** | Request supporting files through scoped upload links and track collection completeness. |
| **Online Forms** | Configure reusable intake entry points, attribution and merchant-facing completion. |
| **Business & Ownership** | Collect business identity and owner details in applications and retain merchant relationship records. |
| **Electronic Signatures** | Complete the supported one-signer Full Standard merchant signing journey. |
| **Mapped PDFs** | Populate the existing processor-specific PDF mappings from application data using the exact operator-supplied templates. |
| **Artifacts** | Keep generated application PDFs and their versions connected to the originating application. |
| **Risk & Fraud** | Organize business research and supporting evidence for review; underwriting decisions and risk scoring are outside this release. |
| **Customers** | Continue the relationship in **Merchants**, the app's label for merchant records, with ownership, notes and economics. |
| **Residuals** | Import monthly reports, review merchant results and partner allocations, and prepare partner statements. |
| **APIs** | Use scoped opportunity intake and Applications API operations for creation, retrieval, completion handoff and artifacts. |

Signing currently supports one signer in the Full Standard flow, including
protected same-browser signed-PDF download. Broader completed-copy delivery,
recovery and generalized signing remain separately scoped. Payment disbursement
and downstream funding are outside the MVP. See the [current scope](docs/project-overview.md)
and [API documentation source](docs/README-developer.md).

## Getting started

Use Node **22.22.0** and npm. The application uses Next.js/React, Clerk authentication,
Neon PostgreSQL with Drizzle, and private Vercel Blob storage.

1. Follow the [installation guide](docs/installation.md) to install dependencies,
   configure your own isolated resources, and initialize an empty database.
2. Bootstrap the first admin, then sign in with that exact verified email and a
   nonblank Clerk name. Admin role does not grant every privileged capability.
3. Start locally with `npm run dev`. Empty business tables are supported; optional
   synthetic sample merchants can be added after first login.

Before using protected data, documents or signing, complete the encryption,
storage, Python and [exact processor PDF requirements](docs/operator-processor-assets.md).
The two processor PDFs are **not distributed**. A successful build does not prove
PDF/signing readiness or certify a hosted installation.

[Installation & checks](docs/installation.md) · [Environment configuration](docs/configuration.md) ·
[Database migrations](docs/database-migrations.md) · [Verification record](docs/installation-verification.md)

## Integrations and requirements

These are technical dependencies, separate from the product primitives above.

| Integration | Required for |
| --- | --- |
| **Clerk + Neon** | Internal access and application data. The current database adapter requires Neon; arbitrary PostgreSQL transport is not supported. |
| **Encryption + private Vercel Blob** | Protected values and documents, using an operator-owned key and private store. |
| **Python 3.11+ + processor PDFs** | PDF/signing workflows. Deployed Vercel execution also needs the authenticated Python worker configuration. |
| **Middesk** | Optional Opportunities autocomplete and Business Enrichment research, using your test/live keys and webhook secret. Manual opportunity entry works without Middesk. |
| **OpenAI** | Optional application assistant, using your `OPENAI_API_KEY`. It is separate from Middesk research/enrichment. |
| **Resend** | Operational notification emails, using your verified sender and configured recipients. |
| **Sentry / PostHog / Software Intelligence** | Optional telemetry and operational diagnostics, with your project configuration and required read access. |
| **Partner sandbox** | Optional paired identity, database and deployment services with explicit readiness configuration. |

Unconfigured optional integrations retain unavailable/skipped states; missing
credentials do not make provider-backed features operational. Scheduled processing
is disabled: no cron declarations or `CRON_SECRET` are installed.

The [installation guide](docs/installation.md#integrations-and-requirements) and
[configuration reference](docs/configuration.md) retain the full prerequisites,
provider settings and environment boundaries. [QA process](docs/qa-process.md).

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
