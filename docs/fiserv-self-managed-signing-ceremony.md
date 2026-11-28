# Fiserv Self-Managed Signing Ceremony

## 1. Purpose and authority

This document defines the Fiserv self-managed signing ceremony contract for
signing ceremony. It is the implementation-ready source of truth for Fiserv signer rules,
review, consent, typed signature, initials, evidence, state, certificate, and
final-artifact handoff expectations.

This contract defines product and engineering behavior. The current-
implementation inventory below describes the shipped supported ceremony and
its remaining architectural boundaries. This document does not by itself
provide legal/compliance approval.

Follow-on consumers:

- final PDF composition owns final signed PDF composition, certificate creation, protected
  artifact persistence, idempotency, and access control.
- synthetic signing QA owns end-to-end synthetic QA across draft generation, signing,
  finalization, artifacts, access, and sensitive-data checks.
- Full Standard signing integration consumes this Fiserv ceremony for the Full Standard Application
  signing and finalization contract without redefining Fiserv evidence.
- signed-packet policy owns persisted Full Standard package, signing, and artifact policy
  snapshots.
- merchant signing ceremony implemented the merchant-facing signing ceremony for supported
  individual packets.

earlier duplicate proposal is older duplicate decision context. It must not be revived as a
separate implementation track.

For the v1 Full Standard signed-packet activation, freeze, contractual lifecycle,
completed-copy delivery, legacy compatibility, and rollback contract, see
[Full Standard Signed Packet Contract](full-standard-signed-packet-contract.md).
For the signed-packet operations operational contract that keeps Application status,
signed-packet lifecycle, submission, artifact ownership, events, and attention
separate, see
[Application Status And Signed-Packet Operational Contract](application-status-and-signed-packet-operational-contract.md).
This ceremony document remains the source of truth for Fiserv signer evidence,
consent, initials, signature, and certificate expectations.

## 2. Current implementation boundary

Current runtime facts:

- `application_recipients` stores recipient rows with first name, last name,
  email, application relationship, organization relationship, and sort order.
- `application_packet_setups.signatureRequired` exists as package setup
  metadata, but it does not alone activate a signing ceremony.
- `individual_packet_completion_links` stores one-off packet link metadata,
  including token hash, public path, status, expiration, revocation, last-opened
  timestamp, application relationship, and setup snapshot.
- `public_submission_sessions` stores public session status, source
  relationships, session token hash, email/name, UTM/referrer/landing/embed
  metadata, autosave data, conversion relationships, submitted timestamp,
  converted timestamp, and last-seen timestamp.
- Current public review has a review acknowledgement checkbox. For Fiserv the
  visible copy is "I have reviewed the application details shown above."
- The Fiserv PDF mapping contract identifies signature, initials, signed-date,
  signer, certificate, and artifact metadata entries.
- The Fiserv draft PDF generator fills only eligible draft fields and skips
  `signature` and `artifact` mapping sections.
- signed review routing keeps the exact eligible signed `applications_detail` Application and
  session `in_progress`, unsubmitted, and routes the merchant to `/review`.
- signing-input snapshots implements trusted signed-target resolution, signing-input revision,
  signing-input snapshots, snapshot-specific encrypted protected values,
  signed-Review/template/mapping/pricing/signer/source provenance, populated
  signable-PDF generation, private Blob storage, invalidation, retry/cleanup,
  and active resolution.
- The populated signable PDF is a private pre-sign input artifact. It is not a
  final signed PDF or certificate.
- Signing-ceremony, signing-evidence, artifact-version, artifact-object, and
  finalization-attempt schema/helper foundations exist.
- Merchant Review/Pricing invokes the signing-input freeze and preserves signed-
  Review provenance.
- The merchant-facing ceremony captures authority, affirmative electronic-
  signature consent, signature adoption, initials, and accepted execution.
- Accepted execution and merchant intent durably submit the Application before
  finalization.
- Finalization consumes the immutable signing-input snapshot and accepted
  evidence and produces the authoritative signed PDF/certificate pair.
- Protected completed-copy behavior and post-sign correction/resend boundaries
  are governed by the Full Standard signed-packet and Application-lineage
  contracts.

Sensitive Data Reveal remains independent from the signing ceremony. Starting
signing or creating a signing snapshot does not itself disable reveal, and
signing-snapshot protected values are not reveal authority or fallback. The
authoritative finalized signed PDF/certificate pair terminates reveal
eligibility; see [Sensitive Data Boundaries](sensitive-data-boundaries.md).

## 3. Self-managed signing decision and fallback gate

Recommended decision: self-managed typed signing is the intended implementation
path for the Fiserv packet.

The MVP ceremony uses a typed signature. The signer types or confirms their
legal name, confirms or edits initials, provides title and authority, reviews
the final application/terms, gives affirmative e-signature consent, and
completes the ceremony. Current supported-path finalization generates visible
PDF appearances and protected artifacts from the captured ceremony evidence.

Production use remains gated on approval of:

- Signature appearance.
- Final PDF/artifact format.
- Required Fiserv signature, initials, title, and date placements.
- Consent and disclosure language.
- Evidence and certificate contract.

Vendor fallback remains preserved. Use a vendor-managed signing path if Fiserv,
legal/compliance review, security review, product approval, or implementation
constraints prevent approval of the self-managed approach.

This document does not state that Fiserv has accepted the proposed approach,
signature appearance, field placements, flattening/finalization posture, or
artifact format. Those remain explicit confirmation requirements until direct
authoritative evidence exists.

## 4. Signer identity and authority contract

Required ceremony identity and authority evidence:

- Confirmed legal name.
- Signer email.
- Signer title as free text business title.
- Structured signer authority value:
  - `Owner`
  - `Authorized officer`
  - `Authorized representative`
  - `Other`
- Authority explanation when authority is `Other`.
- Affirmative statement that the signer is authorized to sign for the business.
- Protected internal relationships where available, including Application,
  public session, completion link, recipient, organization, and signing attempt
  relationships.

The ceremony must not require DOB, SSN, government ID, bank account, routing
number, document payloads, or similar raw sensitive identity values as ceremony
evidence. The ceremony records a signer assertion of authority; it does not
perform ownership verification or authority adjudication.

## 5. Review, consent, and disclosure contract

Signing must occur only after final review of the application and applicable
pricing, agreement, and disclosure material where that material is explicitly
enabled in the runtime. Ordinary shared Application-data Review rows hide
pricing; the supported signed Full Standard journey presents functional
Review/Pricing before execution. The existing public review acknowledgement is
distinct from e-signature consent and is not enough by itself to complete
signing.

The ceremony requires an affirmative e-signature consent action. The final
legal/disclosure copy must be reviewed and approved before production use.
This document intentionally does not draft definitive legal disclosure
language.

Signing evidence must snapshot:

- Disclosure copy identity and version.
- Ceremony contract identity and version.
- PDF template identity and version.
- PDF mapping identity or fingerprint.
- Relevant package or packet policy snapshot identity where available.
- Signer-confirmed identity, authority, consent, signature, initials, and
  timestamp evidence.

The production disclosure text, consent copy, and retention posture require
legal/compliance review.

## 6. Typed signature and initials contract

Recommended decision: MVP supports typed signature only.

Typed signature requirements:

- The signer types or confirms their legal name.
- The confirmed typed signature value is separate from any generated visible
  PDF appearance.
- Finalization generates a deterministic visible signature appearance from the
  confirmed typed signature.
- Drawn signature is future-compatible but out of scope for MVP.
- Do not store or propose drawn stroke payloads for the MVP ceremony.

Initials requirements:

- Initials are prefilled from the signer-confirmed legal name.
- The signer must explicitly confirm or edit initials before completing
  signing.
- Initials are separate ceremony evidence from the full typed signature.
- Final initials must not be silently generated without signer confirmation.

Source-of-truth distinction:

- Signer-confirmed typed signature value: ceremony evidence.
- Confirmed initials value: separate ceremony evidence.
- Generated visible signature or initials appearance: deterministic artifact
  input produced from confirmed ceremony evidence.
- Final PDF placement: finalization concern owned by final PDF composition after required
  Fiserv placements are approved.

Raw signature values, initials values, and generated appearances must not be
sent to logs, analytics, query strings, debug output, generic reports, or broad
browser props.

## 7. Signed date, timestamp, and request evidence

The authoritative completion timestamp must be server-generated UTC. Client
timestamps may support UI display but are not authoritative ceremony evidence.

The visible signed date in the PDF must follow a documented display-timezone
rule. The timezone context must be stored or derivable from the signing
evidence snapshot. The exact display rule remains a follow-on implementation
detail, but it must be deterministic and recorded before final artifact
generation.

IP address and user-agent capture are not required by signing ceremony. They remain an
explicit legal/compliance and retention decision. If later approved, IP address
and user agent belong in protected signing evidence metadata. They must not
appear in the visible PDF, broad certificate output, analytics, logs, query
strings, debug output, generic JSON, or broad browser props.

## 8. Signing and finalization state model

Signing/finalization state is a separate conceptual lifecycle. Do not add
signing values to Application Status. Application Status remains the internal
queue label described in `docs/application-status.md`.

Conceptual states:

| State | Meaning | Recoverable |
| --- | --- | --- |
| `review_pending` | Application, pricing, agreement, or disclosure review is not ready for signing. | Yes |
| `ready_to_sign` | Required review material and policy snapshots are ready and the signer can start the ceremony. | Yes |
| `signing_in_progress` | A signer has started but has not completed the ceremony. | Yes |
| `signed_pending_finalization` | Ceremony evidence is complete and waiting for final PDF/certificate finalization. | Yes |
| `finalized` | Final signed PDF and certificate artifacts are generated, stored, checksummed, and access-controlled. | No, except by supersession |
| `finalization_failed` | Ceremony evidence exists, but final PDF/certificate generation or storage failed honestly. | Yes |
| `expired` | Incomplete signing attempt or link expired before completion. | Terminal for that attempt |
| `voided` | An authorized actor explicitly voided the attempt or finalized packet. | Terminal for that version |
| `superseded` | A finalized artifact version was replaced by a later signed version. | Terminal for the prior version |

Allowed transitions:

- `review_pending` -> `ready_to_sign` when required review material and
  snapshots are ready.
- `ready_to_sign` -> `signing_in_progress` when the signer starts.
- `signing_in_progress` -> `ready_to_sign` when the attempt is abandoned before
  evidence completion and a new attempt is allowed.
- `signing_in_progress` -> `signed_pending_finalization` when required signer
  identity, authority, consent, signature, initials, timestamps, and versions
  are complete.
- `signed_pending_finalization` -> `finalized` when finalization successfully
  creates and stores final artifacts.
- `signed_pending_finalization` -> `finalization_failed` when finalization
  fails without invalidating completed evidence.
- `finalization_failed` -> `signed_pending_finalization` or `finalized` through
  idempotent retry when the signed evidence remains valid.
- Any nonterminal incomplete state may move to `expired` when the link or
  attempt expires.
- Any active or finalized version may move to `voided` through an explicit,
  actor-attributed void action.
- `finalized` -> `superseded` only when a replacement ceremony and artifact
  version is completed.

After finalization, the signed evidence snapshot, final PDF bytes/checksum,
certificate bytes/checksum, template identity, mapping identity, disclosure
version, ceremony version, signer identity/authority snapshot, and completion
timestamp become immutable for that artifact version.

Finalized artifacts are superseded rather than overwritten.

## 9. Retry, correction, resend, expiration, void, and supersession

Pre-signature-execution correction:

- Before `signature_execution_accepted` is successfully persisted, a signer may
  correct typed signature, initials, title, authority, or consent inputs by
  replacing the unaccepted ceremony input.
- The final completed evidence snapshot must reflect the confirmed values at the
  time `signature_execution_accepted` is persisted.
- After `signature_execution_accepted`, normal editing cannot resume. If
  finalization fails, retry from the same frozen packet and accepted signature
  execution; the signer does not consent or sign again.

Post-signature-execution correction:

- After `signature_execution_accepted`, material Application correction uses the
  `replacement_for` Application path defined in
  `docs/application-lineage-and-post-sign-correction-contract.md`.
- Artifact-level technical replacement creates a new ceremony/artifact version
  only within the same immutable signed-content path.
- The prior finalized artifact is preserved and linked as superseded.

Resend:

- Resending a link or reminder must not mutate completed evidence.
- Resend/delivery events, if implemented, belong in protected metadata or
  append-only event history.

Expiration:

- Expiration ends an incomplete signing attempt or link.
- Exact timeout durations are unresolved and belong to follow-on product and
  implementation decisions.

Void:

- Void is explicit, actor-attributed, timestamped, and preserves prior
  evidence.
- Void must not delete or rewrite historical evidence.

Supersession:

- Supersession preserves the prior finalized artifact and links it to the
  replacement.
- Original artifacts remain preserved according to later retention rules.

Duplicate-finalization guard:

- Multiple final artifacts must not be created accidentally for one completed
  ceremony attempt/version.
- Finalization must use idempotency keyed to the ceremony attempt/version.

Exact table design, retry counters, lock strategy, resend implementation, and
timeout durations are follow-on implementation details.

## 10. Multiple-signer compatibility

MVP may enforce one signer. The ceremony contract must not make exactly one
signer a permanent data-model invariant.

Future-compatible expectations:

- Each signer has distinct identity, authority, consent, signature, initials,
  timestamp, completion state, and evidence.
- Later implementation can add signer order/sequence.
- A packet can eventually require one or more signer completions before final
  artifact generation.
- Full routing, multi-party envelopes, delegation, and parallel/sequential
  signer UI are out of scope for signing ceremony.

## 11. Fiserv visible PDF field contract

signing placement established the accepted current launch placement contract below.

| Field | Current mapping use | Inventory page(s) | Inventory kind | Placement posture | Required status |
| --- | --- | --- | --- | --- | --- |
| Section 8 signature | `signature.appearance` | 8 | graphical overlay | One Times-Italic appearance; no independent widget | Required |
| `Signature1.Name` | `signature.signerName` target | 8 | text widget | Print Name of Signer | Required |
| `Signature1.Title` | `signature.signerTitle` target | 8 | text widget | Title | Required |
| `Signature1.Date` | `signature.signedDate` target | 8 | text widget | Ceremony-timezone visible date | Required |
| `MerchantRep.Initials1` | `signature.initials` target | 1 | text widget | Confirmed initials | Required |
| `MerchantRep.Initials2` | `signature.initials` target | 2 | text widget | Confirmed initials | Required |
| `MerchantRep.Initials3` | `signature.initials` target | 3 | text widget | Confirmed initials | Required |
| `MerchantRep.Initials4` | `signature.initials` target | 4 and 5 | repeated text widgets | Both visible appearances retained | Required |
| `MerchantRep.Initials5` | `signature.initials` target | 6 and 7 | repeated text widgets | Both visible appearances retained | Required |
| Section 9 TeleCheck ACH | none | 8 | intentionally blank | No `ACH.*` output | Required blank |
| Section 10 Personal Guaranty | none | 8 | intentionally blank | No guarantor signature output | Required blank |

Verified mechanical bottom-left rectangles from the current inventory:

- `MerchantRep.Initials1`: page 1, `[555.383, 17.498, 593.061, 31.417]`
- `MerchantRep.Initials2`: page 2, `[554.853, 12.322, 592.533, 26.242]`
- `MerchantRep.Initials3`: page 3, `[554.682, 13.085, 592.362, 27.004]`
- `MerchantRep.Initials4`: page 4, `[554.722, 16.453, 592.402, 30.372]`
- `MerchantRep.Initials4`: page 5, `[554.722, 16.78, 592.402, 30.699]`
- `MerchantRep.Initials5`: page 6, `[554.644, 14.323, 592.324, 28.242]`
- `MerchantRep.Initials5`: page 7, `[554.644, 10.894, 592.324, 24.814]`
- `Signature1.Title`: page 8, `[218.927, 421.523, 289.255, 435.19]`
- `Signature1.Name`: page 8, `[90.028, 404.836, 198.685, 418.504]`
- `Signature1.Date`: page 8, `[218.927, 404.693, 289.255, 416.083]`
- Section 8 graphical signature: page 8,
  `[58.406, 421.288, 198.518, 435.190]`

Final composition materializes draft widget appearances, applies these accepted
marks, removes every Widget annotation, and removes `/AcroForm`. The separate
eSignature certificate remains a distinct artifact.

## 12. Evidence and certificate contract

### Visible signed PDF

The visible signed PDF should include only approved Fiserv-visible values, such
as:

- Generated signature appearance.
- Confirmed initials.
- Signer name.
- Signer title.
- Signed date.

The visible PDF must not include IP address, user agent, internal database IDs,
raw public tokens, token hashes, private storage metadata, storage paths,
signed URLs, raw sensitive values, or debug metadata.

### eSignature certificate

The eSignature certificate should be a safe, shareable ceremony summary for
authorized recipients. It may include:

- Safe ceremony reference.
- Signer name, email, title, and authority.
- Authority explanation when authority is `Other`.
- Signing mode.
- Affirmative consent result.
- Disclosure version.
- Ceremony version.
- Server completion timestamp.
- Timezone/display rule.
- Template identity, version, and checksum.
- Mapping version or fingerprint.
- Final PDF checksum.
- Certificate version and checksum.
- Void or supersession relationship where applicable.

The certificate should not require visible internal database IDs. Internal IDs
may remain protected metadata. IP address and user agent should not be broad
certificate output unless legal/compliance review explicitly approves that
posture.

### Protected signing metadata and events

Protected metadata and events may eventually include:

- Internal IDs and relationships.
- IP address and user agent if approved.
- Signing attempt IDs.
- Idempotency keys and duplicate-finalization guards.
- Retry and correction events.
- Resend or delivery events.
- Expiration events.
- Void events.
- Finalization attempts and results.
- Protected storage identifiers.
- Actor metadata.

Signing, consent, completion, finalization, void, expiration, and supersession
evidence should be append-only. Artifact download/access-event tracking is not
a required ceremony feature in signing ceremony and remains a later operational decision.

## 13. Artifact immutability, access, and idempotency handoff

final PDF composition must be able to rely on this contract. For material post-sign
Application correction, use
`docs/application-lineage-and-post-sign-correction-contract.md`; artifact
version supersession is technical artifact history, not Application lineage or
Application status.

- Final artifacts are Application-owned and access-controlled.
- Final artifacts must not use public Blob or storage URLs.
- Final signed PDF bytes and checksum are immutable for an artifact version.
- Certificate bytes and checksum are immutable for an artifact version.
- Template, mapping, disclosure, ceremony, signer, authority, consent, and
  timestamp snapshots are immutable for an artifact version.
- Finalization must be idempotent for a ceremony attempt/version.
- Retries after PDF generation or storage failure must not create duplicate
  valid final artifacts.
- Technical artifact replacement creates a new version and supersedes the prior
  artifact version for the same signed content path.
- Original artifacts remain preserved according to later retention rules.

This contract does not define table names, storage provider design, download
routes, merchant-copy behavior, or retention/deletion implementation.

## 14. Sensitive-data and observability boundaries

Ceremony evidence must not contain raw bank account, routing, DOB, SSN,
government ID, document payload, or similar protected values.

Never expose these in logs, analytics, query strings, debug output, generic
JSON, generic reports, broad browser props, or broad page-context snapshots:

- Raw public tokens or token hashes.
- Raw sensitive values.
- Raw signature values.
- Confirmed initials values outside the protected ceremony/artifact path.
- Generated signature or initials appearances.
- IP address or user agent outside protected evidence if later approved.
- Internal storage paths, Blob paths, or signed URLs.
- PDF bytes or certificate bytes.
- Private storage metadata.

Certificate output must remain safe to share with authorized recipients.

## 15. Decisions and approvals register

Approved product decisions from signing ceremony:

- Self-managed signing is the intended implementation path for the Fiserv
  packet.
- MVP uses typed signature only.
- The signer types or confirms their legal name.
- Finalization generates a deterministic visible signature appearance from the
  confirmed typed signature.
- Drawn signature is future-compatible but out of scope for MVP.
- Do not store drawn stroke payloads for MVP.
- Initials are prefilled from confirmed legal name.
- The signer explicitly confirms or edits initials.
- Initials are separate ceremony evidence.
- Signer title is free text.
- Signer authority is structured as `Owner`, `Authorized officer`,
  `Authorized representative`, or `Other`.
- `Other` requires an explanatory value.
- The ceremony requires an affirmative statement that the signer is authorized
  to sign for the business.
- The ceremony does not verify ownership or adjudicate authority.

The launch placement, typed-signature appearance, seven initials, required
Title/Name/Date fields, blank ACH/Guaranty sections, and flattened final-PDF
format are settled by signing placement and v3 PDF validation. Broad merchant rollout acceptance
and later multi-party signing remain separate work.

Legal/compliance review still required:

- E-signature consent copy.
- Disclosure copy and versioning posture.
- Whether IP address and user agent should be captured, retained, or shown.
- Certificate contents and shareability.
- Retention/deletion posture for signed evidence and artifacts.
- Vendor fallback decision if self-managed approval fails.

Historical follow-on implementation decisions from signing ceremony (current shipped
status is recorded in section 2):

- Schema/table design.
- Signing attempt/version identifiers.
- Exact signing state enum names.
- Timeout durations.
- Idempotency and locking implementation.
- Resend/delivery implementation.
- Merchant-copy behavior.
- Download/access-event tracking.
- Storage provider and protected access implementation.

Explicitly out of scope for signing ceremony:

- Runtime signing behavior.
- Schema or migrations.
- PDF stamping or flattening.
- Signed artifact generation or storage.
- Certificate generation or storage.
- Signing event persistence.
- IP address or user-agent capture.
- Processor submission.
- Boarding automation.
- Underwriting, risk scoring, approval, or denial behavior.

## 16. Original follow-on issue handoff

final PDF composition:

- Owns final signed PDF composition and certificate generation.
- Validates required signature, initials, signed date, signer name/title,
  consent, disclosure version, ceremony version, template version, mapping
  fingerprint, and required application values before storing final artifacts.
- Applies generated signature appearance, initials, name, title, and signed
  dates to approved Fiserv destinations.
- Decides and implements PDF flattening/finalization after required approval.
- Stores final PDF and certificate in protected Application-owned storage.
- Implements immutable or intentionally versioned artifacts, checksums,
  idempotency, and access control.

synthetic signing QA:

- Owns end-to-end synthetic QA for draft generation, signing, final signed PDF
  composition, certificate, storage, access control, metadata, idempotency, and
  sensitive-data boundaries.
- Verifies all approved signature, initials, name, title, and date placements
  visually or programmatically.
- Confirms missing evidence cannot create a misleading final artifact.

Full Standard signing integration:

- Extends this Fiserv ceremony into the Full Standard Application signing and
  finalization integration contract.
- Must not redefine the lower-level Fiserv evidence, PDF, or certificate
  contract.
- Keeps Full Standard Application as one package, not a separate signature
  package.

signed-packet policy:

- Owns persisted package, signing, disclosure, mapping, template, signer,
  merchant-copy, and final-artifact policy snapshots for Full Standard
  Application packets.
- Must support one-signer MVP without making exactly one signer permanent.
- Must keep final artifact metadata separate from mutable draft/autosave data.

merchant signing ceremony:

- Owns merchant-facing ceremony implementation for signature-required
  individual packets.
- Captures the evidence defined here through successful
  `signature_execution_accepted`, then hands that accepted execution to
  finalization.
- Must transition to an honest finalization-pending or failure state, not a
  finalized state, until final PDF composition succeeds.
- Must preserve current public packet sensitive-data and token boundaries.
