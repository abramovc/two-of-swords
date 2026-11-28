# Sensitive Data Boundaries

## Purpose

This is the implementation and operating guide for sensitive-data boundaries in
Two of Swords after the Bank and Owner Identity work. It explains how sensitive values
are entered, displayed, replaced, and stored in product flows.

This is not a broad legal, compliance, or security policy. It is the practical
source of truth for engineers and reviewers changing sensitive fields.

## Core Principles

The [Applications API v1 draft](applications-api-v1-contract.md) specifies a
separate **intended, not implemented** partner prefill/retrieval boundary. It
permits raw protected input at creation and full current authorized retrieval,
including merchant-added values after signing/finalization, through purpose-specific
guarded no-store API responses and partner inspection. Actual-actor audit must
commit before raw release; machine credentials do not impersonate recently
authenticated humans. The optional internal reveal flag and lifecycle restriction
are not the partner retrieval grant. Current human/public flows below are unchanged.
Encrypted protected stores, raw-free ordinary JSON/props/telemetry, immutable
snapshot evidence and masked public merchant rehydration remain mandatory.
API Bank prefill is settled as optional all-or-none: omit all four Bank keys or
supply a complete valid group; reject partial/null/blank/invalid groups before
creation. It does not authorize partial Bank records or placeholder values.
The existing merchant saved summary and replacement-from-scratch UI remain:
bank name/type and masked endings can display without re-entry, never full saved
routing/account numbers. Future API initialization must establish protected
record/public-session authority and preserve the editable replacement path before
freeze. Add no new Bank acknowledgment or checkbox; existing account-number
confirmation during replacement and general Review/consent remain. Full
authorized partner retrieval is unchanged.

- Raw sensitive values must not be stored in
  `public_submission_sessions.autosaveData`.
- Raw sensitive values must not be stored in `applications.draftData`.
- Raw saved sensitive values are masked by default and must not be redisplayed
  through public merchant surfaces or ordinary internal Application, Owner, or
  Bank surfaces. The dedicated Application-level Sensitive Data Reveal boundary
  below is the only current exception.
- Replacement is from scratch. Do not prefill an existing raw saved value into a
  replacement control.
- Masked summaries are allowed when they are intentionally designed for display.
- Field-level replacement is preferred over combined sensitive payloads.
- Do not invent new sensitive-data patterns when the Bank or Owner Identity
  patterns already cover the use case.
- Raw sensitive values must not be placed in logs, analytics, debug output,
  action return payloads, query params, or generic page props.

If future v1 completed-copy email is separately approved, the signed PDF may be
emailed to the merchant as an attachment plus a protected download link after
final artifact completion. That emailed PDF would become an uncontrolled
merchant copy. The current merchant boundary is protected same-browser signed-
PDF download. Neither current nor future completed-copy behavior loosens the
raw-value, storage URL, token, log, activity metadata, autosave, or draft JSON
boundaries in this document. See
[Full Standard Signed Packet Contract](full-standard-signed-packet-contract.md)
and
[Application Status And Signed-Packet Operational Contract](application-status-and-signed-packet-operational-contract.md).

## Public / Merchant Behavior

Merchants enter sensitive values in the public completion flow when the package
requires them. Public entry does not make those values safe for generic autosave.

- Bank values save through the Bank sensitive-data boundary.
- Fiserv date of birth and SSN save through Owner Identity sensitive records.
- Date of birth displays as presence-only, such as `Date of birth saved`.
- SSN may display the safe last four digits only, such as
  `SSN ending in 1234`.
- Same-browser continuation and authorized Individual Packet cross-browser unfinished resume can show approved masked summaries only.
- Raw sensitive values are never rehydrated into the public form after save.
- Date of birth and SSN are saved independently. Saving or replacing one must
  not require, read, preserve, or overwrite the other.

## Internal / Admin Behavior

Agents do not prefill date of birth or SSN before sending an application to a
merchant. Sensitive applicant values should be supplied through the public flow
or through an explicitly scoped secure internal replacement control.

Internal users may replace sensitive values from scratch only when a secure
replacement control exists. Internal replacement should follow the Bank-style
UX:

- Display the existing masked summary.
- Provide a blank replacement input when the user edits the field.
- Save the replacement value through the sensitive-data boundary.
- Return and display only the updated masked summary.

Ordinary internal Application, Owner, and Bank surfaces never show raw saved date
of birth, SSN, routing number, account number, or similar sensitive values.
Replacement must update the sensitive table only and must not store replacement
values in normal draft JSON. Replacement-from-scratch is separate from the
dedicated reveal operation.

## Sensitive Data Reveal

Raw saved date of birth, SSN, routing number, and account number are masked by
default. The only current exception is the dedicated internal Application-level
Sensitive Data Reveal boundary. Where applicable and saved, release requires all
of the following:

- An authenticated Clerk session.
- An active local organization membership.
- Normal server-enforced Application authorization.
- The explicit default-false `can_reveal_sensitive_data` membership capability;
  membership role or `admin` alone is insufficient.
- An eligible Application lifecycle.
- Approved `clerk_recent_first_factor` assurance.
- Exact protected-session authority.
- A durable sensitive-access audit committed before release.

Reveal reads the current protected Owner Identity and Bank records. It does not
copy protected values into autosave, Application draft data, signing snapshots,
ordinary Application props, or a reveal-specific store. Signing-snapshot
protected values are not reveal authority, a reveal source, or a fallback.
Protected-session authority is owned by
[First Usable Packet Data Lifecycle](first-usable-packet-data-lifecycle.md).

Before offering Reveal or initiating recent-authentication, the server resolves
that same protected-session authority and checks safe protected-record presence
and structural metadata without decrypting values. Authoritative absence hides
the Reveal action, starts no authentication ceremony, and creates no
sensitive-data access audit event. Malformed, unreadable, contradictory, or
ambiguous protected state is not classified as ordinary absence and continues
to fail securely.

Owner Identity presence remains field-level, so one saved DOB or SSN is enough
to offer Reveal and missing Owner sibling fields do not block values that exist.
Bank remains atomic under the current storage contract: one valid saved Bank
record contains both routing and account number. A malformed Bank record is a
secure-access or integrity failure, not partial Bank availability.

The current protected field set applies to the Fiserv/Full Standard package.
Standard PreApplication does not currently own the Fiserv protected DOB, SSN, or
Bank field set, so those values are not applicable there. Do not imply that every
Application contains all four values.

Raw values are returned only by the guarded reveal operation and exist
temporarily in modal-local client state. The reveal UI does not persist them.
Ordinary page and React Server Component data, broad client state, Assistant
context, logs, analytics, URLs, Activity text, autosave JSON, and Application
draft JSON remain raw-free.

The client clears its reveal state when the modal is hidden or closed, the route
changes, the component unmounts, the session ends, or freshness expires. These
application controls do not guarantee clipboard clearing, cryptographic
zeroization of browser memory, screenshot prevention, or protection from local
browser extensions or processes.

Sensitive access is recorded in the dedicated append-only
`application_sensitive_data_access_events` security-evidence boundary, separate
from ordinary collaboration Activity. Safe audit metadata includes the actor,
organization, Application, timestamp, released categories, assurance/policy, and
result. The audit must never contain raw protected values, masked endings, OTPs,
Clerk tokens, or clipboard values. Audit persistence and transaction commit must
succeed before raw release; failure prevents the values from being returned.

## Storage Model

Current sensitive storage boundaries:

- Bank: `public_submission_bank_accounts`.
- Owner identity: `public_submission_owner_identity_records`.
- Frozen signing values:
  `application_signing_input_snapshot_protected_values`.

Owner identity records are field-level. There is one row per
`public_submission_session_id`, `owner_index`, and `field_key`.

Examples:

- Owner index `0` / `date_of_birth` (product-facing Owner 1).
- Owner index `0` / `ssn` (product-facing Owner 1).

The encrypted payload holds the raw sensitive value. The masked summary holds
only the safe display value. Date of birth and SSN must not be coupled together
in one combined encrypted payload.

For an eligible signed Full Standard Application, the trusted server-side freeze
operation may decrypt the current Bank, DOB, and SSN source records long enough
to construct the populated signable PDF. It stores the PDF in private Blob
storage and re-encrypts the exact signing values into snapshot-specific rows.
The current snapshot protected store contains Owner 1 DOB/SSN plus Bank name,
account type, routing number, and account number. Bank name and account type are
protected in this store because that is the current freeze implementation; this
does not redefine them as the same public sensitivity class as raw routing or
account numbers.

Ordinary snapshot values and provenance must not contain raw protected values.
Ordinary client-facing and generic surfaces—including browser props, client
components, browser-exposed server-action results, generic Application
payloads/read models, logs, analytics, URLs/query parameters, and debug
output—receive only safe snapshot references or masked summaries. Except for the
dedicated reveal operation described above, they never receive raw protected
values, PDF bytes, private Blob keys, token hashes, or permanent private URLs.
The normal freeze result exposed to its calling action remains a safe snapshot
reference.

Inside the protected server boundary, trusted signing and finalization consumers
may use the approved active resolver to access protected canonical values plus
private snapshot storage identity, checksum, and object metadata. They must not
forward those values to the browser, copy them into generic JSON, place them in
logs, analytics, URLs, or broad props, or create a parallel bypass around the
resolver. The populated signable PDF is a private pre-sign artifact, not the
final signed merchant copy.

Material protected-source replacement increments the Application signing-input
revision and invalidates any building or active snapshot. Signing must resolve a
current snapshot or refreeze; stale snapshot identity fails closed.

## Current Field Behavior

- Routing number and account number: encrypted Bank values with masked Bank
  summaries.
- Fiserv date of birth: encrypted raw value with a presence-only summary.
- SSN: encrypted raw value with a last-four summary.

Known follow-ups:

- Personal and home address sensitive-data posture.

## QA Expectations

For sensitive-data changes, Codex should prove the boundary behavior, not just
that the UI renders.

- Raw values are absent from `public_submission_sessions.autosaveData`.
- Raw values are absent from `applications.draftData`.
- Replacement touches only the intended sensitive field.
- Public UI shows summaries only after save.
- Ordinary internal UI shows summaries only after save; raw values can appear
  only through the guarded reveal operation when every reveal gate passes.
- Reveal does not copy raw values into generic JSON, ordinary page props,
  Assistant context, logs, analytics, URLs, or Activity text.
- Reveal audit commits before release, and audit failure releases no raw values.
- Bank behavior is not regressed when Owner Identity behavior changes.
- Snapshot-protected rows contain the exact expected encrypted key set, while
  ordinary snapshot values and provenance contain no raw protected values.
- Active resolution rejects stale revision, provenance, protected-row, checksum,
  Blob, or relationship state, including a change committed during Blob
  verification.
- Failed, abandoned, or superseded builds clean up only objects owned by the
  applicable build attempt and cannot delete a winning object's private Blob.
- Synthetic QA proves zero scoped database rows and private Blob residue after
  cleanup.
- Protected internal route QA should use the Codex Chrome extension. If Codex
  cannot access the protected route through that context, it should stop and
  report the blocker instead of guessing.

Use `docs/qa-process.md` to choose the QA profile. Sensitive storage and
replacement changes usually need Profile 3 DB side-effect proof, and may also
need Profile 4 when schema, migrations, storage configuration, or
production-sensitive behavior changes.
