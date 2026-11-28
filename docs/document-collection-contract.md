# Document Collection Contract

## 1. Purpose and status

This document is the source of truth for future first-class Documents work in
Two of Swords. It defines the product, data, storage, public-route, and safety
contract for document collection while `/documents` and `/documents/[id]`
remain future work and `/forms/documents/[token]` exists as document-only
upload.

This contract guides:

- document operations queue: `/documents` internal document operations queue.
- document workspace: `/documents/[id]` internal document workspace.
- document form shell: public forms shell alignment for document-only upload.
- public document upload: `/forms/documents/[token]` public upload-only route.

For post-submission follow-up on signed Applications, also use
`docs/application-status-and-signed-packet-operational-contract.md`.
Post-submission document requests, `needs_information`, and processor
follow-ups do not mutate the original authoritative signed packet unless a
later, separately approved material correction or supplemental signing contract
requires it.

This document does not authorize runtime code changes, schema changes,
migrations, uploads, storage changes, public route changes, destructive cleanup,
or production data changes by itself. Future implementation stories must still
follow `docs/codex-rules.md`, `docs/qa-process.md`,
`docs/v0-implementation-rules.md`, `docs/sensitive-data-boundaries.md`, and
`docs/public-form-sensitive-data-posture.md`.

Current document rows and uploaded files in Production and NonProd are assumed
to be test or non-customer data for this planning cycle. Future implementation
may reset, delete, ignore, or backfill current test document records only with
explicit approval in the implementation story. document collection contract does not authorize that
cleanup.

## 2. Product terms

Document collection bundle
: The durable internal work item for collecting, reviewing, and managing a set
  of requested and supporting documents for an Application, and optionally a
  linked Merchant. `/documents` should show one row per collection bundle.

Document request or requirement row
: A row that says "we need this item." It can be package-seeded, agent-added,
  public-visible, or internal-only depending on its source and visibility.

Uploaded document or file record
: A database metadata record for one uploaded file. It references private file
  storage and stores safe metadata such as filename, MIME type, size, checksum,
  status, upload actor, and timestamps.

Supporting or internal document
: An internal-only uploaded document that supports review, underwriting
  context, processor correspondence, signed agreements, or internal notes. It
  is not a merchant-facing request.

Public-visible requested document
: A request row intentionally exposed to a merchant on a public document upload
  surface. It should show only the request label, requirement status, upload
  state, safe helper copy, and safe uploaded-file summaries.

Application completion link
: The full application or packet completion route, usually
  `/forms/packet/[token]` or an equivalent public completion/continuation link.
  It is the primary path for completing an Application or packet.

Document-only upload link
: The `/forms/documents/[token]` route. It is used only for uploading requested
  documents and must not be described as completing or submitting an
  Application.

Documents workspace
: The authenticated internal document management surface, centered on
  `/documents` and `/documents/[id]`. It owns document request management once
  Documents becomes first-class.

## 3. Current runtime facts

Production already has document primitives, but it does not yet have a
first-class document collection bundle model.

Current implemented pieces:

- `document_request_rows` stores requested/supporting document rows scoped to
  online forms, Applications, or public submission sessions.
- `public_submission_documents` stores uploaded-file metadata and private
  storage references.
- Private Vercel Blob storage is used for document file bytes.
- Package-seeded request rows are created from package policy where requested
  documents are visible for the package.
- Application detail currently owns document editing, upload, supporting
  document upload, individual download, and download-all behavior.
- Public full form/packet flows currently have document steps under
  `/forms/[slug]/documents` and `/forms/packet/[token]/documents`.
- `/forms/documents/[token]` currently exists for document-only upload. It is
  separate from `/forms/continue/[token]` public Resume, the current protected
  same-browser completed-copy download, and any future generalized return-later
  completed-copy flow.

Current missing pieces:

- No production `/documents` route.
- No production `/documents/[id]` route.
- No first-class `document_collections` table or equivalent bundle owner.
- First-class Documents still needs a durable collection owner and broader
  internal workspace integration.

Current document data is test/non-customer data for this planning cycle. Future
implementation should not over-engineer a complex historical migration solely
to preserve those rows. Any destructive cleanup still requires explicit
approval and implementation-story QA.

## 4. v0 reference behavior

The v0 source bundle is the design and structure reference for future
Documents stories.

`/documents` list/work queue:

- One row per document collection bundle.
- Product chip in the first column.
- Merchant and Application context.
- Collection rollup status.
- Package/source column.
- Document-only last activity.
- Owner.
- Dynamic next action.
- Ellipsis menu.
- Expandable document strip/sub-row with required, requested, and supporting
  document groups.

`/documents/[id]` internal document workspace:

- Bundle header and status.
- Summary cards.
- Required/requested documents.
- Ad hoc/additional request affordances.
- Merchant-facing request panel.
- Public upload link.
- Supporting/internal documents.
- Activity timeline.
- Download individual and download all.
- Related Application link.
- Related Merchant context when present.

`/forms/documents/[token]` public upload-only route:

- Public form shell.
- Requested documents only.
- Upload/re-upload controls.
- Active, submitted, expired, and invalid states.
- No authenticated internal shell.
- No internal notes, supporting/internal documents, activity timeline, storage
  keys, or full Application review data.

## 5. Surface ownership

`/documents`
: Internal document operations queue. It displays one row per collection
  bundle, not one row per request row and not one row per file.

`/documents/[id]`
: Source of truth for document request management. It owns requested docs,
  ad hoc/additional requested docs, post-submission requested docs,
  supporting/internal docs, review/download/follow-up, and the document-only
  public upload link.

`/applications/[id]`
: Shows document summary/context and links to the Documents workspace. Once
  Documents is first-class, Application detail should not duplicate ongoing
  document editing or request management.

`/merchants/[id]`
: Shows document summary/context and links to the Documents workspace. Merchant
  detail should not become the document editor.

`/forms/documents/[token]`
: Public upload-only route. It is scoped to requested documents and must not
  expose internal notes, supporting documents, internal activity, storage keys,
  or full Application review data.

Application detail and Merchant detail should not duplicate document
editing/request-management once Documents is first-class. They can retain
summaries, status counts, and shortcuts, but `/documents/[id]` owns the
operational workflow.

## 6. Document collection bundle contract

A document collection bundle is the parent operating record for document work.
It should capture or derive:

- Organization.
- Related Application.
- Related Merchant when the Application is promoted or linked.
- Product/productType from the related Application.
- Package from Application packet setup or source context.
- Source context:
  - individual packet
  - reusable online form
  - post-submission follow-up
  - internal request
- Collection status.
- Document-only last activity.
- Owner/assigned user if available.
- Public document-only link state when created.

Creation timing:

- Individual packet: a collection can be created when the Application is
  created.
- Reusable online form: a collection can be created when an Application is
  ensured/created, such as current email-capture/Application-ensure behavior,
  not when an anonymous public form is merely opened.
- No Documents row should be created only because an anonymous public form link
  was opened.
- A collection can exist before Merchant promotion.
- A collection can later surface Merchant context when `applications.merchantId`
  exists and the Merchant is accessible.

`/documents` displays collections. Request rows and uploaded files are children
inside the collection, not the top-level queue identity.

## 7. Requirements vs uploads

The data model must separate requirements from uploads.

Request row
: "We need this item." It describes the requested document type, label,
  requirement level, visibility, source, display order, and request/review
  state.

Upload record
: Metadata/storage reference for one uploaded file. It can satisfy or support a
  request row, but it is not the request itself.

Supporting/internal document
: A supporting internal-only upload. It should be grouped separately from
  merchant-facing requested documents.

Public-visible request
: A request row intentionally exposed through the document-only public upload
  route.

Storage and persistence rules:

- Uploaded files do not go in Postgres JSON.
- Uploaded files do not go in `public_submission_sessions.autosaveData`.
- Uploaded files do not go in `applications.draftData`.
- The database stores metadata, statuses, timestamps, actor references, and
  private storage references only.
- Private storage keys and raw file paths are not broadly exposed.

## 8. Package-seeded vs ad hoc requests

Package-seeded requirements are created from the Application/Package setup.
They represent the default requested documents for the package and product
context.

Ad hoc/additional requested documents are added and edited in
`/documents/[id]`. Both pre-submission and post-submission ad hoc requests are
supported from the Documents workspace.

Application detail and Merchant detail provide summaries and shortcuts only.
They should not own ad hoc request editing after Documents is first-class.

Supporting/internal documents are uploaded and managed internally. They are not
merchant-facing requests and must not appear on the public upload-only route.

## 9. Public link contract

There are two distinct public link types.

Application completion link:

- Usually `/forms/packet/[token]` or an equivalent full application/packet
  route.
- Primary pre-submission completion path.
- Used when the merchant needs to complete the application/packet.
- Copy: `Complete application`.

Document-only upload link:

- Route: `/forms/documents/[token]`.
- Used only to upload requested documents.
- Can be used before or after Application submission when an internal user
  intentionally requests documents.
- Primary path for post-submission/follow-up document requests.
- Copy: `Upload requested documents`.
- Must not be described as completing or submitting the Application.

If both links exist in `/documents/[id]`, both may be shown, but they must be
clearly labeled and must not be treated as interchangeable.

## 10. Activity and last-activity contract

`/documents` last activity is document-only last activity.

`/applications` last activity remains broader macro Application activity.
Application status-only changes do not update document last activity.

Document events may optionally update broader Application activity when the
product wants Application-level freshness to reflect document progress, but the
document collection must still maintain its own document-only last activity.

Document activity events may include:

- Request added.
- Request edited.
- Request removed/cancelled.
- Public upload link created.
- Public upload link sent.
- Public upload link copied if tracked.
- Public upload link opened if tracked.
- Upload received.
- File reviewed.
- File accepted.
- File rejected.
- Replacement requested.
- Request completed.
- Individual file downloaded if tracked.
- Download all requested if tracked.

Activity event storage can be a later implementation detail, but list/detail
surfaces must not confuse Application macro activity with document-only last
activity.

For Application-owned Activity, the combined event/projection read model,
non-blocking Activity reliability, and the Attention boundary, see
`docs/application-activity-and-attention-contract.md`.

## 11. Status model

Collection bundle statuses:

| Internal status | Public/internal label | Meaning |
| --- | --- | --- |
| `not_requested` | Not requested | No merchant-facing request has been sent or exposed. |
| `requested` | Requested | At least one public-visible document is requested and waiting. |
| `partially_received` | Partially received | Some requested documents have uploads, but not all are complete. |
| `uploaded` | Uploaded | Requested documents have uploads but need review. |
| `needs_review` | Needs review | One or more uploads need internal review. |
| `complete` | Complete | Requested documents are accepted/complete. |
| `needs_replacement` | Needs replacement | A replacement is needed for one or more uploads. |
| `expired` | Expired | Public document-only upload link is no longer active. |
| `cancelled` | Cancelled | Collection or request was intentionally cancelled. |

Request row statuses:

| Internal status | Label | Meaning |
| --- | --- | --- |
| `draft` | Draft | Internal row exists but has not been sent/exposed. |
| `requested` | Requested | Merchant is expected to upload this document. |
| `received` | Received | At least one file has been received for this request. |
| `in_review` | In review | Upload is waiting for internal review. |
| `accepted` | Accepted | Requirement has been accepted/fulfilled. |
| `rejected` | Rejected | Upload was rejected. |
| `needs_replacement` | Needs replacement | Merchant or internal user needs to replace the file. |
| `expired` | Expired | Request link/window expired. |
| `cancelled` | Cancelled | Request was cancelled. |
| `removed` | Removed | Row was soft-removed from active workflow. |

Upload/file review statuses:

| Internal status | Label | Meaning |
| --- | --- | --- |
| `uploaded` | Uploaded | File metadata/storage reference was saved. |
| `in_review` | Under review | Internal user has not accepted/rejected yet. |
| `accepted` | Accepted | File is accepted for the request. |
| `rejected` | Rejected | File is not acceptable. |
| `deleted` | Removed | File was deleted or soft-deleted. |
| `quarantined` | Blocked | Reserved for a future scanning/security model. |

Public labels should stay simpler than internal labels. The public route should
prefer labels such as `Needs upload`, `Uploaded`, `Under review`,
`Action needed`, `Accepted`, `Submitted`, `Expired`, and `Invalid`.

## 12. Storage, security, and sensitive-data boundaries

Document files are sensitive payloads and must follow the public-form and
sensitive-data guardrails.

Required rules:

- Raw files never go in Postgres JSON.
- Raw files never go in `public_submission_sessions.autosaveData`.
- Raw files never go in `applications.draftData`.
- Use private Blob/storage only.
- Store database metadata only.
- Public routes never expose storage keys.
- Public routes never expose internal notes.
- Public routes never expose supporting/internal documents.
- Public routes never expose internal activity.
- Public routes never expose full Application data.
- Logs, analytics, and debug output must not include raw content, private
  storage keys, raw paths, or unsafe filenames.
- UI should show safe filenames, type/status summaries, upload source labels,
  and receipt state only where appropriate.

Public token model:

- Store the token hash as public resolver authority. document link persistence approves the bounded
  Documents exception to the original hash-only contract: also store nullable,
  token-bearing `public_path`, following Application completion-link persistence.
  Return it only through authorized internal Documents reads/actions. This is a
  recoverable bearer credential, excluded from public DTOs, logs, analytics and
  Assistant context. It is not a general exception for other route families.
- Copy/reload reuse the stored URL without issuance, rotation, timestamp writes,
  window renewal or round creation. Remove everyday Reissue: explicit Revoke
  invalidates access; Create after revocation replaces the credential on the same
  scoped row, retaining rounds, receipts and files. Never revive a revoked token.
- Legacy hash-only rows remain valid with null paths: no backfill or automatic
  rotation. Explain unavailable copying and offer explicit revoke/create.
- Per document request rounds, expiry belongs to request rounds/windows; submitted-round display,
  post-Application-submission access and later rounds on the same URL remain.
  This resolves only the Documents persistence question in Documents persistence contract.
- Scope tokens to organization and the document request target. document token contract uses
  an application-backed request scope first; durable document collections can
  own this backing identity later.
- Support expiration.
- Support revocation.
- Give the public route access only to requested documents for the target
  collection.
- Do not expose broader Application, Merchant, internal notes, or supporting
  document context through the token.

Retention and deletion posture must be explicit before production hardening.
Future implementation must decide whether delete means hard delete, soft delete,
storage deletion, metadata tombstone, or some combination.

## 13. MVP data-model recommendation

Option A: extend current `document_request_rows` and
`public_submission_documents` only.

- Scope: make `/documents` a projection over existing row/file tables.
- Pros: smallest schema change or possibly no schema change.
- Cons: weak bundle identity, awkward one-row-per-collection queue, unclear
  document-only last activity, hard public document-only link ownership, and
  continued pressure to keep Application detail as the editor.
- MVP fit: not recommended except as a temporary proof-of-concept projection.

Option B: add first-class `document_collections` while preserving or evolving
useful existing request/upload primitives.

- Scope: add a collection bundle parent, attach or migrate request rows and
  upload metadata under it, and let `/documents/[id]` own request management.
- Pros: matches v0, creates a clear `/documents` queue identity, supports
  document-only public links, preserves the useful request/upload separation,
  and avoids rebuilding upload/storage from scratch unless review proves that
  is cheaper.
- Cons: requires future schema/migration work and an implementation decision
  about current test rows.
- MVP fit: recommended.

Option C: full graph model.

- Scope: add `document_collections`, `document_collection_links`,
  `document_requests`, `document_uploads`, `document_activity_events`, public
  delivery/token tables, and explicit multi-source relationships.
- Pros: most flexible for future multi-Application, multi-Merchant,
  multi-product, and audit requirements.
- Cons: larger migration, more implementation risk, and more surface area than
  the first Documents slice needs.
- MVP fit: defer.

Recommendation: use Option B.

Future implementation should add a first-class collection bundle layer and
preserve/evolve current request-row and upload-metadata concepts where useful.
Do not rebuild upload/storage from scratch unless implementation review shows
the current primitives are more costly to adapt than replace.

Because current document records are test/non-customer data, future
implementation does not need a complex historical backfill solely to preserve
existing records. Future implementation may choose one of these paths with
explicit story approval:

- Simple backfill for current test rows.
- Ignore old test rows.
- Reset old document rows.
- Seed fresh document collections from current Applications.

Any destructive cleanup still requires explicit approval and should be
documented in the implementation story. document collection contract does not create migrations or
perform cleanup.

## 14. Future UI contracts

### document operations queue `/documents`

Future `/documents` should implement:

- Grouping by document collection bundle.
- Product chip first column.
- Merchant/Application context.
- Collection status.
- Package/source.
- Document-only last activity.
- Owner.
- Dynamic action.
- Expandable document strip/sub-row.
- Safe empty and no-results states.

### document workspace `/documents/[id]`

Future `/documents/[id]` should implement:

- Requested docs.
- Ad hoc add/edit requested docs.
- Supporting/internal docs.
- Merchant-facing request panel.
- Public document upload link.
- Related Application link.
- Related Merchant link when present.
- Activity.
- Download individual files.
- Download all.
- No duplicate Application/Merchant document editing.

### document form shell public forms shell alignment

Future public shell work should:

- Align the document-only public shell with the existing public form shell and
  v0 public upload reference.
- Keep the route public and upload-only.
- Avoid authenticated/internal shell components.
- Avoid internal workspace affordances.

### `/forms/documents/[token]`

The public document-only upload route should remain:

- Upload-only route.
- Active state.
- Submitted state.
- Expired state.
- Invalid state.
- Requested documents only.
- No internal notes.
- No supporting/internal documents.
- No internal activity.

## 15. Impact on existing surfaces

`/applications/[id]`:

- Remove or defer the full Documents editing tab once Documents workspace owns
  request management.
- Keep Overview document summary/context.
- Update copy to `Manage in Documents workspace`.
- Keep links to relevant document collection(s).

`/merchants/[id]`:

- Keep document summary/context.
- Link to Documents workspace.
- Do not make Merchant detail the document editor.
- Remove/defer Documents tab unless a future story explicitly scopes a
  read-only summary tab.

`/applications`:

- Later remove the Documents query filter via Documents query cleanup if that cleanup is
  confirmed.
- Keep a Documents status/count column only if it remains useful and truthful.

AI Assistant:

- Later explain that the Documents workspace owns document management.
- Keep assistant behavior summary-only and safe.
- Do not expose raw document contents, storage keys, raw paths, private links,
  or uploaded filenames by default.
- Continue to use safe requested/received/missing counts and labels where
  tools support them.

## 16. QA requirements

document collection contract docs-only:

- Use Profile 1.
- Run `git diff --check`.
- Run `git status --short --branch`.
- No browser QA or build is required unless runtime files are touched.

Future UI-only list/detail shell work:

- Use Profile 2.
- Run static checks.
- Browser QA the scoped routes.
- Verify nearest Application/Merchant regressions.

Future server actions, mutations, and uploads:

- Use Profile 3.
- Prove DB side effects with before/after counts and targeted rows.
- Prove expected unchanged sensitive tables.
- Prove Application/Merchant summaries remain consistent.

Future schema, migrations, storage, public tokens, file handling, or production
sensitive work:

- Use Profile 4.
- Include migration review.
- Include local/dev migration proof.
- Include upload storage proof.
- Include public token/security proof.
- Include sensitive-data non-copy proof.
- Include public/private visibility proof.
- Include retention/deletion plan where relevant.

Future proof should cover:

- Expected changed tables.
- Expected unchanged tables.
- Upload storage behavior.
- Public token hash/expiration/revocation behavior.
- Sensitive-data non-copy behavior.
- Application/Merchant summary consistency.
- Public route access boundaries.
- Private route access boundaries.

## 17. Open decisions and deferred work

Open decisions:

- Exact collection creation timing.
- Whether every Application gets a collection automatically.
- For reusable forms, whether collection creation happens at email capture,
  Application ensure, submit, or first internal document request.
- Expiration and revocation rules for document-only upload links.
- Whether pre-submission document-only upload is enabled by default or only
  when intentionally sent.
- Whether requests can be deleted after an upload exists.
- Whether one upload can satisfy multiple requirements.
- Retention/deletion policy.
- Who owns document review status.
- Whether document activity updates Application macro last activity.
- Whether link-open events are tracked in MVP.
- Whether download events are tracked in MVP.
- Whether future implementation should reset, delete, ignore, or backfill
  current test document data.

Deferred work:

- Runtime `/documents` route.
- Runtime `/documents/[id]` route.
- Storage changes.
- Document activity/event table.
- Public email/SMS delivery for upload links.
- PDF mapping.
- E-sign.
- Processor submission.
- Underwriting, risk scoring, approval/denial decisioning, and boarding
  automation.
