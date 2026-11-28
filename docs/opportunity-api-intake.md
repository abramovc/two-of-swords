# Opportunity API intake — API intake

This is one create/recover operation, not an Application or general record API.
The standalone configuration is described in [configuration](configuration.md).

## Request and response

`POST /api/opportunities/intake`, `Content-Type: application/json`, and an
`Authorization: Bearer <Organization API key>` header. Maximum body: 32 KiB.

```json
{
  "submissionId": "00000000-0000-4000-8000-000000000001",
  "intake": { "business_email": "lead@example.test" },
  "autocomplete": {
    "candidateReference": "upstream-selection-reference",
    "selectedCandidate": { "name": "Selected candidate", "state": "AZ" }
  }
}
```

The sender generates and persists a UUID v4 submission ID before its first
delivery. Retain that ID and the same accepted input for retries, including
timeouts/503s. Only a confirmed 201/200 supplies an Opportunity reference.

`intake` is optional and supports the existing four ordinary fields:
`business_legal_name`, `business_website`, `business_email`, `business_phone`.
Each is an optional string of at most 2,000 characters. Trim outer whitespace;
omit blank values. Missing/null intake is equivalent to `{}`. No Application
completeness or provider success is required. Unknown intake/envelope fields
(including tenant, Source, Owner, Assignee, status and provenance) are rejected.

`autocomplete` is optional/null. It retains a nonblank `candidateReference`
(maximum 256 characters) and optional `selectedCandidate` strings: `name`,
`address`, `city`, `state`, `postalCode`, `entityType` (2,000 characters each).
Trim these strings and omit blanks/empty context. Copy only those selection
fields; discard all others, including Middesk TIN, before storage, comparison,
hashing, logging or downstream use. A malformed excluded field does not reject
permitted siblings. This stores a selection receipt, not an account-scoped
Business/Order identity, provider execution or merchant-confirmed field values.
Under website guard correction, the selected legal name and associated address seed attributed
Working Values in the same INSERT. These are selected working identity, not
merchant confirmation; other candidate context never becomes generic client
props. Legal Business Name is immutable from creation. The immutable selection
receipt still controls provider correlation; editable address/Website corrections
and retries do not change that receipt or restart research.

201 (created) or 200 (recovered) returns only `submissionId`, `opportunityId` and
`disposition`. Same stable caller + submission ID + equivalent normalized intake
and retained context recovers the same ID; changed accepted input returns 409
without an overwrite. JSON key ordering does not affect PostgreSQL JSONB equality.
Excluded upstream fields do not participate in equivalence.

Other outcomes: 400 invalid input, 401 unauthenticated, 403 no intake grant,
413 too large, 415 unsupported content type, 503 authentication unavailable or
unconfirmed persistence. No error echoes input, credential or provider detail.
Responses are `no-store`. Recovery never returns Opportunity fields.

## Credential and caller binding

Use the environment's existing Clerk server configuration. Accept only
`api_key`, an Organization subject, scope `opportunities:intake`, and the
backend-issued claim `tennickelsIntakeCallerId` containing a stable UUID v4.
The verified subject must match the enabled `opportunity_intake_callers` row.
That row supplies the local organization UUID and `payline_website` Source;
the request cannot choose them. This table grants intake only and stores no
credential. Multiple caller IDs may share a Clerk Organization.

An operator provisions the row only on the explicitly verified/authorized
environment after migration, with the exact caller ID, Clerk Organization ID,
local tenant and Source. Rows default disabled. Treat tenant/subject/Source as
immutable bindings: disable an integration instead of rebinding its identity.
Never delete a used caller/receipt or manufacture a local human. Shared
membership-style locks order creation/recovery against local grant disablement.
Clerk verification happens before these database operations; a request already
authenticated before remote key revocation can finish. Subsequent requests must
verify again; there is no application credential cache.

Rotate through Clerk, carrying the same subject, caller-ID claim and intake
scope into the replacement. Key ID/secret is never receipt identity. Changing a
caller ID creates a different sender identity and is not key rotation. Clerk
owns issuance/expiration/revocation; frontend-created keys without the required
backend grant/claim fail closed. API keys cannot use human session routes/actions.

Human sign-in continues through existing session auth and local memberships.
Organizations must remain Membership optional; do not enable automatic first
Organizations or user-created Organizations, User API keys, or required
Organization onboarding for this story.

## Persistence and rollout

One guarded INSERT writes the Opportunity and immutable accepted input/context.
Machine receipts are unique by local tenant + stable caller + submission ID.
Human receipt uniqueness and creator membership FK remain. Exactly one human or
machine creator is required, with the corresponding Source. Machine defaults are Owner/Assignee Unassigned, New / Two of Swords. Explicit
`OPPORTUNITY_INTAKE_*` configuration binds the stable caller, Clerk subject,
local tenant and assignee email. The guarded INSERT resolves the existing active
local user/membership and share-locks it. Missing or ineligible configuration or
membership creates with both responsibilities Unassigned. No user UUID is assumed
interchangeable across environments. This is a creation-only default; missing
eligibility never becomes an intake error.
A fresh statement reconciles the receipt and current caller grant after success, conflict or ambiguous INSERT.
No external resource write, provider lookup, downstream Application creation or
compensating deletion occurs in intake.

Readers left-join the optional human creator and keep existing human visibility
rules. Ordinary intake values have explicit `intake` attribution, label
`Two of Swords website`, and `Intake form` evidence; they are not internal-user,
merchant-confirmed or Middesk facts. Human edits retain their real actor and
history. Replay does not touch working state, assignments, archive state, Notes,
or a linked Application. Existing materialization remains the only handoff.

Migration: `0052_military_bruce_banner.sql`, snapshot and journal together.
Existing human records need no rewrite. The new actor constraint and index
require the migration runbook's compatibility/locking review. Keep intake
disabled until compatible readers and the receiver are deployed. Older code
cannot fully consume machine attribution/history; do not roll back to it after
machine traffic without a reviewed compatibility plan. Preserve receipts on
rollback. Production preflight, migration, deployment and activation are
separately authorized steps under `docs/database-migrations.md`.

## Focused risk and independent proof

| Changed invariant / product path | Thread A coherence evidence | Thread B Profile 4 proof still required |
| --- | --- | --- |
| Route → Clerk verification → caller grant → tenant-scoped INSERT/readback; no human/API capability crossover | Real handler/writer with controlled DB responses; credential/type/scope/input negatives; Sentry redaction | Real Development/Preview route with wrong-instance, user/frontend, revoked/expired/ungranted credentials; independent grant-disable race; unchanged human sign-in/visibility |
| Caller + submission identity survives key replacement; accepted input/context never overwritten | Writer query/orchestration, conflict/uncertainty classification, normalized payload and excluded-field tests | Independent database sessions/barriers; equivalent and conflicting contenders; failure before commit and actual commit with response lost; retry after human edits/archive/materialization; real credential replacement |
| Existing human persistence and consumers remain compatible | Retained start, field-history, queue, Notes, materialization and reference-render tests; explicit intake history/projection assertions | Exact migration target/history/schema; prior persisted human rows; Admin unassigned pool → assign/edit/Notes/materialize; combined durable state and zero fixture residue |

Author tests are not database concurrency or end-to-end certification. Preserve
existing high-risk tests; a simulated result does not prove PostgreSQL commit or
Clerk revocation. Thread B reviews the exact checkpoint and proof mechanics from
a fresh context before any approval.
