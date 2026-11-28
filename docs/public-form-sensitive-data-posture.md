# Public Form Sensitive Data Posture

## 1. Purpose

This document defines the current MVP sensitive-data posture for
merchant-facing public forms. It applies to public completion through
`/forms/[slug]` for reusable online forms and `/forms/packet/[token]` for
one-off individual packet completion links.

This is a product and security boundary document. It does not authorize runtime
code, schema changes, migrations, Bank, Documents, Review, Submit, OTP,
storage, encryption, upload behavior, PDF mapping, e-sign, processor
submission, underwriting, KYC/KYB decisioning, or risk scoring.

For the practical implementation guide to current Bank and Owner Identity
storage boundaries, see `docs/sensitive-data-boundaries.md`.

The dedicated Sensitive Data Reveal exception documented there is internal,
authenticated, Application-level, and explicitly authorized. It grants no raw
value reveal, resume, or replacement authority to `/forms/[slug]`,
`/forms/packet/[token]`, continuation links, or any other public merchant link.
Public saved-value behavior in this document remains masked and
replacement-from-scratch.

The intended [Applications API v1](applications-api-v1-contract.md#merchant-bank-display-and-replacement)
permits partner Bank prefill only as an optional complete valid four-field group.
This is not the internal `/applications/new` prefill flow and is not implemented.
Once authoritative protected data/session lineage is initialized, reuse the
existing merchant bank-name/type/masked-ending display without requiring re-entry,
and complete replacement-from-scratch while intake is editable. Never reveal or
rehydrate full saved routing/account numbers. Add no new Bank acknowledgment or
checkbox and do not bypass signing locks. Full partner API retrieval does not
grant raw merchant-form reveal authority; other rules below are unchanged.

For current First Usable Packet MVP lifecycle behavior, including when
reusable online forms and individual packets create or update Application
records, see `docs/first-usable-packet-data-lifecycle.md`. The lifecycle doc is
the current source of truth for application/session ownership; this document
remains the source of truth for public-form sensitive-data posture.

## 2. Current Decision: Option A

The MVP posture is Option A:

- Do not require OTP before a merchant enters sensitive data.
- Keep merchant-facing completion low friction.
- Allow Bank, PII, and Document information in the same public session.
- Support same-browser/session continuation for the MVP.
- Individual Packet links authorize eligible unfinished-workspace resume across browsers/devices, including ordinary progress and approved masked summaries. Reusable forms retain their existing resume contract.
- Treat OTP or verified resume as a later Option B enhancement, not as a
  blocker for Bank or Documents.
- Have merchants enter sensitive personal/applicant data in the public
  completion flow for MVP instead of having agents prefill it internally.

Option A keeps completion low friction. Individual Packet link-based resume is
permitted under the scoped contract below. Sensitive values must stay out of
generic autosave JSON and remain protected in a separate storage boundary. They
must never be shown back raw after save.

## 3. Current Public Session Lifecycle

The current public form flow starts at `/forms/[slug]` for reusable online
forms or `/forms/packet/[token]` for individual packet completion links.

- The route remains public.
- Public sessions use HTTP-only cookies scoped to the relevant public form or
  packet path.
- Raw session tokens stay cookie-only.
- The database stores only session token hashes.
- Non-sensitive public form progress persists to
  `public_submission_sessions.autosaveData`.
- `autosaveData.business` stores current Business step values.
- `autosaveData.owners` stores current owner/contact profile values.
- `autosaveData.processing` stores current Processing profile values.

The public flow does not create placeholder Merchant records.

Application creation and update timing is owned by
`docs/first-usable-packet-data-lifecycle.md`:

- Reusable online forms start with a public submission session. Email capture
  can create or ensure an in-progress Application for that session, and submit
  updates that Application.
- Individual packets are application-backed up front. Public Start and
  Application-data completion update the existing source Application. For the
  exact signed `applications_detail` Full Standard cohort, this pre-sign
  handoff remains `in_progress`, unsubmitted, and routes to Review. The current
  journey then continues through freeze, accepted execution, durable
  submission, and authoritative finalization; use the lifecycle document for
  that branch.

Do not infer Application-before-Merchant rules from this sensitive-data posture
doc. Use the lifecycle doc for current application/session ownership, and use
this document for the sensitive-data boundary.

Longer-term Merchant profile reuse, product application history, and generic
historical submitted-Application snapshots remain future product direction.
Fiserv signing-input snapshots are an implemented, narrower pre-sign mechanism;
their protected storage behavior is owned by `docs/sensitive-data-boundaries.md`.

## 4. Field Classification

### Non-Sensitive Autosave Data

These values may remain in `public_submission_sessions.autosaveData` for MVP
autosave, prefill, and review progress:

- Business legal name.
- DBA.
- Entity type.
- Industry.
- Business address.
- Business email.
- Business phone.
- Website.
- Business start date.
- Business descriptor / products-services description.
- Signer full name.
- Signer title.
- Signer email.
- Signer phone.
- Basic signing role.
- Processing volume and ticket estimates.
- Payment mix.
- Refund policy.
- Fulfillment timing.
- Previous processor notes.
- Chargeback history.

### Business-Sensitive MVP Prefill Data

These values are business-sensitive, but are allowed for MVP agent prefill and
merchant review in `/forms/packet/[token]` when they are already part of the
safe packet setup context:

- EIN.

EIN is not the same sensitivity class as SSN, DOB, personal/home address, or
government ID for the current MVP. It may be visible to the merchant for review
and update, but should not be unnecessarily exposed through logs, analytics,
debug panels, screenshots, or broad JSON/debug surfaces. Long-term EIN storage,
masking, and reveal posture remains a separate decision.

### Sensitive Protected Data

These values must use a separate sensitive-data boundary:

- Bank account number.
- Routing number.
- SSN.
- DOB.
- Government ID.
- Personal/home address if collected.
- Owner identity facts beyond the basic contact profile.
- Raw sensitive values of any kind.

These sensitive personal/applicant values should not be agent-prefilled from
`/applications/new` for MVP. The merchant should enter them in the public
completion flow when the packet or package requires them.

Bank routing and account data should also not be agent-prefilled from
`/applications/new` for MVP. The merchant should enter bank data in the public
completion flow through the protected Bank boundary.

### Document/File Data

Document files and sensitive document payloads are not autosave data.

- Raw document files must not be stored in Postgres JSON.
- Document files must not be stored in `autosaveData`.
- Private document references may be sensitive when they expose access paths,
  storage keys, or payload details.
- Review surfaces should show document type, status, and safe filename or
  receipt summaries, not raw document content.

### Gray Areas / Special Notes

Do not treat all PII the same. Current owner/contact fields already persist in
`autosaveData.owners`; that is acceptable for the current MVP because they are
basic contact/intake values. For the v1 signature-required Full Standard pilot,
Owner 1 is the signer and `application_recipients` is the authoritative signing
identity. Future storage capacity for separation is not current product
presentation. That product relationship is owned by
`docs/full-standard-signed-packet-contract.md`; this sensitive-data posture doc
only classifies which values may live in normal autosave.

Regulated or highly sensitive identity values are different. SSN, DOB,
government ID, personal/home address, and owner identity facts beyond the basic
contact profile must move through the sensitive-data boundary.

For prefill, safe prefill should be limited to non-sensitive business profile,
owner/contact basics, processing basics, and the allowed business-sensitive MVP
fields listed above. Prefill must not create a new OTP requirement.

## 5. What Remains In `autosaveData`

`public_submission_sessions.autosaveData` remains the non-sensitive progress
surface.

Allowed categories:

- `business`.
- `owners` basic contact/profile values.
- `processing`.
- Non-sensitive step progress and review metadata.
- Masked-only references if needed later.

Masked-only references must not contain reversible raw values.

## 6. What Must Not Go In `autosaveData`

Never store these values in `public_submission_sessions.autosaveData`:

- Bank account values.
- Routing values.
- SSN.
- DOB.
- Government ID.
- Personal/home address if collected.
- Raw document files.
- Sensitive document payloads.
- Raw sensitive values of any kind.

## 7. Sensitive Storage Boundary

Sensitive values require a separate storage boundary from
`public_submission_sessions.autosaveData`.

The MVP storage design should provide:

- A separate table and/or storage boundary for sensitive payloads.
- Encrypted or otherwise protected sensitive payloads.
- A masked summary safe for UI display.
- Server-action access only.
- No raw values in logs.
- No raw values in analytics.
- No raw values in screenshots.
- No raw values in debug output.
- No raw values in generic JSON payloads.

The public route may accept sensitive values, but persistence must cross this
boundary immediately. Generic autosave should only receive non-sensitive data or
safe masked summaries.

## 8. Individual Packet Resume

For Individual Packets, a valid, otherwise eligible completion link authorizes
resume of the existing unfinished Application/session without the original
browser cookie. Ordinary progress and approved masked summaries may resume;
raw protected values must never be redisplayed. Cookies provide browser
continuity, not authority to create a competing workspace. Resuming must not
rotate another browser's existing session token.

Start resolves Application-wide lineage under an Application lock. Exactly one
eligible unfinished session resumes; no existing session permits atomic creation
and document-request initialization. Multiple or contradictory sessions fail
closed. Expired, revoked or submitted sessions are not absence and do not permit
a new workspace. Historical duplicates require separately approved recovery.

## 9. Other Resume Boundaries

Reusable forms retain their existing cookie and continuation-link behavior.
No verification flow is added. Packet-link authorization does not broaden
completed-copy access, signing eligibility, internal Reveal, expiration,
revocation, archive or submission rules. Completed-copy access retains its
separate original-cookie and purpose-scoped credential checks.

## 10. Masked Summaries After Save

After sensitive values are saved, merchant-facing screens should show only
masked summaries.

Examples:

- Bank account ending in 1234.
- Uploaded document received.
- Identity information saved.

Raw sensitive values are never displayed back to the merchant after save.

## 11. Replacement Behavior

Sensitive values use replace-from-scratch behavior.

- Do not reveal raw saved values for edit-in-place flows.
- If something needs to change, the merchant enters the replacement values from
  scratch.
- Old encrypted values are replaced only when the merchant intentionally
  submits replacement values.
- Do not automatically erase old sensitive data just because the link opens in a
  different browser or device.
- Old sensitive data remains securely stored on the original session until it is
  intentionally replaced or removed by retention/deletion policy.

## 12. Evergreen And Individual Packet Alignment

Evergreen online forms and individual online packets should mirror the same
merchant-facing completion experience as much as possible.

Shared merchant-facing intake through Application Review:

1. Welcome.
2. Email capture.
3. Business.
4. Owner 1 / signer where applicable.
5. Processing.
6. Bank.
7. Documents.
8. Review.

After Application Review, terminal behavior is path-specific. Reusable, legacy,
and unsigned eligible flows may submit and show confirmation. The exact signed
`applications_detail` Full Standard flow continues through
`Review application → Pricing and terms → Adopt and sign → Completion`, with
accepted execution and finalization governed by the signed-packet contracts.

Different source/setup context:

- `evergreen_form`: reusable public link with lower prefill.
- `individual_packet`: agent-created unique packet/session link for a known
  intended recipient when available, with potentially richer prefill.

Both paths should preserve source attribution while using the same Option A
sensitive-data posture.

## 13. Document Storage Posture

Document upload work must follow the same sensitive-data boundary.

- File bytes do not go in Postgres.
- Document files do not go in `autosaveData`.
- Use private upload storage.
- Store database metadata only.
- Review screens show filenames, status, type summaries, and receipt state, not
  raw content.
- Retention and deletion posture must be explicit before production.

## 14. Submit/Intake Posture

Submit normally marks the public session submitted, except for the exact signed
`applications_detail` Full Standard completion boundary. That branch remains
`in_progress` and unsubmitted until accepted execution; the guarded signed flow
then durably records submission before downstream finalization.

Do not create placeholder Merchants. Application creation and update behavior is
path-specific and owned by `docs/first-usable-packet-data-lifecycle.md`:
reusable online form submit updates the Application ensured during email
capture, and individual packet submit updates the existing source Application.

Merchant creation happens only after admin review and approval.

## 15. Option B Future

Option B is future verified resume.

It may add:

- OTP or equivalent verification.
- Cross-device sensitive resume.
- Stronger replacement flows.
- Verified access to previous submitted sensitive summaries.

Option B is an enhancement, not a blocker for MVP Bank or Documents.

## 16. Guardrails

- No OTP blocker for Bank or Documents in MVP.
- No sensitive values in `public_submission_sessions.autosaveData`.
- No raw sensitive redisplay after save.
- No public-link access to prior sensitive values without the original session.
- No auto-erasure when the link opens in a different browser.
- No Merchant creation before admin approval.
- No placeholder Merchants.
- No extra automatic Application records outside the scoped First Usable Packet
  lifecycle.
- This posture document does not authorize PDF mapping or e-sign. It does not
  negate the implemented private pre-sign PDF/signing-input snapshot foundation.
- No processor submission.
- No underwriting.
- No KYC/KYB decisioning.
- No risk scoring.
