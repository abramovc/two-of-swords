# First Usable Packet Data Lifecycle

## Intended Applications API extension

The [Applications API v1 draft](applications-api-v1-contract.md) is the repository
home for proposed machine creation, stable-caller receipts, protected prefill,
full retrieval and explicit eligible unsigned handoff reissue. It is not current
runtime behavior and does not relax the existing public/human rules below.
Application data writes remain create-only for partners; reissue changes access,
not data/pricing. API retries recover the original Application without renewal;
reissue must preserve protected/session lineage and invalidate predecessor access.
Partner UI is inspection-only. Machine/Unassigned compatibility and pre-open
protected authority require implementation before this path can be activated.

## Purpose

This is the current source of truth for First Usable Packet MVP data lifecycle
work. Use it before changing reusable online forms, individual packet links,
public submission sessions, application creation/submission, `autosaveData`,
`draftData`, or sensitive-data records.

This document describes current runtime behavior. It is not a proposal to
change code, schema, migrations, validation, Standard/Fiserv fields, or
sensitive-data behavior.

For Application lineage, related Applications, Application Continue, Correct and
resend, replacement-in-progress, and the public Continue/Resume vocabulary
boundary, use
[`Application Lineage And Post-Sign Correction Contract`](application-lineage-and-post-sign-correction-contract.md).
For the target operational contract between Application status, signature
requirements, signed-packet lifecycle, merchant submission, downstream
finalization, artifact ownership, and follow-up work, use
[`Application Status And Signed-Packet Operational Contract`](application-status-and-signed-packet-operational-contract.md).
For Application Activity, Last Activity separation, meaningful failure history,
and the Attention boundary, use
[`Application Activity And Attention Contract`](application-activity-and-attention-contract.md).
For the v1 signature-required Full Standard signer and owner relationship, use
[`Full Standard Signed Packet Contract`](full-standard-signed-packet-contract.md).

## Canonical Start and Resume

This section controls the canonical v3 entry paths. The reusable-session
description below remains the compatibility contract for v2, markerless and
Standard PreApplication sources. Application lineage/replacement is not part of
canonical Start or Resume.

- Internal `+ New Application` durably creates the Application/setup/pricing
  together. Canonical name-only entry then applies optional signature acquisition
  and ensures its Application-bound intake link before reporting success (829 below).
- A newly configured Full Standard Online Form uses Fiserv v3 pricing. Email
  entry alone writes nothing. Intentional Start locks the source and atomically
  creates one Application, setup, recipient, pricing, completion link, supporting
  packet session and the existing document initialization snapshot.
- A UUID Start-operation receipt is hashed into the existing unique
  organization/external-reference field. Concurrent requests and committed
  response-loss retries recover the same result. It is not merchant identity or
  a Resume selector. There is no slug/email rediscovery.
- The public destination remains `/forms/packet/[token]`. Its existing hashed
  Application-bound completion credential and guards control Resume and writes.
  Source publication controls only new Start. Source edits never refresh a
  started Application's answers, pricing or origin. Revocation/expiry denies
  Resume and guarded delayed mutations; receipt replay cannot renew access.
- Canonical Online snapshots carry `applicationAccessContractVersion: 1` and
  truthful `createdFrom: online_form` provenance with form/version identifiers.
  Application `applicationEntry` records origin; sessions remain supporting
  access/protected-data/history machinery, not a second Application identity.
  Internal origin remains internal. Activity reports public creation as Two of Swords.
- Resume chooses outstanding requirements from current Application answers.
  Cookies aid continuity but cannot select a different Application. Existing
  submitted, completed-copy and signing boundaries remain unchanged.
- Canonical document ownership follows the explicit 740 contract below. Existing
  started session-owned documents, including session document split splits, remain historical
  relationships. Canonical unsigned submission follows 741 below; signature
  acquisition follows 743 below; legacy retirement remains separate. 739 itself introduces no schema migration.

## Immediate internal Application links

Legal Business Name is the only required internal creation input; Add Signature
remains optional. The existing actor/organization-scoped Start receipt recovers
the same Application across partial failure. Creation orchestration ensures the
existing completion link after optional acquisition. Each guarded write retains
its transaction boundary; success requires all requested work, while failure
retains the Application ID and original operation receipt. Issuance serializes on
the Application, reuses the existing grant, and never replaces or renews expired,
revoked, ambiguous or historical access. Eligible existing canonical drafts can
prepare their first link from Overview through this same writer.

Intake-link availability requires canonical foundations and authorized access,
not complete merchant identity or signing/submission readiness. Link snapshots
preserve known recipient prepopulation; unknown recipient data is omitted and
public email starts blank. Intentional public Start stores contact email in the
session for the credential's existing Application. Email is neither a Resume
selector nor verified signer identity, and never replaces an existing recipient.
The existing 739/728 Application lock and exact session relationship govern
cross-device Resume. Ordinary answers remain Application-owned under 737.

Internal/public Owner 1 writers allow partial answers with no recipient row.
Complete explicitly supplied first name, last name and valid email establish the
recipient and primary-signer/Owner 1 relationship atomically with the answer save.
Existing recipient IDs remain stable. Unbound historical recipients or conflicting
relationships fail closed; they are not selected by email or silently replaced.
Partial answers do not become signing authority. Required title, complete intake,
protected values, documents, Review and ceremony affirmations still gate signing
or submission. Stale writes, freeze invalidation, accepted immutable evidence and
prior unsigned-submission history retain their existing protections.

Overview's packet-setup form is retired: Business/Owner editing and guarded link
preparation cover its capabilities. No historical records or snapshots are
rewritten. Existing links, sessions, recipients, unmarked-v3 document ownership,
legacy retirement and completed-copy boundaries retain their contracts.

Browser creation receipts are acknowledged only against the authorized persisted
operation and matching detail. A committed Application with its requested
signature requirement and an issued link can be opened directly, even if access
was subsequently revoked; this acknowledgement grants no renewed access.
Unresolved attempts retain their original operation ID and inputs. A malformed
receipt or failed status check never silently authorizes a fresh Start.

## Online Form Archive

An organization Admin may archive a source Online Form using its existing
`status = archived` and `archived_at` fields. Archive is idempotent, excludes the
form from active browsing, and leaves it inspectable through Archived. It does
not delete or rewrite related Applications, answers, pricing, submissions,
documents, attribution, signing/submission history or internal evidence.

Archive serializes with canonical Start and publication on the source row.
No fresh Start is admitted after archive. Recovery of an already committed
canonical Start receipt remains before source eligibility: it returns only the
original still-valid Application grant, without duplication or access renewal.
Existing canonical Application-bound packet access is independent of source
archival. Publish/Unpublish and stale first-publish cannot reactivate an archive.

legacy completion retirement now retires every legacy source and pre-v3 packet regardless of archive
or Application status: no Start, Resume, submitted confirmation, stale save,
protected completion write, upload or Submit. The prior 755 source-share wrapper
has no remaining caller and is removed. Canonical Start still serializes with
source archive/publication, and its issued packet access stays independent.
Retired URLs fail unavailable before open tracking or session/document writes;
old continuation URLs only redirect to unavailable. Future pursuit creates a new
canonical Application. No records, statuses or credentials are rewritten.

Historical projections, Activity, protected records, document lineage and
completed-copy/artifact readers remain. Session-answer writeback and legacy
Application-ensure/conversion are gone. Application-owned documents do not copy;
unmarked v3 packets retain their existing canonical first-Start document-scope
contract without inferring or backfilling the independent ownership marker.

## Canonical signature acquisition

The unique `application_packet_setups` row remains the signature authority.
`signature_required` changes once from false to true, with paired write-once
`signature_added_at` and `signature_added_by_user_id`. Acquisition serializes on
the Application, revalidates organization/access/lineage and explicit v3 field,
`fiserv_v3` pricing and document-ownership contracts, and fails closed for prior
signing evidence. No Application, answer, document, protected record, provenance,
or completion access is copied or replaced; Online origin remains `online_form`.

Only current `draft`, `in_progress` and `submitted` are eligible. Submitted moves
to `in_progress` for new outstanding work. The exact 741 session occurrence,
submission time, accepted contact, original `review` acknowledgement and
notification history remain unchanged. Fresh acquired signing Review uses
session `signedReview`; it is separate from the existing signing consent ceremony.

Resume projects the live setup requirement into the existing intake/signing
journey. Snapshots capture the acquisition receipt and any prior submission time.
Only this explicit acquired-v3 cohort may retain an earlier unsigned `submittedAt`
when execution records its own later ceremony completion. Original signed
cohorts retain their existing timestamp invariants. Snapshot, execution,
finalization and completed-copy authorities otherwise remain unchanged.

Material writes compare their observed setup/revision/current snapshot authority
after the Application lock, including snapshot activation at the same revision.
Fresh authorized pre-acceptance changes invalidate and can refreeze; accepted
inputs remain immutable. Detail/queue show outstanding versus accepted/completed
signature; Activity retains Merchant submitted and adds stable Signature added.
No backfill, legacy upgrade, arbitrary reopening or post-sign correction is added.

## Canonical document ownership

`applications.draftData.documentRequestOwnershipVersion = 1` identifies
Application-owned requests. Field version, route, session presence and dates do
not identify document ownership. New internal Applications initialize package
rows in their creation transaction. Canonical Online Start initializes source
requirements, including Required/Optional overrides and removal tombstones, into
the new Application in the existing Start transaction. Source edits never refresh
that initialized set.

Only new canonical internal/Online creation establishes this marker. Unmarked
historical Applications retain their existing document contract even at first
Start; v3, route provenance and absence of a session cannot opt them in. Marked
Start never creates session siblings or retargets receipts. Resume, reads and
retries never establish the marker. Initialization failure rolls back with Start,
leaving pre-existing rows unchanged.

Packet access continues to use 739's Application-bound link/session authority.
Requests, rounds and receipts retain their existing durable IDs; sessions can
record access and upload actors without owning the requests. Packet requirements
are active package-default rows; Additional Requests remain document-only.
Supporting documents stay Application-scoped and internal-only. Existing receipts
without a session remain valid evidence for their exact Application request.
Internal upload finalization retains the prepared attempt's persisted authority;
Start cannot replace it with a newly current session.
Invalid canonical document authority renders the existing unavailable state in
merchant intake and cannot produce an empty, ready packet or signing review.
Document-only Submit revalidates the exact resolved grant, round and membership
IDs plus current expiry and receipt readiness under durable locks; it never
reselects a round by recency or submits the Application.

Unmarked historical records retain their session-scope reader/writer behavior.
No read, Start replay, or upload retry reconciles copied rows or the historical
663 receipt/round-item mismatch. Committed receipt/Blob cleanup protection,
signing evidence and the separate packet/document-only access grants remain.


## Canonical unsigned submission

The existing unique `public_submission_sessions.converted_application_id`
relationship and non-null original `submitted_at` record accepted submission.
The occurrence identity is the exact session ID; the merchant participant is
represented by that session's accepted first name, last name and email. No new
event store, schema change, historical inference or backfill is used.

The submit action authenticates the Application-bound completion credential.
Acceptance locks the Application first, then uses a fresh transaction statement
to lock/revalidate link, session and setup, exact organization/lineage and
contract pairing, access expiry/revocation, archive and unsigned/signing
authority. An already accepted occurrence returns before current readiness or
Review checks. Otherwise the locked 737 Application answers are checked through
735 completion validation, protected Owner/Bank presence is checked in the
transaction, and 740 document readiness supplies its existing Required,
Optional, removed, zero-required and invalid-authority semantics.

Acceptance atomically stores original time, Application binding, accepted
contact and Review acknowledgement, and the permitted operational transition.
The session also retains a one-time safe ordinary-answer snapshot for historical
confirmation; it never becomes the current-answer source. Current ordinary
answers continue to come from the Application. Success is returned after commit.

Existing 576 public ordinary/protected/upload guards continue to serialize on
the Application and reject delayed writes. Internal ordinary edits also compare
the occurrence ID captured when editing began. Canonical requirement edits
compare the occurrence seen before their lock. A write crossing acceptance loses;
a later authorized internal workflow is not permanently frozen by submission.

Replay returns the original ID, time, contact and acknowledgement without
rewriting status or inserting Activity. Public retrieval still requires valid
access. Detail and Activity can retain history independently of current public
access and current requirements. Notification uses the existing post-commit
marker: only an absent marker can initiate recovery; existing sent, pending,
failed and skipped markers suppress another send. Manual Submitted without an
accepted occurrence cannot consume that marker.

The sections below retain historical v2, markerless, Standard, reusable and
signed behavior where their scope differs. 702's legacy reusable exposure stays
deferred; canonical Online Start now reaches the same guarded packet acceptance.
Signature acquisition is the separate 743 contract above. Reopening, post-sign
correction and generalized event or notification recovery architecture remain out of scope.

## Current Source-of-Truth Summary

- Application Status is the internal status dropdown. Lifecycle Stage is
  separate and describes public/merchant completion progress.
- Reusable online forms are reusable source/config records. A visitor starts
  with a `public_submission_sessions` row, not a merchant or application row.
- Reusable online form email capture creates or ensures an in-progress
  `applications` row for the public session. Submit updates that application to
  submitted and records `public_submission_sessions.convertedApplicationId`.
- Individual packets are application-backed up front. Internal packet creation
  creates the `applications` row, packet setup, recipient, pricing when needed,
  and a one-off `individual_packet_completion_links` row.
- Current individual packet runtime may use recipient/signer and owner-shaped
  autosave values as setup or prefill data. For the v1 signature-required Full
  Standard pilot, Owner 1 is the signer and `application_recipients` is the
  authoritative persisted signing identity. Storage retains future capacity for
  additional owners or signer/owner separation, but current setup does not
  expose either capability.
- Individual packet public Start creates a `public_submission_sessions` row tied
  to the existing completion link and source application. Submit updates the
  existing application rather than treating the link as a reusable public
  source.
- Normal public form progress lives in
  `public_submission_sessions.autosaveData` while the merchant is completing
  the form.
- Submitted normal packet data is mapped into `applications.draftData`.
- Raw sensitive values must not live in generic autosave or draft JSON. Bank
  values use `public_submission_bank_accounts`; owner identity DOB/SSN values
  use `public_submission_owner_identity_records`.
- Internal Application review surfaces conceptually combine application setup,
  application draft data, public session autosave/submission state, documents,
  Bank summaries, and Owner Identity summaries.
- Sensitive Data Reveal is a separate protected server operation. It reads
  current protected records only after its own authorization, eligibility,
  lineage, authentication, and audit gates; it is not an ordinary Application
  page loader and does not collapse raw values into Application draft data.
- For known package applications, package identity controls the internal field
  layout. Standard PreApplication and Fiserv should render package-defined
  rows in view and edit mode even when package data is blank.
- Generic fallback rows are only a last-resort display path for unknown or
  unmapped legacy records. Empty `applications.draftData` or empty
  `public_submission_sessions.autosaveData` is not a reason to show generic
  rows for a known package.

## Package Field Rendering

Known package applications must use their package contracts for internal
Application detail layout:

1. Standard PreApplication uses Standard package-defined Business, Owners,
   Processing, Bank/Documents, Review, and Admin rows where applicable.
2. Fiserv uses Fiserv package-defined Business, Owners, Processing, Bank,
   Documents, Pricing, Review, and Admin rows where applicable.
3. Data presence controls only whether those rows show values. Missing values
   should render as empty package fields, `Not filled yet`, or the current
   package-specific blank state.
4. Edit mode should render package-defined editable controls for normal fields.
5. Generic fallback rows should remain read-only last-resort support for
   unknown, unmapped, or legacy records that cannot be confidently mapped to a
   known package.

Do not use generic fallback rows as the normal display or edit mode for a
known package just because `applications.draftData`, linked public
`autosaveData`, or both are empty.

## Effective Draft Hierarchy

Internal Application detail may need an effective package draft rather than a
literal read from one JSON column.

For known package applications, use this display/edit source order:

1. Meaningful `applications.draftData`.
2. Meaningful linked reusable `public_submission_sessions.autosaveData`.
3. An empty package draft shape.
4. Generic fallback rows only for unknown or unmapped legacy records.

The empty package draft shape exists so the internal page can still show the
correct package row set before a merchant has filled values or before autosave
has been converted into application draft data.

## Current Full Standard v3 Answers

For field contract `3`, `applications.draft_data` owns current ordinary answers.
Internal and merchant reads use that Application document directly. Canonical
reads never blank-fill from session autosave or reconcile/write either document.
The existing public `autosaveData` response property is a safe transport
projection of Application answers, plus session Review acknowledgement; it is
not the persisted session answer document.

Internal and public editors submit the safe snapshot they actually read. The
server rejects stale snapshots before mutation, then compares the captured
Application document again under the existing Application lock. A stale editor
must reload/retry; there is no automatic merge or timestamp winner. Omitted
fields survive partial saves; explicit clears, false and zero are values.
Ordinary normalization and partial-save validation use the v3 field contract v3 contract.
Owner 1 edits preserve the primary-recipient coupling. Bank and Owner Identity
still use their specialized boundaries, and cannot enter ordinary JSON.

`application_pricing` remains the versioned pricing authority. A v3 pricing
editor must supply the pricing document it read; stale pricing writes fail
without mutation. Current v3 public pricing does not fall back to a session
snapshot. Completion and signing freeze consume Application answers; completion
may record Review acknowledgement in the session but cannot re-import obsolete
session answers. Accepted signed evidence, frozen snapshots and artifacts retain
their existing immutable boundaries.

Sessions retain access, token/cookie, expiry, lineage, status, Review and history
responsibilities. New v3 sessions carry the contract marker, not an answer copy;
ordinary v3 saves do not update persisted session answers. Existing historical
session JSON is preserved. The draft/autosave precedence and reconciliation rules
below continue to describe v2, markerless and Standard PreApplication behavior.
No historical records are migrated or reconciled. Before activation, repeat the
bounded read-only v3 Production preflight if new unfinished work has appeared;
stop on a material conflict rather than selecting a winner.

## Full Standard Field-Contract Version Authority

The current Full Standard draft writer
(`modules/applications/full-standard-draft-write.ts`) uses field contract `3`
and pricing contract `fiserv_v3`, selected by
`modules/applications/current-full-standard-contract.ts`. Compatibility
creation paths, including `/applications/new` and reusable Full Standard
sessions, still stamp field version `2`. Existing records retain their explicit
contract. Markerless records retain the historical Processing contract and are
never reclassified from their dates or percentage values. The field marker
lives in normal JSON; v3 field contract introduced neither a new persisted discriminator
nor a historical migration or change in current-answer persistence.

The earliest durable merchant-specific boundary owns activation:

- The `/applications` Full Standard draft writer stamps field `3` immediately;
  the compatibility `/applications/new` writer stamps field `2`.
- A new reusable Full Standard session stamps field `2` in its form snapshot
  and autosave; the Application created at email capture inherits that version.
- Application Detail completion links inherit the source Application version
  into their setup snapshot.

Before an Application exists, the session form snapshot is authoritative and
autosave is its mirror. Once an Application exists,
`applications.draftData.fiservApplicationFieldContractVersion` is authoritative
for the field contract; completion-link setup snapshots, session form snapshots,
and autosave are lineage mirrors. A present unsupported
version or disagreement between applicable authorities and mirrors fails
closed for save, submit, signing freeze, and active-snapshot compatibility.
Blank-field reconciliation may merge values only after this version check and
must not change the contract version.

## Lifecycle A - Reusable Online Form

1. Internal setup creates an `online_application_forms` source/config record.
   The form stores package, processor target, pricing, public title, slug,
   UTM defaults, assigned agent, status, and version.
2. A merchant opens `/forms/[slug]`. The published form is loaded, but no
   merchant or application is created just by opening the page.
3. Public Start creates a `public_submission_sessions` row with
   `sourceType = evergreen_online_form`, `onlineApplicationFormId`, a hashed
   session token, form snapshot, UTM/referrer/embed attribution, and initial
   `autosaveData`. New Full Standard sessions stamp version `2` in both JSON
   mirrors even when no merchant answer has been entered.
4. Email capture updates the session email/status. For current First Usable
   Packet behavior, email capture also ensures an in-progress `applications`
   row exists for the reusable public session, copies the session field-contract
   version into its draft, and stores that id on
   `public_submission_sessions.convertedApplicationId`.
5. Business, Owner, Processing, and other normal public steps save
   non-sensitive progress to `public_submission_sessions.autosaveData`.
6. Bank and Owner Identity sensitive values bypass normal autosave JSON and save
   into sensitive-data records keyed to the public submission session.
7. Public Review reads normal autosave data plus safe Bank/Owner Identity
   summaries and document receipt/status summaries.
8. Submit validates completion, adds safe review acknowledgement metadata to
   `autosaveData.review`, maps normal packet data into `applications.draftData`,
   marks the public session `submitted`, sets `submittedAt`, and leaves
   `convertedApplicationId` pointing at the submitted internal application.
9. Source attribution remains available through the session/form linkage:
   `onlineApplicationFormId`, `formSnapshot`, UTM/referrer/embed fields, and the
   converted application relationship.

While a reusable public session is in progress,
`public_submission_sessions.autosaveData` is the merchant-facing source of
truth for normal non-sensitive form values. `applications.draftData` is the
internal application draft surface. Internal Application detail can derive an
effective package draft from autosave when draft data is empty so reviewers see
the correct package-shaped application, but that display derivation should not
mutate records by itself.

## Lifecycle B - Individual Packet

1. Internal setup starts at `/applications/new`.
2. For the current Standard and Fiserv quick-send paths, internal creation
   creates an `applications` row up front. The row starts as `draft` with
   packet setup data in related records and package-shaped initial
   `applications.draftData`.
3. Internal creation also creates related packet foundation records:
   `application_packet_setups`, `application_recipients`, Fiserv
   `application_pricing` when applicable, and an
   `individual_packet_completion_links` row.
4. The one-off public packet URL uses `/forms/packet/[token]`. The completion
   link points to the existing source application through
   `individual_packet_completion_links.applicationId`.
5. Public Start first resolves all sessions in the source Application lineage
   under an Application-row lock. A unique eligible unfinished session resumes,
   including without a browser cookie; conflicting history fails closed. Only
   genuinely absent session history permits creation. Creation and initial
   document requests commit together, and a retry after a lost response reuses
   the committed session. A newly created `public_submission_sessions` row has
   `sourceType = individual_packet`, `individualPacketCompletionLinkId`,
   setup snapshot data, prefilled safe autosave data from setup/application
   draft where allowed, and a hashed public session token.
6. If the completion link has a source application, Start moves a draft
   application to `in_progress`.
7. Merchant completion saves normal progress to
   `public_submission_sessions.autosaveData` and sensitive values to the Bank
   or Owner Identity boundary records.
8. Completion behavior is path-specific. Markerless historical, reusable,
   non-Fiserv, and other ineligible flows retain their existing behavior. For
   the exact Full Standard `applications_detail` cohort:
   - Unsigned completion maps normal public data into the existing
     `applications.draftData`, marks the Application and session `submitted`,
     sets `submittedAt`, records the Application in `convertedApplicationId`,
     and uses the submitted confirmation flow.
   - Signed completion maps the completed Application data and enters the
     dedicated signed Review and execution flow. Accepted execution, durable
     submission, authoritative finalization, and completed artifacts remain
     governed by the signed-packet contracts rather than normal unsigned submit
     behavior.
9. The signed source Application is established through the trusted completion
   link, public session, organization, and Application relationship—not through
   `convertedApplicationId`. The signed Review flow uses that relationship when
   freezing signing inputs and carrying the Application through execution and
   finalization.
10. The Application remains the durable operational object during signed
    pre-submission Review and after later submission. Public session, protected
    values, documents, and signing records remain supporting sources.

Individual packets are application-backed earlier than reusable forms. Public
packet sessions may reconcile blank public autosave fields from
`applications.draftData` where it is safe to do so, but merchant-entered
nonblank autosave values should not be silently overwritten.

Individual Packet loaders and internal Application detail must not choose
between historical sibling sessions by newest, status or completeness. Saved
progress remains session-owned. Packet autosave writes reject stale whole-object
snapshots so overlapping saves cannot erase unrelated newer answers. This does
not introduce collaborative editing, new credentials, schema or changes to
`convertedApplicationId`. Completed-copy access remains unchanged.

## Sync Direction And Conflict Rule

Public autosave is the merchant-facing progress layer. Internal draft is the
internal application draft layer. When those layers overlap:

- Blank public autosave fields may be filled from internal draft values when
  the merge is package-aware and safe.
- Nonblank merchant-entered autosave values must not be silently overwritten by
  internal edits.
- Internal edits made while a reusable public session is active should not
  automatically override merchant-entered public values unless a future
  explicit conflict/override model is built.
- Autosave-to-draft conversion on submit should preserve merchant-entered
  public progress according to the package submit mapping.
- Any future bidirectional sync or override UI needs its own product rules,
  conflict display, audit expectations, and QA plan.

## Data Ownership Matrix

| Stage | Primary record/table | Data stored | Data not stored here | Who writes it | Who reads it | Notes / guardrails |
| --- | --- | --- | --- | --- | --- | --- |
| Reusable form setup | `online_application_forms` | Reusable source/config: slug, public title, package, processor target, pricing config, assigned agent, UTM defaults, status, version | Merchant-specific answers, raw sensitive values, submitted application state | Internal online form setup actions | `/online-forms`, `/online-forms/[id]`, `/forms/[slug]` | This is not a merchant application. Opening a public form should not create merchant records. |
| Individual packet setup | `applications`, `application_packet_setups`, `application_recipients`, `application_pricing`, `individual_packet_completion_links` | Application-backed packet foundation, recipient, package, pricing when applicable, setup snapshot, public packet token hash | Merchant-entered sensitive values; reusable online form source config | `/applications/new` actions or the `/applications` Full Standard pilot creation action | Internal application pages, `/forms/packet/[token]` lookup | Individual packets are application-backed up front. In the signed v1 pilot, Owner 1 is the signer; current setup does not expose owner count or signer/owner separation. |
| Public session start | `public_submission_sessions` | Source type, source link id, hashed session token, cookie-bound session continuity, form/setup snapshot, UTM/referrer/embed fields, initial autosave | Raw session token, merchant records, raw sensitive values | `createPublicSubmissionSession` | Public shell/routes, submit actions, internal review via converted/source application relationship | Raw token stays cookie-only; DB stores token hash. |
| Email capture | `public_submission_sessions`; reusable flows may also ensure `applications` | Email/status. Reusable forms can create or ensure in-progress application and set `convertedApplicationId` | Sensitive values | `capturePublicSubmissionSessionEmail` | Public shell/resume, internal application list/review after application exists | This is a key current-runtime distinction from older public-session-first docs. |
| Public normal autosave | `public_submission_sessions.autosaveData` | Non-sensitive Business, Owner basic contact/role, Processing, safe review acknowledgement metadata, package-shaped public progress | Raw DOB, SSN, bank account/routing, raw documents, raw sensitive values | Public step save actions | Public Review/Submit, draft mapping helpers, internal review context | Treat this as progress data, not the permanent sensitive store. |
| Public sensitive Bank save | `public_submission_bank_accounts` | Encrypted Bank payload and masked summary: bank name, account type, account/routing endings, saved timestamp | Raw account/routing in autosave or draft JSON | Bank sensitive save action | Public Review, internal Application Bank tab/rows | Replacement is from scratch; UI displays masked summaries only. |
| Public sensitive Owner Identity save | `public_submission_owner_identity_records` | Field-level encrypted Owner Identity payloads and safe summaries for DOB/SSN | Raw DOB/SSN in autosave or draft JSON; combined coupled DOB/SSN payloads | Owner Identity sensitive save actions and secure internal replacement actions | Public Review, internal Application Owners tab/rows | Fiserv DOB uses presence-only summaries. Fiserv SSN uses last-four only. |
| Public documents | Public document tables/storage and document request rows | Document request status, upload receipt/file metadata, storage references | Raw document files in autosave JSON or draft JSON | Public document upload/request actions | Public Review, internal document surfaces | Use safe file/status summaries; do not store files in Postgres JSON. |
| Unsigned submit/convert | `public_submission_sessions`, `applications`, setup/recipient/pricing records | Session submitted state, submitted timestamp, converted application id, Application status, submitted normal `draftData`, setup/recipient/pricing updates | Raw sensitive values in `draftData`; placeholder Merchant creation | `submitPublicSubmissionSession` and Application conversion helpers | Internal Application review/list, continuation links | Reusable and eligible unsigned flows retain normal submission behavior. Unsigned `applications_detail` Full Standard completion submits the existing source Application. |
| Signed Review handoff | `applications`, `individual_packet_completion_links`, `public_submission_sessions` | Completed normal Application data, Review acknowledgment, trusted source linkage, signed Review/execution lifecycle | Raw protected values in normal Application data; unsigned-submit semantics | Guarded Full Standard Review and execution writers | `/forms/packet/[token]/review` and signed execution/finalization services | Exact signed `applications_detail` cohort only. The completion-link/session/Application binding identifies the source and supports the shipped freeze and execution flow. |
| Signing-input revision and freeze | `applications.signingInputRevision`, `application_signing_input_snapshots`, `application_signing_input_snapshot_protected_values`, private Blob storage | Revision, ordinary signable values, encrypted snapshot-specific protected values, source/signer/pricing/template/mapping/signed-Review provenance, populated signable-PDF checksum and private object identity | Raw protected values in ordinary values or provenance; PDF bytes/private Blob keys in client results; final signed artifact | Trusted server-side freeze and invalidation operations | Guarded Review, execution, and finalization services | Material changes invalidate the active snapshot. Safe ordinary callers receive only an id/revision/status reference. Snapshot protected values are not a Sensitive Data Reveal source or fallback. |
| Submitted internal review | `applications` plus related public session and sensitive summary records | Operational review rows from application setup, draft data, public session data, documents, Bank summaries, Owner Identity summaries | Raw DOB, SSN, routing, account number, raw documents | Page data loaders and internal replacement actions | Internal users | Ordinary internal review uses safe summaries only for sensitive values. Sensitive Data Reveal is a separate guarded operation. |
| Sensitive Data Reveal | Existing `public_submission_owner_identity_records` and `public_submission_bank_accounts`; `application_sensitive_data_access_events` for security evidence | Current protected DOB, SSN, routing, and account values where applicable and saved; safe access metadata | Raw values in `autosaveData`, `draftData`, signing snapshots for reveal, ordinary page props, Activity text, or another reveal store | Dedicated guarded Application-level reveal operation | Explicitly authorized internal user through modal-local state | Requires exact protected-session authority and audit commit before release. Current protected fields apply to Fiserv/Full Standard; Standard is not applicable. |
| Merchant record | `merchants` | Existing shared merchant identity when explicitly created/linked | Public-session progress by default; placeholder merchants | Internal app flows only when scoped | Merchant/application surfaces | Do not create placeholder Merchants just to satisfy future lifecycle assumptions. |

## Normal Data vs Sensitive Data

Normal public form data can live in `public_submission_sessions.autosaveData`
while the public form is in progress and can be mapped into
`applications.draftData` at submission. Current normal data includes business
identity/profile fields, business address, owner basic contact/title/ownership
fields, processing profile values, and safe review acknowledgement metadata.

EIN is business-sensitive but may appear in normal packet JSON for the current
MVP when it is part of the approved packet flow. It should still be kept out of
logs, analytics, debug panels, broad props, and screenshots when practical.
Business start date and products/services description are normal non-sensitive
business-profile data and may remain in normal public autosave and Application
draft data.

Sensitive protected values must not live in normal autosave or draft JSON:

- Bank account number.
- Routing number.
- DOB.
- SSN.
- Government ID.
- Raw document files or payloads.
- Raw sensitive values of any kind.

Current sensitive boundaries:

- Bank routing/account values save to `public_submission_bank_accounts`.
- Fiserv DOB saves to `public_submission_owner_identity_records`.
- Fiserv SSN saves to `public_submission_owner_identity_records`.
- DOB displays presence-only, for example `Date of birth saved`.
- SSN displays last-four only, for example `SSN ending in 1234`.
- Bank displays masked summaries only, for example account/routing endings.

Personal/home address posture remains a separate product/security decision.
Do not change it as part of lifecycle documentation or unrelated packet work.

See [Sensitive Data Boundaries](sensitive-data-boundaries.md) before changing
Bank, Owner Identity, documents/files, government ID, personal/home address, or
other sensitive-data behavior. Do not copy raw sensitive values through generic
draft/autosave JSON while reconciling public sessions and internal drafts.

## Application Review Data Sources

Internal Application review is not sourced from one table. Conceptually it
combines:

- `applications`: durable application id, organization, status, product type,
  processor target, external reference, normal `draftData`, and signing-input
  revision. The Application remains operationally authoritative while signed
  Review is still pre-submission.
- `application_packet_setups`: package, assigned agent, signature setting.
- `application_recipients`: recipient/signer rows for individual packets and
  submitted public recipients when available.
- `application_pricing`: Fiserv pricing setup or submitted pricing snapshot.
- `public_submission_sessions`: source session, lifecycle status, email, source
  type, form/setup snapshot, attribution, autosave progress, submitted facts
  when applicable, and `convertedApplicationId` when applicable.
- `online_application_forms`: reusable source/config when the application came
  from `/forms/[slug]`.
- `individual_packet_completion_links`: one-off packet source link and setup
  snapshot when the application came from `/forms/packet/[token]`.
- `public_submission_bank_accounts`: Bank masked summaries and encrypted Bank
  payload boundary.
- `public_submission_owner_identity_records`: DOB/SSN masked summaries and
  encrypted Owner Identity payload boundary.
- Document request/upload records: requested document status, uploads, safe
  filenames/receipt state, and download surfaces.
- Signing-input snapshot records: current revision, exact provenance, ordinary
  values, encrypted snapshot-specific protected values, and private populated
  signable-PDF identity for an eligible signed Application.

Internal Review should treat the Application as the operational work item both
during signed pre-submission Review and after submission. It must not collapse
sensitive summary or snapshot-protected records into raw normal draft JSON.

Sensitive Data Reveal does not use the ordinary Application presentation or
session-selection heuristic as authority. It considers direct converted and
indirect individual-packet completion-link lineage together and requires one
consistent candidate. A direct conversion never outranks an indirect sibling.
Ambiguity, contradictory lineage, or
cross-organization inconsistency fails closed. The operation reads the existing
current protected records after that resolution and never uses signing-snapshot
protected values as reveal authority, source, or fallback.

## Continuation And Milestones

These are Lifecycle Stage values, not Application Status values.

Reusable online form lifecycle and individual packet lifecycle use different
milestone language because their source-of-truth events differ.

Reusable online form continuation progress should use:

1. Link Available.
2. Progress Saved.
3. Submitted.

`Progress Saved` means a reusable public session exists with meaningful saved
session activity or progress. It should not depend only on a continuation link
opened timestamp, and it should not imply the merchant is currently live on the
form.

Legacy and unsigned individual packet lifecycle can keep:

1. Link available.
2. Opened.
3. In progress.
4. Submitted.

The exact signed `applications_detail` Full Standard branch completes its
Application-data phase at `In progress` and hands off to Review before
submission. The current supported journey then continues through functional
Review/Pricing, signing-input freeze, accepted execution, durable submission,
and authoritative finalization. Terms such as `ready_to_sign`, `finalizing`,
and `completed` describe the conceptual signed lifecycle; no persisted
signed-packet-stage field currently records them.

For individual packets, `Opened` can represent the one-off packet link being
opened. For reusable sessions, continuation-opened timestamps may still be
shown as detail, but they are not the required first milestone for merchant
progress.

## Current Runtime Truth vs Future Direction

Some older docs intentionally describe future or conceptual lifecycle direction.
For First Usable Packet MVP work, use this document as the current runtime
source of truth.

Important current-vs-older-doc distinctions:

- Older public-session-first language is still directionally true for reusable
  online forms at initial Start, but reusable email capture and submit can now
  create/update an application for the public session.
- Older language that says individual packet link creation should not create
  normal Application records has been superseded for current Standard/Fiserv
  First Usable Packet behavior. Individual packets are application-backed up
  front.
- Older sensitive-data posture docs are still authoritative for storage and
  masking principles, but their lifecycle wording should defer to this document
  for current application/session ownership.
- Generic historical Application snapshots, future merchant profile reuse,
  cross-product reuse, OTP/magic-link resume, processor submission, and
  boarding automation remain future work unless separately scoped. The
  supported Full Standard path implements signing-input snapshots, accepted
  execution, and authoritative final artifacts; those snapshots are not
  generic historical Application snapshots.
- Merchant signature execution and authoritative finalization remain separate
  from Application Status and public-session completion. The Fiserv ceremony
  contract lives in
  [Fiserv Self-Managed Signing Ceremony](fiserv-self-managed-signing-ceremony.md);
  the v1 activation, freeze, execution, finalization, completed-copy delivery, and
  rollback contract lives in
  [Full Standard Signed Packet Contract](full-standard-signed-packet-contract.md).
  The target signature-required Application submission boundary lives in
  [Application Status And Signed-Packet Operational Contract](application-status-and-signed-packet-operational-contract.md).
  Full Standard Application follow-on work should consume those contracts
  without rewriting this current runtime lifecycle.
- Future related-Application presentation and post-sign replacement behavior
  should consume
  [Application Lineage And Post-Sign Correction Contract](application-lineage-and-post-sign-correction-contract.md).
  Public continuation/resume links preserve the same session/Application and do
  not create lineage.

Do not delete older future-looking docs just because they describe planned
states. Add pointer notes or update specific stale assertions when a scoped
issue asks for it.

## Guardrails For Future Packet Work

- Canonical Fiserv Individual Packet document scope follows
  [Public Link Contracts](public-link-contracts.md#full-form-document-upload-vs-document-only-upload).
  For marked canonical work, retain Application-owned rows and their persisted
  requirement/removal decisions through Start. Unmarked historical session
  initialization retains its compatibility path. Do not reseed removed requests
  or repair historical rows/uploads.

- Preserve internal route auth. Do not expose authenticated application routes
  through public form work.
- Do not create placeholder Merchants just to satisfy future lifecycle
  assumptions.
- Do not store sensitive public-form values in generic autosave JSON or draft
  JSON.
- Do not silently reuse or resubmit merchant data without confirmation.
- Do not loosen internal/public route boundaries.
- Do not implement underwriting, risk scoring, approval/denial decisioning,
  processor submission, boarding automation, or new signing/artifact-delivery
  behavior unless separately scoped. Preserve the implemented signed Full
  Standard freeze, execution, finalization, and protected completed-copy
  boundaries.
- Do not clean up old test data as part of lifecycle documentation or lifecycle
  behavior work.
- Keep reusable online forms and individual packets explicit. They share public
  completion components, but their source-of-truth lifecycle differs.
- Treat `applications.draftData` as normal submitted/review data only. Sensitive
  summaries may be displayed, but raw sensitive values belong in their boundary
  records.
- When changing routes, screens, forms, package row rendering, continuation
  resume, lifecycle display, or internal Application detail behavior, use
  [QA Process](qa-process.md) Profile 2.
- When changing server actions, submitted forms, autosave/draft sync, lifecycle
  state, application conversion, or other UI-driven mutations, use
  [QA Process](qa-process.md) Profile 3. Do not treat static checks as a
  substitute for browser or DB side-effect QA.
- Use Profile 4 if schema, migration, storage, auth, environment, or other
  production-sensitive behavior changes.

## QA Checklist For Data-Flow Changes

Data-flow and source-of-truth changes should prove the specific package and
path they affect. The usual checklist is:

- Public form start creates only the expected session/application records for
  that flow.
- Public autosave writes expected normal values to
  `public_submission_sessions.autosaveData`.
- Internal `/applications/[id]` list/detail display renders known package rows,
  not generic fallback rows, for Standard PreApplication and Fiserv.
- Internal edit mode saves only through intended actions and does not mutate
  public autosave unless that sync is explicitly scoped.
- Continuation/resume preserves merchant-facing autosave values.
- Unsigned and legacy submits map normal autosave and reach only their expected
  submitted state. For exact signed `applications_detail`, Application-data
  completion persists normal Application data, remains `in_progress`, keeps
  `submittedAt`/`convertedApplicationId` null, emits no submitted notification,
  and routes to `/review`; end-to-end QA must then prove functional
  Review/freeze, accepted execution, durable Application/session submission,
  authoritative finalization, and the current protected completed-copy path.
- Sensitive summaries still come from protected boundary records, and raw DOB,
  SSN, routing/account, government ID, documents/files, and similar values are
  not copied into generic JSON.
- Signed freeze QA proves one current snapshot, expected encrypted protected
  rows, private object ownership/checksum, stale-resolution failure, safe retry
  and cleanup, and zero scoped database/Blob residue.
- Sensitive Data Reveal QA separately proves authorization, exact lineage,
  current protected-record use, finalized-artifact ineligibility, audit before
  release, and continued absence of raw values from ordinary review data.

## Related Docs

- [Standard/Fiserv public field ownership map](standard-fiserv-public-field-ownership-map.md)
- [Fiserv self-managed signing ceremony](fiserv-self-managed-signing-ceremony.md)
- [Sensitive data boundaries](sensitive-data-boundaries.md)
- [Public form sensitive data posture](public-form-sensitive-data-posture.md)
- [Online forms implementation sequence](online-forms-implementation-sequence.md)
- [QA process](qa-process.md)
