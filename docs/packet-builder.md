# Internal New Application Packet Builder

Status: product and implementation guidance for the internal packet-builder
surface. For current Application/session ownership and public completion
behavior, use [First Usable Packet Data Lifecycle](first-usable-packet-data-lifecycle.md).
For signed-packet direction, use [Full Standard Signed Packet Contract](full-standard-signed-packet-contract.md)
and the current implementation gap map.

The Internal New Application Packet Builder is the internal agent surface for
setting up an Application Packet. It is not a wizard and it is not
underwriting.

## Product Shape

- Start page = quick-send packet setup.
- Right rail = packet readiness and status.
- Tabs = deeper packet details only when needed.
- Pricing stays on Start for now.
- Debug packet state can remain visible while the model is still being shaped,
  but it should not expose EIN, bank values, sensitive personal values, or broad
  raw JSON snapshots.

## v0 Implementation

v0-backed packet-builder work must follow the
[v0 implementation rules](v0-implementation-rules.md). Treat v0 handoff/source
files as implementation references, not loose inspiration.

## Initial Package Options

- PreApplication
- CardConnect
- FiServ
- High Risk

## Start Page Scope

The Start page should include:

- Packet Package selection.
- Assigned Agent.
- Pricing setup.
- Signature required yes/no.
- Recipient / Signer.
- Readiness summary.
- Merchant completion link for individual packet completion when scoped.
- Save draft.
- Preview packet.
- Future send action.

The future send action may eventually mean "Send for signature" when
signature is required, or "Send to merchant" / "Send information request" when
signature is not required.

## MVP Setup Data Boundaries

`/applications/new` should not invite agents to prefill sensitive personal or
bank data for MVP.

Do not ask agents to prefill:

- SSN.
- DOB.
- Personal/home address.
- Government ID.
- Bank account number.
- Routing number.

Merchants should enter those values in the public completion flow when required
by the package or packet.

Agents may prefill MVP-safe packet completion context:

- Business legal name.
- DBA.
- Entity type.
- Industry/MCC.
- Business phone.
- Website.
- Business address.
- EIN.
- Business start date.
- Business descriptor / products-services description.
- Signer/contact basics such as first name, last name, email, phone, title,
  role, or signing role when modeled.
- Processing basics such as monthly volume, average ticket, fulfillment timing,
  and payment/channel mix when modeled.

EIN is business-sensitive, but for MVP it may be prefilled by the agent and
reviewed by the merchant in `/forms/packet/[token]`. Avoid unnecessary EIN
exposure in logs, analytics, debug panels, broad JSON/debug surfaces, or
screenshots. Long-term EIN masking, reveal controls, and storage posture are a
later decision.

## Recipient / Signer Language

Use Recipient / Signer instead of signer-only language. Some packets may be sent
to gather information without requiring a signature. The same person may later
become a signer, but not every send requires signature.

The initial Recipient / Signer section should stay small:

- First name.
- Last name.
- Email.
- Package-required title only when a separately scoped packet contract requires
  it at setup time.

The current Full Standard signed pilot is narrower: `/applications` initial
setup collects legal business name plus Owner 1/signer first name, last name,
and email. It does not collect signer title, owner count, or signer/owner
separation. Owner 1 title is completed later in the public Owner step.

General packet-builder concepts may later support additional recipients or
signers. The v1 signature-required Full Standard contract supports exactly one
signer; do not add multi-signer routing, ordering, or countersignature behavior
under that work.

Phone, title, role, and signing role are nonsensitive contact/setup fields and
may be added when scoped for packet completion prefill. Keep this section
focused; do not turn it into sensitive personal/applicant data entry.

## Owners And Recipients

The storage model may preserve separate and repeatable owner/principal and
recipient/signer records for future capabilities.

- Owners are repeatable conceptually.
- Recipients/signers are repeatable conceptually.
- An owner can also be a signer, but does not have to be.
- A signer can be different from the owner.
- A signer is often the applicant, owner, or principal for the business.
- A signer can also be different from the applicant, owner, or principal.

Future completion rules may support conditional public-form questions such
as "Is this signer also an owner/principal?" or equivalent package-specific
language. Do not permanently conflate recipient, signer, applicant, owner, and
principal concepts.

For the current signature-required Full Standard v1 pilot, Owner 1 = Signer.
`application_recipients` is the authoritative persisted signing identity, and
agents do not configure owner count, `signerIsOwner = false`, or signer/owner
decoupling. `/applications/new` is a legacy neighboring flow, not the signed
pilot entry. Use `docs/full-standard-signed-packet-contract.md` as the canonical
contract; future storage flexibility must not be presented as current product
support.

## Assigned Agent

Assigned Agent should default to the current user and be persisted later as a
user reference. It replaces the larger stale "assignment/preferences" scope for
the current builder.

## Right Rail

The right rail should stay tight:

- Packet readiness.
- Recipient / Signer summary.
- Dynamic status/action summary.
- Debug packet state for now.

When a merchant completion link is available, keep the label honest and scoped
to completion. Do not present it as e-sign, PDF generation, or processor
submission.

## Guardrails

Do not introduce underwriting, risk scoring, decisioning, public merchant
workspace access, full merchant-facing signing, accepted-signature enforcement
before Submitted, Page 9 final behavior, protected completed-copy delivery,
boarding automation, processor submission, or production send behavior unless
separately scoped.

Do not create placeholder Merchants. Current First Usable Packet behavior allows
individual packet setup to create the source Application up front; do not create
extra automatic Application records outside that scoped lifecycle. Do not make
OTP a blocker for the MVP public completion flow.

## Current Repo State

The current `/applications/new` route creates scoped reusable public forms and
Application-backed individual Standard/Fiserv packet links through server
actions. Some older Start/right-rail/tabs rationale in this document remains
useful, but verify current UI, schema, and actions before treating any
implementation-state statement here as current.
