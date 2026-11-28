# Application Activity And Attention Contract

Use `docs/application-activity-and-attention-contract.md` as the source of
truth for Application Activity, Activity versus Last Activity, Notes in
Activity, failure history, the Attention boundary, and non-blocking Activity
reliability.

Core model:

- Activity answers what meaningful business or workflow facts happened on one
  Application or closely related object.
- Activity is compact and selective. It does not show every edit, autosave,
  page view, retry, background job, or generic update.
- Tennickels has no universal Event abstraction. Activity-related facts,
  PostHog analytics events, Sentry technical events, browser events, and
  security-audit events have separate meanings and authority. Do not infer a
  generic Domain Event model, event table, event bus, or persistence envelope.
- Default Activity copy is: `X happened, by Y actor, at Z time.`
- Use Two of Swords for product-facing system labels, such as `Finalization failed by
  Two of Swords`. Use `tennickels` only when referring to the repository or internal
  codebase.
- Activity belongs to one Application. Anonymous public-session facts before an
  Application exists are outside v1 Application Activity.
- Activity is not Application Status, signed-packet lifecycle stage, Last
  Activity, Notes, Attention, operational recovery, or technical logs.
- Last Activity is broader operational recency. For v1 it remains centered on
  `applications.updatedAt` and related current runtime calculations. A Last
  Activity change does not always have a visible Activity row.
- The Activity surface is a combined read model. It may merge explicit
  append-only events with durable domain records that already prove the fact.
- Notes remain authoritative collaboration records. V1 Activity projects
  `Note added by the owner at...` from the Note record and must not show the Note
  body. A separate persisted `note_added` event is not required for v1.
- Status changes need explicit history because current status alone loses the
  previous value.
- Requested-document submission may be projected from the submitted request
  round. Notification failure may initially be projected from a durable failed
  operational-notification record.
- Meaningful failures belong in Activity when they materially affected the
  workflow. Resolved failures remain in history. Transient technical retries
  that eventually succeed should not create visible noise by default.
- Attention is separate: Activity says a failure happened; Attention says the
  issue remains actionable now. 10N-510 defines the boundary but does not
  implement a broad Attention platform.
- Business actions are authoritative. Activity exists to explain the workflow,
  not to gate it. Activity failure must not cause Note creation, Application
  submission, status changes, document request creation, requested-document
  submission, notification outcomes, or finalization outcome persistence to
  fail or roll back.
- Activity-write failures should be sanitized, observable, correlated to source
  records, idempotent or deduplicable, and reconcilable where practical.
- Do not expose Note bodies, document contents, raw field values, sensitive
  values, storage keys, protected URLs, token hashes, provider payloads, stack
  traces, retry diagnostics, or debug metadata in Activity.
- Current runtime has no generic persisted Application Activity event table.
  Application Detail Activity is a fixed state/checklist projection, not the
  approved chronological combined history. Documents has a separate derived
  timeline; Notes, signing ceremonies, finalization attempts, artifacts, and
  notification markers remain authoritative in their own domain records.
- Current status plus `statusChangedAt` does not preserve complete transition
  history. Applications list and Assistant Last Activity calculations are not
  identical. Current Assistant attention reasons include normal incomplete work
  and are broader than the exception-only Attention contract.
- Durable merchant/session submission is distinct from finalized artifact
  availability, protected completed-copy access, and merchant-copy delivery.
  Do not claim access or delivery without a durable source occurrence.
- The supported one-signer Full Standard path does implement immutable freeze,
  accepted execution, durable submission, finalization attempts, and
  authoritative artifacts. Material outcomes may project into Activity;
  transient retry noise and raw diagnostics remain technical history or
  observability.
- Owner redesign, assignment, assigned user, Waiting On, assignment defaults,
  assignment filters, right-rail assignment controls, and assignment Activity
  events are out of scope for 10N-510. They belong to the separate Assignment +
  Workflow Ownership work: 10N-516, 10N-517, and 10N-518.

Current-runtime clarification after the Applications Workspace convergence:

- The 10N-510 scope statement above remains historically correct for that
  contract. Current Applications runtime now does ship durable Owner,
  operational Assignee, Waiting On, responsibility filters, and responsibility
  controls.
- Those current responsibility facts are first-class signals for queue and
  next-step coaching, but they do not imply that assignment or Waiting On
  Activity events exist. Their durable responsibility history is adjacent
  operational history and is not in the current approved Application Activity
  catalog. A future product contract, not 10N-620, must decide whether selected
  transitions project into Activity.

10N-620 lineage clarification:

- `continued_from`, `replacement_for`, and Related Applications are preserved
  prior design material. No Application-to-Application lineage persistence or
  read model ships today.
- Lineage is deferred and unsettled for current Operational Intelligence. It
  does not control Activity architecture and is not a dependency for 10N-621 or
  10N-622.

When answering product questions, distinguish current runtime truth from
approved future direction. Do not invent Activity rows or Attention conditions
that are not visible or supported by the current read model.
