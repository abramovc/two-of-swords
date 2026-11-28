# Public Link Contracts

## Purpose and status

This document is the public-link route contract reference for
Two of Swords. It inventories current and planned public route families,
defines how copied or sent links differ from runtime URLs, and records the
guardrails for document-only upload work.

This is a documentation-only contract. It does not authorize runtime code,
route, redirect, token/session, schema, migration, upload, storage, processor,
PDF, e-sign, underwriting, risk scoring, or boarding behavior changes.

Current source-of-truth companions:

- `docs/first-usable-packet-data-lifecycle.md` for current public session,
  application, and packet lifecycle behavior.
- `docs/full-standard-signed-packet-contract.md` for v1 Full Standard
  signed-packet activation, secure completion-link use, protected
  completed-copy access, delivery, and rollback.
- `docs/application-status-and-signed-packet-operational-contract.md` for the
  target relationship between Application status, signed-packet lifecycle,
  submission, artifact ownership, follow-up, and visibility.
- `docs/public-form-sensitive-data-posture.md` for public-form sensitive-data
  posture.
- `docs/sensitive-data-boundaries.md` for Bank, Owner Identity, and other
  sensitive storage/display boundaries.
- `docs/document-collection-contract.md` for future Documents collection and
  document-only upload direction.
- `docs/application-lineage-and-post-sign-correction-contract.md` for the
  distinction between public Resume and Application Continue.

## Public URL behavior model

The [Applications API v1 draft](applications-api-v1-contract.md#handoff-recovery-and-explicit-reissue)
adds an **intended, not implemented** explicit reissue operation for eligible
unfrozen unsigned API Applications. It preserves data/pricing, atomically replaces
access with a new 30-day grant and invalidates predecessor URLs/cookies/delayed
writes. Per the owner’s October 28, 2026 decision for unsigned access reissue, it may replace explicitly
revoked unsigned access with fresh credentials; it cannot reopen frozen/accepted
signing. The revoked predecessor credential stays unusable. Ordinary create replay
and GET recovery never renew access. This is a
new scoped operation, not a change to the current ensure-link writer or a claim
that generalized reissue already exists. Merchant confirmation, partner API
artifact retrieval and same-browser completed-copy credentials remain distinct.
This is a purpose-specific reissue capability, not a generic restoration or
security-hold bypass.

Canonical v3 Online Form entry follows the start and resume section of
`first-usable-packet-data-lifecycle.md`: `/forms/[slug]` permits new intentional
Starts while published; successful Start returns the existing
`/forms/packet/[token]` vocabulary with Application-bound access. That token,
not the slug/email or a browser session, authorizes later Resume. Unpublishing
the source blocks new Start and does not revoke issued Application access.
Explicit completion-access revocation and expiry deny Resume and guarded
writes. legacy completion retirement retires legacy completion; it neither renames canonical routes
nor creates child Applications.

### Legacy completion retirement

All legacy Application completion URLs are retired, with no grace period or
merchant exception. A renewed opportunity uses a new canonical Application.
Legacy slug/packet pages render the existing unavailable experience before open
tracking, session creation or any completion side effect. Old continuation URLs
redirect to `/forms/unavailable` without resolving a credential or setting a
cookie. Legacy saves, protected completion writes, uploads and Submit deny access.
An Application status or historical session never grants completion authority.

Current packet admission requires matching persisted v3 Application and packet
contracts and current pricing. `applications_detail` provenance alone is not
sufficient. Canonical Online Form entry and committed Start receipt recovery
remain; source archive/publication does not revoke issued canonical packet access.
The continuation behavior and legacy completion descriptions later in this
document describe the prior contract and are superseded by this section.

Retirement does not delete or migrate any records. Document-only rounds and
completed-copy downloads retain their independent credentials and lineage checks.
Application-owned documents never copy to a session. The existing **unmarked v3**
first-Start document ownership path retains its bounded scope copy: field v3 and
document ownership are independent contracts. This is a canonical caller, not a
pre-v3 completion exception. Existing session-owned document/history readers stay.

Online Form Archive follows the form archive section of
`first-usable-packet-data-lifecycle.md`. An archived source rejects new Starts.
For legacy sources, `/forms/[slug]`, its supporting actions/uploads and
`/forms/continue/[token]` cease all public access, including existing cookies and
submitted confirmation. Existing internal evidence is preserved. Canonical
`/forms/packet/[token]` access remains Application-bound and independent; recovery
of a committed canonical Start receipt does not create or renew access.

Not every public URL is the same kind of product object.

Shareable public link
: A URL an agent, system, or merchant can copy, send, or open directly. It is a
  product-level access point such as `/forms/[slug]`, `/forms/packet/[token]`,
  `/forms/continue/[token]`, or `/forms/documents/[token]`.

Runtime public URL
: A URL the merchant sees after the app resolves a shareable link, validates a
  token or slug, creates or finds a session, sets cookies, appends safe query
  state, or redirects. A runtime URL is not automatically a separate shareable
  link family.

Supporting public endpoint or action
: A route handler used by an already-resolved public flow, usually for POST
  actions such as upload, autosave, submit, sensitive save, email capture, or
  session creation. These endpoints inherit the parent link/session contract.
  They are not independently shareable unless an implementation story
  explicitly designs them that way.

Public route docs and UI should be clear about this distinction. The URL sent
to a merchant may not be the same URL visible in the browser after token
resolution or redirect.

## Route family matrix

| Route pattern | Audience | Purpose | URL behavior type | Backing records | Token or slug identity | Session/cookie behavior | Lifecycle/status states | Safe data allowed | Must never expose | Related internal surface | Current status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/forms/[slug]` | Merchant or prospect opening a reusable hosted form | Complete a full reusable public application flow | Shareable public link and stable runtime public destination | `online_application_forms`; `public_submission_sessions`; later linked `applications` after current email-capture/Application-ensure behavior | Public slug from `online_application_forms.slug`; not a merchant or application id | Reads or creates a public submission session when the merchant starts; uses an HTTP-only cookie named from the slug; raw session token stays cookie-only; DB stores session token hash | Form must be published; session states include opened, in progress, submitted, converted, abandoned, archived, and revoked/expired checks where applicable | Published public form title/package/contact, non-sensitive autosave progress for the current session, masked Bank/Owner Identity summaries, safe document receipt/status summaries | Raw session token, token hash, raw sensitive values, raw files, raw storage paths, internal ids, internal notes, internal activity, internal workspace data, full hidden application review data | `/online-forms`, `/online-forms/[id]`, `/applications` and `/applications/[id]` after Application ensure/submit | Implemented |
| `/forms/packet/[token]` | Intended merchant recipient for an individual packet | Complete a full one-off application packet | Shareable public link and stable runtime public destination | `individual_packet_completion_links`; source `applications`; `application_packet_setups`; `application_recipients`; optional `application_pricing`; `public_submission_sessions` once started | Opaque completion token in URL; DB stores `individual_packet_completion_links.tokenHash`; token resolves to an active, unrevoked, unexpired completion link | Public Start creates or resumes a public submission session tied to the completion link; uses an HTTP-only cookie named from a packet context key; raw session token stays cookie-only | Completion link active/expired/revoked; public session opened/in progress/submitted/converted/abandoned/archived as applicable | Packet setup snapshot, safe recipient/start email, public contact, package-shaped public form data, non-sensitive autosave progress, masked sensitive summaries, safe document receipt/status summaries | Raw completion token beyond URL handling, token hash, raw application id in page props or query params, raw sensitive values, raw files, raw storage paths, internal notes, internal activity, internal workspace data | `/applications/new`, `/applications`, `/applications/[id]` | Implemented |
| `/forms/packet/[token]/review/completed-copy/download` | Merchant in the same protected browser ceremony after signed Full Standard finalization | Download the authoritative signed PDF | Supporting protected endpoint; not an independently shareable return-later link | Exact completion link, public session, Application, authoritative artifact pair, and scoped completed-copy credential | Inherits the packet token lineage and requires a purpose-scoped credential whose raw value remains cookie-only | Requires the exact same-browser protected session and an HTTP-only cookie scoped to this download path | Available only after the authoritative finalized PDF/certificate pair exists for an eligible nonsynthetic ceremony | Signed PDF bytes after all access checks pass | Raw storage URL/key, certificate by implication, unrelated artifacts, internal ids, tokens/hashes, or sensitive values in route metadata | Internal signed PDF/certificate routes on `/applications/[id]` remain separate | Implemented supporting endpoint |
| `/forms/continue/[token]` | Merchant resuming a reusable online form session from another browser/device or copied continuation link | Resolve a continuation token and resume a prior reusable public submission session | Shareable redirect/resolution route | `public_submission_continuation_links`; `public_submission_sessions`; linked `applications`; `online_application_forms` | Opaque continuation token in URL; DB stores `public_submission_continuation_links.tokenHash` | On valid active link, sets an HTTP-only public session cookie scoped to `/forms/[slug]` and redirects to `/forms/[slug]?session=continued`; invalid links redirect to `/forms/unavailable` | Continuation link active/expired/revoked; source session must be continuable and not submitted/revoked/expired; form must remain published | Safe resume marker such as `session=continued`, public form shell, existing safe session progress and masked summaries after resolution | Raw continuation token in redirected URL, token hash, session id, raw application id, raw sensitive values, raw files, storage paths, internal notes, internal activity, internal workspace data | `/applications/[id]` continuation-link controls for reusable in-progress Applications | Implemented |
| `/forms/[slug]/documents` | Browser code inside `/forms/[slug]` full reusable public completion flow | Upload requested documents for the current full application/public session step | Supporting public endpoint/action inside the full public form flow | `public_submission_sessions`; `document_request_rows`; `public_submission_documents`; private Blob/storage | No independent shareable identity; inherits parent `/forms/[slug]` context and active public session cookie | Requires an active public submission session for the slug; rejects missing/inactive/submitted session; writes document metadata and updates session/application timestamps as scoped | Available only while the parent public session is active and not submitted; upload rows are stored with uploaded status | Requirement key/label for a public-visible request, safe filename, MIME/category/size/status receipt summary | Raw files in JSON/autosave/draft, raw storage key/path, unsafe filename, raw session token, token hash, internal notes, supporting/internal documents, internal activity | Public full form Documents step; internal Application/Documents review surfaces read safe document metadata | Implemented supporting endpoint |
| `/forms/packet/[token]/documents` | Browser code inside `/forms/packet/[token]` full individual packet completion flow | Upload requested documents for the current full packet/public session step | Supporting public endpoint/action inside the full packet completion flow | `individual_packet_completion_links`; `public_submission_sessions`; `document_request_rows`; `public_submission_documents`; private Blob/storage | No independent shareable identity; inherits parent packet token context and active public session cookie | Requires active packet public submission session via the packet context key; rejects missing/inactive/submitted session; writes document metadata and updates session/application timestamps as scoped | Available only while the parent packet public session is active and not submitted; upload rows are stored with uploaded status | Requirement key/label for a public-visible request, safe filename, MIME/category/size/status receipt summary | Raw files in JSON/autosave/draft, raw storage key/path, unsafe filename, raw session token, completion token hash, raw application id, internal notes, supporting/internal documents, internal activity | Public packet Documents step; internal Application/Documents review surfaces read safe document metadata | Implemented supporting endpoint |
| `/forms/documents/[token]` | Merchant receiving a targeted document-only request | Upload requested documents only, before or after application submission when intentionally requested | Shareable document-only public link; the runtime destination remains document-only | Application-backed public document upload link records with document request rows and `public_submission_documents`; later may allow durable `document_collections` ownership | Opaque document-only token in URL; DB stores only a token hash; do not use raw application ids or raw collection ids as public URL identity | Does not reuse full application completion or public Resume semantics. Any cookie/session behavior must be scoped to document-only upload and must not grant full application completion access | Active, submitted, expired, and invalid public states; revoked/canceled render as safe unavailable/invalid unless product copy explicitly distinguishes them | Product-level business/merchant display name when safe, request title, due/expiration display text, requested public-visible document labels/descriptions/statuses, safe receipt labels, generic support/contact copy | Raw public token after initial request handling, token hash, raw application id, raw collection id, storage paths, Blob paths, raw file contents, unsafe filenames, raw sensitive values, internal notes, internal activity, supporting/internal docs, internal workspace data, full application fields | Application-backed document request surfaces; later durable `document_collections` from document collection persistence | Implemented |

## Current runtime truth

The current live public route families are:

- `/forms/[slug]` for reusable online forms.
- `/forms/packet/[token]` for individual packet completion.
- `/forms/packet/[token]/review/completed-copy/download` as the purpose-scoped
  same-browser signed-PDF download after authoritative finalization.
- `/forms/continue/[token]` as an unavailable redirect for retired links.
- `/forms/documents/[token]` for document-only upload.
- `/forms/[slug]/documents` and `/forms/packet/[token]/documents` as
  supporting POST endpoints inside the full completion flows.

The current `/forms/documents/[token]` route is document-only upload. It is
separate from `/forms/continue/[token]` public Resume and from the current
same-browser completed-copy download.

The current completed-copy route is not a general shareable or return-later
link. It requires exact completion-link/session lineage plus a purpose-scoped
credential and path-scoped HTTP-only cookie. Generalized return-later access,
email delivery, reissue, and recovery remain future work governed by
[Full Standard Signed Packet Contract](full-standard-signed-packet-contract.md).

## Prior continuation link behavior (retired by legacy completion retirement)

`/forms/continue/[token]` is a shareable continuation/resume link. It is not
the final form completion surface, and it is not Application Continue.
Application Continue creates a new child Application with lineage; public
resume returns to the same public submission session and same Application.

Prior behavior, no longer supported:

1. The route receives an opaque continuation token.
2. The token is hashed and resolved against
   `public_submission_continuation_links`.
3. The linked public submission session, Application, and published online form
   are validated.
4. The route marks the continuation link opened when scoped.
5. The response sets an HTTP-only cookie for the resolved `/forms/[slug]`
   runtime path.
6. The merchant is redirected to `/forms/[slug]?session=continued`.

The redirected runtime URL should be documented as the current implementation
destination, not as a separate public link family. It should not be copied or
sent as a replacement for the continuation link unless product and engineering
explicitly design that behavior.

Redirects must preserve public route safety boundaries. Query params may carry
safe product-level markers such as `session=continued`; they must not carry raw
tokens, token hashes, session ids, internal ids, raw application ids, storage
paths, or sensitive values.

No replacement `/forms/resume/[token]` route or continuation compatibility is
introduced. Canonical Resume uses the existing Application-bound packet URL.

## Full-form document upload vs document-only upload

For canonical Application Detail Fiserv Individual Packets, packet Documents,
Review receipts, upload admission and completion/signing readiness use only
active `package_default` request rows owned by the Application and organization
when its explicit `documentRequestOwnershipVersion = 1` marker is present.
Unmarked historical packets retain authoritative-session ownership. Persisted Required/Optional and removal overrides govern; zero
required rows is valid when those overrides produce it. Receipts must belong to
the exact selected request row. Document-only round membership does not remove
a package row's packet role. Additional `agent_added` rows remain in internal
inventory and their document-only collection flow, outside packet completion.
Reusable and legacy form behavior is unchanged. See submitted-session policy.

The existing document upload handlers are part of full application or packet
completion:

- `/forms/[slug]/documents`
- `/forms/packet/[token]/documents`

They are supporting endpoints used by browser code inside the full public form
Documents step. They inherit the parent public session and package/application
completion context. They are not standalone links and should not be copied,
sent, or treated as document-only upload destinations.

The document-only upload route is separate:

- Preferred route contract: `/forms/documents/[token]`
- Product label: `Upload requested documents`
- Scope: requested merchant-facing documents only

Document-only upload must not become:

- A shortcut into full application completion.
- A shortcut into `/forms/[slug]` or `/forms/packet/[token]` unless the runtime
  destination remains strictly document-only.
- A public version of the internal Documents workspace.
- A way to expose supporting/internal documents, internal notes, activity,
  Application review fields, storage paths, raw files, or sensitive values.

## Route naming guidance

Use product labels that match the route contract.

- Full application or packet completion link: `Complete application`.
- Document-only upload link: `Upload requested documents`.

For document-only upload, use `/forms/documents/[token]` rather than
`/forms/documents/[id]`. The public identity is opaque and token-backed, not a
raw internal Application id, collection id, request id, or storage id.
Internally, the token can resolve to an application-backed bridge when the
contract is safe, but the URL must not reveal that backing identity.

If a future implementation redirects after resolving a document-only token,
the final runtime destination must remain document-only. It must not become a
shortcut to full application completion or the internal Documents workspace.

## Document-only link direction

The minimum safe document-only public link contract remains:

Minimum expected document token contract:

- Generate an opaque public token.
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
- Scope the link to organization and the document request target.
- Resolve to an Application-backed document request scope initially, or to a
  durable `document_collections` owner later.
- Support expiration.
- Support revocation.
- Classify public states as active, submitted, expired, and invalid. Revoked or
  canceled links may render through safe invalid/unavailable copy unless
  product explicitly scopes separate public copy.
- Return only safe props for public components.
- Never expose raw tokens, token hashes, raw application ids, raw collection
  ids, internal ids, storage paths, raw file contents, unsafe filenames, raw
  sensitive values, internal notes, internal activity, or internal workspace
  data.

The public upload-only page should show requested merchant-facing documents
only, use the public document upload shell/components, and preserve the current
full application document upload flows.

document collection persistence can later move document-only link ownership from an application-backed
bridge to durable `document_collections`. The public URL shape should not need
to change for that migration if the first contract uses an opaque token.

## Guardrails for future public link work

- Do not store raw public tokens in the database.
- Do not expose token hashes publicly.
- Do not put raw public tokens, session ids, token hashes, internal ids, raw
  application ids, storage paths, or sensitive values in redirected URLs, query
  params, page props, logs, analytics, or debug output.
- Do not use raw application ids as public URL identity.
- Do not expose raw storage paths, Blob paths, raw file contents, unsafe
  filenames, raw sensitive values, internal notes, internal activity, internal
  workspace data, or supporting/internal documents through public routes.
- Supporting endpoints inherit the parent public link/session contract and
  should not be treated as standalone public links.
- Public document-only upload should be application-backed initially only if
  the token/link contract is safe and the route remains document-only.
- Public document-only upload should be designed so durable
  `document_collections` can own the backing identity later.
- Preserve existing `/forms/[slug]`, `/forms/packet/[token]`, and
  `/forms/continue/[token]` behavior.
- Do not confuse document-only upload with full Application completion, public
  Resume, or completed-copy access.

## Intentionally left open

- Exact document-only link schema/table names.
- Exact document-only link expiration duration.
- Whether revoked document-only links get distinct public copy or reuse the
  invalid/unavailable state.
- Whether document-only submitted state is explicit `submittedAt`, derived
  from all required documents uploaded, or both.
- Whether document-only link open events are tracked in the first
  implementation.
- The timing for moving from an application-backed bridge to durable
  `document_collections`.
