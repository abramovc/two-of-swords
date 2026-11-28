# Full Standard Signed Packet

Runtime caveat: the supported one-signer Full Standard path implements
Review/Pricing, immutable freeze, accepted execution before Submitted,
authoritative finalization, and protected same-browser merchant signed-PDF
download. Not every broader contract below is implemented. Use
`docs/assistant-brain/15-application-status-and-signed-packet-operational-contract.md`
before representing multi-signer behavior, completed-copy email, generalized
return-later access, or recovery as live.

Use `docs/full-standard-signed-packet-contract.md` as the source of truth for
v1 Full Standard signed-packet activation, lifecycle, freeze, delivery, and
rollback. Use
`docs/assistant-brain/14-application-lineage-and-post-sign-correction.md` for
Application lineage, Application Continue, Correct and resend, replacement, and
public Continue/Resume vocabulary. Use
`docs/assistant-brain/15-application-status-and-signed-packet-operational-contract.md`
for the operational relationship between Application status, signed-packet
lifecycle, submission, artifact ownership, follow-up, visibility, and reporting.
Use
`docs/assistant-brain/16-application-activity-and-attention-contract.md` for
Application Activity, meaningful failure history, non-blocking Activity
reliability, and the Attention boundary.

Core model:

- Full Standard is the product package name. Current runtime uses
  `packetPackage = "fiserv"` for that package. `processorTarget` is separate,
  and `fiserv-citizens-mpa` is the current concrete PDF/template identity.
- Signed-packet lifecycle is separate from Application Status, append-only
  events, and derived attention conditions.
- Application `submitted` is the durable merchant-completion boundary. For
  signature-required Applications, required signer executions must be accepted
  before `submitted`. It does not mean finalized or delivered.
- V1 signed-packet stages are `draft`, `ready`, `link_available`,
  `in_progress`, `ready_to_sign`, `finalizing`, and `completed`.
- `sent` is an invitation/delivery event, not a stage. `archived` is an
  Application-level concern, not signed-packet progression.
- Activation is limited to new compatible individual Full Standard packets with
  `signatureRequired = true`, an intended signer, pricing, required document
  policy, active secure completion link, and compatible finalization/template
  capability.
- Signature-required Full Standard v1 supports exactly one signer and up to
  three owners. Signer and Owner 1 are separate persisted concepts even when
  `signerIsOwner = true` initializes Owner 1 from signer values. Later changes
  to one must not silently rewrite the other.
- `signatureRequired = null` is legacy/unspecified. Do not infer signed or
  unsigned behavior from `null`.
- Field/document completion and stage `ready_to_sign` do not make a
  signature-required Application submitted. `ready_to_sign` can exist while
  Application status remains `in_progress`.
- After every required signer execution is durably accepted and the merchant
  intentionally submits, Two of Swords records Application `submitted` before
  downstream finalization, delivery, notifications, webhooks, or integrations.
- Before `signature_execution_accepted`, an explicit Return to application can
  invalidate the freeze and move the signed stage back to `in_progress`. Browser
  Back must not silently reopen editing.
- Once `signature_execution_accepted` is persisted against the frozen packet,
  included inputs, signer identity, pricing/legal copy, template, and mapping
  versions are locked. Material correction after that requires Correct and
  resend.
- One-signer MVP only: no signer routing, ordering, countersignatures, or
  multi-signer flow. The ceremony binds persisted signer identity, public
  session, completion link, and Application. Do not treat one signer as a
  permanent invariant.
- Final artifacts are immutable outputs from one frozen input set. Completed
  artifacts must not be regenerated from later Application edits.
- Correct and resend creates or opens a related replacement Application through
  `replacement_for`; the original Application remains completed and the
  original artifact remains finalized.
- Current completed-copy behavior provides the merchant a protected
  same-browser signed-PDF download. Internal artifact access includes the signed
  PDF and certificate. Completed-copy email, generalized return-later access,
  and merchant certificate-sharing policy remain future work.
- Delivery failure does not move the signed packet out of `completed`; it
  creates an event and attention condition.
- Post-submission finalization failure does not reverse Application
  `submitted`.
- Server-side actions/routes must enforce freeze guards. UI hiding is not
  sufficient.

Related ownership:

- `docs/application-status.md`: current Application status semantics.
- `docs/application-status-and-signed-packet-operational-contract.md`:
  Application status and signed-packet operational contract.
- `docs/first-usable-packet-data-lifecycle.md`: current public
  intake/session/Application runtime behavior.
- `docs/fiserv-self-managed-signing-ceremony.md`: ceremony evidence and
  certificate expectations.
- 10N-508: lineage, `continued_from`, `replacement_for`, Field Continuity,
  Correct and resend, replacement-in-progress, and public Continue/Resume
  vocabulary.
- 10N-509: operational relationship between Application status and
  signed-packet lifecycle.
- 10N-510: Application Activity, meaningful failure history, non-blocking
  Activity reliability, and Attention separation.
