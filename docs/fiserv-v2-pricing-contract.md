# Fiserv v2 Pricing Contract

This document describes the historical Fiserv v2 pricing contract implemented in
`modules/pricing/fiserv-v2-pricing-contract.ts`. It translates the structured
source/reference input in `data/package-policy/source-csv/fiserv-v2-pricing.csv`
into a human-readable product and implementation contract.

The same module now carries the additive `fiserv_v3` contract. Current
Fiserv PDF/signing execution accepts only field contract `3` plus
`fiserv_v3`; this v2 document does not define an executable PDF mapping.

The CSV is not runtime-loaded. The TypeScript pricing contract is the runtime
authority for pricing fields, labels, display labels, defaults, units,
normalization, validation, and disclosure formatting.

## Purpose

This contract defines the approved pricing modes, canonical keys, labels,
display labels, defaults, units, null/zero policy, formatting and validation
expectations, internal-only rules, and downstream ownership.

Pricing is configured internally, not by the merchant.

## Source/Reference Relationship

- Structured source/reference input:
  `data/package-policy/source-csv/fiserv-v2-pricing.csv`.
- Human-readable contract: this document.
- Runtime pricing contract:
  `modules/pricing/fiserv-v2-pricing-contract.ts`.
- Runtime package policy: `modules/package-policy/fiserv.ts`.
- CSVs remain reference inputs only and must not be runtime-loaded.
- Runtime persistence uses custom pricing snapshots normalized to this contract.

## Staged Ownership

- pricing defaults: canonical pricing contract/foundation only.
- core pricing configuration: replace pricing modes on `/applications/new`.
- pricing reference integration: persist individual packet pricing snapshots.
- advanced pricing fields: add Fiserv pricing editor to `/online-forms/[id]`.
- public pricing disclosure: historical/staged merchant-facing public Fiserv pricing disclosure
  before submit. Current runtime hides Full Standard/Fiserv public Review
  pricing until a future public-disclosure story explicitly re-enables it.
- pricing configuration: pricing review/edit on `/applications/[id]`.
- equipment configuration: equipment fields.
- field normalization: runtime package-policy normalization.

## Internal Pricing Structure

Current Full Standard setup and pricing editors use these internal sections as
applicable to their route:

1. Pricing mode selector.
2. Core pricing fields for the selected mode.
3. Shared Advanced Pricing fields.
4. Admin Defaults.
5. Equipment.

Admin Defaults and Equipment are part of the internal setup contract. They do
not automatically become public because they live on the internal Pricing tab.

## Pricing Modes And Canonical Keys

| Mode label | Canonical key |
| --- | --- |
| IC Plus | `ic_plus` |
| Surcharge | `surcharge` |
| Flat Rate | `flat_rate` |

## Core Pricing Fields By Mode

### IC Plus

| Visible field | Canonical key | Default | Unit |
| --- | --- | --- | --- |
| Authorization Fee | `authorization_fee` | 0.10 | currency |
| Transaction Fee | `transaction_fee` | 0.10 | currency |
| Visa Discount | `visa_qualified` | 0.50 | percent |
| Mastercard Discount | `mastercard_qualified` | 0.50 | percent |
| Discover Discount | `discover_qualified` | 0.50 | percent |
| Amex Discount | `amex_qualified` | 0.50 | percent |

### Surcharge

| Canonical field | Canonical key | Default | Unit |
| --- | --- | --- | --- |
| Credit Card Surcharge | `credit_card_surcharge` | 3 | percent |
| Credit Card Discount Fee | `credit_card_discount_fee` | 3 | percent |
| Visa Credit Card Discount Fee | `visa_credit_card_discount_fee` | 3 | percent |
| Mastercard Credit Card Discount Fee | `mastercard_credit_card_discount_fee` | 3 | percent |
| Discover Credit Card Discount Fee | `discover_credit_card_discount_fee` | 3 | percent |
| Debit Card Discount Fee | `debit_card_discount_fee` | 0 | percent |
| Debit Card Transaction Fee | `debit_card_transaction_fee` | 0 | percent |

Debit Card Discount Fee and Debit Card Transaction Fee are intentional zero
values, not null.

### Flat Rate

| Visible field | Canonical key | Default | Unit |
| --- | --- | --- | --- |
| Authorization Fee | `authorization_fee` | 0.10 | currency |
| Transaction Fee | `transaction_fee` | 0.10 | currency |
| Visa Discount | `visa_qualified` | 2.75 | percent |
| Mastercard Discount | `mastercard_qualified` | 2.75 | percent |
| Discover Discount | `discover_qualified` | 2.75 | percent |
| Amex Discount | `amex_qualified` | 3.50 | percent |

## Shared Advanced Pricing Fields

| Field | Canonical key | Default | Unit |
| --- | --- | --- | --- |
| Batch Fee | `batch_fee` | 0.30 | currency |
| AVS | `avs` | 0.05 | currency |
| Voice Auth | `voice_auth` | 1.00 | currency |
| Application Fee | `application_fee` | 0 | currency |
| Statement Fee | `statement_fee` | 5.00 | currency |
| Minimum Fee | `minimum_fee` | 25.00 | currency |
| PCI Program Monthly | `pci_program_cost` | 7.00 | currency |
| ETF | `etf` | 375.00 | currency |
| Chargeback Fee | `chargeback_fee` | 25.00 | currency |
| Retrieval | `retrieval` | 25.00 | currency |
| Gateway Setup | `gateway_setup` | null | currency |
| Gateway Monthly | `gateway_monthly` | 10.00 | currency |
| Gateway Transaction | `gateway_transaction` | 0.10 | currency |
| Wireless Fee Monthly | `wireless_fee_monthly` | null | currency |
| Wireless Activation Fee | `wireless_activation_fee` | null | currency |

Application Fee is an intentional zero value, not null.

## Admin Defaults

| Field | Canonical key | Default | Unit |
| --- | --- | --- | --- |
| Discount | `discount` | Daily | controlled text |
| Card Acceptance | `card_acceptance` | All | controlled text |
| PCI Program Billed | `pci_program_billed` | Monthly | controlled text |
| Additional Card Types | `additional_card_types` | None | controlled text |

Admin Defaults are internal setup defaults. Public visibility must be decided
field by field later.

## Equipment Setup Contract

| Field | Canonical key | Default | Unit |
| --- | --- | --- | --- |
| Equipment Used | `equipment_used` | Gateway | controlled text |
| Equipment Provided By | `equipment_provided_by` | ISO | controlled text |

Equipment belongs in the Fiserv setup/pricing contract because setup defaults
affect packet configuration. Equipment fields are internal-only and must not be
exposed publicly.

## Approved Label Cleanup

Use these canonical labels:

- Credit Card Surcharge, not Credit card surcharge.
- Credit Card Discount Fee, not Credit card discount fee.
- Wireless Activation Fee, not Wireless Activiation Fee.
- Retrieval, not Retreival.
- Equipment Provided By, not Equiptment Provided By.

Qualified card fields retain these canonical labels in normalized pricing
metadata:

- Visa Qualified.
- Mastercard Qualified.
- Discover Qualified.
- Amex Qualified.

IC Plus and Flat Rate use presentation-only display labels of Visa Discount,
Mastercard Discount, Discover Discount, and Amex Discount. Durable
`*_qualified` keys and canonical Qualified labels remain unchanged.

## Null Vs Intentional Zero Policy

- `null` means not configured.
- Intentional zero values must be preserved.
- Do not collapse null and zero into the same meaning.
- Empty or unknown values must not be silently converted to zero.
- Values must preserve unit and precision.
- Public disclosure should hide null values.
- Public disclosure should display intentional zero values.

Intentional zero should display according to field unit:

| Unit | Display example |
| --- | --- |
| raw number | 0 |
| currency | $0.00 |
| percent | 0% |
| basis points | 0 BPs |

## Units, Formatting, And Precision Policy

- Currency fields should format as dollars.
- Percent fields should format as percentages.
- Editable currency inputs show a presentation-only `$` prefix and editable
  percent inputs show a presentation-only `%` suffix. Symbols do not enter the
  controlled or persisted numeric value.
- Controlled text/default fields should remain controlled text values.
- Basis-point fields, if introduced later, should preserve BPs explicitly.
- Formatter behavior should be shared across internal review, public review, and
  future exports so surfaces do not drift.
- Stored values should preserve canonical unit and precision instead of relying
  on display strings as the source of truth.

## Validator Expectations

Runtime validators:

- Accept the approved mode keys: `ic_plus`, `surcharge`, and `flat_rate`.
- Reject unsupported mode keys.
- Accept numeric values only where the field unit is currency, percent, or a
  supported numeric unit.
- Preserve intentional zero values.
- Preserve null values only for fields where null is allowed by the contract.
- Reject malformed pricing values instead of coercing unknown input to zero.
- Preserve controlled text values as controlled enum-like text, not free-form
  merchant-entered pricing values.

## Public Disclosure

Normal public Full Standard pricing visibility remains disabled. Signed merchant
Review displays configured pricing once the signing prerequisites are met.

Signed merchant Review includes:

- Selected pricing mode.
- Selected mode's configured core pricing fields.
- Shared Advanced Pricing fields only when non-null or intentionally set to
  zero.

Internal-only values:

- Equipment fields.
- Partner cost/margin data.
- Admin Defaults unless a later field-by-field public visibility decision
  explicitly includes them.

Partner cost/margin data must not be exposed to agents or merchants.

## Internal-Only Values

The following values are internal-only unless a later issue explicitly changes
visibility:

- Equipment Used.
- Equipment Provided By.
- Partner cost/margin data.
- Admin Defaults.

Equipment must not be exposed publicly. Partner cost/margin data must not be
exposed to agents or merchants.

## Guardrails / Non-Goals

This pricing contract does not authorize schema changes, pricing-key renames,
historical rewrites, public pricing visibility changes, PDF mapping changes,
processor submission, boarding automation, reminder workflows, underwriting,
or a dynamic pricing/rules engine.

## Prospective four-model revision (pricing contract / pricing contract)

### Intended Applications API boundary (Applications API; not implemented)

The [Applications API v1 draft](applications-api-v1-contract.md#pricing-resolution-and-api-only-normalization)
resolves current defaults once and overlays explicitly supplied allowed values.
For that API creation adapter only, explicit numeric null/empty/whitespace means
decimal string `"0"`; omitted overrides retain defaults. Preserve decimal-string
precision and valid zero, and keep nonnumeric setting validation separate.
This does not change the current internal/editor partial-save null semantics,
historical pricing, public adapters or shared validators. Known PDF pricing-field
omissions are accepted for the API; broader mapping remains separate pending
Fiserv. This documentation authorizes no runtime or configuration change.

New canonical creation uses `pricingContract: "fiserv_v3"` with
`pricingRevision: "four_model_v1"`. Absence of `pricingRevision` retains the
historical contract above, including the seven-field Surcharge and percent-based
debit transaction fee. Existing Applications and Online Forms do not acquire the
revision on read, edit, or Start. New Online Form starts inherit the saved form
revision and values; internal/Opportunity creation and new Online Form setup
explicitly select the current revision. No backfill or schema migration occurs.

The completed pricing contract defines the four models, exact defaults and ordering.
IC Plus/Flat Rate retain `*_qualified` identities with model-specific display
labels. Prospective Surcharge/Cash Discount use five core fields, including
`credit_card_per_transaction_fee` and currency `debit_card_transaction_fee`.
Advanced pricing retains the v3 contract. Decimal strings preserve precision;
null and intentional zero remain distinct. New inputs reject malformed types,
negative values and unsupported keys. Existing partial-save and complete-core
signed-review requirements remain.

`discount_method` (`monthly|daily`), `pin_debit` and `accept_ebt` (`yes|no`), and
optional trimmed `dns_number` persist internally with prospective pricing. DNS
retains leading zeros and its value while EBT is off. Model drafts are temporary;
saving retains selected-model core/Discount Method and shared Advanced/PIN/EBT/DNS.
Internal settings remain in `fiservSetup.adminDefaults`; legacy `discount` stays
separate. Public projections include only core/Advanced pricing, never these
internal fields. PDF mapping is deferred; no additional signing policy or PDF
substitution is introduced.
