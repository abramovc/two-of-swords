# Online Forms Implementation Sequence

## 1. Purpose

Status: historical implementation sequencing. This document preserves the
original Online Forms, Application Sources, Merchant-Facing Secure Completion,
and cross-product merchant-data-reuse issue map; it is no longer controlling
for current runtime behavior.

It bridges two Linear project tracks:

- Evergreen Online Forms & Application Sources.
- Merchant-Facing Online Form + Secure Completion.

Use it for historical rationale and dependencies only. Current runtime
lifecycle is controlled by `docs/first-usable-packet-data-lifecycle.md`.
Current signed Full Standard behavior is controlled by
`docs/full-standard-signed-packet-contract.md` and
`docs/application-status-and-signed-packet-operational-contract.md`.

For the current MVP public-form sensitive-data decision, use
`docs/public-form-sensitive-data-posture.md`. That document is the source of
truth for Option A: Bank and Documents do not require OTP before entry, but
sensitive values must stay out of `public_submission_sessions.autosaveData` and
use a separate protected storage boundary.

For the current Bank and Owner Identity operating guide, use
`docs/sensitive-data-boundaries.md`.

For current First Usable Packet MVP lifecycle behavior, use
`docs/first-usable-packet-data-lifecycle.md`. That document supersedes older
future-looking lifecycle assumptions in this sequence when describing current
runtime behavior, especially for application-backed individual packets.

For the current v1 Full Standard signed-packet contract, including individual
packet activation, contractual lifecycle, freeze, final artifacts,
completed-copy delivery, and rollback, use
`docs/full-standard-signed-packet-contract.md`.

Broad statements below that put all PDF generation or all snapshots in the
future belong to this historical sequence. They do not override the implemented
signing-input snapshots Fiserv signing-input snapshot and private populated pre-sign PDF. Generic
historical Application snapshots and final signed artifacts remain separate
concepts with their own implementation status.

## 2. Product Scope

In scope for this track:

- Online form creation.
- Reusable URLs and slugs.
- Public submission sessions.
- Source attribution and UTM capture.
- Merchant-facing secure completion.
- Schema, database, storage, and persistence foundations.
- Eventual v0 UI import for merchant-facing flows.
- Future support for cross-product merchant data reuse.

Out of scope unless separately scoped:

- Underwriting.
- Risk scoring.
- Approval or denial decisioning.
- Processor submission.
- Boarding automation.
- PDF generation.
- E-sign.
- Real partner API keys.
- Payment disbursement.
- Destructive migrations.
- Broad auth or security rewrites.

## 3. Three Intake Paths

### Individual Packet

An internal agent creates a packet manually from `/applications/new`.

- This stays inside the authenticated internal workspace.
- Individual packet completion links use `/forms/packet/[token]`.
- The packet public URL is a one-off completion link for known setup/source
  context, not a reusable online form.
- It should create or resolve `public_submission_sessions` with source type
  `individual_packet`.
- It should not create reusable `online_application_forms` records.
- For current First Usable Packet behavior, internal setup creates the source
  Application up front. Link creation, copy, open, start, and submit should not
  create placeholder Merchant records or extra normal Application records.
- It should not expose internal workspace routes publicly.

### Evergreen Online Form

An internal user or admin creates a reusable hosted public link.

- The form is a reusable source/configuration, not a merchant application.
- A merchant or prospect submits information through the public link.
- A public submission session is created before merchant, application, or packet
  conversion.
- Opening a public form must not create a normal application row.

### API Intake

A partner or API client may eventually create a packet or public submission
session programmatically.

- API auth and API keys are later work.
- API intake should converge on the same source, session, merchant, product
  application, packet, and snapshot concepts.
- API intake should not bypass the public-session and conversion model when the
  submitted data is incomplete or merchant-facing completion is still needed.

## 4. Core Architecture Rule

Public sessions come first. Merchant, application, and packet conversion happen
later.

This section is conceptual sequencing guidance. For current MVP runtime
behavior, including reusable email capture ensuring an in-progress application,
individual packets being application-backed up front, package-defined internal
application rows, and public autosave/internal draft source-of-truth rules, use
`docs/first-usable-packet-data-lifecycle.md`.

Do not create application rows just because a visitor opens a public form.

Public form access is becoming in scope only through explicitly scoped public
form/session routes. This does not authorize loosening internal workspace auth.

Rules:

- Preserve internal route auth.
- Expose only dedicated public form/session routes.
- Create a public submission session before collecting public-form data.
- Do not create placeholder Merchant records.
- Do not create normal Application records from public link creation, copy, or
  open. For current First Usable Packet behavior, reusable email capture can
  ensure an in-progress Application and individual packet public flows update
  the existing source Application.
- Convert or chain into merchant, product application, and packet records only
  after enough required data exists or the submission reaches a defined
  conversion threshold.
- Keep source attribution and UTM data from session start through conversion.
- Keep reusable online forms and individual packet links aligned in the
  merchant-facing completion experience where practical, while preserving their
  different source/setup context.

## 5. Shared Merchant Profile And Cross-Product Data Reuse

Merchant data must be reusable across product applications without silently
resubmitting stale facts.

Long-term conceptual model:

### `merchant`

Shared business identity:

- Legal name.
- DBA.
- EIN.
- Address.
- Website.
- Phone.
- Industry.
- MCC.
- Ownership summary.

### `merchant_people` / owners / principals

Shared people associated with the merchant:

- Name.
- Email.
- Ownership percentage.
- Role.
- Signer eligibility.

### `merchant_bank_accounts`

Reusable but sensitive:

- Account metadata.
- Tokenized or encrypted values.
- Purpose.
- Last verified date.

Banking and similar sensitive fields require explicit storage and security
decisions before reuse. Do not treat bank reuse as safe by default.

### `merchant_processing_profiles`

Reusable product context:

- Monthly volume.
- Average ticket.
- Card-present and card-not-present mix.
- Refund and chargeback profile.

### `product_applications`

Product-specific request:

- `payment_processing`.
- `capital`.
- `international_payments`.
- Future product types.

### `application_packets`

Product/package-specific packet instance:

- CardConnect packet.
- PreApplication packet.
- Capital packet.
- Future package-specific packets.

### `public_submission_sessions`

Temporary public form sessions before conversion.

### `application_snapshots`

Historical frozen copy of what was submitted for a specific product/application.

Reuse rules:

- Merchant is reusable across product applications.
- Product Application is product-specific.
- Public Submission Session is temporary.
- Application Snapshot is historical.
- Reusable merchant data can prefill future product applications.
- Product submissions require confirmation and snapshots.
- Future product flows should say:
  "We already have this information. Please confirm or update it."
- Reuse is not silent automatic resubmission.
- Future profile edits must not rewrite what was submitted in the past.

## 6. Current Repo Facts

Current implementation facts from repo inspection:

- The internal packet builder exists at `/applications/new` and re-exports from
  the `app/dashboard/applications/new/page.tsx` implementation.
- The app has authenticated internal workspace routes for applications,
  merchants, products, and residuals.
- Reusable online forms use the public route `/forms/[slug]`.
- Individual packet completion links use the public route
  `/forms/packet/[token]`.
- Both public routes stay inside the public forms family so they can share the
  merchant-facing completion shell/components where practical.
- Individual packet links are backed by one-off completion-link records, not by
  reusable `online_application_forms` records.
- Public submission sessions use hashed session tokens and HTTP-only cookies.
- The schema currently includes:
  - `users`.
  - `organizations`.
  - `organization_memberships`.
  - `merchants`.
  - `applications`.
  - `application_packet_setups`.
  - `application_recipients`.
  - `application_pricing`.
  - `online_application_forms`.
  - `public_submission_sessions`.
  - `individual_packet_completion_links`.
  - `pricing_templates`.
- `applications` currently includes `productType`, optional
  `processorTarget`, status, external reference, merchant, organization, and
  creator references.
- `merchants` currently stores basic reusable merchant identity fields such as
  legal name, DBA, phone, email, and website.
- There are no merchant people, merchant bank account, product application, or
  application snapshot tables yet.
- There is no cross-product reusable profile model beyond the current
  merchant/application foundation.

## 7. Current prefill Prefill Alignment

individual completion links shipped individual packet completion links at `/forms/packet/[token]`.
prefill is the next safe-prefill slice.

prefill should:

- Focus on `individual_packet` sessions created from `/forms/packet/[token]`.
- Apply prefill only on Start when the `public_submission_sessions` row is
  created.
- Map only MVP-safe fields into public session autosave data.
- Allow business profile, signer/contact basics, processing basics, EIN,
  business start date, and business descriptor/products-services description
  when present in the safe setup snapshot.
- Let the merchant review and update prefilled values through the existing
  public save flow.
- Avoid reapplying prefill on resume so merchant edits are not overwritten.
- Preserve public-session progress and do not create Merchant records. Current
  individual packet behavior updates the existing source Application rather
  than creating an extra normal Application record.

prefill should not prefill SSN, DOB, government ID, personal/home address,
bank routing/account data, raw documents, sensitive document payloads, or raw
sensitive personal identity values. Reusable online form defaults should stay
out of prefill unless an existing safe source already exists.

## 8. Recommended Data Model Direction

This section describes future schema direction. Exact table names are
recommendations for later schema work, not current implementation unless noted
in the current repo facts above.

### Source And Session Foundation

- `application_sources`: canonical source records or source-type metadata for
  individual packet, evergreen form, API intake, referral, import, or future
  source types.
- `online_application_forms` or `evergreen_forms`: reusable form/source
  configuration owned by an organization and assigned agent.
- `online_form_sessions` or `public_submission_sessions`: public visitor
  sessions created when a public form is opened or resumed.
- Public submission events or status history: append-only lifecycle events such
  as opened, email captured, autosaved, submitted, converted, abandoned, or
  archived.
- UTM/source snapshot fields: copied onto sessions and later onto resulting
  product application or application packet records.

### Merchant Reuse Foundation

- Merchant reusable profile records: shared business identity and profile facts.
- Merchant people/principals: shared owner, principal, and signer-related
  people.
- Merchant bank account metadata: later sensitive-data model for account
  metadata, encrypted or tokenized values, purpose, and verification state.
- Merchant processing profile data: reusable processing context such as volume,
  average ticket, channel mix, and refund/chargeback profile.

### Application And Packet Foundation

- `product_applications`: product-specific request records. The current
  `applications` table already carries some product application responsibilities
  through `productType`; a later schema issue should decide whether to keep
  extending it or split a dedicated `product_applications` table.
- `application_packets`: package-specific packet instance tied to a product
  application.
- `application_snapshots`: frozen submitted facts for a specific
  product/application/packet at submission or conversion time.
- Document metadata later: document requirements, upload metadata, storage
  references, and satisfaction state after the storage boundary is decided.

## 9. Implementation Phases

### Phase 0 - implementation planning Planning / Sequence Doc

- Create this document.
- Map relevant Linear work.
- Define dependencies and first implementation slice.
- No code, schema, routes, UI, migrations, or Linear updates.

### Phase 1 - Schema Foundation

- Add online form and public submission session schema.
- Add application source attribution foundation.
- Consider reusable merchant profile direction without overbuilding it.
- Add migrations safely using `docs/database-migrations.md`.
- Do not add public routes yet.

### Phase 2 - Public URL / Session Shell

- Use `/forms/[slug]` for reusable online forms.
- Use `/forms/packet/[token]` for one-off individual packet completion links.
- Create public route shell.
- Look up published form by slug.
- Resolve active packet completion tokens by hash.
- Capture UTM parameters and referrer data.
- Create anonymous public submission sessions when the merchant starts the
  public flow.
- Define secure token hashing and resume model.
- Define status lifecycle.
- Do not build the full merchant data flow yet.

### Phase 3 - Internal Evergreen Form Management UI

- Let internal users create and manage draft, published, and archived forms.
- Let internal users copy the public link.
- Show source metadata.
- Keep advanced analytics out of this phase.

### Phase 4 - Merchant-Facing v0 UI Shell Import

- Import the mobile-first merchant-facing shell from v0.
- Use a dedicated public route group.
- Do not reuse internal packet-builder tabs or internal right rail.
- The public merchant flow should have its own guided shell.

Clarification:

- Do not use the internal Start, Business, Owners, Processing, Bank, Documents,
  and Review tab workspace as the public merchant UI.
- The internal packet builder is an authenticated, desktop-first, agent/admin
  workspace.
- The public merchant route should be mobile-first, guided, session-based, and
  simpler.
- Shared validators, field definitions, package rules, and product concepts can
  be reused later.
- Internal workspace components, right rail, Save Draft, Preview Packet, Send
  controls, and protected dashboard shell should not be reused for the public
  merchant UX.

### Phase 5 - Merchant-Facing Autosave + Data Steps

- Welcome and email capture.
- Use the prefill pattern when reusable merchant data exists:
  "We already have this information. Please confirm or update it."
- For prefill, prefill individual packet sessions only with MVP-safe setup
  fields from the one-off completion-link snapshot.
- Business.
- Owners/signers.
- Processing.
- Bank only after the Option A sensitive-data storage boundary is defined.
- Documents only after the Option A private document storage boundary is
  defined.
- Review/Confirm.
- Submit.

### Phase 6 - Conversion To Merchant/Application/Packet Records

- Convert submitted sessions after threshold or internal review.
- Preserve source snapshots and UTM attribution.
- Create or update reusable merchant profile data only at explicit conversion
  or confirmation points.
- Create product-specific application records.
- Create historical application snapshots.
- Do not convert on page open.
- Avoid duplicate merchants and applications.

### Phase 7 - API Intake Foundation

- Add partner-created packets or public sessions programmatically.
- Keep API key and auth model work separate.
- Build after the public session model exists.
- Support the same convergence model: source, session, product application,
  packet, and snapshot.

### Phase 8 - Later Backlog

- Embed hardening.
- Domain allowlists.
- Advanced admin metrics.
- Document storage.
- PDF generation.
- E-sign.
- Processor submission.
- Boarding automation.

## 10. Linear Issue Map

Planning inputs:

- `evergreen delivery mode` - Define evergreen online form / packet delivery mode.
- `evergreen form model` - Define evergreen online form product model.
- `reusable form setup` - Design reusable online form setup UI.
- `URL and embed mechanics` - Define URL, embed, and UTM parameter mechanics.
- `progressive save` - Define public submission session and progressive save mechanics.
- `submission conversion` - Define conversion and chaining from online form submission to
  merchant application.
- `resume and sensitive-data boundaries` - Define security, resume, and sensitive-data boundaries.
- `form management` - Define online form management and application source visibility.
- `implementation planning` - Create future implementation sequence for evergreen online forms.
- `merchant form scope` - Define merchant-facing form scope, modes, and completion
  principles.
- `merchant completion rules` - Define merchant completion rules for required, prefilled, and
  conditional fields.
- `save and resume boundaries` - Define save, resume, verification, and sensitive-data boundaries.
- `secure completion links` - Define secure token and merchant completion URL model.
- `partner packet creation` - Plan partner API packet creation flow.
- `prefill` - Prefill public session from internal packet/form setup.
- `individual completion links` - Create individual packet public completion links.
- `sensitive prefill removal` - Remove sensitive personal prefill fields from New Application
  MVP.
- `business-sensitive data handling` - Decide long-term handling for business-sensitive fields such as
  EIN.

Route/session/UI candidates:

- `merchant form shell` - Build merchant-facing route and form shell foundation.
- `form navigation` - Build mobile-first form progress and section navigation.
- `Welcome step` - Build Welcome and early email capture step.
- `merchant data steps` through `merchant flow QA` - Later merchant-facing data-step and QA slices.

Sensitive/later:

- `Bank step` - Bank step with sensitive-data guardrails.
- `Documents step` - Documents step with requested document placeholders.
- `final packet delivery` - Final signed packet and merchant copy.
- `document request model` - Document request and uploaded document model.
- `partner packet creation` - Partner API packet creation flow.

Likely overlap:

- `resume and sensitive-data boundaries` and `save and resume boundaries` overlap on resume, no-OTP, and sensitive boundaries.
  `save and resume boundaries` should now carry the Option A sensitive-data storage, masking, and
  same-browser resume boundary. OTP or verified resume is future Option B work
  and should not block MVP Bank or Documents.
- `evergreen delivery mode` and `evergreen form model` overlap with
  `docs/evergreen-online-forms.md`.
- `earlier merchant experience` may be mostly superseded by the dedicated merchant-facing project.

## 11. Dependency Graph

- Sequence doc before schema.
- Schema before public route/session.
- Session before merchant-facing autosave.
- Reusable merchant profile direction before cross-product prefill.
- Option A sensitive-data storage boundary before bank storage or reuse.
- Option A private document storage boundary before document upload.
- Session and conversion rules before API intake.
- Package policy before final required-field enforcement.
- Application snapshots before relying on reusable profile updates for
  historical submissions.

## 12. First Safe Coding Issue After implementation planning

Recommended issue title:

`Add online forms and public submission session schema foundation`

Scope:

- Additive schema.
- Migrations.
- Source attribution fields.
- Public form/session tables.
- Initial reusable merchant profile direction if safe.
- Types/helpers if useful.

Explicitly out of scope for that first coding issue:

- Public routes.
- UI.
- Conversion.
- API intake.
- E-sign.
- PDF generation.
- Processor submission.
- Sensitive bank/document storage unless separately scoped.

## 13. Risks And Open Decisions

Risks:

- Creating application rows too early.
- Exposing internal routes publicly.
- Collecting sensitive data before security/storage boundaries exist.
- Importing v0 UI before the session model exists.
- Treating reusable merchant data as silent resubmission.
- Letting future profile edits rewrite historical submitted facts.

Open decisions:

- Long-term route canonicalization and naming cleanup.
- Token expiration and revocation.
- Form publish and versioning rules.
- Conversion threshold.
- Where online forms live in navigation.
- Duplicate merchant detection.
- Cross-product prefill confirmation UX.
- Application snapshot boundaries.
- Sensitive banking reuse rules.
- Future Option B verified resume rules for cross-browser or cross-device
  sensitive resume.
- Long-term handling for business-sensitive fields such as EIN, including
  masking, reveal controls, and storage posture.

## 14. Guardrails

- No underwriting.
- No risk scoring.
- No approval or denial decisioning.
- No processor submission.
- No boarding automation.
- No PDF or e-sign unless separately scoped.
- No broad auth loosening.
- No public access to internal routes.
- No destructive migrations.
- No silent reuse or resubmission of merchant data without confirmation.
- No sensitive values in `public_submission_sessions.autosaveData`.
- No raw sensitive redisplay after save.
- No sensitive data reuse before explicit storage and security decisions.
