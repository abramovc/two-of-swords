# Application-to-Merchant Promotion

## Purpose

This document explains application-to-merchant promotion for internal Two of Swords
users. It describes the current MVP runtime behavior after merchant promotion.

Status: current-runtime/operator note. It is not authority for new promotion
implementation. The target product contract now limits promotion to Admins and
Approved, Boarded, or Live unlinked Applications and requires Payment Processing
Economics v1 capture. Use the contracts linked below for future work. Statements
later in this document about broader current-runtime eligibility or empty Product
state describe the pre-contract runtime only and must not guide new stories.

For the formal behavior contract, use
[`docs/application-to-merchant-promotion-contract.md`](application-to-merchant-promotion-contract.md).
For economics, use
[`docs/payment-processing-economics-v1-contract.md`](payment-processing-economics-v1-contract.md).
This document does not authorize runtime code, schema, migration, UI, or server
action changes.

## What promotion means

Promote to merchant creates or links a durable Merchant record from reviewed,
safe Application details.

The Application remains available in Applications after promotion. It continues
to be the workflow and history record for review status, package/source context,
public completion context, document relationships, notes, and Application
activity.

Open merchant appears only when the Application has a real linked
`merchantId`. Do not infer promotion from status alone.

## Product model language

- Merchant = the durable business/customer relationship.
- Product = what Two of Swords or an agent sells, supports, or monetizes.
- Application = the workflow artifact used to collect, review, and activate a
  product.
- Package = the collection/review path.
- Documents and residuals attach back to the merchant relationship over time.

## When actions appear

Promote to merchant appears for eligible unlinked Applications.

Open merchant appears for Applications already linked to a Merchant.

Promotion should not be inferred from status alone. Approved, Boarded, or Live
status does not prove that a Merchant exists. Open merchant depends on a real
Merchant link through `applications.merchantId`.

Promotion may be disabled when the Application status is not eligible or when
required safe business identity is missing. Today, legal name is required to
create a Merchant.

## Eligible statuses

Current MVP promotion eligibility:

- `submitted`
- `in_review`
- `needs_information`
- `pending`
- `approved`
- `boarded`
- `live`

`draft` and `in_progress` are not eligible for now.

`declined`, `dormant`, and `closed` are not eligible for now unless a future
product decision changes that.

## Safe fields copied to Merchant

Promotion may copy only these safe Merchant profile fields:

- `legalName`
- `dbaName`
- `businessPhone`
- `businessEmail`
- `website`

Legal name is required for creating a Merchant.

These fields come from the safest current Application business/profile mapping.
Some package-specific field mappings are still intentionally limited until
future field-level contract hardening work.

## Data not copied

Promotion does not copy:

- bank account or routing values
- DOB
- SSN
- owner identity payloads
- raw documents or document payloads
- public-session sensitive payloads
- pricing or package setup unless later scoped
- processor submission or boarding data
- raw sensitive values of any kind

Sensitive data stays in its existing storage boundary. Promotion does not move
or expose sensitive values.

## What promotion does not mean

Promotion is not underwriting approval.

Promotion is not processor submission.

Promotion is not boarding automation.

Promotion is not PDF generation.

Promotion is not e-signature.

Promotion does not move sensitive data.

## Existing Merchant and conflict behavior

Already-linked Applications are idempotent. If an Application already has a
linked Merchant, Open merchant routes to the existing Merchant record.

If another Merchant already has the same legal name, the system does not
silently auto-link. Users may see an error or conflict state instead. A future
explicit link-existing selector can make that choice intentional, but silent
auto-linking is not current behavior.

## Merchant detail current limitation

Merchant detail now exists, but some tabs and sections intentionally show
truthful empty states.

Active Products is empty until a Merchant Product or Product Enrollment model
exists.

Linked Applications are currently the truthful source of product context on a
Merchant. Product chips and product summaries are derived from linked
Application `productType` values.

Documents, Residuals, and Campaigns can appear as tabs or sections, but they do
not imply those operating models are implemented.

## FAQ

### What does Promote to merchant do?

It creates or explicitly links a durable Merchant record from safe reviewed
Application details, then links the Application to that Merchant.

### When should I promote an Application?

Promote when the Application has been reviewed enough to represent a durable
business/customer relationship and has the required safe business identity,
especially legal name.

### Why is the promotion button disabled?

The Application may be in a non-eligible status, or it may be missing required
safe business identity such as legal name.

### Why do I still see the Application after promotion?

The Application remains the workflow/history record. Promotion links it to a
Merchant; it does not remove it from Applications.

### What is copied to the Merchant?

Only safe Merchant profile fields: legal name, DBA name, business phone,
business email, and website.

### What is not copied?

Bank values, DOB, SSN, owner identity payloads, raw documents, public-session
sensitive payloads, pricing/package setup, processor submission data, boarding
data, and raw sensitive values are not copied.

### Does this send anything to a processor?

No. Promotion does not submit anything to a processor.

### Does this copy bank, DOB, SSN, or documents?

No. Promotion does not copy bank, DOB, SSN, raw owner identity payloads, raw
documents, or document payloads.

### Why is Active Products empty on the Merchant?

Production does not yet have a Merchant Product or Product Enrollment model.
Linked Applications provide product context today.

### What does Open merchant mean?

Open merchant means the Application already has a real linked Merchant record,
and the action opens `/merchants/[merchantId]`.
