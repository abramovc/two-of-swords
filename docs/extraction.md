# Local verification scope

`npm run test:extraction` replays the migration chain into disposable in-memory
PostgreSQL and exercises bootstrap, repeat/refusal behavior, verified-email first
login, bound-identity admission, capabilities, optional sample data, intake
assignment and missing-configuration guards with synthetic fixtures.

PGlite is PostgreSQL/WASM. This test does not prove the Neon driver, independent
sessions and locking, live Clerk, browser behavior, Blob, mail or deployed PDF
execution. Use [installation verification](installation-verification.md) for the
scope and limits of existing isolated installation evidence.

For a new installation, supply operator-owned services and exact target identity
values from [configuration](configuration.md). Verify migration/bootstrap/repeat
and first login, unauthorized and foreign-tenant denial, browser journeys,
independent-session mutations, private uploads/downloads and unsigned/signed
flows. Optional integrations need their own configured targets and verification.

Processor PDFs are operator-supplied; follow [asset setup](operator-processor-assets.md).
Retained font and dependency notices remain in [third-party materials](third-party/README.md).
See [distribution boundaries](publication-blockers.md) for licensing obligations.

Maintenance changes must preserve compatibility with persisted data and artifacts.
For an already-applied migration, add a forward-only migration. Review every change
under the [engineering rules](codex-rules.md) and [QA process](qa-process.md).
