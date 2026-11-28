# two-of-swords project structure

Status: initial scaffold note. The repo still follows the lean
modular-monolith shape, but current runtime has moved beyond this document's
original out-of-scope list.

two-of-swords starts as a lean modular monolith. The app should stay simple while
early product boundaries are still being shaped.

## Folders

- `app`: Next.js App Router routes, layouts, and global styles.
- `components`: Shared React components and shadcn/ui primitives.
- `lib`: Shared utilities and framework-level helpers.
- `modules`: Product/domain modules when real workflows begin.
- `db`: Database schema, migrations, and related Drizzle metadata.
- `docs`: Project notes and architecture decisions.
- `scripts`: Local development and maintenance scripts.

## Guardrails

The initial scaffold established structure only. Auth, database implementation,
merchant intake, hosted forms, PDF/artifact foundations, and selected external
integrations have since been implemented in later scoped work. Use current
runtime docs and source files before using this scaffold note to decide scope.
