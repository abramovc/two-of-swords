# Full Standard Signed Packet Contract

## Intended Applications API extension

The [Applications API v1 draft](applications-api-v1-contract.md) preserves this
current executable Owner 1/sole-signer lifecycle, immutable accepted input and
separate artifact finalization. Complete API prefill does not replace required
documents, Review, consent or signature. Proposed explicit unsigned reissue
excludes frozen/building signing input and accepted execution; it cannot create
a second ceremony or repair failed finalization by re-signing. Full authorized
partner retrieval uses its own current grant, not the merchant completed-copy
cookie. All four pricing models remain in scope despite accepted PDF pricing-field
omissions; broader PDF mapping stays separate pending Fiserv. These are intended
API boundaries, not implemented routes or authority to change existing signing.

## Purpose and authority

This document is the source of truth for the v1 First Usable Full Standard
Signed Packet contract. It defines terminology, activation, lifecycle,
readiness, freeze behavior, one-signer scope, artifact immutability, completed
copy delivery, legacy compatibility, and rollback.

This contract combines target product direction with an explicit current-
implementation inventory. Contractual lifecycle names do not imply a persisted
stage field beyond the implemented ceremony and artifact records described
below.

Current implementation status:

- The supported `applications_detail` flow includes merchant Review/Pricing,
  trusted signed-target resolution, signing-input revision and freeze,
  snapshot-specific encrypted protected values, private populated signable-PDF
  storage, accepted execution, durable signed submission, and authoritative
  finalization.
- Finalization consumes the immutable frozen signing input and authoritative
  execution evidence and produces the authoritative signed PDF/certificate pair.
- The current merchant completed-copy boundary is a protected same-browser
  signed-PDF download. Completed-copy email, generalized return-later access,
  reissue/recovery UX, and merchant certificate-sharing policy remain future.
- Retry, invalidation, private storage, cleanup, and prior-version safeguards
  remain part of the shipped runtime boundary; they do not imply a generalized
  operator recovery surface.
- No persisted `signed_packet_stage` or equivalent current-stage field exists.

### Immediate intake-link boundary

Canonical internal entry requires only Legal Business Name and issues an
Application-bound intake link before returning creation success. Optional Add
Signature records a requirement, not readiness. Missing recipient identity is
collected later through the guarded Owner 1 writers; email capture alone is
unverified session contact. Known recipient email still prepopulates public Start.
This supersedes older four-field setup and intended-signer-before-link requirements
in the target stage/action matrices below. Link availability can precede signer
readiness. Complete Owner 1 identity/title, Review, frozen input and ceremony
identity/authority affirmation still precede accepted signing and submission.
See `first-usable-packet-data-lifecycle.md` 829 for receipt, recovery and existing
record compatibility. There is no migration or historical snapshot rewrite.

### Current operator availability boundary

This document preserves target product/lifecycle direction as well as current
runtime facts. It is not the current operator procedure. Use the
installation's Fiserv signed-packet operations runbook
for current Production preflight, smoke, containment, diagnosis, recovery, and
support.

Current operator actions are narrower than several target matrices below. The
current signed path supports creating/copying one usable packet link, merchant
completion and same-browser Resume, accepted signing/submission, retrying an
explicitly failed finalization from the same accepted evidence, internal signed
PDF/certificate access, and protected same-browser merchant signed-PDF access.

The current runtime does **not** provide an operator-facing merchant invitation,
completion-link revoke/reissue, generalized expired-link recovery, explicit
Return-to-application/reopen control for a frozen signing input, completed-copy
email/resend/reissue, merchant certificate access, universal in-flight pause,
or generic recovery control. Any later lifecycle, action, delivery, event, or
rollback row mentioning those capabilities is target/aspirational direction
unless the current operator runbook explicitly says otherwise.

Use this document for signed-packet lifecycle, activation, freeze, delivery,
and rollback behavior. Use these companion contracts for adjacent ownership:

- `docs/application-status.md` for current Application operational status.
- `docs/first-usable-packet-data-lifecycle.md` for current public intake and
  Application/session runtime behavior.
- `docs/fiserv-self-managed-signing-ceremony.md` for signer evidence,
  consent, initials, signature, and certificate expectations.
- `docs/sensitive-data-boundaries.md` and
  `docs/public-form-sensitive-data-posture.md` for protected-value handling.
- `docs/public-link-contracts.md` for public URL and token boundaries.
- `docs/application-lineage-and-post-sign-correction-contract.md` for
  Application lineage, `continued_from`, `replacement_for`, related Application
  presentation, Field Continuity boundaries, public Continue/Resume vocabulary,
  and Correct and resend record behavior.
- `docs/application-status-and-signed-packet-operational-contract.md` for the
  signed-packet operations contract that keeps Application status, signed-packet lifecycle,
  events, attention, submission, and artifact ownership separate.
- `docs/application-activity-and-attention-contract.md` for the application activity
  Application Activity, non-blocking reliability, meaningful failure history,
  and Attention boundary.
- `docs/application-and-signed-packet-master-decision-register.md` for the
  cross-contract decision summary and runtime-gap list.
- `docs/runbooks/fiserv-v3-signed-packet.md` for current operator actions and
  escalation-only limitations.

## Scope boundaries

Target product direction retained in this contract includes:

- Individual packets only.
- Forms v1 public completion routes and architecture.
- Product-facing Full Standard package.
- One intended signer.
- Contractual signed-packet lifecycle separate from Application status.
- Append-only events as a separate foundation.
- Derived attention/failure conditions.
- Final signed PDF and eSignature certificate from one frozen input set.
- Completed-copy email with signed PDF attachment plus protected download link.
- Activation and rollback rules for compatible new packets.

Out of scope:

- Reusable Full Standard form signing.
- Packet v2 dependency.
- Multi-signer routing.
- Signer ordering.
- Full amendment/versioning platform.
- Processor submission.
- Boarding.
- Underwriting.
- Risk scoring.
- Approval, denial, or decisioning.
- Silent reuse of sensitive values.
- General-purpose workflow engine.
- Universal audit platform.
- Exact protected-link expiration duration.
- Broad status rewrite unrelated to signed packets.

## Terminology

| Term | Contract meaning |
| --- | --- |
| Full Standard | Product-facing package name. It must be stable even if the backing processor or agreement template changes later. |
| `fiserv` | Current runtime package key backing Full Standard. It is the stored `packetPackage` value for the current Full Standard path. |
| `processorTarget` | Processor/destination identity on the Application. It is separate from product package and document template identity. |
| `fiserv-citizens-mpa` | Current concrete PDF/document template identity for the Fiserv Citizens MPA template. |
| Application | Durable operational record for review, status, package/source context, public completion context, documents, signing artifacts, and internal follow-up. |
| Signed packet | The signature-required Full Standard individual-packet workflow and its lifecycle. |
| Signing ceremony | One-signer consent, authority, initials, typed signature, timestamp, and evidence flow. |
| Final artifact set | Immutable signed PDF and eSignature certificate produced from one frozen signing input set. |
| Signer | For the pilot, Owner 1: the one person who is expected to confirm the stored signing identity and execute the signature-required Full Standard Application. Future owner/signer separation remains a model capability, not pilot presentation. |
| Owner | A business owner/principal collected through the public Owner information step. The pilot presents Owner 1 as the signer and does not expose future owner/signer separation. |

Full Standard must be able to support another processor or agreement template
later without changing the product-facing package name. Do not use "Fiserv" as
the only product concept. In current runtime terms, Full Standard is backed by
`packetPackage = "fiserv"`, usually with Fiserv-compatible processor behavior,
and the current final artifact template is `fiserv-citizens-mpa`.

## Activation boundary

### Product capability gate

A packet is eligible for the v1 signed-packet lifecycle only when all product
capabilities are true:

- It is an individual packet.
- It is the Full Standard package.
- Signature is explicitly required.
- The packet uses the supported one-signer flow.
- Supported pricing, document policy, agreement template, and finalization
  capability are available.
- A secure active completion link exists or can be created.

### Current v1 implementation gate

The implemented signed completion/freeze cohort is narrower than the general
product capability gate. It is resolved through the trusted completion-link,
public-session, and source-Application binding and requires:

- The persisted source identity is `sourceType = "individual_packet"`,
  `sourceMetadata.createdFrom = "applications_detail"`, and
  `sourceMetadata.mode = "individual_packet"`. The public session records
  `sourceType`; the bound completion-link setup snapshot records all three
  values. All three participate in trusted eligibility; no `sourceMode` field
  or classifier is proposed.
- A Full Standard source Application with runtime `packetPackage = "fiserv"`.
- `signatureRequired = true` plus the supported Owner 1 = Signer recipient
  relationship; the boolean alone is not sufficient.
- The bound source Application and public session are both `in_progress`, the
  session is unsubmitted, and `submittedAt` and `convertedApplicationId` are
  null.
- A usable bound completion link and a public session that resolves back to the
  same Application and organization.
- Required pricing, Review acknowledgement, documents, signer title, and
  protected-value presence required by the signed resolver.
- A compatible template, mapping, and Fiserv processor target.

URL shape, package, `signatureRequired`, or Application status alone is
insufficient to establish this cohort.

Current processor-target requirements remain a production-readiness decision.
The narrow assumption is that current Full Standard signed-packet activation
uses the Fiserv-backed package path and only processor behavior known to be
compatible with the `fiserv-citizens-mpa` finalization path. A future processor
or agreement template must add an explicit capability predicate rather than
overloading the Full Standard product name.

Do not activate this lifecycle for:

- Reusable online forms.
- Legacy `signatureRequired = null`.
- Explicit `signatureRequired = false`.
- Incompatible or unsupported package/template combinations.
- Existing submitted Full Standard/Fiserv records created before deliberate
  signed-lifecycle activation.

## Pilot creation and access boundary

The pilot is a new draft-first workflow. It begins on `/applications`, where
the new `+ New Application` entry offers **Individual Packet** and
**Individual Packet with Signature**. Each choice creates one durable,
individual Full Standard draft, persists whether a signature is required and
the supported default-pricing foundation, then opens `/applications/[id]` for
initial setup and the merchant-link payoff.

Both choices are valid pilot paths. `signatureRequired = true` is required only
to enter the signed-packet lifecycle; it does not block the unsigned Full
Standard Application from completing its four-field setup, receiving default
pricing, making its merchant link available, or supporting public completion.

`/applications/new` remains the existing product flow. Its authorization and
behavior are unchanged and it is not filtered or gated by the pilot allowlist.
New reusable Full Standard Online Form creation is outside this immediate
pilot.

In Production, the pilot allowlist is a server-side gate on only the new
`/applications` entry and its new draft-creation action. It uses the global
Production switch and configured stable local user IDs. It does not generally
gate existing Full Standard/Fiserv actions. Once a pilot draft exists, ordinary
Application and organization authorization governs internal work. Public
completion, signing, finalization, artifacts, and completed-copy access never
consult the pilot allowlist.

Disabling pilot creation prevents only new pilot draft creation. It does not
break an existing pilot draft, its setup, an existing public completion link,
merchant completion, signing, finalization, artifact access, or completed-copy
access.

## Separate lifecycle concepts

Keep these concepts separate:

| Concept | Owns | Must not be used for |
| --- | --- | --- |
| Application operational status | Internal queue/review label on the Application. | Signed, finalized, delivery, invitation, or failure history. |
| Contractual signed-packet lifecycle | Target progression for eligible signature-required Full Standard individual packets. No current persisted stage field exists. | Historical event log, generic Application status, snapshot status, or artifact status. |
| Append-only lifecycle/activity events | Facts that happened: invitation, progress, signing, finalization, delivery, lineage, retries. | Current primary status or mutable failure label. |
| Derived attention/failure conditions | Current operational attention from latest unresolved events and records. | Permanent stage/status replacement. |

For the operational contract, see
`docs/application-status-and-signed-packet-operational-contract.md`.
Application `submitted` is the durable merchant-completion boundary. For a
signature-required Application, that boundary may occur only after required
merchant-controlled inputs, required documents, and every required signer
execution have been durably accepted and the merchant intentionally submits.
`submitted` does not mean finalized, delivered, processor-submitted, boarded,
approved, or declined.

Do not collapse signed-packet progression into the Application status enum.
Before required signatures are accepted, a signature-required Application
remains `in_progress`. After submission, Application status remains
`submitted` while downstream finalization, delivery, events, and attention
conditions proceed independently.

## Contractual signed-packet lifecycle

The target v1 lifecycle vocabulary is:

`draft -> ready -> link_available -> in_progress -> ready_to_sign -> finalizing -> completed`

These names define product and operational relationships. They are not a claim
that current runtime persists a signed-packet stage. Today the repository
persists Application/session status, signing-input snapshot status, ceremony
status, artifact status, and attempt status in their respective records; none
is a substitute for a signed-packet current-stage field.

Do not include `sent`. Invitation delivery and link copying are events and
delivery facts. Do not include `archived`. Archive is an Application-level
operational or visibility concern.

The following lifecycle matrix defines target relationships. Its action cells
do not override the current operator-availability boundary above. In
particular, invitation, link reissue/revocation, explicit reopen, completed-copy
resend, and generalized recovery are not current operator capabilities.

| Stage | Meaning | Entry predicate | Transition trigger | Internal actions | Merchant actions | Reversible | Supporting records/events | Invalid or contradictory states |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `draft` | Application/setup exists, but signed-packet readiness is incomplete. | Eligible Full Standard individual packet exists or is being prepared; at least one readiness requirement is incomplete. | Application or packet setup creation, or explicit return from `ready` if readiness is invalidated before link availability. | Edit setup/fields, configure pricing, configure documents, configure recipient, set signature requirement, discard/close through Application-level controls where allowed. | None unless a link already exists, which would contradict this stage. | Yes. It can move to `ready` when complete, or back from `ready` if setup becomes incomplete. | Application, packet setup, recipient, pricing, document policy. Events: Application created, setup changed. | Active link exists; public session exists; Application is already submitted; ceremony or artifacts exist. |
| `ready` | Internal setup is sufficient to make the packet available to the merchant. | Ready-to-send predicate passes and no active completion link is required yet. | Internal validation marks setup ready, or setup edit returns to ready after blockers are resolved. | Create link, copy link if already created, send invitation after link exists, edit setup before link availability, correct recipient. | None unless a link already exists. | Yes. Setup changes can return to `draft`. | Application, packet setup, recipient, pricing, document policy. Events: setup validated, ready achieved. | Missing recipient/pricing/template; public session exists; ceremony/artifacts exist. |
| `link_available` | Valid active secure completion link exists. Invitation delivery is separate. | Ready-to-send predicate passes and an active, unexpired, unrevoked individual packet completion link exists. | Link creation or reissue succeeds. | Copy link, send/resend invitation, correct recipient before freeze if link/signer policy permits, revoke/reissue link, edit setup only if it does not conflict with active/public progress rules. | Open link, start. | Conditionally. Link revocation or setup invalidation can move back to `ready` or `draft`; public progress moves forward to `in_progress`. | Completion link, setup snapshot, recipient, events: link created, link copied, invitation queued/delivered/failed, link revoked/reissued. | Revoked/expired link with no replacement; public session submitted; ceremony/artifacts exist; `signatureRequired` not true. |
| `in_progress` | Merchant has begun the public packet flow. | Public submission session exists for the completion link/Application and is not submitted. | Merchant starts/resumes public completion session. Viewing and first meaningful progress are separate events. | View progress, limited edit where conflict rules allow, resend invitation, revoke/reissue link where safe, correct recipient before freeze if no contradictory session/signer state. | Resume, edit normal fields, replace protected values, upload documents, review pricing/legal where explicitly enabled, complete fields for signing. | Yes before freeze or accepted signature execution. If the merchant abandons and setup is reissued, it may return to `link_available`; ordinary edits remain allowed through this stage. | Public session, autosave, sensitive summaries, documents. Events: link viewed, public session started, first meaningful progress saved. | Session submitted but stage still `in_progress`; signed ceremony/artifacts exist; public session points to a different Application. |
| `ready_to_sign` | Required merchant-controlled inputs and documents are satisfied enough to create a frozen packet or authoritative signing execution identity, and required signatures are still pending. The Application remains `in_progress`. | Required intake/review inputs are complete, no unresolved data conflict exists, a stable frozen packet or signing execution identity exists, and required signatures have not all been accepted. | Merchant reaches signing readiness, or the server creates the frozen packet/signing identity according to the implementation contract. | Show technical signed-packet context where useful, allow explicit Return to application or invalidation before signature execution acceptance, send support guidance, correct by reopening only before signature execution acceptance. | Enter ceremony or explicitly Return to application before signature execution acceptance. | Yes, only before `signature_execution_accepted` through explicit Return to application or scoped invalidation. That invalidates the frozen packet/signing identity and moves stage back to `in_progress`. | Public session progress, frozen packet/signing identity, event: signing freeze created or ready to sign. | Application is `submitted` while required signatures remain incomplete; frozen packet missing; accepted signature execution exists but stage reverted silently; ordinary navigation reopens editing. |
| `finalizing` | Every required signer execution has been accepted, Application submission has been durably recorded, and final artifact generation has started or is pending. | `signature_execution_accepted` has been persisted for every required signer against the immutable frozen packet/signing execution set, Application status is durably `submitted`, and finalization attempt/artifact version can be created. | Merchant completes required signatures and intentionally submits; server records submission before downstream finalization. | Monitor finalization, retry finalization after failure from the same frozen execution set, view failure attention, no material edits. | Wait for status where exposed. The signer does not consent or sign again. | No ordinary reversal. Retry is allowed when the frozen packet and accepted signing execution set remain valid. Material correction requires replacement Application after signature execution acceptance. | Frozen packet, authoritative signing execution set, evidence fingerprints, artifact version, finalization attempt. Events: signing started, signature execution accepted, Application submitted, finalization started, PDF generated, certificate generated, finalization failed/retried. | Complete finalized artifacts exist but stage not `completed`; finalization attempt succeeds without artifact version; material Application edits after evidence acceptance; Application not submitted after all required signatures and merchant submit succeeded. |
| `completed` | Signed PDF and certificate were finalized and stored successfully. Delivery success is not required. | Final artifact version is finalized and both signed PDF and certificate objects are stored successfully. | Finalization success. | Download signed PDF, access certificate, resend completed copy, Correct and resend, archive Application, view events. | Access/download completed copy through protected link and emailed attachment where available. | No. Corrections use replacement Application. Archive remains Application-level and does not alter signed progression. | Final artifact version, artifact objects, private storage, delivery events. Events: finalization completed, completed-copy delivery succeeded/failed. | Missing signed PDF or certificate; delivery failure moves stage out of `completed`; subsequent Application edits mutate final artifacts. |

## Target happy-path state matrix

| Step | Application status | Public session status | Signed-packet stage | Signing ceremony status | Artifact status | Finalization attempt status | Event emitted | User-facing label |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Application created | `draft` | none | `draft` | none | none | none | Application created | Draft |
| Ready | `draft` | none | `ready` | none | none | none | Setup ready | Ready |
| Link available | `draft` | none | `link_available` | none | none | none | Link created | Link available |
| Merchant opens | `draft` | `opened` or none until Start | `link_available` | none | none | none | Link viewed | Link viewed |
| Session starts | `in_progress` if source Application was `draft` | `in_progress` | `in_progress` | none | none | none | Public session started | In progress |
| First meaningful progress | `in_progress` | `in_progress` | `in_progress` | none | none | none | First meaningful progress saved | In progress |
| Ready to sign | `in_progress` | `in_progress` | `ready_to_sign` | none or started | none | none | Signing freeze created | Ready to sign |
| Required signature executions accepted and merchant submits | `submitted` | `submitted` | `finalizing` | `signature_execution_accepted` | `finalizing` | started | Application submitted / `signature_execution_accepted` | Finalizing |
| Finalization starts | `submitted` | `submitted` | `finalizing` | `signed_pending_finalization` | `finalizing` | `started` | Finalization started | Finalizing |
| PDF generated | `submitted` | `submitted` | `finalizing` | `signed_pending_finalization` | `finalizing` | `started` | PDF generated | Finalizing |
| Certificate generated | `submitted` | `submitted` | `finalizing` | `signed_pending_finalization` | `finalizing` | `started` | Certificate generated | Finalizing |
| Finalization succeeds | `submitted` | `submitted` | `completed` | `finalized` | `finalized` | `succeeded` | Finalization completed | Completed |
| Completion email succeeds | `submitted` | `submitted` | `completed` | `finalized` | `finalized` | `succeeded` | Completed-copy delivery succeeded | Completed |
| Completion email fails | `submitted` | `submitted` | `completed` | `finalized` | `finalized` | `succeeded` | Completed-copy delivery failed | Completed with delivery attention |

The core path preserves:

- Application status: `draft -> in_progress -> submitted`.
- Signed-packet stage:
  `draft -> ready -> link_available -> in_progress -> ready_to_sign -> finalizing -> completed`.

Before required signatures are accepted, Application status remains
`in_progress`. After required signatures are accepted and merchant submission is
durably recorded, Application status remains `submitted`. Finalization and
delivery progress are represented by signed-packet stage, events, and
attention conditions.

## Readiness definitions

### Signature-required readiness to send or make link available

Current support is partial: individual packet setup, recipients, pricing,
document configuration, completion links, and package/template foundations
exist, but the complete signed-packet readiness gate is not implemented as one
runtime predicate.

This predicate applies only to the signature-required choice entering the
signed-packet lifecycle. Both choices permit intake-link availability before
merchant identity is complete, with valid canonical setup, pricing and document
foundations. Neither grants signing or submission readiness.

V1 predicate:

- Application and packet setup exist.
- Source is an individual Full Standard packet.
- Signature is explicitly required.
- Intended signer identity may be absent at intake-link issuance; it must be
  established before signing freeze.
- Required internal fields/configuration are complete.
- The supported default-pricing foundation exists and is valid.
- Required document policy/configuration is known.
- Compatible template/finalization capability exists.
- Active secure completion link can be created or already exists.
- No blocking validation or compatibility issue exists.

### Ready to sign

Current support includes public intake, protected-value summaries, merchant
Review/Pricing, creation or reuse of the frozen signing-input snapshot and
private populated signable PDF, accepted execution, and finalization. No
persisted signed-packet stage exists.

V1 predicate:

- Required normal public fields are complete.
- Owner 1's package-required title is complete.
- Required protected-value summaries or presence records exist.
- Required documents are satisfied.
- Pricing and legal/disclosure content are available.
- Review acknowledgement is complete.
- Intended signer identity and authority are present.
- Required initials/acknowledgement policy is satisfied or ready for ceremony.
- No unresolved public/internal data conflict exists.
- Frozen signing input snapshot/fingerprint or authoritative signing execution
  identity is created.
- Application status remains `in_progress` until every required signer
  execution is durably accepted and the merchant intentionally submits.

### Ready to finalize

Current support exists for completed signing evidence, artifact version,
attempt, signed PDF, certificate, private storage, and retryable finalization.
The merchant-facing ceremony is implemented for the supported path; no
persisted signed-packet stage field exists.

V1 predicate:

- Complete ceremony evidence exists.
- Frozen input snapshot/fingerprint exists.
- Template and mapping versions are fixed.
- Artifact version/finalization attempt can be created.
- Private storage is available.
- No contradictory ceremony or artifact state exists.

## Intake-to-signing boundary and freeze

For signature-required Applications, field/document completion and transition
to `ready_to_sign` do not make the Application submitted. `ready_to_sign` is a
technical signed-packet stage before the durable merchant-completion boundary.

The operation that creates signing readiness must:

- Keep Application status `in_progress`.
- Create the frozen signing snapshot/fingerprint or authoritative signing
  execution identity.
- Derive or present conceptual signed-packet readiness from the authoritative
  snapshot and ceremony state. A future persisted stage field is not required
  by the current implementation.
- Record the relevant event.

The merchant then sees a deliberate transition/review surface before starting
the signing ceremony. The action concept is "proceed to signing" or "start
signing"; final UI copy belongs to design.

After every required signer execution is durably accepted and the merchant
intentionally submits, Two of Swords must durably set Application status to
`submitted` before downstream finalization, notifications, delivery, webhooks,
or integrations.

Return-to-edit rule:

- Before `signature_execution_accepted`, the merchant may use an explicit Return
  to application action.
- Return to application invalidates the frozen snapshot.
- Signed-packet stage returns to `in_progress`.
- An event is recorded.
- Review and submit must happen again.
- Browser Back or ordinary navigation must not silently reopen the packet.

Once `signature_execution_accepted` is persisted:

- Included inputs are locked.
- Signer identity is locked.
- Pricing, legal, disclosure, template, and mapping versions are locked.
- Ordinary editing is prohibited.
- If finalization fails, retry finalization from the same frozen packet and
  accepted signature execution. The signer does not consent or sign again.

After signature execution acceptance, material corrections require Correct and
resend. The completed Application is not mutated.

## Server-side freeze enforcement

Freeze and edit rules must be enforced in server actions and routes. Hiding
controls in the UI is insufficient.

General v1 rule:

- Editable through `in_progress`.
- Frozen at `ready_to_sign`.
- Explicit reopen is allowed only before `signature_execution_accepted`.
- After `signature_execution_accepted`, material correction requires replacement
  Application.

| Category | Allowed stages | Required guard | Replacement behavior after freeze |
| --- | --- | --- | --- |
| Normal Application draft fields | `draft`, `ready`, `link_available`, `in_progress`; explicit reopen before `signature_execution_accepted` | Reject material edits at `ready_to_sign` unless reopen invalidates freeze; reject after `signature_execution_accepted` | Replacement Application after signature execution acceptance |
| Business | Same as normal draft fields | Preserve public/internal conflict rules; do not overwrite nonblank merchant autosave silently | Replacement for post-signature-execution material correction |
| Owners | Same as normal draft fields | Guard owner identity used in signer or packet inputs | Replacement if signer/material ownership facts changed after signature execution acceptance |
| Processing | Same as normal draft fields | Guard submitted/frozen values from internal mutation | Replacement after signature execution acceptance |
| Bank | `draft` through `in_progress`; explicit protected replacement before freeze only | Ordinary surfaces stay masked and replacement never prefills raw values; use the sensitive-data boundary and no generic JSON storage. The separate guarded Sensitive Data Reveal exception may read current protected values while the Application remains eligible. | Replacement or separately scoped post-freeze secure correction decision |
| Owner Identity | `draft` through `in_progress`; explicit protected replacement before freeze only | Ordinary surfaces stay masked and replacement never prefills raw values; use the Owner Identity boundary and no coupled DOB/SSN behavior. The separate guarded Sensitive Data Reveal exception may read current protected values while the Application remains eligible. | Replacement or separately scoped post-freeze secure correction decision |
| Pricing | `draft`, `ready`, `link_available`, `in_progress`; locked at freeze | Freeze pricing snapshot/version at `ready_to_sign` | Replacement after signature execution acceptance |
| Packet setup | `draft`, `ready`; conditionally `link_available` or `in_progress` when no conflict | Reject changes that contradict active link/session/freeze | Replacement for material post-signature-execution correction |
| Recipient/signer identity | `draft`, `ready`, `link_available`, `in_progress`; explicit correction before freeze | Bind intended recipient to session/link/Application; no silent replacement after freeze | Reopen before `signature_execution_accepted` or replacement after signature execution acceptance |
| Signature requirement | Canonical v3 Add Signature follows [signature acquisition](first-usable-packet-data-lifecycle.md#canonical-signature-acquisition) in draft/in_progress/submitted | One-way setup acquisition preserves the same Application and any unsigned submission; existing signing evidence rejects acquisition | No legacy upgrade, arbitrary reopening or post-sign correction |
| Public autosave | `in_progress` only before freeze or durable submission | Reject after public session `submitted` unless explicit Return to application reopened the packet | Replacement after signature execution acceptance |
| Public submit for signature-required Application | `in_progress` after all required signer executions are accepted | Durably set Application `submitted` before downstream finalization and emit event | Not applicable; downstream failures do not reverse submission |
| Public document upload | `in_progress` before submit; later only if a scoped non-material supporting-document policy exists | Current supporting upload endpoints must reject inactive/submitted sessions; future post-freeze exception must be explicit | Replacement or separate non-material document policy |
| Internal document requests/uploads | `draft` through `in_progress` for required signing inputs; post-freeze supporting docs are a future decision | Do not mutate the frozen evidence basis or final artifacts | Replacement for material required-document correction |
| Signing evidence | Signature execution acceptance through finalization | Accept only through signing ceremony; append accepted execution evidence; do not mutate after acceptance except void/supersession semantics where scoped | Replacement Application after material correction |
| Template/document identity | Through freeze; locked at signature execution/finalization | Fix template and mapping versions in frozen snapshot/finalization metadata | Replacement if template/material agreement changes after signature execution acceptance |

Any exception for post-freeze non-material supporting documents must be
explicitly scoped later. Do not assume it in v1.

Sensitive Data Reveal is independent from editing and replacement. It reads the
current protected Owner Identity and Bank records, not signing-snapshot protected
values. A started signing flow, existing snapshot, accepted execution with
finalization pending, or failed finalization does not by itself make reveal
ineligible. Reveal remains available only while every authorization and lifecycle
gate in `docs/sensitive-data-boundaries.md` passes and no authoritative finalized
signed PDF/certificate pair exists. Once that pair exists, reveal is unavailable
and the authoritative signed PDF is the processor-entry artifact.

## One-signer MVP contract

V1 supports one intended signer only:

- No signer routing.
- No signer ordering.
- No multi-signer support.
- No countersignature support.
- One signer is a v1 capability gate, not a permanent product invariant.

For a signature-required pilot Application, the one-signer contract is:

- Owner 1 is the signer.
- `/applications/new` requires only legal business name. Internal/public Owner 1
  editing later establishes the recipient from explicit contact details; the
  separate Overview packet-setup form is retired.
- The pilot does not expose separate Owner and signer setup, a `signerIsOwner`
  choice, or multiple-owner setup.
- Signer title is not collected internally and is not required for draft
  creation, internal setup, public-link creation, or public-link opening.
- The supported default-pricing foundation is initialized during draft creation
  for both signature-required and unsigned choices. Operator pricing edits are
  not required before public-link creation; link creation is blocked only when
  that foundation is missing or invalid.
- The merchant supplies the package-required Owner 1 title in public Owner
  completion. Missing title blocks progression to Review/freeze, not link
  creation or the start of public completion.
- Signing uses the frozen Owner 1 title as derived evidence and does not collect
  title again. Processor-PDF and signature-page title fields use that same
  frozen source; no synthetic customer-facing title is permitted.

The underlying model may continue to support separate signer and owner records,
owner/signer separation, and additional owners for later product work. Those
capabilities are not exposed or required by the pilot.

The ceremony must bind to:

- The frozen Owner 1/signer identity.
- Public submission session.
- Individual packet completion link.
- Application.

At freeze/signing, snapshot:

- Signer name.
- Email.
- Owner 1 title, derived from the completed public Owner value.
- Authority/role.
- Consent/disclosure versions.
- Typed signature and initials evidence.
- Timestamps and evidence fingerprint.

Recipient correction:

- Allowed before freeze.
- After freeze, no silent replacement.
- Before `signature_execution_accepted`, explicit reopen may invalidate freeze.
- After `signature_execution_accepted`, use replacement Application.

The model should remain future-extensible by treating one signer as a v1
capability gate, not a permanent invariant that prevents multiple signer
records later.

## Artifact ownership and immutability

The Application is the operational record. The final signed PDF is not the
mutable system of record.

The final signed PDF and certificate are immutable outputs from one frozen
signing input set. They remain tied to their Application, authoritative signing
execution set, frozen snapshot, artifact version, and private storage objects.

The signing-input snapshot is the immutable pre-sign input and owns its private
populated signable PDF. It is not the final signed artifact set. The shipped
merchant ceremony and finalization flow consume the authoritative frozen input
and execution evidence to produce the final signed PDF and certificate.

Finalization retry must reuse the same frozen inputs. Retry after finalization
failure should not require the merchant to sign again when the authoritative
signing execution set is intact.

Completed artifacts must never be regenerated from subsequently changed
Application values. If the underlying Application later needs correction after
signing, use Correct and resend.

## Correct and resend

`docs/application-lineage-and-post-sign-correction-contract.md` owns the
detailed lineage, related-record presentation, replacement-in-progress, public
Continue/Resume vocabulary, and Field Continuity boundary. This contract locks
the signed-packet boundary:

- Completed signed fields and artifacts remain immutable.
- Correct and resend creates or opens a related replacement Application.
- Relationship type is `replacement_for`: the newly created Application points
  to the completed signed Application being corrected and resent.
- Eligible values may be carried forward only under the later Field Continuity
  contract.
- The user reviews and edits the replacement.
- The replacement receives its own Application status, signed-packet stage,
  signing execution set, final artifacts, delivery events, and Activity
  history.
- Original Application remains Completed in signed-packet terms.
- Original artifact remains Finalized.
- Do not automatically mark the original as `superseded`.
- Do not mark it `voided` unless a separate explicit business/legal action
  invalidates it.

Use `continued_from` for Application Continue from PreApp or earlier
Application work. Use `replacement_for` for post-completion correction/resend.
Merchant relationship and Application lineage remain separate.

## Internal action matrix

This is a target product action matrix, not a current operator checklist.
Current availability is defined by the operator runbook. Cells for invitation,
resend, link replacement, explicit reopen, completed-copy resend, and Correct
and resend do not claim that a current operator control exists.

| Action | `draft` | `ready` | `link_available` | `in_progress` | `ready_to_sign` | `finalizing` | `completed` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Edit setup/fields | Allowed | Allowed | Conditional: no public-progress conflict | Conditional: preserve merchant-progress conflict rules | Blocked unless explicit reopen before signature execution acceptance | Blocked | Blocked; use Correct and resend |
| Create/copy link | Create unavailable until ready | Create allowed | Copy allowed | Copy/resend allowed | Conditional support only | Blocked or support-only | Blocked or support-only |
| Send invitation | Blocked | Conditional after link creation | Allowed | Allowed | Conditional support-only | Blocked | Blocked |
| Resend invitation | Blocked | Blocked until prior link/invitation exists | Allowed | Allowed | Conditional support-only | Blocked | Blocked |
| Correct recipient | Allowed | Allowed | Conditional before freeze | Conditional before freeze | Only via explicit reopen before signature execution acceptance | Blocked | Correct and resend |
| Revoke/replace link | Conditional | Conditional | Allowed | Conditional if session/freeze rules allow | Blocked unless explicit reopen before signature execution acceptance | Blocked | Blocked |
| View merchant progress | None | None | Link/open history only | Allowed | Submitted snapshot | Submitted/signed state | Completed artifacts/events |
| Retry finalization | Blocked | Blocked | Blocked | Blocked | Blocked | Allowed after failure | Conditional if prior delivery/finalization retry controls need status reconciliation |
| Download signed PDF | Blocked | Blocked | Blocked | Blocked | Blocked | Blocked | Allowed |
| Access certificate | Blocked | Blocked | Blocked | Blocked | Blocked | Blocked | Allowed |
| Resend completed copy | Blocked | Blocked | Blocked | Blocked | Blocked | Blocked | Allowed |
| Correct and resend | Blocked | Blocked | Blocked | Blocked | Blocked | Conditional only after completed artifact exists; otherwise resolve finalization | Allowed |
| Archive Application | Application-level, conditional | Application-level, conditional | Application-level, conditional | Application-level, conditional | Application-level, conditional | Application-level, conditional | Application-level, conditional |

Preview is not part of v1 unless current product behavior already clearly
requires it.

## Merchant action matrix

This is also target direction. Current merchants have same-browser packet
Resume and same-browser signed-PDF completed-copy access only; there is no
current explicit Return-to-application control, completed-copy email, merchant
certificate access, or generalized return-later recovery.

| Action | `draft` | `ready` | `link_available` | `in_progress` | `ready_to_sign` | `finalizing` | `completed` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Open | Not available | Not available unless link exists | Allowed | Allowed/resume | Allowed to transition/review surface | Status-only | Protected completed-copy access |
| Start | Not available | Not available unless link exists | Allowed | Already started | Not applicable | Not applicable | Not applicable |
| Resume | Not available | Not available unless link exists | Allowed if session/link valid | Allowed | Allowed to transition/review surface, not ordinary edit | Status-only | Protected completed-copy access |
| Edit normal fields | Not available | Not available | After Start | Allowed | Only after explicit Return to application before signature execution acceptance | Blocked | Blocked |
| Replace protected values | Not available | Not available | After Start | Allowed through sensitive boundary | Only after explicit Return to application before signature execution acceptance | Blocked | Blocked |
| Upload documents | Not available | Not available | After Start | Allowed for requested documents | Blocked unless future non-material exception | Blocked unless future non-material exception | Blocked unless future post-completion document request flow |
| Review pricing/legal | Not available | Not available | After Start where explicitly enabled | Allowed in the supported signed journey | Required transition/review surface before ceremony | View-only where explicitly enabled | View completed artifacts/access |
| Complete fields for signing | Not available | Not available | After Start | Allowed when complete | Already ready to sign | Not applicable | Not applicable |
| Return to application before signature execution | Not available | Not available | Not applicable | Not applicable | Allowed only before signature execution acceptance | Blocked | Blocked |
| Enter ceremony | Not available | Not available | Not available | Not available until freeze/readiness | Allowed | Already signed or signing complete | Not applicable |
| Initial | Not available | Not available | Not available | Not available | During ceremony | Not applicable | Not applicable |
| Sign | Not available | Not available | Not available | Not available | During ceremony | Already signed | Not applicable |
| Wait/retry finalization status | Not available | Not available | Not available | Not available | Not applicable | Allowed | Not applicable |
| Access/download completed copy | Not available | Not available | Not available | Not available | Not available | Not available until finalized | Allowed through protected access and emailed attachment where available |

## Invitation and delivery events

Invitation and completed-copy delivery are events, not signed stages.

The list below is the target event vocabulary. It does not claim that current
runtime persists every event or provides invitation/completed-copy delivery.

Minimum events for this milestone:

- link created
- link copied
- invitation queued
- invitation delivered
- invitation failed
- link viewed
- public session started
- first meaningful progress saved
- signing readiness reached
- signing freeze created
- signing started
- signed
- finalization started
- PDF generated
- certificate generated
- finalization completed
- finalization failed
- finalization retried
- completed-copy delivery succeeded
- completed-copy delivery failed
- Return to application
- replacement Application created
- link revoked/reissued where supported

Derived attention conditions may include:

- invitation failed
- recipient issue
- link revoked
- merchant blocked
- finalization failed
- completed-copy delivery failed

`docs/application-activity-and-attention-contract.md` owns the Application
Activity contract, combined read-model direction, activity presentation,
non-blocking reliability rule, safe metadata principles, and
retry/correlation boundaries.

## Merchant completed-copy delivery and access

Completion means signed PDF and certificate finalized successfully. Delivery
success is not required for `completed`.

Current runtime provides a protected same-browser signed-PDF download after the
authoritative artifact pair exists. It uses exact completion-link/session
lineage and a purpose-scoped credential/cookie boundary; it is not public
Resume, a raw storage URL, completed-copy email delivery, or a generalized
return-later recovery model. Internal authorized users can access the signed PDF
and certificate through their separate Application artifact boundaries.

Future completed-copy email may include:

- Signed PDF attachment.
- Protected download link.

Internal certificate access is implemented. Future merchant certificate access
and sharing remain policy decisions. Supporting documents are not attached.

Private storage URLs are never exposed. Internal Application URLs are never
exposed. Artifact retention is separate from email-link expiration.

If attachment size or provider behavior prevents attachment:

- Send the protected link when possible.
- Record a delivery warning/failure event.
- Show an internal attention condition.

Future email-delivery failure does not move the signed packet out of
`completed`. Delivery retries must be idempotent and recorded. Generalized
return-later expiration, revocation, and reissue remain separately scoped.

If email attachment delivery is approved later, emailed PDFs become
uncontrolled merchant copies and require an explicit product/security decision.

## Activity/event metadata safety

application activity owns the full persisted event model. For this milestone, event metadata
must remain Application-first and safe.

Allowed when operationally useful:

- Safe actor identity/reference.
- Event category/type.
- Application and related object ids.
- Package.
- Stage/status transition.
- Artifact kind/version.
- Safe filename already approved for display.
- Delivery provider status/category.
- Retry/attempt reference.
- Timestamps.

Never store in generic activity metadata:

- Raw SSN.
- DOB.
- Routing/account number.
- Government ID.
- Raw signature/initial value.
- Raw document content.
- Private storage key.
- Protected download URL.
- Access token.
- Token hash.
- Raw provider payload.
- Secrets.

Do not duplicate checksums into generic event metadata unless a future concrete
operational requirement justifies it. Artifact/finalization records remain the
source of truth for checksums.

## Legacy compatibility

- `signatureRequired = true`: explicitly uses the signed-packet flow only when
  all compatibility gates pass.
- `signatureRequired = false`: no signed-packet lifecycle.
- `signatureRequired = null`: legacy/unspecified; do not infer true or false.
- Existing submitted Full Standard/Fiserv records do not receive retroactive
  signed lifecycle semantics.
- Historical Applications are not backfilled with signer records, owner records,
  `signerIsOwner` relationships, or inferred signer/owner identity links under
  this contract.
- Existing fixtures with `null` remain legacy unless deliberately migrated in
  separately scoped work.

## Activation and hidden-merge plan

Activation:

- New compatible signature-required pilot drafts created through the
  `/applications` entry only.
- The Production switch and stable-local-user-ID allowlist apply only to that
  entry and its draft-creation action.
- Gate on explicit signature requirement and supported capability.
- Merged backend/model work may remain hidden until the product flow is ready.
- Hidden/backend slices must have observable QA and safe internal diagnostics.
- Do not loosen internal/public route boundaries.
- Do not make Packet v2 a dependency.

Target rollback direction:

The current runtime provides creation containment, not a general rollback. The
operator runbook owns the current procedure and escalation rules. In particular,
no current operator control reopens `ready_to_sign`, pauses signing entry, or
recovers an indefinitely pending finalization.

- Disable only the new pilot entry and pilot draft-creation action.
- Preserve existing draft setup, public completion links, merchant completion,
  ceremonies, evidence, artifacts, and events.
- Preserve internal protected artifact access.
- Do not delete or rewrite immutable artifacts.
- Preserve completed-copy access and existing downstream lifecycle behavior.
- Preserve the requirement that future operational recovery must not invalidate
  accepted execution or require merchant re-signing.

Future recovery direction, not current operator procedure:

- `ready_to_sign`: allow support to reopen before signature execution acceptance
  if freeze is invalidated, or pause signing entry until the feature is
  re-enabled.
- `finalizing`: allow internal retry if evidence and frozen inputs remain
  valid, or mark attention for manual recovery without asking the merchant to
  sign again.

## Follow-up ownership

- application lineage and `docs/application-lineage-and-post-sign-correction-contract.md`:
  Application lineage, `continued_from`, `replacement_for`, related record
  presentation, replacement-in-progress, Field Continuity boundary, public
  Continue/Resume vocabulary, and Correct and resend.
- signed-packet operations and
  `docs/application-status-and-signed-packet-operational-contract.md`:
  operational relationship between Application status, signed-packet lifecycle,
  submission, artifact ownership, visibility, and reporting.
- application activity and `docs/application-activity-and-attention-contract.md`:
  Application Activity, meaningful failure history, non-blocking Activity
  reliability, and Attention boundary.
- internal workspace design: internal v0 design consuming this contract plus application lineage, signed-packet operations,
  and application activity.
- merchant form design: merchant v0 design consuming this contract.
- Mapping Workbench: Mapping Workbench design.

Field Continuity UI and implementation are later work. This contract defines
the boundary but does not design or implement value carry-forward.
