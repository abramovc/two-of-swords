# Scripts

Local development and maintenance scripts can live here when needed.

## Completed-month economic snapshots

`npm run ops:completed-month-economic-snapshot -- --help` documents the guarded
manual bridge for creating or correcting one organization-scoped completed-month
snapshot. The command is dry-run by default, requires exact Neon target selectors
and an active Admin actor, and uses explicit `create` or `correct` semantics.
Corrections require the current revision. An ambiguous apply outcome must be
reconciled from persisted state before any retry.
