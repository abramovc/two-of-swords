# Product Direction

Status: product direction and concept overview. For current First Usable Packet
runtime behavior, use [First Usable Packet Data Lifecycle](first-usable-packet-data-lifecycle.md).
For signed-packet direction and current gaps, use
[Application Status And Signed-Packet Operational Contract](application-status-and-signed-packet-operational-contract.md).
For the canonical authenticated workspace surfaces, use
[Canonical Workspace Surfaces Contract](canonical-workspace-surfaces-contract.md).
For Payment Processing economics and durable ownership, use
[Payment Processing Economics v1 Contract](payment-processing-economics-v1-contract.md).

Two of Swords is building an internal merchant application and intake platform for
agents and internal users. The immediate objective is the First Usable Full
Standard Signed Packet, following:

`Review application → Pricing and terms → Adopt and sign → Completion`

## MVP Focus

- Internal users can create and manage merchant application packet work.
- Agents can prefill core packet setup and merchant intake information.
- The Internal New Application Packet Builder supports quick-send setup and
  readiness/status tracking.
- Standard PreApplication and Full Standard are the immediate product focus.
  Full Standard currently uses runtime package key `fiserv`.
- Public completion and the trusted signing-input freeze are implemented for
  the exact eligible Full Standard `applications_detail` cohort. Unsigned
  completion submits normally. The supported signed journey continues through
  merchant Review/Pricing, accepted execution, durable signed submission, and
  authoritative finalization.
- For v1, Owner 1 is the signer. Agents do not configure owner count or
  signer/owner separation during initial setup.
- Finalization consumes the immutable signing input and accepted execution
  evidence to produce the authoritative signed PDF/certificate pair. The
  current merchant flow provides protected same-browser signed-PDF download;
  generalized return-later delivery and post-sign correction/resend follow
  their owning signed-packet and Application-lineage contracts.

## Non-Goals

These are explicitly out of scope unless separately approved:

- Underwriting.
- Risk scoring.
- Approval/denial decisioning.
- Boarding automation.
- Processor submission.
- Public merchant flow or public merchant access outside scoped public
  form/session routes.
- Processor-specific expansion beyond the approved Full Standard cohort.
- Multi-owner or signer/owner-decoupled v1 presentation.

## Product Concepts

### Organization

The tenant/workspace boundary for internal two-of-swords data. The current repo
already has organization-scoped users, merchants, and applications.

### User

An authenticated internal user, such as an admin or agent. Users are backed by
Clerk identity and local database records.

### Merchant

A shared, reusable business entity. A merchant can eventually have more than one
Product Application over time. Future product applications should be able to
prefill known reusable merchant data, but the merchant or internal user must
confirm or update it before submission.

One Merchant has one Payment Processing product. That product is the durable
owner of its Payment Processing economics profile. Future MIDs and processors
may live beneath it; existing Merchants without economics profiles are
grandfathered.

### Product Application

A product-specific application record. The first product type is
`payment_processing`. An Application is the capture point for Payment Processing
economics during promotion, but it is not the durable owner of the resulting
economics profile.

### Packet Package

The selected package/policy for an Application Packet. The immediate product
focus is Standard PreApplication and product-facing Full Standard. Full
Standard is currently backed by runtime key `fiserv`; CardConnect and High Risk
remain legacy/future concepts rather than current MVP focus.

### Packet Instance / Application Packet

The packet-specific setup and collection state for a Product Application. It is
the product object the internal builder prepares.

### Public Submission Session

A temporary public-form session used before or alongside the durable
Application work item, depending on intake path. Opening a reusable public form
should not create a normal application row by itself. Current First Usable
Packet runtime can create or ensure an in-progress Application after reusable
email capture, and individual packets are application-backed up front.

For current application/session ownership, use
`docs/first-usable-packet-data-lifecycle.md`.

For the v1 signature-required Full Standard signer and owner relationship, use
`docs/full-standard-signed-packet-contract.md`. Owner 1 is the signer for this
pilot, while business/contact email remains a separate product concept.

### Application Snapshot

A generic historical frozen copy of submitted facts for a specific
product/application remains future product direction. It is distinct from the
implemented Fiserv signing-input snapshot and private pre-sign populated PDF.

### Processor Target

The intended processor or partner destination for a payment-processing
application. Processor Target is optional at first; an application may start as
`payment_processing` with a PreApplication package and no final processor
selected.

## Current Repo State

The current repo has foundation tables for users, organizations, memberships,
merchants, applications, application status, pricing templates, packet setup,
recipients, optional application pricing, individual packet completion links,
public submission sessions, document records, signing-input snapshots and
protected snapshot values, signing evidence, and final artifacts. The supported
Full Standard path includes functional Review/Pricing, immutable freeze,
accepted execution, durable signed submission, authoritative finalization, and
protected same-browser merchant signed-PDF download. Generalized return-later
completed-copy access, completed-copy email delivery, post-sign correction,
processor submission, boarding automation, underwriting, and risk decisioning
remain separately scoped.
