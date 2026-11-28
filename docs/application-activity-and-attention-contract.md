# Application Activity And Attention Contract

## Purpose

This document is the source of truth for application activity and the current-state
reconciliation completed by current-state reconciliation. It defines Two of Swords
Application Activity, its relationship to Last Activity, Activity sources and
persistence, actor identity, Notes, meaningful failures, the Attention
boundary, reliability rules, legacy behavior, and recommended implementation
sequencing.

This is a product and architecture contract. It does not by itself authorize
runtime code, schema, migrations, routes, UI changes, tests, data changes,
queues, infrastructure, or production behavior. Future implementation stories
must still scope those changes explicitly and follow `docs/codex-rules.md` and
`docs/qa-process.md`.

Use this document with these adjacent contracts:

- `docs/canonical-workspace-surfaces-contract.md` for the global `/activity`
  workspace, its visibility, and its cross-domain read-surface boundary.
- `docs/application-status.md` for current Application status semantics.
- `docs/application-status-and-signed-packet-operational-contract.md` for the
  Application status, signed-packet lifecycle, submission, artifact ownership,
  and follow-up boundary.
- `docs/application-lineage-and-post-sign-correction-contract.md` as preserved
  prior design material for `continued_from`, `replacement_for`, Application
  Continue, Correct and resend, and post-sign correction. For current
  Operational Intelligence work, those concepts are deferred and unsettled;
  they are not controlling Activity dependencies.
- `docs/first-usable-packet-data-lifecycle.md` for current public session,
  Application, autosave, submit, and sensitive-record runtime behavior.
- `docs/document-collection-contract.md` for document request and document-only
  activity boundaries.
- `docs/full-standard-signed-packet-contract.md` for signed-packet activation,
  freeze, finalization, delivery, and rollback.
- `docs/sensitive-data-boundaries.md` for protected-value handling.
- `docs/application-and-signed-packet-master-decision-register.md` for the
  cross-contract decision summary and runtime-gap list.

## Core definitions

### Activity

An Activity item is a human-readable representation that a meaningful business
or workflow action occurred on an Application or closely related object at a
specific time, caused by an identifiable internal user, merchant participant,
or Two of Swords system process.

The meaningful occurrence must be durably grounded and historical, but the
rendered Activity row does not have to be separately persisted. It may be a
projection of an authoritative durable domain record. Explicit append-only
Activity history is appropriate where mutable current state would otherwise
erase the meaningful occurrence.

Activity records what happened.

Activity is selective. It does not display every mutation, autosave, page view,
field edit, technical retry, background job, or generic record update.

Activity does not represent mutable current state. It does not replace:

- Application Status.
- Signed-packet lifecycle stage.
- Last Activity.
- Notes.
- operational recovery.
- Attention.
- technical logs or observability.

### Last Activity

Last Activity is a broader operational recency signal.

For v1:

- Preserve the current `applications.updatedAt`-centered behavior.
- Allow field edits, Notes, status changes, public-session activity, document
  work, and other meaningful updates to affect Last Activity.
- Do not require every Last Activity change to have a visible Activity row.
- Do not make Activity authoritative for `/applications` list ordering.

Activity answers "What meaningful things happened?" Last Activity answers "How
recently has work occurred?"

### Attention

Attention represents an unresolved exceptional condition that currently
requires awareness or intervention.

Activity says a failure happened. Attention says the issue remains actionable
now.

Attention is not normal workflow progression. Normal workflow should be
communicated through Application Status, signed-packet lifecycle stage, Last
Activity, visible next actions, and Activity. A broad Attention platform is
deferred until concrete recovery workflows require it.

## Application ownership

Every Application Activity item belongs to one Application.

Related domain objects may provide or be referenced by an Activity item. Those
objects may include:

- Notes.
- public submission sessions.
- document request rounds.
- notification records.
- finalization attempts.
- artifacts.
- signing executions.
- future lineage relationships only if a later contract deliberately approves
  them as an Activity source.

This list is not a claim that every source is implemented today. It defines the
allowed ownership boundary for future Activity sources.

Application Activity is not Two of Swords's universal audit log. It should not become
a cross-product event bus, workflow engine, analytics pipeline, or replacement
for domain records.

The global `/activity` workspace does not change this ownership boundary. It may
assemble approved domain-owned Activity into one read surface, but each record
page remains authoritative for its detailed history and each domain record
remains authoritative for its own facts and current state. Use
`docs/canonical-workspace-surfaces-contract.md` for that global surface.

Anonymous pre-Application public-session facts are excluded from v1 Application
Activity. Activity begins once a durable Application exists. If a future
workflow needs to attach earlier public-session facts after Application
creation, that behavior requires explicit source and actor rules.

## Compact v1 presentation

Default product pattern:

```text
X happened, by Y actor, at Z time.
```

Concise identifying context is allowed when necessary:

- Application created by the owner at...
- Application submitted by the merchant at...
- Status changed from Submitted to In Review by the owner at...
- Note added by the owner at...
- Document request sent for Bank Letter and Processing Statements by the owner at...
- Requested documents submitted by the merchant at...
- Notification delivery failed by Two of Swords at...
- Finalization failed by Two of Swords at...

Activity should remain compact. Do not turn Activity into a second Notes,
Documents, debug log, provider console, or recovery surface.

Activity must not expose:

- Note bodies.
- document contents.
- raw field values.
- SSN, DOB, bank, routing, account, identity, or other sensitive values.
- storage keys or protected URLs.
- token hashes.
- provider payloads.
- stack traces.
- raw retry diagnostics.
- generic debug metadata.

## Selective and extensible event catalog

Two of Swords does not persist or display every mutation.

Include in v1 where runtime support exists:

- Application created.
- Application submitted.
- status changed.
- Note added.
- document request created or activated. Do not label it `sent` unless a durable
  delivery source proves that occurrence.
- requested documents submitted.
- meaningful notification delivery failure.

Potentially partial or deferred:

- finalization started.
- finalization completed.
- finalization failed.
- signing started/completed/failed.
- artifact generated/failed.
- merchant-copy delivered/failed only when a durable delivery source proves the
  occurrence.
- future lineage occurrences only if lineage semantics are deliberately
  reconsidered and approved.
- archive events.

Exclude from v1:

- routine field edits.
- autosaves.
- page views.
- individual file-upload noise where final request submission is the meaningful
  boundary.
- generic `application_updated`.
- technical retries that ultimately succeed.
- normal successful background jobs.
- analytics or observability events.

The catalog may expand later when events satisfy the Activity qualification
standard: they are Application-owned, meaningful to workflow history, safe to
display compactly, and grounded in an authoritative source fact.

## Combined Activity read model

The Application Activity surface is a combined read model. It may merge
explicit append-only events with authoritative durable domain records that
already prove the business fact.

Examples:

- Notes can be projected from `application_notes`.
- Requested-document submission can be projected from the submitted
  document-request round.
- Notification failure can initially be projected from a durable failed
  operational-notification record.
- Status transitions require an explicit history event because current status
  alone loses the previous value.

Do not require every visible Activity row to originate from one generic event
table. Domain records remain authoritative for their own content and state.
Activity should not duplicate authoritative content when a safe projection is
sufficient.

Explicit events are appropriate when history would otherwise be lost, such as
status transitions that need both previous and next values. The read model may
normalize ordering, labels, actor display, and categories across sources, but
it must not pretend all sources are identical or rewrite domain truth.

Ordering should use the authoritative occurrence time from the source fact.
Late-arriving explicit events may be inserted or reconciled later, but they
should render at the business occurrence time rather than the repair time.

## Notes

Notes remain first-class durable collaboration records.

The Note record is authoritative for:

- body.
- author.
- timestamp.

Activity displays only:

```text
Note added by the owner at...
```

Activity does not show the Note body.

V1 should project Note-added Activity directly from the Note record. A separate
persisted `note_added` event is not required for v1.

Note creation must never fail solely because Activity projection, secondary
logging, or a future Activity repair job failed. If a future implementation
adds explicit Note events for filtering or analytics, those events should be
reconcilable from Note IDs and must not become the source of truth for Note
content.

Future Note editing, redaction, deletion, or versioning requires its own
product contract. This document only defines the v1 Note-added Activity
relationship.

## Actor identity

Activity actor classes:

- internal user.
- merchant participant.
- Two of Swords system.
- unknown only when attribution cannot be proven.

Where explicit Activity events are stored, preserve when available:

- a durable actor reference.
- a safe display snapshot at event time.

Actor snapshots keep history understandable when users, names, emails,
participants, or related records change. Deleted or disabled internal users
should still render from the safe historical snapshot when available, not from
a fabricated current user.

System events should render as Two of Swords. Do not create fake users for system
actions. Merchant actor display should be safe and minimal; do not expose
unsafe merchant identity details or sensitive values in actor labels.

Use Two of Swords in product-facing labels, Activity actors, and system labels.

## Reliability invariant

**Business actions are authoritative. Activity exists to explain the workflow,
not to gate it. A failure to record or project Activity must never cause a
successful merchant or internal workflow action to fail or roll back.**

This applies to:

- Note creation.
- Application submission.
- status changes.
- document request creation.
- requested-document submission.
- notification outcomes.
- finalization outcome persistence.

Preferred reliability posture:

- Write the authoritative domain record first.
- Use durable domain projections where possible.
- Append explicit events best-effort where history would otherwise be lost.
- Use deterministic source references and idempotency/correlation keys.
- Report sanitized Activity-write failures to observability.
- Permit retry or reconciliation.
- Order late-arriving events by authoritative occurrence time.
- Never require the merchant to retry a valid business action because the
  timeline write failed.

This contract does not prescribe a final queue, worker, cron, outbox, provider,
or infrastructure implementation. It defines the product reliability rule that
future implementation must satisfy.

## Meaningful failures

Meaningful workflow failures belong in Activity because they happened.

Resolving a failure does not remove its historical Activity item. A later
successful retry may clear current Attention or produce a later success event,
but the failure remains part of the record.

Transient technical retries that eventually succeed should generally not create
visible failure noise. Failures should be user-visible only when they materially
affected the workflow.

Examples of meaningful failures:

- notification delivery failed.
- finalization failed.
- future signing failed.
- artifact generation failed.
- merchant-copy delivery failed.

Activity records the business fact. It must not contain diagnostics needed for
recovery, provider payloads, raw retry details, stack traces, or protected
technical data.

## Attention boundary

Activity:

- append-only history.
- what happened.

Attention:

- current unresolved exceptional condition.
- what requires intervention now.

application activity defines this boundary, but it does not authorize a broad Attention
platform.

Deferred Attention and recovery concepts include:

- acknowledgement.
- resolution.
- retry ownership.
- exhausted-retry state.
- current actionable condition.
- multiple simultaneous conditions.
- overdue windows.
- Attention filters and UI.

A future story or project should define concrete Attention and recovery
behavior when signed-packet operations, notification delivery, artifact
delivery, or finalization require durable human recovery workflows.

## Current-state reconciliation

### Scope and evidence baseline

This reconciliation compares the contracts and planning in application lineage, signed-packet operations,
application activity, activity read model, signing operational evidence, deferred lineage design, and Activity and Attention distinction with the shipped repository at
the reviewed implementation, verified on 2026-08-29. It
also uses the signed-packet, document-collection, workflow-analytics, status,
and Assistant read-model contracts and their current runtime implementations.

This section records current reality. It does not authorize schema, runtime,
migration, route, UI, analytics, observability, lineage, Opportunity, or data
changes.

### Terminology and contract boundaries

- **State** answers what is true now. Application status, signed-packet state,
  assignment, Waiting On, document state, and notification state remain owned
  by their authoritative domain records.
- **Activity** answers what meaningful operational occurrence happened. It is a
  selective human-readable combined read model, not a replacement for current
  state and not a complete mutation or audit log.
- **Last Activity** answers how recently relevant work occurred. It is a broader
  derived recency signal and need not equal the time of the latest visible
  Activity row.
- **Attention** answers which unresolved exceptional condition requires
  intervention now. Normal incomplete work is not automatically Attention.
- **Assignment** answers who currently owns or is working the Application.
  **Waiting On** answers the current responsibility posture. Their shipped
  append-only responsibility history is adjacent operational history, but it is
  not part of the current approved Application Activity catalog. A future
  contract would have to approve any selected responsibility projection.
- **PostHog analytics** answers product-usage, funnel, attempt, blocker, and
  usability questions. **Sentry** and **Vercel** answer technical error,
  diagnostic, runtime, and performance questions.

Two of Swords has no universal Event abstraction. `event` is contextual language:
PostHog analytics events, Sentry technical events, browser events,
security-audit events, and Activity-related historical facts are different
systems with different authority. Older `Activity/event` wording does not
approve a generic Domain Event product model, generic event table, event bus,
or universal persistence envelope.

A rendered Activity row may be derived. The underlying occurrence must be
grounded in an authoritative durable source record, or in explicit append-only
Activity history when the source would otherwise retain only mutable current
state. Activity labels, actor display, ordering, and safe metadata may be
normalized without replacing the source record's authority.

### Current Application Activity runtime

The shipped Application Detail `Activity` card is not the approved normalized
combined history. It is a fixed six-row state/checklist projection for packet
draft creation, package selection, pricing, recipient selection, merchant
submission, and submission snapshot. Several completed rows use the
Application's general updated time rather than a source-specific occurrence
time, and incomplete rows display `Not yet`.

Operationally meaningful facts currently live elsewhere:

- Notes are separate durable `application_notes` records.
- Documents has its own derived timeline built from request rounds, request
  rows, and uploads.
- signing ceremonies, finalization state, and authoritative artifacts are shown
  through separate lifecycle and signed-agreement surfaces.
- assignment and Waiting On use current Application fields plus durable
  responsibility history.
- the Applications list and Assistant independently derive Last Activity.

No normalized combined Application Activity read model or generic persisted
Application Activity table exists today.

### Source-of-truth matrix

| Operational fact | Current authoritative source or projection | Classification | Current Activity posture |
| --- | --- | --- | --- |
| Application created | `applications.created_at`; the Detail checklist renders packet draft creation from it | Durable authoritative source plus derived checklist | Safely projectable, but not normalized into combined Activity |
| Merchant/public session started | `public_submission_sessions.created_at`, status, `last_seen_at`, and source fields | Durable authoritative session source | Anonymous pre-Application facts remain outside v1 Activity; no normalized Application projection exists |
| Application submitted | Application status and linked public-session `submitted_at`; the signed path atomically persists accepted ceremony, Application submission, and session submission | Durable authoritative sources plus derived checklist | Submission is provable; combined Activity projection is missing |
| Signature requested | Completion-link and packet-setup records prove setup/link creation, not one canonical request occurrence | Missing/divergent for a `signature requested` fact | Do not infer a request merely from setup or link creation |
| Signature added | Paired immutable `application_packet_setups.signature_added_at` / `signature_added_by_user_id`, keyed by setup ID | Durable acquisition occurrence | Application Detail Activity; preserves the prior Merchant submitted occurrence |
| Signature completed | `application_signing_ceremonies.completed_at`, evidence fingerprint, and evidence snapshot | Durable authoritative source | Activity-capable; currently exposed through lifecycle/artifact state rather than combined Activity |
| Finalization succeeded or failed | Durable finalization-attempt records plus artifact-version and ceremony state | Durable authoritative sources | A material outcome may project safely; transient retry noise and raw diagnostics do not belong in Activity |
| Artifact completion | Finalized artifact version and authoritative signed-PDF/certificate object records | Durable authoritative sources | Activity-capable; current signed-agreement presentation remains separate |
| Document request created | Document-request rows/rounds, creation time, and activation time | Durable authoritative sources | Documents projection exists; creation or activation does not by itself prove merchant delivery or `sent` |
| Requested documents submitted | Submitted document-request round and `submitted_at` | Durable authoritative source plus Documents projection | Safely projectable; absent from combined Application Activity |
| Note added | `application_notes`, author reference, and `created_at` | Durable authoritative source | Notes remain authoritative; compact Activity projection is missing |
| Status changed | Current `applications.status` and `status_changed_at`; no complete previous/next transition history | Missing/divergent historical source | Requires explicit durable history; PostHog `workflow_status_changed` cannot supply it |
| Assignment changed | `application_responsibility_history` with previous/next assignee, actor, and `occurred_at` | Durable authoritative adjacent history | Not in the current approved Activity catalog; current-state reconciliation makes no projection decision |
| Waiting On changed | `application_responsibility_history` with previous/next posture, actor, and `occurred_at` | Durable authoritative adjacent history | Not in the current approved Activity catalog; current-state reconciliation makes no projection decision |
| Attention/recovery | Assistant derives broad reasons from current state; finalization has attempt/retry state | Derived projection plus missing first-class Attention model | Current helper is broader than exception-only Attention; no general Attention Activity/recovery model ships |
| Last Activity | Applications list derives from Application and linked-session timestamps; Assistant also includes completion-link and continuation-link opens | Derived projection, divergent across surfaces | Not the latest visible Activity row and not evidence of a specific occurrence |
| Merchant submission completed | Application/session submitted state and authoritative submission timestamps | Durable authoritative sources | Proven business completion boundary and safely projectable |
| Completed artifact available | Finalized artifact version, artifact objects, and protected completed-copy credential | Durable authoritative sources | Availability is provable; it does not prove delivery |
| Completed artifact accessed | A protected same-browser download mechanism exists, but no general durable access occurrence is recorded by that route | Missing durable operational history | Do not manufacture an access Activity fact |
| Merchant copy delivered | No generalized durable merchant-copy delivery occurrence ships | Missing implementation | Do not equate submission, finalization, credential creation, or availability with delivery |
| Intake/source | Public-session `source_type`, UTM/referrer fields, completion-link setup snapshot, and Application external reference where present | Durable authoritative sources | Operationally useful, but not normalized into Activity today |
| Notification outcome | One operational-notification marker per supported notification scope records current pending/sent/failed/skipped state, provider ID, and reason | Durable current source state, incomplete attempt history | A meaningful current failure may project; the marker is not complete append-only delivery-attempt history |
| Workflow analytics | PostHog `workflow_*` events | Analytics only | Not durable Activity or authoritative lifecycle history |
| Sentry/Vercel | Sanitized error/diagnostic events and runtime/performance telemetry | Technical observability only | Not business Activity or lifecycle authority |
| Sensitive-data access | `application_sensitive_data_access_events` | Dedicated durable security-audit evidence | Separate from Activity because its release and metadata rules are stricter |
| Application lineage | Historical contracts and design artifacts; no shipped Application-to-Application lineage persistence/read model | Prior/design material only | Deferred and non-controlling for current Activity, activity implementation, and attention implementation |

### Material runtime divergences

- Application Detail Activity is a state/checklist projection rather than the
  approved chronological combined history.
- status updates retain only current status and the latest status-change time;
  complete previous/next transition history is absent.
- Applications list Last Activity and Assistant Last Activity use related but
  non-identical timestamps.
- current Assistant attention reasons include normal incomplete work such as
  missing pricing, missing requested documents, pending status, and unfinished
  merchant completion. That helper is broader than the exception-only Attention
  contract and must not be treated as the approved Attention model.
- Activity-capable source domains do not yet share normalized actor, source,
  occurrence-time, correlation, or safe-metadata behavior. Existing records
  preserve different subsets according to their own domain needs.

### Analytics, observability, and security-audit boundary

- PostHog workflow events are analytics only. They may support funnels,
  attempts, blockers, and usability analysis, but not authoritative Application
  lifecycle history or missing status transitions.
- Sentry is technical error and diagnostic observability.
- Vercel is runtime and performance observability.
- sensitive-data access records are dedicated security evidence whose
  audit-before-release semantics are stricter than collaboration history.

None of these systems is the Application Activity store or the general
authority for business lifecycle facts.

### Lineage posture

Application lineage concepts such as `continued_from` and `replacement_for`
are preserved as prior, deferred, and unsettled design material. No shipped
Application-to-Application lineage persistence or Related Applications read
model exists. current-state reconciliation neither implements nor redesigns lineage, and lineage does
not constrain current Activity architecture or serve as a dependency for
activity implementation or attention implementation. Future lineage work requires deliberate reconsideration
before implementation.

### Prior-story reuse and non-reuse

- **signed-packet operations:** reuse the separation of Application status from signed-packet
  lifecycle, the durable submission boundary, authoritative signing/finalization
  records, and the rule that downstream failure does not undo submission.
- **application activity:** reuse selective human-readable Activity, combined projection,
  occurrence-time ordering, safe actors/metadata, meaningful-failure selection,
  and non-blocking reliability/reconciliation.
- **activity read model:** reuse presentation and normalized read-model ideas only where
  they remain consistent with current sources. The approved `/activity`
  workspace is governed separately by
  `docs/canonical-workspace-surfaces-contract.md`.
- **signing operational evidence:** reuse the real signing ceremony, finalization attempt, artifact,
  and notification source facts. Do not infer a generic Activity store from
  those aggregate-specific records.
- **deferred lineage design:** preserve it as deferred lineage design, not as an Activity
  dependency or current implementation requirement.
- **Activity and Attention distinction:** reuse the Activity-versus-Attention distinction where applicable.
  Its timeline and Attention UI remain future work.

### Opportunity implications

Future Opportunity work should inherit only these minimum principles:

- selective meaningful Activity;
- authoritative domain records for their own facts and current state;
- a normalized combined projection for human-readable history;
- explicit durable Activity history only where meaningful facts would otherwise
  disappear;
- authoritative occurrence-time ordering;
- safe, non-inferred actor and source behavior; and
- non-blocking Activity reliability with deterministic correlation,
  idempotency/deduplication, and reconciliation where relevant.

This reconciliation does not design Opportunity persistence. That decision
belongs to activity implementation and must start from aggregate-specific current runtime rather
than a presumed reusable generic Application Activity store.

### Explicitly deferred work

- complete Application status-transition history;
- the normalized combined Application Activity read model;
- Application Activity UI changes;
- broad Attention and recovery behavior;
- Last Activity centralization;
- speculative historical backfill;
- Application lineage;
- Opportunity implementation or persistence.

The global `/activity` workspace and canonical Dashboard are separately governed
product surfaces. Their implementation still requires explicitly scoped stories;
they are not deferred product decisions under this Application-owned contract.

## Legacy posture

Activity activation is future-forward.

Rules:

- Do not fabricate historical events.
- Do not speculatively backfill history.
- Do not reconstruct ambiguous prior status transitions.
- Existing Applications begin accumulating new Activity after activation.
- Reliable backfill may be considered later only when facts are reconstructable
  without guesswork.
- No v1 legacy-warning UI is required.

If later implementation chooses to backfill reliable facts, it must label the
source clearly and use safe actor behavior such as `unknown` only when
attribution cannot be proven.

## Explicit out of scope

Assignment and workflow ownership have moved to a separate project:

- Application responsibility contract: Define Application ownership, assignment, and Waiting On contract.
- assignment persistence: Persist Application assignment and Waiting On foundation.
- assignment workflow: Add assignment and Waiting On workflow to Application list and
  detail.
- Project: `5 - Assignment + Workflow Ownership`.

This application activity contract explicitly excludes:

- Owner redesign.
- assignment.
- assigned user.
- Waiting On.
- assignment defaults.
- assignment filters.
- right-rail assignment controls.
- assignment Activity events.

Also out of scope:

- universal audit logging.
- field-level history.
- generalized event bus.
- workflow engine.
- broad Attention implementation.
- signing/finalization behavior outside the current supported Full Standard
  path.
- UI redesign outside the Activity contract.
- schema and migrations in this docs-only story.

## Recommended implementation sequence

Minimal future sequence:

1. Contract docs.
2. Optional Last Activity centralization if required.
3. Application Activity combined read-model and source-specific explicit-history
   foundation where mutable state would otherwise lose meaningful facts.
4. Initial Activity sources:
   - Notes projection.
   - Application created.
   - submitted.
   - status changed.
   - document request created or activated, without implying delivery.
   - requested documents submitted.
   - notification failure.
5. Compact Activity UI on `/applications/[id]`.
6. Observability and reconciliation for missing secondary Activity history.
7. Future Attention/recovery work.
8. Later signing/finalization/artifact/delivery expansion.

Dependencies:

- Before internal workspace design:
  - this contract;
  - safe v1 catalog;
  - Last Activity boundary;
  - non-blocking reliability rule.
- Before merchant form design:
  - merchant actor/session rules;
  - signing event boundaries.
- Before Mapping Workbench:
  - finalization/artifact correlation;
  - safe event metadata constraints;
  - recovery source records.

Do not create or update implementation stories as part of this docs-only
contract. Future stories must choose schema, migrations, event persistence,
queues, UI, and QA scope explicitly.
