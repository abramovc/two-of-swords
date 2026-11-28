# Data Model Direction

Status: original model direction. This document preserves useful rationale from
the packet setup model era, but it is superseded for current First Usable Packet runtime
behavior by [First Usable Packet Data Lifecycle](first-usable-packet-data-lifecycle.md).
Use the committed schema in `db/schema.ts` and current module actions before
treating any "not implemented" language here as current.

For the packet setup model packet setup, package policy, readiness, and future persistence
proposal, see [Packet Setup Model](packet-setup-model.md).

For the next online forms, application sources, merchant-facing secure
completion, public submission session, and cross-product merchant reuse track,
see [Online Forms Implementation Sequence](online-forms-implementation-sequence.md).

## Current Repo State

The current schema and runtime have moved beyond the original baseline. They
include Application-backed individual packet setup, package identity, recipient
records, optional pricing records, public submission sessions, individual packet
completion links, document records, and nullable signature-required setup
metadata. They also include the Fiserv-specific signing-input snapshot and
encrypted snapshot protected-value tables. Some richer model direction remains
future or partial, including broader Processor Target modeling and package-
policy behavior not already represented by the current schema/actions.

## Core Direction

### Merchant

Merchant is a shared, reusable business entity. It should eventually support
cross-product reuse so future product applications can prefill known merchant
data and ask the user to confirm or update it.

### Product Application

Product Application is product-specific. The first product type is
`payment_processing`. Current First Usable Packet behavior creates or ensures
Applications at different points by path: reusable public forms start with a
public submission session and may ensure an in-progress Application after email
capture, while individual packets are Application-backed up front.

### Public Submission Session

Public Submission Session is a temporary public-form session before conversion.
Opening a public form should not create a normal application row.

### Application Snapshot

Application Snapshot is a historical copy of submitted values for a specific
product/application. Reusable merchant profile updates should not rewrite what
was submitted in the past. That generic historical model remains direction, not
a description of the implemented Fiserv signing-input snapshot used to freeze
pre-sign inputs.

### Packet Package

Packet Package controls collection policy:

- Required fields.
- Required documents.
- Pricing templates.
- Signature default.
- Attached PDFs/documents.
- Visible packet/online form sections.

Do not hardcode CardConnect as the universal model. CardConnect-style CSV data
can seed field thinking, but required fields must be package-driven rather than
globally required.

### Processor Target

Processor Target is optional at first and can be selected later. A merchant may
start with `productType = payment_processing`, `packetPackage =
pre_application`, and no final processor selected.

## Pricing

Pricing should support:

- Package-dependent pricing templates.
- Custom pricing.
- Modified-from-template state.
- A future advanced pricing drawer/caret for deeper package-specific fields.

Pricing stays on the Start page for current quick-send setup.

## Owners / Principals

The historical storage direction allows repeatable owners/principals and
recipient/signer relationships.

For the current v1 signature-required Full Standard product presentation,
Owner 1 = Signer. Agents do not configure owner count or signer/owner
decoupling during initial setup. The storage model retains future flexibility
for additional owners and a decoupled signer, but that capacity is not current
v1 product support. See
[Full Standard Signed Packet Contract](full-standard-signed-packet-contract.md)
for the canonical product decision. This historical document is not a current
schema reference.

## Recipients / Signers

Recipients/signers are repeatable records. They are used for secure-link
delivery and/or signature routing. Signature required yes/no should determine
whether Recipient / Signer blocks readiness.

## Banking

Banking direction:

- Deposits and withdrawals use the same account by default.
- If that default is unchecked, support a second account.
- Bank account purpose is deposits, withdrawals, or both.

## Documents

Document model direction:

- Separate document requirements from uploaded documents.
- Requirements can be package-driven.
- Agent upload can satisfy a merchant requirement.
- Satisfied requirements should not ask the merchant for the same document
  again later.

## MCC

MCC should be a reference list, exposed through a searchable dropdown/query bar.
CSV/Middesk-style files are seed/reference sources, not universal product logic.

## Guardrails

This model direction does not authorize implementation of processor submission,
underwriting, risk scoring, or decisioning. It also does not by itself authorize
merchant-facing signing ceremony, accepted-signature enforcement before
Submitted, Page 9 final signed-packet behavior, or protected completed-copy
delivery beyond the approved signed-packet contracts and current runtime gaps.
