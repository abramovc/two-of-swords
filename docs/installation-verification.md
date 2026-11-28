# Standalone installation: verification and limits

The standalone application has been independently exercised on its own isolated
Development database, Clerk Development instance, private Blob store and protected
Vercel Preview. The private operator record is intentionally not part of a release
snapshot. No operator identifiers, credentials or customer records are required
to reproduce the public setup instructions.

Verified during installation:

- Empty Neon initialization: all 96 migration hashes/timestamps and final schema;
  repeatable bootstrap, verified-email first login, bound-identity admission,
  concurrent/response-loss handling and unchanged disabled/privileged boundaries.
- Private document upload/download; actual application/public-completion services;
  unsigned and signed flows, private PDF/certificate retrieval, retries and scoped
  cleanup using real isolated Neon and private Blob.
- Local Python across signed cohorts and a representative signed flow through the
  actual deployed Preview Python worker. Missing HMAC and missing deployment bypass
  were rejected; protection remained enabled.
- Promotion defaults/races and residual persistence/precision/atomicity. Residual
  response-loss proof used the documented savepoint substitute, not a severed connection.
- Actual verified but unadmitted Clerk session/JWT redirected protected workspace
  routes to access-pending locally and on Preview without creating local membership.
- Intended admin browser login, empty application list, draft creation and merchant-link
  preparation/copy. A missing Clerk first name initially blocked link readiness;
  requiring/correcting the provider name and normal profile sync recovered the same
  draft without relaxing the guard. Bootstrap rerun preserved binding/capabilities.

The tokenized public-form URL could not be opened by the verification browser's
URL policy; browser end-to-end public completion was **not observed**. Actual
public-completion service/action suites passed. Synthetic fixtures were removed;
the intended admin/installation remained. Optional mail, provider enrichment,
AI, telemetry, Software Intelligence and paired partner-sandbox deployments were
not activated or certified. That installation verification did not approve
Production operations. Subsequent source publication does not expand its runtime
proof or certify a new operator's installation.

A new developer must still provide their own services and execute the target
checks in [configuration](configuration.md) and [database initialization](database-migrations.md).
`npm ci` reproduces the npm lock; Python direct requirements are pinned but their
transitive resolutions are not a complete reproducible platform lock. A clean
credential-free build/test is useful local proof, not a replacement for the
new operator's authentication, SQL, storage and worker configuration.

For local signing, use an isolated Python 3.11+ environment and configure
`FISERV_PDF_PYTHON` to its interpreter; do not assume the shell's `python3` has the
required packages. Preserve all pinned PDF/font bytes and their notices. Scheduled
processing remains disabled, and optional integration credentials should stay
absent until the operator deliberately enables and tests those capabilities.

The above historical live proof used authorized processor PDFs in the private
installation. The distributable snapshot now omits those two files. A clean clone
can install/build without them; full PDF/signing capability requires exact private
restoration as described in [operator assets](operator-processor-assets.md). This
packaging change does not erase the prior proof or certify an asset-free signing flow.
