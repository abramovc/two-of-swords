# Fiserv v2 Coverage Matrix

This document is the audit map for Fiserv v2 source inputs, current runtime
policy, UI coverage, persistence, public review, and downstream issue
ownership. It is not runtime product logic.

This is an historical readability audit. It is not the current PDF
execution contract; forward Fiserv PDF/signing execution is v3-only.

For the canonical human-readable Fiserv v2 pricing contract, see
`docs/fiserv-v2-pricing-contract.md`.

## Source-Of-Truth Summary

- Current runtime source of truth: `modules/package-policy/fiserv.ts`.
- Current runtime merchant-facing reference CSV:
  `data/package-policy/source-csv/fiserv-v2-fields.csv`.
- CSVs are source/reference inputs only. They are not runtime-loaded.
- The runtime Fiserv merchant-facing field policy is normalized to the approved
  v2 41-field intake target.
- The legacy `data/package-policy/source-csv/fiserv.csv` full-policy source is
  retained as a historical/reference input for archived or deferred fields.
- Pricing, admin defaults, and equipment are contract/setup references only and
  are not merchant-facing runtime policy fields.
- The older limited field reference (not distributed) is a limited reference
  file and should not be treated as the current runtime metadata source.
- The raw v2 input is raw field reference (not distributed).
- The normalized v2 reference files are:
  - `data/package-policy/source-csv/fiserv-v2-fields.csv`
  - `data/package-policy/source-csv/fiserv-v2-pricing.csv`

## Current Runtime and Source Inputs

| Area | Source file | Purpose | Runtime-loaded? | Current status | Owner |
| --- | --- | --- | --- | --- | --- |
| Current runtime policy | `modules/package-policy/fiserv.ts` | Static TypeScript package policy used by app consumers | Yes | Current source of truth | Current runtime |
| Current runtime CSV reference | `data/package-policy/source-csv/fiserv-v2-fields.csv` | Source/reference input matching normalized merchant-facing `fiservFields` labels | No | Matches current 41-row runtime merchant-facing policy | field normalization |
| Legacy/full-policy CSV reference | `data/package-policy/source-csv/fiserv.csv` | Historical full-policy source/reference input | No | Archived/deferred for current v2 runtime policy | field reference, field normalization |
| Older limited reference | limited field reference (not distributed) | Historical/skinny reference input | No | Superseded for current metadata | field reference |
| Raw v2 reference | raw field reference (not distributed) | Human-maintained raw v2 intake, pricing, admin, equipment input | No | Reference-only | field reference |
| Normalized v2 intake fields | `data/package-policy/source-csv/fiserv-v2-fields.csv` | Approved 41 merchant-facing intake fields plus conditional metadata | No | Current runtime reference input | field normalization |
| Normalized v2 pricing/setup | `data/package-policy/source-csv/fiserv-v2-pricing.csv` | Proposed pricing, admin defaults, equipment defaults | No | Reference-only | pricing defaults through equipment configuration |

## Merchant-Facing Intake Coverage

The normalized v2 source verifies 41 merchant-facing intake data fields: 19
business, 13 owner, 5 processing, and 4 banking. The legal-address
same-as-business row is conditional metadata and is not counted as one of the
41 merchant-facing data fields. This table tracks runtime package-policy
metadata; current UI, draft persistence, and public review surfaces remain
partly hardcoded and are not fully generated from package policy.

| group/section | source file | CSV/source field | normalized field key | runtime policy field | runtime label | type/unit | required | sensitivity | merchant-facing/internal-only/deferred/removed status | public form presence | internal Application detail presence | public review presence | pricing/equipment/internal setup status | persistence destination | related Linear issue | notes/deferred reason |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| business | `fiserv-v2-fields.csv` | Legal Name | `business_legal_name` | `businessLegalName` | Legal Name | textfield | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.legalName` | field normalization | Current runtime field exists. |
| business | `fiserv-v2-fields.csv` | DBA Name | `business_dba` | `businessDba` | DBA Name | textfield | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.dba` | field normalization | Current runtime field exists. |
| business | `fiserv-v2-fields.csv` | Tax ID | `business_tax_id` | `businessTaxId` | Tax ID | textfield | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.taxId` | field normalization | Runtime policy uses the v2 field and business-sensitive classification. |
| business | `fiserv-v2-fields.csv` | Date Business Started | `business_start_date` | `businessStartDate` | Date Business Started | date | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.businessStartDate` | field normalization | Current runtime field exists. |
| business | `fiserv-v2-fields.csv` | Select Your Industry | `business_industry` | `businessIndustry` | Select Your Industry | select | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.industry` | field normalization | Current runtime field exists. |
| business | `fiserv-v2-fields.csv` | Business Address | `business_address` | `businessAddress` | Business Address | address | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.businessAddress.street` | field normalization | Street component. |
| business | `fiserv-v2-fields.csv` | City | `business_city` | `businessCity` | City | textfield | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.businessAddress.city` | field normalization | Contextual key avoids duplicate label ambiguity. |
| business | `fiserv-v2-fields.csv` | State | `business_state` | `businessState` | State | select | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.businessAddress.state` | field normalization | Contextual key avoids duplicate label ambiguity. |
| business | `fiserv-v2-fields.csv` | Zip | `business_zip` | `businessZip` | Zip | textfield | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.businessAddress.zip` | field normalization | Contextual key avoids duplicate label ambiguity. |
| business | `fiserv-v2-fields.csv` | Legal Address | `legal_address` | `legalAddress` | Legal Address | address | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.legalAddress.street` | legal address handling | Same-as-business behavior is deferred. |
| business | `fiserv-v2-fields.csv` | City | `legal_city` | `legalCity` | City | textfield | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.legalAddress.city` | legal address handling | Contextual key avoids duplicate label ambiguity. |
| business | `fiserv-v2-fields.csv` | State | `legal_state` | `legalState` | State | select | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.legalAddress.state` | legal address handling | Contextual key avoids duplicate label ambiguity. |
| business | `fiserv-v2-fields.csv` | Zip | `legal_zip` | `legalZip` | Zip | textfield | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.legalAddress.zip` | legal address handling | Contextual key avoids duplicate label ambiguity. |
| business | `fiserv-v2-fields.csv` | Business email address | `business_email` | `businessEmail` | Business email address | textfield | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.email` | field normalization | Current runtime field exists. |
| business | `fiserv-v2-fields.csv` | Business phone | `business_phone` | `businessPhone` | Business phone | textfield | Yes | non-sensitive | merchant-facing | Partly hardcoded, needs mapping | Partly hardcoded, needs mapping | Not confirmed field-by-field | N/A | Not confirmed | field normalization | Runtime policy is normalized; hardcoded UI and persistence mapping still need confirmation. |
| business | `fiserv-v2-fields.csv` | Website | `business_website` | `businessWebsite` | Website | textfield | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.website` | field normalization | Runtime policy uses the v2 label. |
| business | `fiserv-v2-fields.csv` | Company Structure | `company_structure` | `companyStructure` | Company Structure | radios | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.companyStructure` | field normalization | Current runtime field exists. |
| business | `fiserv-v2-fields.csv` | State Filed | `state_filed` | `stateFiled` | State Filed | select | Yes | non-sensitive | merchant-facing | Partly hardcoded, needs mapping | Partly hardcoded, needs mapping | Not confirmed field-by-field | N/A | `applications.draftData.business.stateFiled` | field normalization | Runtime policy is collapsed to one v2 State Filed field; hardcoded UI mapping may still need follow-up. |
| business | `fiserv-v2-fields.csv` | Explanation of Type of Merchandise, Products or Services Sold | `products_services_sold` | `productsServicesSold` | Explanation of Type of Merchandise, Products or Services Sold | textfield | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.productsServicesSold` | field normalization | Current runtime field exists. |
| owner | `fiserv-v2-fields.csv` | First Name | `owner_first_name` | `ownerFirstName` | First Name | textfield | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.owners[0].firstName` | field normalization | Owner personal data. |
| owner | `fiserv-v2-fields.csv` | Last Name | `owner_last_name` | `ownerLastName` | Last Name | textfield | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.owners[0].lastName` | field normalization | Owner personal data. |
| owner | `fiserv-v2-fields.csv` | Email | `owner_email` | `ownerEmail` | Email | email | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.owners[0].email` | field normalization | Also participates in recipient data flows. |
| owner | `fiserv-v2-fields.csv` | Phone Number | `owner_phone` | `ownerPhone` | Phone Number | twilio | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.owners[0].phone` | field normalization | Owner personal data. |
| owner | `fiserv-v2-fields.csv` | Home Address | `owner_home_address` | `ownerHomeAddress` | Home Address | address | No | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.owners[0].homeAddress.street` | field normalization | Owner home address is sensitive personal data. |
| owner | `fiserv-v2-fields.csv` | City | `owner_home_city` | `ownerHomeCity` | City | textfield | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.owners[0].homeAddress.city` | field normalization | Contextual key avoids duplicate label ambiguity. |
| owner | `fiserv-v2-fields.csv` | State | `owner_home_state` | `ownerHomeState` | State | select | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.owners[0].homeAddress.state` | field normalization | Contextual key avoids duplicate label ambiguity. |
| owner | `fiserv-v2-fields.csv` | Zip Code | `owner_home_zip` | `ownerHomeZip` | Zip Code | textfield | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.owners[0].homeAddress.zip` | field normalization | Contextual key avoids duplicate label ambiguity. |
| owner | `fiserv-v2-fields.csv` | Title | `owner_title` | `ownerTitle` | Title | textfield | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.owners[0].title` | field normalization | Current runtime field exists. |
| owner | `fiserv-v2-fields.csv` | Ownership Pct | `owner_ownership_pct` | `ownerOwnershipPct` | Ownership Pct | number | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.owners[0].ownershipPct` | field normalization | Current runtime field exists. |
| owner | `fiserv-v2-fields.csv` | Date of Birth | `owner_date_of_birth` | `ownerDateOfBirth` | Date of Birth | date | Yes | protected | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | Encrypted `public_submission_owner_identity_records`; generic consumers receive presence-only `Date of birth saved` summary | field normalization | Raw DOB is not stored in `applications.draftData` or generic autosave JSON. |
| owner | `fiserv-v2-fields.csv` | SSN | `owner_ssn` | `ownerSsn` | SSN | textfield | Yes | protected | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | Encrypted `public_submission_owner_identity_records`; generic consumers receive last-four SSN summary | field normalization | Raw SSN is not stored in `applications.draftData` or generic autosave JSON. |
| owner | `fiserv-v2-fields.csv` | Do you have additional owners with 25% or more ownership? | `has_additional_owners_25_pct` | `hasAdditionalOwners25Pct` | Do you have additional owners with 25% or more ownership? | radios | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.ownersMeta.hasAdditionalOwners25Pct` | field normalization | Current runtime field exists. |
| processing | `fiserv-v2-fields.csv` | Sale Transaction Method (total must equal 100%) | `sale_transaction_method` | `saleTransactionMethod` | Sale Transaction Method (total must equal 100%) | addsToTotal | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.processing.saleTransactionMethod` | field normalization | Current draft stores component percentages. |
| processing | `fiserv-v2-fields.csv` | Gross Monthly Sales Volume | `gross_monthly_sales_volume` | `grossMonthlySalesVolume` | Gross Monthly Sales Volume | number | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.processing.grossMonthlySalesVolume` | processing field normalization | Fiserv public capture and internal Application detail use the v2 monthly volume key. Legacy yearly test-data support is intentionally not preserved. |
| processing | `fiserv-v2-fields.csv` | Highest Ticket Amount | `highest_ticket_amount` | `highestTicketAmount` | Highest Ticket Amount | number | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.processing.highestTicketAmount` | field normalization | Current runtime field exists. |
| processing | `fiserv-v2-fields.csv` | What is the time frame from transaction to delivery? | `transaction_to_delivery_timeframe` | `transactionToDeliveryTimeframe` | What is the time frame from transaction to delivery? | addsToTotal | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.processing.averageTransactionToDeliveryTimeframe` | field normalization | Current runtime field exists. |
| processing | `fiserv-v2-fields.csv` | What type of refund policy? | `refund_policy_type` | `refundPolicyType` | What type of refund policy? | radios | Yes | non-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.processing.refundPolicyType` | field normalization | Current runtime field exists. |
| banking | `fiserv-v2-fields.csv` | Name of your bank | `bank_name` | `bankName` | Name of your bank | textfield | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | Encrypted `public_submission_bank_accounts`; generic consumers receive the approved Bank summary | field normalization | Bank name is not retained in `applications.draftData` or generic autosave JSON. |
| banking | `fiserv-v2-fields.csv` | Account Type | `bank_account_type` | `bankAccountType` | Account Type | radios | Yes | business-sensitive | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | Encrypted `public_submission_bank_accounts`; generic consumers receive the approved Bank summary | field normalization | Account type is not retained in `applications.draftData` or generic autosave JSON. |
| banking | `fiserv-v2-fields.csv` | Routing Number | `bank_routing_number` | `bankRoutingNumber` | Routing Number | textfield | Yes | protected | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | Encrypted `public_submission_bank_accounts`; generic consumers receive routing last-four summary | field normalization | Raw routing number is not stored in `applications.draftData` or generic autosave JSON. |
| banking | `fiserv-v2-fields.csv` | Account Number | `bank_account_number` | `bankAccountNumber` | Account Number | textfield | Yes | protected | merchant-facing | Implemented hardcoded | Implemented hardcoded | Not confirmed field-by-field | N/A | Encrypted `public_submission_bank_accounts`; generic consumers receive account last-four summary | field normalization | Raw account number is not stored in `applications.draftData` or generic autosave JSON. |

## Conditional Logic Coverage

| group/section | source file | CSV/source field | normalized field key | runtime policy field | runtime label | type/unit | required | sensitivity | merchant-facing/internal-only/deferred/removed status | public form presence | internal Application detail presence | public review presence | pricing/equipment/internal setup status | persistence destination | related Linear issue | notes/deferred reason |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| conditional | `fiserv-v2-fields.csv` | Checkbox for Legal Address same as Business Address | `legal_address_same_as_business` | Not a merchant-facing runtime field | Legal address is the same as business address | checkbox | No | non-sensitive | conditional metadata | Implemented hardcoded | Implemented hardcoded | Implemented hardcoded | N/A | `applications.draftData.business.legalAddressSameAsBusiness` plus normalized `legalAddress` values | legal address handling | Conditional metadata only; not counted in the 41 intake data fields. Public and internal Fiserv Business editing persist the flag and resulting Legal Address values. |

## Pricing/Admin/Equipment Coverage

Pricing values are internally configured. Public merchant disclosure candidacy is
owned by public pricing disclosure, and equipment fields are internal-only unless a later issue
explicitly changes that.

| group/section | source file | CSV/source field | normalized field key | runtime policy field | runtime label | type/unit | required | sensitivity | merchant-facing/internal-only/deferred/removed status | public form presence | internal Application detail presence | public review presence | pricing/equipment/internal setup status | persistence destination | related Linear issue | notes/deferred reason |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| core pricing | `fiserv-v2-pricing.csv` | IC Plus core pricing | Multiple rows | Generic `standardPricingFields` today | Generic pricing labels today | currency/percent | N/A | internal | internal-only | Deferred | Deferred | Deferred to public pricing disclosure | Reference defaults defined | Future pricing persistence | pricing defaults, core pricing configuration, pricing reference integration, pricing configuration | Includes Authorization Fee, Transaction Fee, Gateway Transaction, and card-qualified rates. |
| core pricing | `fiserv-v2-pricing.csv` | Surcharge core pricing | Multiple rows | Generic `standardPricingFields` today | Generic pricing labels today | percent | N/A | internal | internal-only | Deferred | Deferred | Deferred to public pricing disclosure | Reference defaults defined | Future pricing persistence | pricing defaults, core pricing configuration, pricing reference integration, pricing configuration | Includes approved 3% surcharge values and intentional zero debit values. |
| core pricing | `fiserv-v2-pricing.csv` | Flat Rate core pricing | Multiple rows | Generic `standardPricingFields` today | Generic pricing labels today | currency/percent | N/A | internal | internal-only | Deferred | Deferred | Deferred to public pricing disclosure | Reference defaults defined | Future pricing persistence | pricing defaults, core pricing configuration, pricing reference integration, pricing configuration | Includes 2.75% Visa/Mastercard/Discover and 3.50% Amex. |
| shared advanced pricing | `fiserv-v2-pricing.csv` | Shared Advanced Pricing | Multiple rows | Generic `standardPricingFields` today | Generic pricing labels today | currency | N/A | internal | internal-only | Deferred | Deferred | Deferred to public pricing disclosure | Reference defaults defined | Future pricing persistence | pricing defaults, advanced pricing fields, pricing configuration | Includes Batch Fee, Gateway Monthly, Minimum Fee, ETF, Chargeback Fee, and null defaults. |
| admin defaults | `fiserv-v2-pricing.csv` | Admin Defaults | Multiple rows | Not represented in current Fiserv runtime policy | Not represented in current Fiserv runtime policy | text | N/A | internal | internal setup | Deferred | Deferred | Field-by-field decision later | Reference defaults defined | Future setup persistence | pricing defaults | Discount, Card Acceptance, PCI Program Billed, and Additional Card Types. |
| equipment | `fiserv-v2-pricing.csv` | Equipment defaults | Multiple rows | Not represented in current Fiserv runtime policy | Not represented in current Fiserv runtime policy | text | N/A | internal | internal-only | Deferred | Deferred | Not public | Reference defaults defined | Future equipment persistence | equipment configuration | Equipment Used = Gateway; Equipment Provided By = ISO. |

## Legacy/Archived Full-Policy Coverage

The legacy full-policy CSV has more rows than the approved v2 intake target.
Those rows are no longer active merchant-facing runtime policy fields after
field normalization. They are archived or deferred here so future work can make explicit
field-by-field decisions without reintroducing legacy drift.

| group/section | source file | CSV/source field | normalized field key | runtime policy field | runtime label | type/unit | required | sensitivity | merchant-facing/internal-only/deferred/removed status | public form presence | internal Application detail presence | public review presence | pricing/equipment/internal setup status | persistence destination | related Linear issue | notes/deferred reason |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| legacy banking | `data/package-policy/source-csv/fiserv.csv` | Secondary bank account rows | N/A | Removed from active runtime policy | Removed from active runtime policy | mixed | mixed | protected/business-sensitive | archived/deferred | Not active policy | Not active policy | Not active policy | N/A | Not active policy | field normalization | v2 keeps one banking account set. |
| legacy business | `data/package-policy/source-csv/fiserv.csv` | Tax return name | N/A | Removed from active runtime policy | Removed from active runtime policy | text | mixed | business-sensitive | archived/deferred | Not active policy | Not active policy | Not active policy | N/A | Not active policy | field normalization | Not part of the 41 merchant-facing v2 intake fields. |
| legacy business | `data/package-policy/source-csv/fiserv.csv` | Contact/fax/customer-service/routing/delivery rows | N/A | Removed from active runtime policy | Removed from active runtime policy | mixed | mixed | mixed | archived/deferred | Not active policy | Not active policy | Not active policy | N/A | Not active policy | field normalization | v2 keeps Business email address, Business phone, and Website. |
| legacy business | `data/package-policy/source-csv/fiserv.csv` | Structure-specific state-filed rows | `state_filed` | `stateFiled` | State Filed | select | Yes | non-sensitive | collapsed into v2 field | Partly hardcoded | Partly hardcoded | Not confirmed field-by-field | N/A | `applications.draftData.business.stateFiled` | field normalization | Multiple legacy labels are collapsed into one v2 State Filed field. |
| legacy business | `data/package-policy/source-csv/fiserv.csv` | Site inspection/location/occupancy/floors/square-footage rows | N/A | Removed from active runtime policy | Removed from active runtime policy | mixed | mixed | mixed | archived/deferred | Not active policy | Not active policy | Not active policy | N/A | Not active policy | field normalization | Not part of the merchant-facing v2 intake target. |
| legacy business | `data/package-policy/source-csv/fiserv.csv` | Advertising methods/employees/registers-terminals rows | N/A | Removed from active runtime policy | Removed from active runtime policy | mixed | mixed | mixed | archived/deferred | Not active policy | Not active policy | Not active policy | N/A | Not active policy | field normalization | Not part of the merchant-facing v2 intake target. |
| legacy processing | `data/package-policy/source-csv/fiserv.csv` | Prior processor, processor-leaving reason, recurring, deposit, seasonal, mobile app, and return-policy detail rows | N/A | Removed from active runtime policy | Removed from active runtime policy | mixed | mixed | mixed | archived/deferred | Not active policy | Not active policy | Not active policy | N/A | Not active policy | field normalization | v2 processing runtime policy now has five merchant-facing rows. |
| legacy processing | `data/package-policy/source-csv/fiserv.csv` | Yearly card-volume and ticket split rows | `gross_monthly_sales_volume`, `highest_ticket_amount` | `grossMonthlySalesVolume`, `highestTicketAmount` | Gross Monthly Sales Volume; Highest Ticket Amount | number | Yes | business-sensitive | collapsed/deferred | Implemented hardcoded for v2 monthly volume | Implemented hardcoded for v2 monthly volume | Not confirmed field-by-field | N/A | `applications.draftData.processing.grossMonthlySalesVolume`; `applications.draftData.processing.highestTicketAmount` | processing field normalization | v2 replaces the legacy yearly volume split with gross monthly volume plus highest ticket amount; old Fiserv yearly test-data support is not preserved. |
| pricing/setup | `data/package-policy/source-csv/fiserv-v2-pricing.csv` | Pricing, admin defaults, equipment defaults | v2 normalized setup keys | Not merchant-facing runtime policy | Not merchant-facing runtime policy | currency/percent/text | N/A | internal | internal-only/reference | Deferred | Deferred | Deferred or not public | Reference defaults defined | Future pricing/equipment persistence | pricing defaults through equipment configuration | This file prepares later pricing/equipment work but does not add merchant-facing fields. |

## Deferred/Removed/Owned-By-Later-Issue Notes

- pricing defaults owns the Fiserv v2 pricing contract, defaults, formatting, and
  null/zero policy.
- core pricing configuration owns pricing modes on `/applications/new`.
- pricing reference integration owns individual packet pricing snapshots.
- advanced pricing fields owns the pricing editor on `/online-forms/[id]`.
- public pricing disclosure historically/staged public pricing disclosure before submit. Current
  Full Standard/Fiserv public Review hides pricing until a future
  public-disclosure story explicitly re-enables it.
- pricing configuration owns pricing review/edit on `/applications/[id]`.
- legal address handling owns legal address same-as-business conditional logic.
- equipment configuration owns internal Fiserv equipment setup fields.
- field normalization owns normalization of the Fiserv v2 runtime package policy.

field normalization normalizes runtime package-policy metadata. It does not implement
runtime UI changes, public form behavior changes, pricing behavior, equipment
behavior, persistence changes, schema changes, migrations, processor
submission, PDF generation, e-sign, or boarding automation.
