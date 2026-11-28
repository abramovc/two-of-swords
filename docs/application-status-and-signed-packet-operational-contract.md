# Application Status And Signed-Packet Operational Contract

## Purpose and authority

This document is the source of truth for signed-packet operations. It defines the operational
contract between Application status, signature requirements, signed-packet
lifecycle, merchant submission, downstream finalization, artifact ownership,
follow-up work, and future reporting.

This document defines the product contract; implementation remains owned by the
runtime and schema. The repository now implements the supported Full Standard
merchant Review, signing, submission, and authoritative finalization flow.
Lifecycle labels in this document remain contractual concepts; no persisted
`signed_packet_stage` or equivalent current-stage field exists.

Use this document with these adjacent contracts:

- `docs/application-status.md` for current Application status semantics.
- `docs/full-standard-signed-packet-contract.md` for signed-packet activation,
  technical stages, freeze, finalization, delivery, and rollback.
- `docs/application-lineage-and-post-sign-correction-contract.md` as preserved
  prior design material for `continued_from`, `replacement_for`, Application
  Continue, Correct and resend, Field Continuity boundaries, and post-sign
  correction. For current Operational Intelligence work, those lineage concepts
  are deferred, unsettled, and non-controlling.
- `docs/application-activity-and-attention-contract.md` for Application
  Activity, Last Activity separation, meaningful failure history, and the
  Attention boundary.
- `docs/first-usable-packet-data-lifecycle.md` for current public session,
  Application, autosave, submit, and sensitive-record runtime behavior.
- `docs/fiserv-self-managed-signing-ceremony.md` for ceremony evidence,
  consent, signer evidence, and certificate expectations.
- `docs/document-collection-contract.md` for document requests and
  post-submission document follow-up.
- `docs/public-link-contracts.md` for public URL and token boundaries.
- `docs/sensitive-data-boundaries.md` for protected-value handling.
- `docs/application-and-signed-packet-master-decision-register.md` for the
  cross-contract decision summary and runtime-gap list.

## Core principle

The Application is the first-class operational object.

`applications.status` remains the Application lifecycle. Signed-packet
lifecycle is a separate, subordinate technical process for Applications where
signatures are required. Coordinated presentation may show both concepts
together, but it must not flatten them into one state machine.

Rules:

- Do not add signed-packet stages to `applications.status`.
- Do not add signing stages to the Application status dropdown.
- Do not widen the Application status filter into a mixed status/stage filter.
- Keep append-only lifecycle/activity events separate from current state.
- Keep derived attention/failure conditions separate from Application status
  and signed-packet stage.
- Future filtering and reporting may query multiple separate facets without
  persisting a merged enum.

Valid examples:

| Application status | Signed-packet stage | Meaning |
| --- | --- | --- |
| `in_progress` | `ready_to_sign` | Required merchant-controlled inputs are ready enough for a frozen packet or signing identity, but required signatures remain incomplete. |
| `submitted` | `finalizing` | Merchant completion is durably recorded and operator-owned finalization is still running. |

Invalid presentation:

| Application status | Signed-packet stage | Why invalid |
| --- | --- | --- |
| `submitted` | `ready_to_sign` | Invalid when `ready_to_sign` means required merchant signatures remain incomplete. Completing fields without completing required signatures is not submission. |

Unsigned Applications continue to use ordinary Application status presentation
and are not forced into signed-packet stages.

## Intake access before readiness

Name-only canonical creation provides a merchant completion link immediately.
An available link or captured contact email does not establish signer identity,
signing readiness or merchant submission. Partial Owner 1 answers remain editable;
explicit complete contact establishes the persisted recipient relationship, while
all existing completion, Review, snapshot and ceremony gates remain required.
Creation recovery and link recovery preserve the same Application and never renew
revoked/expired access. This changes intake prerequisites, not the submission or
immutable acceptance boundaries below.

## Meaning of `submitted`

`submitted` is the durable merchant-completion boundary.

For Applications without required signatures, submission may occur only after:

- all required merchant-controlled inputs are valid;
- all required documents are satisfied;
- the merchant intentionally submits;
- Two of Swords durably records the submission boundary.

For Applications requiring signatures, submission may occur only after:

- all required merchant-controlled inputs are valid;
- all required documents are satisfied;
- every required signer execution has been durably accepted as part of the
  authoritative signing execution set for the frozen packet;
- the merchant intentionally submits;
- Two of Swords durably records the submission boundary.

Completing fields without completing required signatures does not make the
Application submitted. A button click alone is submission intent, not durable
submission.

## Submission before downstream work

Submission must not be held hostage by downstream orchestration.

Once the merchant has completed all required inputs, successfully completed
every required signature execution, and intentionally submitted, Two of Swords
must durably record the Application as submitted before initiating or awaiting
downstream finalization, notifications, artifact delivery, integrations, or
other follow-on actions.

operator-owned downstream failures do not erase, reverse, or disprove the
merchant's submission. Examples include:

- signed PDF generation;
- signature certificate generation;
- protected artifact storage;
- artifact linkage;
- internal notification delivery;
- merchant-copy delivery;
- webhook delivery;
- integrations;
- other downstream orchestration.

This contract is provider-independent. It does not require Inngest, any other
workflow provider, a queueing system, or a user-facing Admin recovery surface.

## `submitted` is one way

A normally submitted Application does not return to `draft` or `in_progress`.

Later work is represented through:

- `in_review`;
- `needs_information`;
- additional requests;
- later Application statuses;
- attention conditions;
- replacement Applications;
- explicit terminal outcomes.

For v1, `submitted` -> `in_review` remains a manual internal status change.
Assignment, queue placement, record opening, notification delivery, or artifact
finalization must not automatically move an Application to `in_review`.

Any future exceptional invalidation must be elevated, explicit, audited, and
separately scoped.

Current-runtime caveat: manual status controls may still permit backward
transitions. This document defines the approved contract; it does not claim
runtime enforcement already exists.

## Pre-submission signing presentation

A signature-required Application remains `in_progress` before submission.

Do not create Application statuses such as:

- `awaiting_signature`;
- `ready_to_sign`;
- `signing`;
- `finalizing`.

`ready_to_sign` may remain a valid technical signed-packet stage after a real
frozen packet or signing execution identity exists. It must not be presented as
Application `submitted` while required signatures remain incomplete.

The first usable packet does not require prominent standard-user copy such as:

- `Application complete - Signature pending`;
- abandonment warnings;
- signature-purgatory indicators.

Technical stages and events should remain measurable for future product
decisions. Standard-user presentation may expand later if usage proves
Applications commonly stall after field completion and before signing.

## Applications surface boundary

`/applications` and `/applications/[id]` may present Application status,
signed-packet stage, latest meaningful event, next action, and attention
conditions together, but those facets remain separate.

V1 guardrails:

- keep Documents visible where the current Application surfaces use them;
- do not add a dedicated signature column for v1 unless a later design story
  explicitly changes that decision;
- preserve Application status filtering as Application-status filtering;
- avoid display-only status labels that cannot be queried consistently;
- reuse existing lifecycle/status and right-rail surfaces where practical;
- preserve Activity/Logs as the detailed history surface;
- let internal workspace design and merchant form design own exact wording, hierarchy, placement, and visual
  treatment.

## Signed-packet lifecycle start boundary

`signatureRequired = true` means signing is required. It does not by itself
mean an active signed-packet lifecycle exists.

The technical signed-packet lifecycle begins only when a stable immutable
frozen packet or authoritative signing execution identity exists. Frozen packet
creation and signed-packet lifecycle start may be the same event.

Earlier facts may belong to Application or public-session Activity rather than
the signed-packet lifecycle:

- Application creation;
- public progress;
- reaching the signing step;
- abandonment;
- returning to the Application.

Current-runtime boundary: the supported flow invokes the production
signing-input freeze from merchant Review. That boundary includes immutable
snapshot identity, protected snapshot values, private populated signable-PDF
storage, provenance, invalidation, retry, and active resolution. It supports
the shipped ceremony but does not create a persisted signed-packet stage.

## Signature requirement editing boundary

Before public progress, freeze, or signing execution:

- authorized users may change `signatureRequired` as ordinary draft setup;
- an unsigned draft may become signature-required;
- a signature-required draft may be corrected before merchant-visible work
  begins.

After public progress but before freeze:

- changing signing posture is no longer an invisible casual edit;
- changing posture requires explicit reset, reissue, invalidation, or Return
  to Application behavior;
- exact runtime behavior belongs to later implementation contracts.

At the earlier of frozen packet creation or signing execution creation:

- `signatureRequired` is no longer an ordinary toggle;
- changing signing posture requires explicit invalidation or creation behavior.

After accepted signature execution:

- permanent correction immutability applies under
  `docs/application-lineage-and-post-sign-correction-contract.md`.

After submission:

- signing posture is preserved as part of the merchant submission history;
- material changes require a new continued or replacement Application depending
  on intent.

This section is approved product direction, not a claim that current runtime
already enforces every boundary.

## Multi-signer-safe invariant

One Application represents one merchant submission.

For signed Applications, one Application maps to one immutable frozen packet,
one authoritative signing execution set containing every required accepted
signer execution for that frozen packet, and one authoritative signed artifact
set.

Clarifications:

- The contract supports one signer today without encoding one signer forever.
- Multiple required signers may each have separate execution evidence.
- The authoritative signing execution set is complete only after every required
  signer execution is accepted.
- Submission cannot occur while a required signer remains incomplete.
- This contract does not design signer ordering, routing, replacement, or
  ceremony UX.

## Continue into signed or unsigned Full Standard

Agents may create these continuation paths:

```text
Standard PreApplication
  -> child continued_from parent
Full Standard Application
signatureRequired = true
```

```text
Full Standard Application
signatureRequired = false
  -> child continued_from parent
Full Standard Application
signatureRequired = true
```

Continue creates a new independent child Application. It does not mutate or
convert the parent, imply the parent was incorrect, or create replacement
lineage. This is `continued_from`, not `replacement_for`.

The child owns its own:

- Application ID;
- package;
- signature posture;
- packet setup;
- recipients/signers;
- readiness;
- completion link;
- frozen packet;
- signing execution set;
- submission;
- artifacts.

For the inline Continue affordance:

- package remains the universal destination choice;
- when the destination package supports signed and unsigned modes, the
  affordance may also collect `Signature required: Yes / No`;
- this is child packet setup, not a lineage invariant;
- exact data reuse remains owned by Field Continuity.

Continue must not copy:

- signature consent;
- signer executions;
- signing evidence;
- frozen packet identity;
- artifact checksums;
- completion tokens;
- signed-packet stage;
- submission status;
- finalization attempts;
- protected values.

## Downstream retry, events, and attention

Safe transient post-submission failures should automatically retry before
becoming prominent.

Material workflow failures may belong in Activity when they meaningfully affect
the operational history and can be represented safely. Transient attempts and
retry noise that ultimately succeed remain technical attempt history or
observability by default. Attention should represent unresolved facts, not every
transient attempt.

Standard users should not receive:

- technical error messages;
- provider payloads;
- stack traces;
- retry counts;
- privileged recovery controls.

Unresolved failures may require Admin, engineering, or operations attention.
This contract does not require a user-facing Admin recovery surface.

The operational recovery model remains deferred pending:

- actual failure modes;
- observability needs;
- retryability;
- root-cause fixability;
- queueing needs;
- durable workflow needs;
- evidence that human recovery controls are necessary.

application activity owns the detailed event, attention, and retry-exhaustion contract.

## Truthful standard-user artifact presentation

The signed-artifact right-rail container should render even when authoritative
artifacts are not yet available.

Standard users should see truthful, nontechnical states such as:

- being prepared;
- not available yet;
- temporarily unavailable.

Do not hide the container. Do not imply artifacts are complete when they are
not. Do not expose technical recovery detail.

Once artifacts are available, the same container shows the authoritative
artifact set. Exact copy and visual treatment belong to v0 design stories.

## Action visibility boundary

List and detail actions may be stage-aware, but action availability must not
turn signed-packet stages into Application statuses.

Examples of actions that may depend on Application status, signed-packet stage,
permissions, and supporting records include:

- copy link;
- send or resend invitation;
- correct recipient where allowed;
- retry finalization;
- download signed PDF;
- resend completed copy;
- Correct and resend;
- archive Application.

High-level rules:

- Pre-submission setup and link actions belong to draft, readiness, link, and
  public-progress contexts.
- `ready_to_sign` may allow signing-entry or explicit invalidation/Return to
  Application behavior before accepted signature execution.
- `finalizing` may expose truthful processing state and permissioned internal
  recovery only when later implementation scopes it.
- `completed` may expose authoritative artifact access and completed-copy
  resend where supported.
- Correct and resend is for material correction after permanent signing
  immutability and uses `replacement_for`.
- Archive remains an Application-level concern.
- Exact primary, overflow-only, hidden, disabled-with-reason, placement, and
  visual treatment decisions belong to v0 design or later implementation
  stories.

## Artifact ownership

One Application represents one merchant submission.

For signed Applications, one Application maps to one immutable frozen packet,
one authoritative signing execution set, and one authoritative signed artifact
set.

### Authoritative signed artifact set

The authoritative signed artifact set is the business artifact package for the
merchant submission. It may contain:

- final signed PDF;
- signature certificate;
- required audit metadata.

### Technical generation attempts

Retries, regeneration, storage repair, or rendering repair using the exact same
frozen inputs and signing execution set are technical generation history. They
are not separate business agreements.

### Materially different signed content

Material changes include:

- changed Application data;
- changed pricing;
- changed legal terms;
- changed required signer set;
- changed signature locations;
- a new signing execution set;
- merchant re-signing.

Materially different signed content requires a new Application through
`replacement_for` when correcting immutable signed work.

Do not present technical artifact versions as multiple current agreements. Do
not define standard-user artifact-version browsing for materially different
agreements.

Current-runtime caveat: current artifact version and supersession fields are
technical runtime behavior. They must not redefine the business contract.

## Post-submission follow-up

Post-submission document requests, `needs_information` work, and processor
follow-ups do not mutate the original authoritative signed packet.

Rules:

- Additional documents remain separate first-class document requests, rounds,
  uploads, and events.
- Notes and field updates may support review work without rewriting the
  original signed packet.
- Follow-up documents do not automatically become part of the original
  authoritative artifact set.
- A non-material follow-up does not require a replacement Application.
- Materially changed signed terms or required re-signing use `replacement_for`.
- A future supplemental signed-document model may be considered only when real
  use cases prove that additional requests are insufficient, replacement is
  inappropriate, and a distinct signed supplement is genuinely required.

Do not create supplemental-signing architecture now.

## Reporting and read-model direction

Separate persisted models can still support useful queues, filtering, metrics,
and support investigation.

A future derived read model may expose separate fields such as:

- `applicationStatus`;
- `signedPacketStage`;
- `attentionCondition`;
- `signatureRequired`;
- `requiredSignerCount`;
- `acceptedSignerCount`;
- `latestEventAt`;
- lineage summary;
- unresolved finalization attention.

This is not a merged status enum. This docs story does not require the read
model, and current `/applications` filters should not be described as already
supporting these facets.

## Legacy posture

`signatureRequired = null` means legacy or unspecified. It does not mean
explicitly unsigned.

Legacy rules:

- Legacy records remain unchanged unless separately migrated.
- Old submitted records without frozen packet identity remain submitted
  Applications.
- Old artifacts without frozen identity have limited provenance.
- Existing multiple artifact versions should be treated as technical history
  unless a future migration can prove otherwise.
- Do not infer signed-packet stages for legacy records without evidence.
- Do not automatically opt legacy records into the new signed-packet contract.

## Current-runtime facts and remaining gaps

The current repository implements the supported one-signer Full Standard
merchant path while retaining the lifecycle separations defined above.

Current runtime facts:

- `applications.status` contains Application statuses only and no signing
  stages.
- `application_packet_setups.signatureRequired` is nullable setup metadata.
- signed review routing enforces the exact eligible `applications_detail` split: unsigned
  completion submits, while signed completion leaves the Application and
  session `in_progress`, keeps `submittedAt` and `convertedApplicationId` null,
  emits no submitted notification, and routes to `/review`.
- Legacy `/applications/new`, reusable forms, non-Fiserv packets, and other
  ineligible paths are outside that signed pilot behavior.
- signing-input snapshots implements signing-input revision, immutable signing-input snapshots,
  snapshot-specific encrypted protected values, private populated signable-PDF
  storage, provenance, invalidation, retry/cleanup, and active resolution.
- Merchant Review/Pricing invokes the signing-input freeze. A signing-input
  snapshot may exist while Application status remains `in_progress`.
- Accepted signature execution and intentional merchant submission durably
  transition the Application and session to `submitted` before finalization.
- Manual status controls can change Application status and may allow backward
  transitions.
- The merchant-facing ceremony persists accepted signing evidence. Finalization
  consumes the immutable signing-input snapshot and accepted execution evidence
  and produces the authoritative signed PDF/certificate pair.
- Authoritative final artifacts remain separate from Application Status. Their
  availability ends Sensitive Data Reveal eligibility under
  [Sensitive Data Boundaries](sensitive-data-boundaries.md).
- Current Activity is derived rather than append-only.
- No persisted signed-packet current-stage field exists; snapshot and artifact
  statuses are separate technical state and are not Application Status.

Remaining gaps outside the supported path may include:

- one-way `submitted` enforcement;
- complete multi-signer support;
- combined Activity projection plus explicit durable history where meaningful
  facts would otherwise be lost;
- automated retry/exhaustion behavior;
- Admin-only recovery permissions;
- coordinated reporting facets.

This remaining-gap list must not be used to describe the supported signed
merchant journey as unimplemented.

## Responsibility boundaries

### signed-packet operations owns

- operational contract between Application status and signed-packet lifecycle;
- meaning and permanence of `submitted`;
- valid status/stage combinations;
- signing lifecycle start product boundary;
- signature-posture edit boundary;
- Continue/signature setup relationship;
- standard-user visibility;
- high-level Admin/engineering visibility boundary;
- authoritative artifact ownership;
- post-submission follow-up rules;
- future reporting principle;
- stale documentation correction.

### application activity owns

- Application Activity and the combined Activity read model;
- Last Activity separation;
- meaningful failure history;
- Attention boundary;
- non-blocking Activity reliability;
- safe event metadata and actor principles;
- retry/exhaustion signaling boundaries;
- diagnostic visibility boundaries;
- reconciliation with activity timeline.

### internal workspace design and merchant form design own

- exact internal and merchant v0 presentation;
- wording;
- placement;
- hierarchy;
- visual treatment;
- interaction details.

### Existing supported-path implementation owns

- authoritative one-signer execution persistence and validation;
- the transactional/idempotent signed-submission boundary;
- finalization from immutable signing input and accepted execution; and
- technical finalization attempts and authoritative artifact persistence.

### Later implementation work owns

- multi-signer orchestration;
- one-way manual `submitted` enforcement outside the signed action;
- generalized retry infrastructure and durable workflow/queueing decisions;
- permissioned recovery actions;
- broader derived read models; and
- legacy migration behavior.

Existing signed-packet foundation stories such as signed-packet policy, merchant signing ceremony, and
signing compatibility, together with implemented signing-input snapshots, must be checked before declaring a
new foundation gap or creating new implementation work.

## Guardrails

- Do not merge Application status and signed-packet lifecycle.
- Do not add signing stages to the Application status enum, dropdown, or
  Application status filter.
- Do not claim current runtime already enforces future contract behavior.
- Do not make standard users responsible for technical finalization recovery.
- Do not require Inngest or any other workflow provider.
- Do not require a user-facing Admin recovery surface.
- Do not treat artifact versions as multiple business agreements.
- Do not treat every follow-up document as replacement.
- Do not introduce supplemental signed-document architecture without a proven
  unmet use case.
- Preserve the application lineage lineage material as prior design. For current
  Operational Intelligence work, do not treat it as shipped, settled, or a
  controlling Activity dependency; future lineage implementation requires
  deliberate reconsideration.
