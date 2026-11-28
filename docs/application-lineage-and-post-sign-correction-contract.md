# Application Lineage And Post-Sign Correction Contract

> **Current Operational Intelligence status:** This document is
> preserved prior design material. Application-to-Application lineage
> persistence and a Related Applications read model do not ship today. The
> `continued_from` and `replacement_for` semantics below are deferred and
> unsettled for current Operational Intelligence work; they do not control
> Application Activity architecture and are not dependencies for activity implementation or
> attention implementation. Future lineage work must deliberately reconsider and approve these
> semantics before implementation. current-state reconciliation does not implement or redesign
> lineage.

## Purpose and authority

This document is the source of truth for v1 Application lineage, related
Application presentation, Application Continue, Correct and resend, and the
post-sign correction boundary.

This is a product and architecture contract. It defines the target invariants
that signed-packet operations, application activity, v0 design, Field Continuity, and later implementation
must consume. It does not implement schema, migrations, runtime code, routes,
queries, server actions, UI, Activity persistence, finalization changes, admin
repair, or Field Continuity.

Adjacent source-of-truth documents:

- `docs/full-standard-signed-packet-contract.md` owns Full Standard signed
  packet activation, stage, freeze, finalization, delivery, and rollback.
- `docs/application-status.md` owns current Application operational status.
- `docs/application-status-and-signed-packet-operational-contract.md` owns the
  signed-packet operations relationship between Application status, signed-packet lifecycle,
  submission, artifact ownership, follow-up, and reporting.
- `docs/application-activity-and-attention-contract.md` owns Application
  Activity, lineage creation Activity when implemented, meaningful failure
  history, and the Attention boundary.
- `docs/first-usable-packet-data-lifecycle.md` owns current public session,
  packet, Application, autosave, submit, and sensitive-record runtime behavior.
- `docs/public-link-contracts.md` owns current public URL and token behavior.
- `docs/sensitive-data-boundaries.md` owns protected-value storage, display,
  replacement, and QA boundaries.
- `docs/application-and-signed-packet-master-decision-register.md` provides the
  cross-contract decision summary and runtime-gap list.
- `docs/assistant-brain/14-application-lineage-and-post-sign-correction.md`
  is the concise Assistant-facing operational summary of this contract.

## Product principles

- Applications preserve work.
- Merchants preserve identity.
- Groups may coordinate related businesses or Applications.
- Lineage preserves explicit ancestry.
- Relationships explain records; they do not redefine them.
- Shared data establishes possible Merchant association, not Application
  lineage.
- Operational grouping, matching data, copied fields, shared legal name, owner,
  recipient, email, package, processor, address, EIN, or bank account never
  creates lineage by itself.
- Users should manage their work, not manage the system's representation of
  their work.
- Reuse should model the thing being reused rather than rely on a generic
  Duplicate Application action.

## Definitions

Application lineage
: Permanent historical ancestry created only when one Application is
  intentionally spawned from another through a defined lineage-producing action.

Lineage relationship
: A direct child-to-parent relationship between two Applications. V1 supports
  only `continued_from` and `replacement_for`.

Lineage identity
: A stable internal identity for a related Application set. It exists only after
  the first explicit lineage relationship is created. Independent Applications
  do not receive lineage identity by default. V1 does not require a human-facing
  lineage reference.

Application Continue
: The explicit Application-detail action that creates a new draft child
  Application with `continued_from`.

Resume progress or Resume session
: Returning to the same public submission session and same Application. Public
  Resume never creates or implies lineage.

Correct and resend
: The post-immutability action that creates or opens a replacement Application
  with `replacement_for`.

Reversible edit freeze
: A pre-signing preparation state that prevents signing inputs from changing
  underneath the frozen packet. It may be invalidated by the approved Return to
  application flow before successful signature execution.

Permanent correction immutability
: The post-sign correction boundary. It begins only when the server successfully
  persists signature execution against an immutable frozen packet/execution
  identity.

## What creates lineage

Lineage is explicit, durable, historical, and organization-scoped.

Only defined lineage-producing actions create lineage:

- Application Continue creates `continued_from`.
- Correct and resend creates `replacement_for`.

The relationship is conceptually stored child-to-parent. Reverse relationships,
ancestors, descendants, direct parent, direct child, related Applications,
and newest records are derived facts.

## What does not create lineage

The following never create lineage by themselves:

- Merchant linkage or shared Merchant identity.
- Group, franchise, location, or operational grouping.
- Matching legal name, DBA, owner, signer, recipient, email, phone, address,
  EIN, bank account, package, processor, pricing, or documents.
- Source attribution, online form, public session, completion link, continuation
  link, resume link, draft data, external reference, or copied data.
- Application status, signed-packet stage, Activity, events, final artifacts, or
  artifact versions.

Shared data may help a user or system identify possible association. It does
not establish ancestry.

## Lineage identity and invariants

V1 lineage identity rules:

- Independent Applications have no lineage identity by default.
- A stable internal lineage identity is created only when the first explicit
  lineage relationship is established.
- No human-facing lineage reference is required in v1.
- Lineage may stop growing, but it does not end, expire, or reset.
- Normal users cannot remove, change, or re-parent lineage.
- Future repair must be exceptional, elevated, validated, and audited.

Required invariants for later implementation:

- Lineage is scoped to one organization.
- Each child has at most one direct parent.
- Each child has exactly one mutually exclusive direct relationship type.
- A child cannot be both `continued_from` and `replacement_for`.
- V1 prevents cycles.
- V1 prevents lineage merge.
- A parent may have many continuation children.
- A parent may have at most one direct replacement child.
- Public Resume never creates lineage.
- Matching data never infers lineage.
- Sensitive values, signing evidence, consent, signatures, artifacts, storage
  keys, token values, token hashes, status, stage, sessions, and finalization
  attempts are not copied by lineage itself.

This contract does not choose table names, indexes, triggers, query shape, or
repair tooling. Later implementation owns persistence and enforcement.

## Relationship types

### `continued_from`

Continue expands work.

Rules:

- A new child Application points to the parent it intentionally continued from.
- A parent may have multiple direct continuation children.
- Continue may branch.
- Parent and child remain independently valid Applications.
- Continue does not invalidate, archive, supersede, replace, lock, or mutate the
  parent.
- Later edits do not synchronize parent and child.

### `replacement_for`

Replacement corrects immutable work.

Rules:

- A new child Application points to the immutable parent Application being
  corrected and resent.
- A parent may have at most one direct replacement child in v1.
- Replacement does not branch.
- Further corrections form a chain: Application A -> replacement B ->
  replacement C.
- A single Application may have continuation children and one replacement child
  because those express different intents.
- The original remains historically valid and accessible.
- Completed original artifacts remain immutable.
- Replacement does not automatically void, archive, supersede, delete, or mutate
  the parent Application.

## No canonical current Application

There is no universal current, original, active, canonical, root, or generation
label for a lineage.

Reasons:

- Continue may branch.
- Multiple related Applications may remain active for different purposes.
- A completed replaced Application remains historically valid.
- Application status and signed-packet stage remain local to each Application.

Specific contextual facts may be derived when useful:

- newest Application
- direct replacement
- replacement in progress
- active Applications
- direct parent
- direct child
- terminal Application

Do not promote any of these into a universal lineage-wide current Application.
Presentation may describe direct relationships and local state, but it must not
ask users to manage or interpret the system's graph representation.

## Application Continue

Use the explicit term Application Continue when it must be distinguished from
public Resume.

Application Continue:

- intentionally creates a new independent child Application for downstream work
- creates `continued_from`
- preserves the parent unchanged
- is available from any durable Application state in v1
- creates a draft child Application
- navigates directly to the new `/applications/[id]` record after creation

Current v1 destination behavior:

- Package is the universal destination choice for the current narrow v1 flow.
- If the destination package supports both signed and unsigned modes, the
  inline Continue affordance may also collect `Signature required: Yes / No`.
- Signature requirement is child packet setup, not a lineage invariant.
- The child is not immediately sendable merely because a package is selected.
- Recipient, signer, processor when applicable, readiness, completion link,
  delivery, and signing setup occur later inside the child Application.
- The user should not be returned to the list or left on the parent after
  successful creation.

Interaction direction:

- Application Continue originates from the source Application detail workspace.
- It should use an inline creation affordance to gather the minimum destination
  context.
- Exact placement and visual treatment belong to v0 design stories that consume
  the signed-packet operations operational contract.
- A modal is not a contractual requirement.

Data reuse boundary:

- Continue does not blindly clone the source.
- Eligible source values may seed the child as a practical v1 starting point.
- The exact field-by-field reuse contract belongs to Field Continuity.
- Applications do not remain synchronized.
- Sensitive values, documents, tokens, sessions, consent, signatures, signing
  evidence, artifacts, checksums, storage keys, lifecycle state, Application
  status, and signed-packet stage must not be casually copied.
- Recipient/signer information is not automatically trustworthy merely because
  it exists on the parent.

## Correct and resend

Correct and resend is an immutability escape hatch.

Before permanent signing immutability:

- corrections remain edits to the same Application
- no replacement Application is created
- a reversible signing-preparation freeze may be invalidated through the
  approved Return to application flow before signature execution

After permanent signing immutability:

- material correction creates a new independent Application
- the child receives `replacement_for`
- the parent remains unchanged and accessible
- the replacement starts its own signed-packet lifecycle
- completed parent artifacts remain immutable
- no automatic Application status mutation, archive, void, deletion, or
  Application-level supersession occurs

Correct and resend does not replace the broader future amendment, versioning,
voiding, or re-signing platform. V1 defines the narrow correction path needed to
preserve immutable signed records while allowing material correction work to
continue.

## Replacement in progress

V1 locks this behavior:

- `replacement_for` is established immediately when Correct and resend
  successfully creates the replacement draft.
- The replacement draft is the sole direct replacement child.
- If an unfinished replacement already exists, Correct and resend opens that
  existing replacement rather than creating a competing sibling.
- The user continues editing the same replacement Application.
- Abandoning, closing, or archiving a replacement does not erase lineage or
  restore editability to the immutable parent.
- V1 does not define normal-user lineage deletion or sibling replacement
  creation.
- Exceptional repair/recovery remains later audited admin scope.

Presentation may distinguish replacement in progress from replaced. Exact
stage-aware wording belongs to v0 design stories that consume the signed-packet operations
operational contract, but the parent must make clear that correction work moved
to a replacement and must provide an Open replacement action.

## Freeze, signature execution, and permanent immutability

There are two separate layers.

### Reversible edit freeze

Reversible edit freeze:

- may begin when intake is submitted and a packet is prepared/frozen for signing
- prevents signing inputs from changing underneath preparation
- may be invalidated through Return to application before successful signature
  execution
- is not the permanent post-sign correction boundary

### Permanent correction immutability

Permanent immutability begins only when the server successfully persists
signature execution against an immutable frozen packet/execution identity.

First-class event concepts required by this contract:

- `electronic_signing_consent_accepted`
- `signature_execution_accepted`

Rules:

- Consent and signature execution are separate.
- Consent alone does not permanently lock the Application.
- Name entry alone does not permanently lock the Application.
- The approved v1 signing direction uses first and last name and an explicit
  action that submits the entered name as the electronic signature.
- The supported Production signing ceremony persists accepted execution against
  the exact frozen packet/execution identity; this contract defines the
  resulting correction boundary.
- The PDF does not need to be rendered in front of the signer for the execution
  boundary to be valid.
- `signature_execution_accepted` is recorded only after successful server
  validation and persistence against the exact frozen packet/execution.
- Signing-ceremony start and permanent immutability are derived from
  `signature_execution_accepted`.
- Once recorded, normal editing cannot resume.
- Material correction requires Correct and resend.

application activity owns the full persisted event model. This contract names only the events
and facts required to define the correction boundary.

## Frozen packet and finalization prerequisite

This contract requires these product concepts:

- immutable frozen packet or packet snapshot identity
- persisted signature execution identity
- binding between signature execution and the exact frozen packet
- finalization input sourced from frozen execution rather than mutable live
  Application data

Required invariant:

> Finalization and every retry must operate from the same immutable frozen
> packet and accepted signature execution, never from changed live Application
> state.

If signature execution succeeds and finalization fails:

- retry finalization
- do not request consent again
- do not request signature again
- reuse the exact frozen packet and signature execution
- make retry idempotent
- preserve failure/retry history later through application activity
- authorized admin retry may exist later but is not implemented by application lineage

Technical artifact retries or versions may exist only for the same frozen
execution and same signed content. Artifact supersession/versioning must not
become a substitute for material Application correction. Completed signed PDF
and certificate remain immutable. Changed signed inputs require a replacement
Application.

The supported one-signer Full Standard path satisfies this frozen-input and
accepted-execution prerequisite. Lineage, correction, and broader generalized
paths retain the gaps listed under `Current runtime gaps`.

## No generic Duplicate Application action

V1 does not include a generic Duplicate Application action.

Rules:

- Creating a new Application from an existing Application is Application
  Continue and creates `continued_from`.
- Reusing pricing belongs to pricing/template behavior.
- Reusing setup belongs to package/configuration behavior.
- Reusing selected fields belongs to Field Continuity.
- Multi-location or franchise reuse belongs to a future Group/Franchise
  capability.
- Generic Duplicate obscures intent and becomes a catch-all workaround.

internal workspace design and merchant form design must not reintroduce old v0 Duplicate actions.

## Merchant, Group, and Field Continuity boundaries

### Merchant

- Merchant association is not lineage.
- Shared Merchant identity does not create lineage.
- Applications may exist without a Merchant.
- Multiple Applications for the same Merchant may be independent.

### Group and Franchise

- Group/Franchise may later become first-class for selective reuse, common
  setup, multi-location coordination, and coordinated signing.
- Group is not lineage.
- A franchise may contain many independent Applications and many lineages.
- Shared ownership, brand, legal name, banking, package, or signer does not
  create lineage.

### Field Continuity

- Lineage defines ancestry.
- Field Continuity defines reuse.
- Lineage does not define field copying.
- Continue and Correct and resend may invoke Field Continuity later.
- Reused values become values on the new independent Application.
- Later edits do not synchronize Applications.
- Sensitive values require explicit security and re-entry/reuse rules.
- application lineage does not define field mappings or Field Continuity UI.

## Applications list presentation

Every Application remains an independent full table row.

Rules:

- Only Applications with lineage receive the established disclosure/expand
  affordance.
- Applications without lineage remain standard rows.
- The disclosure affordance is the collapsed-row signal.
- No additional collapsed-row lineage badge or label is required in v1.
- Expanding shows every other Application in the same lineage.
- Exclude the row currently expanded.
- Order related records newest first.
- Related records remain visible even when they do not match the active table
  filter.
- Nested entries are compact contextual links, not full search-result rows.
- Do not repeat full row actions.
- Do not add original/current/current-active/root/generation labels.

Use exact relative wording only for direct relationships:

- Continued from this Application
- Continued into this Application
- Replacement for this Application
- Replaced by this Application

For indirect lineage members:

- Use neutral Related Application wording.
- Do not invent path summaries in v1.

## Application detail presentation

When lineage exists on `/applications/[id]`:

- Add a dedicated conditional Related Applications container in the right rail.
- Exclude the currently viewed Application.
- Show all other lineage Applications newest first.
- Keep entries compact, approximately two lines plus an Open action.
- Likely content includes package, direct relative relationship or neutral
  Related, Application status, date or last activity, and Open.
- Application reference is not required by default if the rail is too
  constrained.

Replacement signal:

- Creating lineage does not mutate the parent.
- A continued parent needs no prominent warning beyond Related Applications.
- A parent with a replacement must receive a prominent derived signal in the
  Application row and `/applications/[id]` header.
- The signal must provide Open replacement.
- Exact wording may vary by replacement progress and belongs to v0 design
  stories that consume the signed-packet operations operational contract.
- The replacement Application does not need an equivalent warning.
- Replaced is not a new Application status or signed-packet stage.

Existing right rail:

- The current Record container appears largely duplicative.
- Do not implement cleanup in this story.
- Preserve useful copy/paste support references and Application identifiers
  later in a separate lower-priority Debug container.
- Redundant Record metadata is not part of the lineage contract.

## Related-record read model

Related Applications require a lineage-aware read model.

Rules:

- Related records cannot depend on the active table filter payload.
- The list disclosure and detail right rail must retrieve the complete related
  set for the lineage.
- Implementation stories own query shape, pagination if needed later, and
  performance.
- V1 may show the complete related set.
- Large-lineage truncation can be deferred.

## Events, state, and relationship separation

Relationships answer:

> How is this Application related to another?

Events answer:

> What happened?

State answers:

> Where does this Application stand now?

Do not overload one field or concept across all three.

application lineage owns required lineage facts and signing-boundary facts only.

application activity owns:

- Application Activity
- combined event/projection read model
- lineage creation Activity when lineage runtime exists
- consent/signature/finalization/retry/delivery history when authoritative
  workflows exist
- meaningful failure history
- Attention boundary
- reconciliation with activity timeline

signed-packet operations owns:

- Application status and signed-packet lifecycle separation
- the durable `submitted` boundary
- status/stage presentation and valid combinations
- filters and reporting principles
- exact action and visibility boundaries
- replacement/replacement-in-progress presentation where status/stage context
  matters
- authoritative signed artifact ownership and post-submission follow-up rules

## Public Resume terminology

Lock this terminology:

- Application Continue creates a new child Application and lineage.
- Resume progress/session returns to the same public submission session and same
  Application.
- Public Resume never creates or implies lineage.

Current route terminology debt:

- The repo currently uses `/forms/continue/[token]` for public resume.
- application lineage names this conflict and requires a follow-up cleanup.
- A later story should add canonical `/forms/resume/[token]`, update generated
  URLs, copy, docs, Assistant references, and analytics terminology, and
  preserve `/forms/continue/[token]` compatibility for existing copied links.
- Do not implement the route rename in application lineage.
- Do not require internal table/function/schema renames unless separately
  justified.

## Legacy compatibility

Preserve these compatibility rules:

- `signatureRequired = null` remains legacy/unspecified.
- Null/legacy records are not assumed eligible for the new signing,
  replacement, or signed-packet lifecycle without explicit activation/setup.
- Existing public continuation/resume links do not create lineage.
- Existing external references, source fields, Merchant links, sessions,
  packages, recipient email, or draft data do not infer lineage.
- Old v0 Duplicate/current/root/generation/status concepts are not authoritative.
- Current runtime gaps must be documented rather than hidden.

## Current runtime gaps

Current runtime:

- has no persisted Application lineage model
- has no lineage-aware related-record query
- has derived rather than append-only Activity
- uses `/forms/continue` for public resume
- implements reversible pre-acceptance freeze invalidation and permanent
  post-acceptance immutability for the supported one-signer Full Standard path
- persists the frozen signing-input and accepted-execution foundation for that
  supported path
- finalizes that supported path from immutable signing input and accepted
  execution rather than mutable live Application data
- contains artifact version/supersession behavior that must remain
  technical-only
- contains legacy/null signing behavior and old v0 concepts

Target contract:

- defines the remaining lineage and correction behavior later implementation
  must enforce
- distinguishes those gaps from the shipped supported-path signing foundations
- must be consumed before implementation and v0 design

## Follow-on ownership

### application lineage

Owns:

- lineage definition
- lineage identity
- direct relationship semantics
- structural constraints
- Continue behavior
- Correct and resend behavior
- replacement-in-progress rule
- signing correction boundary
- frozen execution prerequisite
- no Duplicate
- presentation contract
- Field Continuity boundary
- Merchant/Group boundary
- public Continue vs Resume vocabulary boundary

### signed-packet operations

Owns:

- operational relationship between Application status and signed-packet
  lifecycle
- submitted boundary and one-way posture
- valid status/stage combinations
- filters and reporting principles
- action/visibility boundaries
- replaced/replacement-in-progress wording where status/stage context matters
- signed artifact ownership and post-submission follow-up boundaries

### application activity

Owns:

- Application Activity
- combined event/projection read model
- Attention boundary
- event categories
- retry/failure/delivery history when authoritative workflows exist
- reconciliation with activity timeline

### internal workspace design and merchant form design

Own:

- v0 design expression
- consuming this contract
- avoiding Duplicate, current/root/generation labels, and stale status language

### Field Continuity

Owns:

- field-level seed/reuse rules
- sensitive-value treatment
- recipient/signer carry-forward rules
- package-aware copy behavior

### Future Group/Franchise

Owns:

- coordinated multi-location workflows
- selective shared data
- one signer across many packets
- group-level setup and reuse

### Later implementation

Owns:

- schema
- migrations
- lineage invariants
- cycle/merge prevention
- read models
- server actions
- runtime guards
- generalization of frozen packet/execution persistence beyond the supported
  path
- finalization-input hardening for legacy or future unsupported paths
- UI implementation
- admin retry
- exceptional repair

### Follow-up route cleanup

Owns:

- canonical `/forms/resume/[token]`
- generated URL and copy updates
- docs/Assistant/analytics terminology
- `/forms/continue/[token]` compatibility

## Guardrails

- Do not infer lineage from matching data.
- Do not add a generic Application relationship graph in v1.
- Do not add a generic Duplicate Application action.
- Do not add a universal lineage-wide current/root/original/generation label.
- Do not add replaced or replacement-in-progress as Application statuses.
- Do not mutate completed signed parent Applications when creating lineage.
- Do not use artifact supersession as material Application correction.
- Do not copy raw sensitive values, documents, tokens, signing evidence, consent,
  signatures, initials, artifacts, checksums, or storage keys through lineage.
- Do not generalize the supported-path frozen packet/signature execution
  immutability guarantees to legacy, multi-signer, or future paths without
  runtime evidence.
- Do not change public route behavior as part of this contract.

## Examples and decision matrix

| Scenario | User intent | Relationship | Result |
| --- | --- | --- | --- |
| Standard PreApplication continued into Full Standard | Continue downstream work from an earlier Application | `continued_from` from child to parent | Parent remains valid; child starts as independent draft |
| Same merchant applies to two processors independently | Separate work for the same Merchant | None by default | Merchant association may exist, but no lineage is inferred |
| Completed signed Application needs material correction | Preserve signed parent and create correction work | `replacement_for` from child to parent | Parent/artifacts remain immutable; replacement starts its own lifecycle |
| Replacement draft already exists | Continue correction work already started | Existing `replacement_for` child | Correct and resend opens the existing replacement child |
| Replacement later becomes immutable and needs correction | Correct latest immutable replacement | New `replacement_for` child pointing to latest replacement | Chain grows A -> B -> C |
| Merchant resumes public form from copied link | Return to same public session/Application | None | Public Resume sets/resolves session; no lineage |
| Franchise opens many location Applications | Coordinate related businesses | None by default | Future Group/Franchise owns coordination; lineage only if explicit |
| Pricing template reused | Reuse pricing setup | None | Pricing/template behavior owns reuse |
| Same signer signs many packets | Reuse or coordinate signer context | None by default | Field Continuity or future Group/Franchise owns any carry-forward rules |
| Finalization fails after signature execution | Retry technical artifact generation | None | Retry uses same frozen packet/execution; no replacement unless signed inputs change |
