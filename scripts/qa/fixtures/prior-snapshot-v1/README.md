# Prior-version fixtures

These are synthetic captures made on October 18, 2026 by executing the actual
`enrichment.ts`, `middesk-snapshot.ts` and `middesk-snapshot-query.ts` from commit
`prior-snapshot-v1` against ephemeral PGlite with migrations
through 0064. Only import locations were relocated for that run. Provider HTTP
was a controlled synthetic transport; no customer data or credentials appear.

- `v1-traffic.json`: API intake / machine authority. The real v1 query returns
  `Field 'traffic' doesn't exist on type 'Website'`. REST completes; the
  acquisition remains partial with only `restResponses` progress.
- `v1-cursor.json`: internal intake. The old combined Business/website query and
  earlier connections succeed; registration page one commits and page two
  fails. The old cursor and complete flags are real v1 output, with no v2
  `responseIds`, `website` or `recoveryQueryVersion` progress fields.

Each fixture retains the successful native SQL statements and bound values,
including the actual old query, retained response bodies, progress, and original
publication. The compatibility test replays them on the pre-0065 schema. It
rebinds the generated execution UUID and started-at CAS timestamp to the new
ephemeral run, and executes settlement through the native writer using its new
database clock. It does not create a v2 acquisition and relabel it v1. The old
provider resources are then retrieved through the current native reconciliation
path after applying 0065. Neither scenario allows a second creation call.

`schema-validation.json` records an October 18, 2026 read-only authenticated
sandbox introspection validation. The eight v2 queries validate without errors;
the actual v1 query reproduces the `traffic` rejection. An AST field-path
comparison proves that all other old Business fields remain in the union of the
core and isolated website selections. Re-run with a fresh first-party schema:

```sh
OPPORTUNITY_QA_GRAPHQL_MODULE=/absolute/path/to/graphql \
OPPORTUNITY_QA_MIDDESK_SCHEMA=/absolute/path/to/introspection-data.json \
NODE_OPTIONS=--conditions=react-server \
npx tsx scripts/qa/test-opportunity-middesk-schema.ts
```

The schema input is the introspection `data` object, with `__schema` at its root.
Never place an API key or a customer Business response in that file. The
validator itself is offline and does not perform provider requests.
