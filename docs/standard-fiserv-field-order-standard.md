# Standard/Fiserv Field Order Standard

## Purpose

This document defines the accepted field-order standard for Standard
PreApplication and Fiserv packet work. Use it before changing field order,
grouping, labels, public Review/Submit rows, or internal Application review
rows for Standard or Fiserv.

The standard exists because Standard and Fiserv public flows are broadly
aligned, but internal `/applications/[id]` review rows can drift when each
package is updated by hand. Consistency here means predictable structure and an
explainable source of truth, not identical fields.

This document does not authorize runtime code changes, UI refactors, field
order changes, label changes, validation changes, field requirement changes,
MCC/Industry behavior changes, sensitive-data behavior changes, schema changes,
or migrations.

## Core Rule

Default ordering rule:

- Public form order follows the package field contract and public step flow.
- Public Review/Submit order follows the merchant completion step order.
- Internal Application review order follows the package field contract unless a
  review-specific order is explicitly documented.
- Package-specific sections may appear only where the package requires them.

Primary ordering sources:

| Surface | Primary source | Notes |
| --- | --- | --- |
| Merchant-facing public form fields | Package field contract plus public step flow | Standard uses `STANDARD_PUBLIC_FIELDS`; Fiserv uses `FISERV_MERCHANT_FIELDS`. Public step components may render package-specific sensitive controls, but should preserve the package order unless an exception is documented. |
| Public Review/Submit display | Merchant completion step order | Review should summarize the path the merchant just completed: Business, Owner, Processing, Bank when required, Documents, then Submit. |
| Internal Application review rows | Package field contract order | Internal review may add safe summaries, composite display rows, and edit-only rows, but row order should remain traceable to the package contract unless a review-specific exception is documented. |

Review-specific ordering is acceptable when it is more useful for manual review
than strict contract order, such as showing a composite payment-mix summary
before edit-only percentage rows. The exception must be documented in this
standard, the field ownership map, or the scoped implementation issue before
runtime order changes are made.

## Standard vs Fiserv Product Boundary

Standard stays lighter than Fiserv. It should not gain Fiserv-only fields or
sections just to look symmetric.

Fiserv remains processor-specific. It should keep processor-required fields,
controlled MCC/Industry selection, Bank, pricing, legal-address handling, DOB,
and SSN where the Fiserv packet requires them.

Consistency means:

- A teammate can predict where a field group belongs.
- Public Review follows the merchant's completion mental model.
- Internal Application review follows the package contract unless a specific
  review reason says otherwise.
- Sensitive summaries remain package-aware and safe.

Consistency does not mean:

- Standard and Fiserv have identical fields.
- Standard adopts Bank, pricing, MCC, legal address, DOB/SSN parity, or
  processor-only disclosures without a separate product issue.
- Fiserv drops processor-specific requirements to match Standard.

## Section Ordering Standard

### Business

Default ordering rule: follow the package Business contract order.

Standard expectation: show Standard's lighter Business sequence from the
Standard contract: legal name, DBA, type of ownership, Industry, EIN, business
description, start date, website, phone, and business address fields.

Fiserv expectation: show Fiserv's processor Business sequence from the Fiserv
contract: legal name, DBA, Tax ID, business start date, controlled
MCC/Industry, contact/profile fields, additional-owner flag, business address,
legal-address same-as-business, and legal address fields.

Intentional exceptions:

- Fiserv MCC/Industry should continue to use Fiserv MCC display formatting.
- Standard Industry should remain the current lighter field unless a separate
  implementation issue changes the Standard industry model.
- EIN/Tax ID may be safely formatted for display, but ordering should still be
  traceable to the package contract.

### Owner

Default ordering rule: follow the package Owner contract order while preserving
Owner Identity sensitive-data summaries in the logical Owner identity section.

Standard expectation: show Standard owner name, title, contact, address,
country, and ownership percentage according to the Standard contract. Standard
does not collect DOB in the current PreApplication package.

Fiserv expectation: show Fiserv owner name, contact, home address, title,
ownership percentage, DOB summary, and SSN summary according to the Fiserv
contract. Fiserv DOB and SSN stay in the Owner section as safe Owner Identity
summaries.

Intentional exceptions:

- DOB displays presence-only.
- SSN displays last-four only.
- Ordinary public and internal rows must never show raw DOB or SSN or move them
  into generic autosave/draft display rows. The separately guarded Sensitive
  Data Reveal modal is outside field-row ordering and display ownership.
- If an internal review implementation places title or ownership away from
  contract order, the review reason must be documented before the order change.

### Processing

Default ordering rule: follow the package Processing contract order, with a
documented allowance for composite payment-mix summaries.

Standard expectation: show Standard's lighter Processing order: monthly volume,
average ticket, card-present, e-commerce/online, MOTO/keyed, and fulfillment
timing. Review surfaces may combine the three payment-mix fields into a summary
if the individual percentages remain available where editing requires them.

Fiserv v2 expectation: show gross monthly sales volume, average ticket, highest
ticket, card acceptance method, transaction-to-delivery timeframe, refund
policy, whether the merchant currently processes credit cards, and Current
Processor only when that answer is Yes. Public and signed Review show the
merchant-meaningful choice and Yes/No answer. Internal edit uses the same
choice; derived percentage buckets are neither merchant-facing nor editable.

Markerless historical Fiserv expectation: retain sale transaction method,
gross monthly sales volume, highest ticket, transaction-to-delivery timeframe,
and refund policy. Legacy Review may show the literal composite percentage
summary and internal edit-only child rows.

Intentional exceptions:

- A legacy payment-mix summary row may appear before its underlying percentage
  rows on internal review because it is easier to scan. This exception does not
  apply to v2, whose durable choice is the only editable merchant concept.
- The v2 current-processor row is conditional on a Yes answer on public,
  Review, signed Review, and internal display surfaces. Internal edit may retain
  the row as an empty conditional control so a No answer can be changed to Yes.
- Standard does not need Fiserv's four-channel sale transaction method unless a
  separate Standard implementation issue scopes it.

### Bank

Default ordering rule: Bank appears only for packages that require Bank.

Standard expectation: no Bank section currently.

Fiserv expectation: show Bank name, account type, routing summary, and account
summary according to the Fiserv Bank contract and Bank sensitive-data boundary.

Intentional exceptions:

- Ordinary public and internal Bank rows never display raw routing or account
  numbers. The separately guarded Sensitive Data Reveal modal is outside
  field-row ordering and display ownership.
- Bank summaries may come from `public_submission_bank_accounts` rather than
  normal draft JSON.
- Bank replacement starts from scratch and must not prefill raw saved values.

### Documents

Default ordering rule: Documents appear after package data capture and before
final submit/review completion when documents are requested or received.

Standard expectation: keep document handling lightweight and status-oriented
for the current Standard package.

Fiserv expectation: show requested/received document status according to Fiserv
packet requirements and review readiness.

Intentional exceptions:

- Document policy can differ by package.
- Review surfaces should show safe file, status, and receipt summaries only,
  never raw document payloads.

### Pricing

Default ordering rule: internal pricing appears only where the package requires
or configures pricing. Public pricing visibility is a separate runtime fact.

Standard expectation: no pricing disclosure currently.

Fiserv expectation: pricing setup remains Fiserv-specific where configured or
required. Ordinary shared Application-data Review rows do not display pricing.
The supported signed Full Standard journey presents its separate functional
Review/Pricing step before freeze and accepted execution.

Intentional exceptions:

- Historical/deferred direction allowed pricing before or inside the shared
  public Application-data Review rows. Current runtime keeps that shared Review
  pricing-free and presents pricing in the signed Review/Pricing step.
- Standard should not gain a pricing section just for parity.

### Review/Submit

Default ordering rule: public Review/Submit follows the merchant completion
mental model, not a raw database or internal review order.

Standard expectation: summarize Business, Owner, Processing, Documents when
present, then Submit.

Fiserv expectation: summarize Business, Owner, Processing, Bank, Documents when
present, then hand off according to lifecycle. Fiserv DOB, SSN, and Bank appear
only as safe summaries. Pricing/legal resources are not ordinary shared
Application-data Review rows; the supported signed path presents them in its
separate functional Review/Pricing step.

Intentional exceptions:

- Historical/deferred direction allowed Fiserv pricing and review/legal
  resources before Application details where required.
- Public Review may collapse address or payment-mix child fields into
  merchant-friendly summary rows when the summary stays safe and clear.

## Internal Application Review Standard

`/applications/[id]` should order rows by package field contract by default.
This keeps internal review aligned with the merchant-facing contract and makes
QA easier across Standard and Fiserv.

Internal review should:

- Use the package contract order as the baseline for Business, Owner,
  Processing, and Bank.
- Keep sensitive summaries in their logical identity or Bank sections.
- Keep DOB/SSN as Owner Identity summaries.
- Keep Bank account and routing summaries in the Bank section.
- Avoid moving sensitive values into generic display rows.
- Keep raw DOB, SSN, routing number, and account number out of ordinary internal
  review rows. Sensitive Data Reveal is a separate protected operation and modal,
  not an alternate row-ordering rule.
- Document exceptions when review-specific grouping is more useful than
  contract order.

Review-specific order is acceptable when:

- It improves manual review of a composite field.
- It keeps a summary row near the edit-only child rows it explains.
- It keeps masked/presence-only sensitive summaries with the related logical
  section.
- It is documented before implementation changes are made.

If an implementation issue changes internal row order, it should name the
contract fields being moved and explain whether the result follows contract
order or a documented review-specific exception.

## Public Review/Submit Standard

Public Review should mirror the mental model the merchant used while
completing the form:

1. Business.
2. Owner.
3. Processing.
4. Bank, when required.
5. Documents, when requested or received.
6. Submit.

Safe summaries are allowed and encouraged when they make Review easier to scan.
Examples include combined address rows, payment-mix summaries, DOB saved,
SSN ending in last four, and masked Bank account/routing summaries.

Raw sensitive values are never displayed in public Review. Public Review must
not reveal raw DOB, SSN, routing number, account number, raw document content,
or any other raw sensitive value.

Package-specific disclosures may appear where required. Ordinary shared Full
Standard/Fiserv Application-data Review rows hide pricing; the supported signed
journey presents pricing/legal material in its later functional Review/Pricing
step.

## Intentional Package Differences

These differences are accepted and should remain unless a separate product or
implementation issue changes them:

- Standard has a lighter field set.
- Standard currently has no Bank section.
- Standard currently has no pricing disclosure.
- Standard currently does not use the Fiserv MCC list.
- Fiserv has Bank.
- Fiserv has internal pricing setup.
- Fiserv has controlled MCC/Industry.
- Fiserv has legal address and legal-address same-as-business handling.
- Fiserv has DOB and SSN through Owner Identity.
- Fiserv pricing/legal resources do not belong before or inside the ordinary
  shared Application-data Review rows; the separate signed Review/Pricing step
  is current runtime.

Do not treat these as inconsistencies by themselves. They become issues only
when the difference is not intentional, not explainable, or not traceable to a
package contract or documented review-specific exception.

## Codex Field Order Checklist

Before changing Standard or Fiserv field order:

1. Inspect the package field contract first.
2. Inspect the public form render surface.
3. Inspect public Review/Submit display.
4. Inspect internal Application review rows.
5. Check sensitive-data docs before touching DOB, SSN, Bank, documents, or
   address-like fields.
6. Confirm whether the issue scopes runtime behavior changes.
7. Do not make Standard and Fiserv identical just for consistency.
8. Do not change field labels, validation, requirements, sensitive-data
   behavior, schema, or migrations unless the issue separately scopes it.
9. Do not change runtime behavior in a docs-only issue.
10. Document any review-specific order exception before implementing it.

## Related Docs

- [Standard/Fiserv flow consistency assessment](standard-fiserv-flow-consistency-assessment.md)
- [Standard/Fiserv public field ownership map](standard-fiserv-public-field-ownership-map.md)
- [First Usable Packet data lifecycle](first-usable-packet-data-lifecycle.md)
- [Sensitive data boundaries](sensitive-data-boundaries.md)
- [Public form sensitive data posture](public-form-sensitive-data-posture.md)
