# Database migrations

This standalone project retains the migration sequence and custom SQL
functions, triggers, constraints and journal. Migration 0013 was sanitized before
this project's first application: it contains structural DDL, no named user,
organization or administrator seed. Use `setup:first-admin` separately.
Migration number 0095 was never part of the selected source; do not invent it.

## Empty isolated installation

Use your own empty Neon database. Set pooled `DATABASE_URL` and direct
`DATABASE_URL_UNPOOLED` in `.env.local`; Drizzle reads that file and prefers the
direct URL for migrations (falling back to `DATABASE_URL` for existing setups).
Verify identity through the exact migration connection before writing:

```sql
select current_database(), current_setting('neon.project_id',true),
       current_setting('neon.branch_id',true);
```

Match the result to your intended isolated project, branch and database. Inspect
`db/migrations/meta/_journal.json` and confirm `drizzle.__drizzle_migrations` is
absent/empty and business schema is absent. Run `npm run db:migrate` only for this
confirmed Development target. Verify every journal hash/timestamp appears exactly
once and inspect schema objects, including custom functions/triggers. A successful
command is not evidence that the right target was selected.

Set `SETUP_NEON_PROJECT_ID`, `SETUP_NEON_BRANCH_ID`, `SETUP_DATABASE_NAME` and
`SETUP_ALLOW=1` for the bootstrap command. It independently checks SQL identity.
No migration or bootstrap is executed automatically at app startup.

## Subsequent changes

Generate SQL with `npm run db:generate`; review SQL, snapshot and journal together.
Never replace this chain with a schema.ts-only baseline. Once applied, never edit
migration bytes, snapshots or journal entries: use additive corrections. Retain
append-only migration bookkeeping and verify persisted state after each operation.

Use Profile 4 plus applicable Profiles 1–3 and separate author/independent verifier
contexts. Approval applies to an exact commit. Before Production writes, the owner
must separately authorize the exact target, migration filenames/hashes, transaction
and timeout boundaries, bookkeeping, compatibility assertions and recovery posture.
Source-review approval, a merge/deployment approval or Development proof is
not Production-write authorization. Do not run the blanket migration runner against
Production. Stop on mismatch, failed invariant, partial state or ambiguous response;
reconcile persisted state read-only before any separately authorized retry.

If deployment needs new schema, prove expand-first compatibility and initialize each
applicable target before deploying dependent code. Partner sandbox is a separate
optional installation; its authorization never transfers to Production. Preserve
security-audit evidence during rollback. Destructive work requires explicit authority
covering the effect and backup/restore or fix-forward posture.

No database target, migration history, exception or operational approval is implied by the source release.
