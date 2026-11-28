# Packet Setup Model

## Purpose

This document defines the planned packet setup, package policy, and readiness
model for packet setup model before any schema or persistence implementation. It is a
modeling artifact only. It should guide future implementation, especially
packet setup persistence, but it does not authorize code, schema, migration, UI, PDF, e-sign,
merchant secure flow, or processor submission work.

Status: historical proposal. Do not use the "Current Repo State" inventory
below as current schema truth. Use `db/schema.ts`, current actions, and
`docs/first-usable-packet-data-lifecycle.md`. For the current signed Full
Standard product contract, use
`docs/full-standard-signed-packet-contract.md`.

## Current Repo State

The current repo already has:

- `users`
- `organizations`
- `organization_memberships`
- `merchants`
- `applications`
- `application_status`
- `pricing_templates`

The current repo does not yet have:

- Packet setup.
- Packet package policy.
- Application pricing rows.
- Assigned Agent field.
- Recipient / Signer records.
- Owner/principal records.
- Document requirements.
- Uploaded document satisfaction model.
- MCC reference table.
- `productType`.
- `processorTarget`.
- `signatureRequired`.

## Core Entities And Relationships

These are intended product/model concepts, not current implementation.

### Organization

The tenant/workspace boundary. Users, merchants, product applications, package
configuration, pricing templates, and packet records should remain
organization-scoped.

### User

An authenticated internal user. Users can create application records and may be
assigned as the current owner/agent for a packet setup.

### Merchant

A shared, reusable business entity. A merchant can have one or more Product
Applications over time.

### Product Application

A product-specific application for a merchant. The first product type is
`payment_processing`.

### Packet Package

The selected package type, such as PreApplication, CardConnect, FiServ, or High
Risk.

### Packet Instance / Application Packet

The packet-specific setup and collection state tied to a Product Application.
This is the object prepared by the Internal New Application Packet Builder.

### Packet Setup

The mutable setup facts required for internal quick-send readiness, including
package, pricing, Assigned Agent, signature requirement, and recipients.

### Package Policy

The package-driven rules for visible sections, required fields, document
requirements, pricing templates, signature default, and attached
PDFs/documents.

### Assigned Agent

The internal user currently responsible for the application packet. This should
default to the current user but remain transferable later.

### Processor Target

The eventual processor or partner destination. This is optional at first and can
be selected after enough information is gathered.

### Owner / Principal

A repeatable person/entity record for ownership or principal data. Owners are
separate from recipients/signers.

### Recipient / Signer

A repeatable recipient record used for future secure-link delivery and/or
signature routing. Recipient / Signer is separate from owner/principal data.

### Pricing Selection

The selected pricing path for the packet: template pricing, custom pricing, or
modified-from-template pricing.

### Document Requirement

A requested or required document item, usually produced by package policy.

### Uploaded Document

An uploaded file or file reference that can satisfy one or more document
requirements.

### MCC Reference

A reference-list entry for merchant category code selection and search.

## Product Application

`productType` starts with `payment_processing`.

A Product Application belongs to one merchant and one organization. It can exist
before the final Processor Target is selected. `processorTarget` should be
optional because a realistic workflow can begin with a PreApplication package,
collect enough information to understand the merchant, then choose CardConnect,
FiServ, a High Risk partner, or another future processor later.

Requiring Processor Target at creation would force agents to guess too early and
would make PreApplication packets feel like processor-specific packets before
they are ready to be routed.

## Packet Packages

Initial package options:

- PreApplication.
- CardConnect.
- FiServ.
- High Risk.

A package should drive:

- Required fields.
- Required documents.
- Pricing templates.
- Signature default.
- Attached PDFs/documents.
- Visible packet/online form sections.
- Future package-specific behavior.

CardConnect CSV is a seed/reference input, not the universal model. Required
fields are package-driven, not globally required.

## Packet Setup

Minimum packet setup facts that should eventually be persisted:

- `productType`.
- `packetPackage`.
- Optional `processorTarget`.
- `assignedAgentUserId`.
- `signatureRequired`.
- Recipient / Signer list.
- Pricing mode.
- Selected pricing template, if any.
- Custom or edited pricing values.
- Readiness-relevant state.
- Future snapshot fields before send.

Do not persist these as canonical facts:

- Button labels.
- Readiness text.
- Tab labels.
- v0-only component state.
- PDF-only field names.
- Debug-only local state.

## Assigned Agent

Assigned Agent defaults to the current user. It should be persisted as a user
reference and stay separate from `createdByUserId`.

`createdByUserId` answers who created the record. Assigned Agent answers who is
currently responsible for it. Keeping them separate supports transfers when an
agent or employee leaves.

## Recipient / Signer

Use Recipient / Signer naming.

MVP fields:

- First name.
- Last name.
- Email.

Do not add phone or title for now.

Recipients/signers are repeatable conceptually. They are used for future
secure-link delivery and/or signature routing. They are distinct from
owner/principal records. An owner can be a signer, but does not have to be. A
signer can be different from the owner.

## Signature Required

`signatureRequired` yes/no is part of packet setup and package policy.

If `signatureRequired = false`, Recipient / Signer should not block readiness.
The future action can be "Send to merchant" or "Send information request".

If `signatureRequired = true`, Recipient / Signer is required before a future
send-for-signature action. The future action can be "Send for signature".

This model does not implement send behavior.

## Pricing

Pricing stays on Start for now.

Pricing should be package-dependent and support:

- Template pricing.
- Custom pricing.
- Modified-from-template pricing.
- Future advanced pricing drawer/caret for deeper fields.

advanced pricing remains later advanced/deeper pricing configuration. It should not
duplicate the Start quick-pricing setup.

## Owners / Principals

Owners/principals are repeatable records and are separate from
recipients/signers. They are needed for owner/principal personal fields.

An owner may also be a signer, but that is not required. More complicated
ownership/signing scenarios can be future packet-specific behavior.

For signature-required Full Standard v1, use
[Full Standard Signed Packet Contract](full-standard-signed-packet-contract.md):
Owner 1 = Signer, with no current owner-count setup or signer/owner decoupling.
The storage model may retain future capacity for additional owners and a
decoupled signer, but that is not current v1 product support.

## Banking

Deposits and withdrawals use the same account by default. If that default is
unchecked, support a second bank section.

Bank account purpose can be:

- Deposits.
- Withdrawals.
- Both.

## Documents

Document requirements are separate from uploaded documents.

Requirements should come from the selected Packet Package. An agent upload can
satisfy a merchant requirement. If an agent upload satisfies the requirement,
the merchant should not need to upload the same document later.

Add/toggle required behavior is future/admin-aware. It is not an immediate
persistence requirement unless explicitly scoped.

## MCC

MCC should be a reference list and later appear as a searchable dropdown/query
bar.

Middesk/CSV source data is seed/reference data. Do not hardcode MCC values as
business logic.

## Readiness Model

Initial readiness checks:

- Packet selected.
- Assigned Agent selected.
- Pricing selected.
- Signature required yes/no selected.
- If `signatureRequired = true`, required signer identity captured according to
  the package contract.

Readiness should be derived from saved canonical facts. It should not be stored
as primary truth unless a later audit/snapshot requirement needs a persisted
readiness result.

## Snapshot Rules

Before a future send, the app likely needs to snapshot:

- Selected package.
- Package policy version.
- Pricing selection/details.
- Recipient / Signer details, and package-specific signer identity where
  required.
- `signatureRequired`.
- Document requirements at send time.
- Relevant field policy at send time.

Snapshotting is future-facing. It should not trigger send, e-sign, PDF, secure
merchant flow, or processor submission implementation now.

## Suggested Future Persistence Shape

This is a practical MVP-safe direction, not an implementation request.

### MVP Candidate

- Expand `applications` or introduce `productApplications` for:
  - `productType`
  - optional `processorTarget`
  - organization and merchant relationship
- Add `applicationPacketSetups` for:
  - application/product application reference
  - `packetPackage`
  - `assignedAgentUserId`
  - `signatureRequired`
  - setup status fields if needed
- Add `applicationRecipients` for:
  - packet/application reference
  - first name
  - last name
  - email
  - role in routing, if needed later
- Add `applicationPricing` for:
  - pricing mode
  - selected pricing template reference or static key
  - custom pricing values
  - modified-from-template indicator or derivation inputs

### Later Or Admin-Dependent

- `applicationOwners`
- `applicationDocumentRequirements`
- `applicationUploadedDocuments`
- `mccCodes`
- `packageDefinitions`
- `packagePolicies`

Admin Management can later own package definitions, field library rules, pricing
templates, document requirements, MCC import, and package attachments. For the
first persistence slice, use the smallest shape that preserves the model and
does not force Admin Management to be built first.

## Open Questions / Decisions Needed Before packet setup persistence

- Does `productType` live directly on `applications`, or should a separate
  Product Application table be introduced now?
- Is packet setup embedded on `applications`, or does it live in a separate
  `applicationPacketSetups` table?
- How should package policy snapshots be versioned before send?
- Do pricing templates remain static config for the next slice, or does packet setup persistence
  rely on DB-backed pricing templates?
- Are document requirements modeled in the first persistence slice, or deferred
  until Documents tab/Admin Management work?
- How much general Recipient / Signer persistence is needed before first
  persistence outside the signature-required Full Standard v1 contract?
- How much owner/principal persistence is needed before first persistence, if
  any?
- Should Processor Target be represented as a free enum/key first, a nullable
  text field, or a future reference table?
- Should modified-from-template be stored directly, derived from value diffs, or
  both snapshotted later?

## Recommended Next Implementation Sequence

1. Finish packet setup model.
2. packet builder extraction frontend-only cleanup/extraction.
3. packet setup persistence persistence.
4. Deeper tabs after the setup model is stable.

## Guardrails

This model does not authorize:

- Schema implementation.
- Persistence implementation.
- PDF generation.
- E-sign.
- Merchant secure flow.
- Public merchant access.
- Processor submission.
- Underwriting.
- Risk scoring.
- Approval/denial decisioning.
- Boarding automation.
