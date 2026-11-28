# Application-to-Merchant Promotion Contract

## Purpose and authority

This document is the product contract for promoting an Application into a
durable Merchant relationship and establishing the Merchant's Payment
Processing product economics.

It replaces the earlier broad status-eligibility and Application-only product
relationship direction in this file. Implementation stories must use this
contract together with
`docs/payment-processing-economics-v1-contract.md`.

This document does not authorize runtime code, schema, migrations, backfills,
data changes, infrastructure, or Production changes by itself. Future stories
must scope those changes explicitly and follow `docs/codex-rules.md`,
`docs/qa-process.md`, `docs/v0-implementation-rules.md`, and
`docs/sensitive-data-boundaries.md`.

## Product model

- Merchant is the durable business/customer relationship.
- Payment Processing product is the durable owner of Payment Processing
  economics.
- Application is the workflow artifact and the promotion-time economics capture
  point.
- One Merchant has one Payment Processing product.
- Future MIDs and processors may live beneath that product, but their concrete
  model is deferred.

The Application remains available after promotion. Promotion links the
Application to the Merchant; it does not replace or remove the Application or
move Application-specific workflow history into the Merchant.

## Current runtime boundary

`applications.merchantId` is the current durable Application-to-Merchant link.
Production must show `Open merchant` only when a real, accessible Merchant link
exists. Application status alone does not prove promotion.

The current runtime predates parts of this target contract, including the
durable Payment Processing economics profile. Current-runtime documentation may
describe the shipped behavior, but it is not authority for new promotion
implementation.

## Authorization and eligibility

Promotion is Admin-only.

An Application is eligible only when all of these are true:

- Application Status is Approved, Boarded, or Live.
- The Application has not already been promoted or linked to a Merchant.
- The current Admin can access the Application and target Merchant context.
- Required safe Merchant identity is available.
- The required Payment Processing economics inputs are valid.

`submitted`, `in_review`, `needs_information`, `pending`, `draft`,
`in_progress`, `declined`, `dormant`, and `closed` are not promotion-eligible
under this contract.

Show `Open merchant` only after a real Merchant link exists. Do not infer it from
Approved, Boarded, or Live status.

## Promotion inputs

Promotion captures these required inputs on the Application:

- Processor.
- Risk Type.
- Approved Monthly Processing Volume.
- whole-number Basis Points.

Processor options, Other-processor behavior, validation, splits, High-Risk BIN
fees, fallback rules, formulas, and versioning are governed exclusively by
`docs/payment-processing-economics-v1-contract.md`.

Estimated Monthly Recurring Revenue is a read-only calculated result. The v0
calculation is fixture-only and must be replaced by Payment Processing Economics
v1. For High Risk, confirmation remains unavailable unless entered Basis Points
exceed the applicable BIN fee.

## Promotion result

Promotion is a user-confirmed create-or-link operation.

On success, it must:

- create or explicitly select an accessible Merchant in the same organization;
- link the Application to that Merchant;
- establish the Merchant's one Payment Processing product when it does not
  already exist;
- make that product the durable owner of the captured
  `Payment Processing Economics v1` profile; and
- preserve the Application and its Application-specific workflow, package,
  source, status, public-session, document, signing, and history relationships.

Promotion is not approval, underwriting, processor submission, boarding
automation, e-signature, PDF generation, document conversion, residual
ingestion, or residual payment.

## Merchant profile fields

Promotion may copy only safe reviewed business/contact profile fields supported
by the Merchant contract, including:

- legal name;
- DBA name;
- business phone;
- business email; and
- website.

Required identity must be presented or validated before Merchant creation.

Processor, Risk Type, Approved Monthly Processing Volume, Basis Points, and the
calculated economics profile do not become generic Merchant profile fields. They
belong to the Merchant's Payment Processing product.

## Sensitive-data boundary

Promotion must not copy or expose:

- raw bank account or routing values;
- DOB;
- SSN;
- owner identity payloads;
- raw documents or document payloads;
- public-session sensitive payloads; or
- any raw protected value in Merchant, Application draft, economics, logs,
  analytics, query parameters, or response payloads.

Protected values remain in their existing owning boundaries. Promotion does not
change Sensitive Data Reveal eligibility or audit-before-release behavior.

## Existing Merchant behavior

Do not silently auto-link an Application to an existing Merchant.

Any existing-Merchant selection must be explicit and organization-scoped.
Conflicting Merchant profile values must not be overwritten without a separately
approved resolution flow.

If the selected Merchant already has its one Payment Processing product,
promotion must not create a second product or overwrite its economics profile.
Post-promotion economics editing and concrete future MID/processor enrollment
are deferred, so an implementation story must leave that conflicting path
unavailable unless it separately scopes an approved resolution.

Existing Merchants without economics profiles are grandfathered. This contract
does not require a backfill or make those Merchants invalid.

## UI contract

The approved design affordance is:

- before a real link and only when eligible: `Promote to merchant`;
- after a real accessible link: `Open merchant`;
- a focused confirmation surface containing the four required economics inputs,
  read-only Estimated Monthly Recurring Revenue, and clear invalid-state
  handling; and
- no fake client-only success.

The v0 source is design evidence, not runtime authority. In particular, its
status-only promoted state, decimal-capable BPs input, positive-only BPs gate,
and temporary risk-factor calculation must not ship as Production logic.

MVP does not add bulk promotion, checkboxes, or multi-select.

## Implementation requirements

A future implementation must:

- enforce Admin authorization on the server;
- load the Application through existing organization visibility rules;
- distinguish eligible status from an existing Merchant link;
- validate safe Merchant identity and all Economics v1 inputs;
- prevent duplicate promotion and duplicate Payment Processing products;
- preserve idempotent already-linked behavior without overwriting economics;
- keep sensitive values out of logs, analytics, URLs, and generic page props;
- return only safe Merchant identity/status needed for navigation; and
- revalidate affected Application and Merchant surfaces.

This contract does not choose the schema, action signature, transaction shape,
or migration. Those belong to the implementation story and require the QA
profile appropriate to their risk.

## QA requirements

Future implementation must verify:

- non-Admin users cannot promote;
- only Approved, Boarded, and Live unlinked Applications are eligible;
- a linked Application shows `Open merchant` rather than promotion;
- whole-number BPs validation;
- every processor/risk split and High-Risk BIN fee;
- Other-processor fallback for Low, Moderate, and High;
- High-Risk entered BPs must exceed the BIN fee;
- the Application remains available and linked after promotion;
- one Merchant cannot receive a second Payment Processing product;
- the durable profile remains identified as Payment Processing Economics v1;
- existing Merchants without profiles remain valid; and
- no protected value crosses its current boundary.

Browser and database side-effect evidence must follow `docs/qa-process.md`.
Schema, migration, and Production proof are required only when separately
authorized by the implementation story.

## Explicitly deferred

- Post-promotion economics editing.
- Agent or payee split.
- `/residuals` ingestion and full residual-payments architecture.
- Concrete child modeling for future MIDs and processors.
- Existing-Merchant economics backfill.
- Silent matching or auto-linking.
- Conflict-resolution UI for existing Merchant profile differences.
- Public merchant access.
- Processor submission, boarding automation, underwriting, and risk decisioning.
- Economics v2 or conversion of v1 profiles.
