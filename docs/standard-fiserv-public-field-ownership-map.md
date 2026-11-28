# Standard/Fiserv Public Field Ownership Map

## Purpose

This document is the practical source-of-truth map for Standard and Fiserv
public application fields in the First Usable Packet MVP. Use it before
changing Standard or Fiserv public fields so field updates stay consistent
across contracts, public rendering, validation, autosave/persistence, Review,
Submit, internal Application review, and sensitive-data boundaries.

For field-order rules across public forms, public Review/Submit, and internal
Application review, see `docs/standard-fiserv-field-order-standard.md`.

This is a map of current ownership. It does not authorize runtime behavior
changes, schema changes, validation changes, sensitive-data changes, Standard
DOB changes, or Fiserv DOB/SSN changes.

For the current signed Full Standard pilot, product-facing Owner 1 is the
signer and `application_recipients` is the authoritative persisted signing
identity. Storage or field-contract capacity for additional owners does not
make owner-count setup or signer/owner decoupling part of the v1 journey.

## Quick Guidance

Before changing a Standard field, inspect these first:

1. `modules/applications/standard-pre-application-field-contract.ts`
2. `modules/applications/standard-pre-application-field-validation.ts`
3. `modules/applications/standard-pre-application-draft.ts`
4. The relevant public step component in `components/online-forms/`
5. `modules/online-forms/actions.ts`
6. `components/online-forms/public-form-review-step.tsx`
7. `app/dashboard/applications/[id]/page.tsx`

Before changing a Fiserv field, inspect these first:

1. `modules/applications/fiserv-v2-field-contract.ts`
2. `modules/applications/fiserv-v3-field-semantics.ts`
3. `modules/applications/fiserv-v2-field-validation.ts`
4. `modules/applications/fiserv-draft.ts`
5. The relevant public step component in `components/online-forms/`
6. `modules/online-forms/actions.ts`
7. `components/online-forms/public-form-review-step.tsx`
8. `app/dashboard/applications/[id]/page.tsx`

Before changing sensitive fields, inspect these first:

1. `docs/sensitive-data-boundaries.md`
2. `docs/public-form-sensitive-data-posture.md`
3. `modules/online-forms/actions.ts`
4. `modules/online-forms/owner-identity-records.ts`
5. `modules/online-forms/sensitive-data.ts`
6. `db/schema.ts`
7. Public and internal review surfaces that display masked summaries
8. `modules/applications/sensitive-data-reveal.ts` when the dedicated guarded
   reveal consumer is affected

Do not change these without a separate issue:

- Personal/home address sensitive-data posture.
- Bank sensitive-data storage or masked summary behavior.
- Fiserv DOB/SSN sensitive-data storage or summary behavior.
- Public session lifecycle. This is tracked by public session lifecycle.
- Schema, migrations, validation behavior, or runtime field behavior.

## Field Lifecycle Overview

| Lifecycle stage | Standard owner | Fiserv owner | Shared notes |
| --- | --- | --- | --- |
| Field source/contract | `STANDARD_PUBLIC_FIELDS` in `standard-pre-application-field-contract.ts` | `FISERV_V3_FIELD_DEFINITIONS` in `fiserv-v2-field-contract.ts` resolves all 46 current v3 fields from `FISERV_MERCHANT_FIELDS` through `fiserv-v3-field-semantics.ts`; MCC options remain in `fiserv-mcc-options.ts` | Current v3 getters consume the resolved definitions. The older 21-field canonical foundation remains a narrower compatibility/projection seam. |
| Public rendering | `public-form-business-step.tsx`, `public-form-owners-step.tsx`, `public-form-processing-step.tsx` | Same public step components, plus `public-form-bank-step.tsx` for Fiserv Bank | Public components are not purely contract-rendered; they contain package-specific rendering and helper behavior. |
| Required/optional behavior | Contract required flags, `getStandardRequiredPublicFormFieldNames`, and step-level required arrays | For v3, `isFiservV3FieldRequired` resolves required/optional/conditional meaning by `partial_save`, `completion`, or `signed_readiness` phase; internal partial editing may allow blanks that completion requires | Existing required-name helpers, step arrays, and package-specific Review/completeness adapters still exist; phase-aware semantics do not replace all consumer bindings. |
| Validation/normalization | `standard-pre-application-field-validation.ts`; server actions call `validateStandardPublicSection` | `validateFiservPublicField`, `validateFiservPublicSection`, and `normalizeFiservNormalFieldValue` in `fiserv-v2-field-validation.ts` consume v3 definitions; bounded dependent-value helpers live in `fiserv-v3-field-semantics.ts` | Existing scalar validators remain shared. Owner Identity and Bank retain specialized validation and writers; semantic classification does not authorize generic persistence. |
| Autosave/persistence | Normal fields are saved into `public_submission_sessions.autosaveData` through `modules/online-forms/actions.ts`; submitted data becomes `applications.draftData` through draft helpers | Non-sensitive and business-sensitive fields are saved into `autosaveData`; Bank and Fiserv DOB/SSN use sensitive-data tables instead of normal JSON | Raw sensitive values must not be stored in `autosaveData` or `draftData`. |
| Sensitive-data boundary | Bank if present; personal/home address posture is unresolved | Bank uses `public_submission_bank_accounts`; DOB/SSN use `public_submission_owner_identity_records` | DOB displays presence-only; SSN displays last-four only; Bank displays masked account/routing summaries. |
| Review/Submit display | `public-form-review-step.tsx` reads Standard draft/autosave data for Business, Owner, Processing, Documents, and Submit readiness | `public-form-review-step.tsx` reads Fiserv draft/autosave data plus Bank and Owner Identity summaries | Review should display raw normal fields only when they are allowed normal fields; sensitive fields must display only safe summaries. |
| Internal Application review display | `app/dashboard/applications/[id]/page.tsx` builds rows from Standard draft data and public submission data | Same route builds Fiserv rows from Fiserv draft data plus Bank and Owner Identity summaries; workspace component renders/edit controls | Ordinary internal review remains masked. Sensitive Data Reveal is a separate guarded consumer, not part of normal review-row display ownership. |
| Forward field-contract authority | Not applicable; Standard remains on its own unchanged contract | `applications.draftData.fiservApplicationFieldContractVersion` is authoritative once an Application exists; completion-link setup, session form snapshot, and autosave carry matching mirrors | The current Full Standard draft writer uses field `3` plus pricing `fiserv_v3`. Compatibility creation paths, including `/applications/new` and reusable Full Standard sessions, still stamp field `2`. Existing records retain their explicit contract; markerless records retain historical interpretation. Unsupported or mismatched present markers fail closed. |

The v3 definitions declare merchant, internal, Review, PDF, and signing consumer
categories or intentional exclusions. These declarations do not prove complete
concrete consumer conformance; bindings, missing-consumer detection, and
add/change/remove exercises remain owner editing work. Pricing remains its separate
versioned authority in `modules/pricing/fiserv-v2-pricing-contract.ts`, including
partial-save versus signed-disclosure requiredness and normalized pricing
signing materiality. Protected storage, PDF mapping, and signing snapshots
retain their specialized boundaries.

## Standard Field Ownership

| Field / group | Source of truth | Public render surface | Required/validation owner | Persistence owner | Review/Submit display owner | Internal review display owner | Sensitive-data posture | Notes / known follow-ups |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Business identity: legal name, DBA, entity type/company structure, industry | `STANDARD_PUBLIC_FIELDS` business section | `public-form-business-step.tsx` | `standard-pre-application-field-validation.ts`; save action business validation | `savePublicSubmissionSessionBusinessInfo` writes `autosaveData.business`; Standard draft helper maps to `applications.draftData` on submit | `public-form-review-step.tsx` Standard business rows | `app/dashboard/applications/[id]/page.tsx` Standard business rows | Normal autosave/draft fields | Inspect the Standard contract first before changing labels, field names, requiredness, or draft paths. |
| Business tax/profile: EIN, business description, business start date, website, business phone | `STANDARD_PUBLIC_FIELDS` business section | `public-form-business-step.tsx` | Standard validation and save action business validation | `autosaveData.business`; Standard draft helper | Public Review business section | Internal Application business section | Normal autosave/draft fields for current MVP; EIN is business-sensitive in posture docs but not in the Bank/Owner Identity protected boundary | Do not broaden EIN masking/storage behavior without a separate issue. |
| Business address: street, city, state, zip | `STANDARD_PUBLIC_FIELDS` business section | `public-form-business-step.tsx` | Standard validation and state/zip normalization rules | `autosaveData.business`; Standard draft helper | Public Review business section | Internal Application business section | Normal autosave/draft field | Business address is currently allowed normal public form data. |
| Owner basic identity/contact: first name, last name, title, email, phone | `STANDARD_PUBLIC_FIELDS` owner section | `public-form-owners-step.tsx` | `standard-pre-application-field-validation.ts`; save action owner validation | `savePublicSubmissionSessionOwnersInfo` writes `autosaveData.owners[0]`; Standard draft helper maps to `applications.draftData` | Public Review owner rows | Internal Application owner rows | Normal autosave/draft fields | The public owner step also handles legacy/full-name compatibility. |
| Owner address: home address, city, state, zip, country | `STANDARD_PUBLIC_FIELDS` owner section | `public-form-owners-step.tsx` | Standard validation and save action owner validation | `autosaveData.owners[0]`; Standard draft helper | Public Review owner rows | Internal Application owner rows | Currently normal autosave/draft fields; posture unresolved | Personal/home address posture is acknowledged in sensitive-data docs and should not be changed in this issue. |
| Owner ownership percentage | `STANDARD_PUBLIC_FIELDS` owner section | `public-form-owners-step.tsx` | Standard validation and ownership percentage validation | `autosaveData.owners[0]`; Standard draft helper | Public Review owner rows | Internal Application owner rows | Normal autosave/draft field | Keep percent formatting/validation aligned across public save and review readiness. |
| Processing amounts: monthly volume, average ticket | `STANDARD_PUBLIC_FIELDS` processing section | `public-form-processing-step.tsx` | `standard-pre-application-field-validation.ts`; processing amount helpers | `savePublicSubmissionSessionProcessingProfile` writes `autosaveData.processing`; Standard draft helper | Public Review processing rows | Internal Application processing rows | Normal autosave/draft fields | Amount validation is shared between public component and server action paths. |
| Processing payment mix: card present, card not present, MOTO/keyed | `STANDARD_PUBLIC_FIELDS` processing section | `public-form-processing-step.tsx` | Standard validation plus payment mix total rules | `autosaveData.processing`; Standard draft helper | Public Review processing rows | Internal Application processing rows | Normal autosave/draft fields | Payment mix must remain internally consistent before Review/Submit can pass. |
| Processing operations: fulfillment timing | `STANDARD_PUBLIC_FIELDS` processing section | `public-form-processing-step.tsx` | Standard validation | `autosaveData.processing`; Standard draft helper | Public Review processing rows | Internal Application processing rows | Normal autosave/draft fields | Keep options aligned with `STANDARD_FULFILLMENT_TIMING_OPTIONS`. |
| Requested documents | Package requested-document helpers and public document modules | `public-form-documents-step.tsx` | Requested-document policy, not Standard field contract | Document rows/storage helpers, not `autosaveData` raw files | Public Review document status rows | Internal Application document sections and downloads | Document files are not autosave data | Use safe file/receipt summaries only. |

## Fiserv Field Ownership

The catalogue entries below resolve through `FISERV_V3_FIELD_DEFINITIONS` for
contract `3`. Historical getters retain their version-specific catalogue
selection; the `v2` filename is not the current contract discriminator.

| Field / group | Source of truth | Public render surface | Required/validation owner | Persistence owner | Review/Submit display owner | Internal review display owner | Sensitive-data posture | Notes / known follow-ups |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Business identity: legal name, DBA, tax ID/EIN, start date | `FISERV_MERCHANT_FIELDS` business section | `public-form-business-step.tsx` | `fiserv-v2-field-validation.ts`; save action business validation | `savePublicSubmissionSessionBusinessInfo` writes Fiserv-shaped `autosaveData.business`; `fiserv-draft.ts` maps to `applications.draftData` | Public Review business rows | Internal Application Fiserv business rows | Tax ID is business-sensitive but currently normal packet data; not Bank/Owner Identity protected boundary | Do not change tax ID masking/storage behavior without a separate issue. |
| Fiserv MCC/Industry | `business_industry` in `fiserv-v2-field-contract.ts`; option list in `fiserv-mcc-options.ts` | `public-form-business-step.tsx` industry dropdown | Fiserv validation requires selection from the controlled list | `autosaveData.business.industry`; Fiserv draft helper | Public Review business rows; internal display formats MCC label/code | Internal Application Fiserv business rows use `formatFiservMccDisplay` | Normal autosave/draft field | Inspect `fiserv-mcc-options.ts` before changing industry choices. |
| Business contact/profile: business email, phone, website, company structure, state filed, products/services sold | `FISERV_MERCHANT_FIELDS` business section | `public-form-business-step.tsx` | Fiserv validation | `autosaveData.business`; Fiserv draft helper | Public Review business rows | Internal Application Fiserv business rows | Mostly non-sensitive/business-sensitive normal fields | Keep Fiserv labels/options in the contract first. |
| Business and legal address, legal same-as-business | `FISERV_MERCHANT_FIELDS` business section | `public-form-business-step.tsx` | Fiserv validation; legal-address requiredness is conditional in validation/render helpers | `autosaveData.business`; Fiserv draft helper | Public Review business rows | Internal Application Fiserv business rows | Normal autosave/draft fields for business/legal address | This is distinct from owner personal/home address posture. |
| Owner basic identity/contact: first name, last name, title, email, phone, ownership percentage, additional owners 25%+ | `FISERV_MERCHANT_FIELDS` owner section plus `ownersMeta.hasAdditionalOwners25Pct` | `public-form-owners-step.tsx` | Fiserv validation; save action owner validation | `savePublicSubmissionSessionOwnersInfo` writes Fiserv owners shape to `autosaveData`; Fiserv draft helper | Public Review owner rows | Internal Application Fiserv owner rows | Business-sensitive normal autosave/draft fields | Additional owners 25%+ is currently stored in Fiserv `ownersMeta`. |
| Owner home/personal address | `FISERV_MERCHANT_FIELDS` owner address fields | `public-form-owners-step.tsx` | Fiserv validation | `autosaveData.owners[0].homeAddress`; Fiserv draft helper | Public Review owner rows | Internal Application Fiserv owner rows | Current normal autosave/draft field; posture unresolved | Personal/home address is acknowledged as a future posture decision. Do not change in this issue. |
| Owner DOB | `owner_date_of_birth` in `fiserv-v2-field-contract.ts` marks the field protected; UI manually renders sensitive control | `public-form-owners-step.tsx` `SensitiveOwnerIdentityField` | Owner Identity validation in `owner-identity-records.ts`; Review readiness also requires a saved summary | `savePublicSubmissionSessionOwnerIdentityField` -> `public_submission_owner_identity_records`; raw value clears from public input | Public Review uses owner identity summary; DOB is presence-only | Ordinary internal Application owner rows use the Owner Identity summary; Sensitive Data Reveal is an additional guarded consumer of the current protected record | Owner Identity sensitive-data boundary | Raw DOB must not be in `autosaveData` or `draftData`; summary is `Date of birth saved`. |
| Owner SSN | `owner_ssn` in `fiserv-v2-field-contract.ts` marks the field protected; UI manually renders sensitive control | `public-form-owners-step.tsx` `SensitiveOwnerIdentityField` | Owner Identity validation requires exactly 9 digits | `savePublicSubmissionSessionOwnerIdentityField` -> `public_submission_owner_identity_records`; raw value clears from public input | Public Review uses owner identity summary; SSN displays last-four only | Ordinary internal Application owner rows use the Owner Identity summary; Sensitive Data Reveal is an additional guarded consumer of the current protected record | Owner Identity sensitive-data boundary | Raw SSN must not be in `autosaveData` or `draftData`; summary may show `SSN ending in 1234`. |
| Legacy Processing payment mix: swiped/card-present, keyed, mail/telephone, internet/ecommerce | Legacy-only `sale_transaction_method` composite field in `fiserv-v2-field-contract.ts` | `public-form-processing-step.tsx` only for markerless historical sessions | Legacy Fiserv validation and payment-mix total rules | Historical `processing.saleTransactionMethod` in autosave/draft | Legacy Public Review rows | Legacy internal Application rows, including editable child percentages | Business-sensitive normal autosave/draft field | Markerless records retain their literal percentages. Never infer the v2 choice from them. |
| v3 Processing acceptance choice and two PDF equations | `card_acceptance_method` / `cardAcceptanceMethod` / `processing.cardAcceptanceMethod` in `fiserv-v2-field-contract.ts` (the filename retains upstream history) | Current `public-form-processing-step.tsx` four-option select | v3 validation requires one durable option; the PDF adapter owns both exact 100% equations | Autosave/draft stores the choice and its upstream review projection | Public and signed Review show the merchant choice | Internal Application shows/edits the choice | Business-sensitive normal autosave/draft fields | Current PDF execution projects Swipe/Keyed and POS/Mail/Phone/Internet independently. Historical records remain readable but do not execute obsolete PDF mappings. |
| v3 Processing average ticket | `processing_average_ticket` / `averageTicket` / `processing.averageTicket` | Current Processing step | Required decimal normalization and validation | `autosaveData.processing.averageTicket`; Fiserv draft helper | Public and signed Review Processing rows | Internal Application Processing row | Business-sensitive normal autosave/draft field | Current v3 PDF mapping replicates the authoritative value to MC/Visa, Discover, and Amex Average Ticket destinations. |
| v3 current processing status and processor | `currently_processing_credit_cards` and `current_processor` field-contract entries | Current Processing step renders Yes/No and conditionally shows processor | Boolean is required; processor is required only for Yes | `processing.currentlyProcessesCreditCards`; `processing.currentProcessor` is cleared/omitted for No | Review shows Yes/No and processor only for Yes | Internal Application follows the same conditional display/edit rule | Business-sensitive normal autosave/draft fields | Status selects behavior only. `Info.Visit.13.Processor` is populated only when the merchant currently processes cards. |
| Shared Processing amounts/timing/refunds: gross monthly sales, highest ticket, delivery timeframe, refund policy | `FISERV_MERCHANT_FIELDS` processing section | `public-form-processing-step.tsx` | Fiserv validation and option lists | `autosaveData.processing`; Fiserv draft helper | Public Review processing rows | Internal Application Fiserv processing rows | Business-sensitive normal autosave/draft fields | Keep validation and display formatting in Fiserv validation/draft/display helpers aligned. |
| Bank name and account type | `FISERV_MERCHANT_FIELDS` bank section | `public-form-bank-step.tsx` | Fiserv bank validation in `fiserv-v2-field-validation.ts` plus action-level bank validation | Saved with Bank sensitive payload and masked summary | Public Review bank summary rows | Internal Application Bank tab/rows | Bank sensitive-data boundary payload includes bank name/account type with routing/account values | Although bank name/account type are not raw account numbers, they travel with the Bank boundary for current public save behavior. |
| Bank routing and account number | `bank_routing_number` and `bank_account_number` in Fiserv contract mark fields protected | `public-form-bank-step.tsx` | Fiserv bank validation; ABA routing and account confirmation checks | `savePublicSubmissionSessionBankInfo` -> `public_submission_bank_accounts`; raw values are not written to `autosaveData` | Public Review bank summary shows account/routing endings only | Ordinary internal Application Bank rows show masked summaries; Sensitive Data Reveal is an additional guarded consumer of the current protected record | Bank sensitive-data boundary | Raw routing/account values must not be in `autosaveData` or `draftData`. |
| Requested documents | Package requested-document helpers and public document modules | `public-form-documents-step.tsx` | Requested-document policy; Fiserv required documents may block Review/Submit | Document rows/storage helpers, not `autosaveData` raw files | Public Review document status rows | Internal Application document sections and downloads | Document files are not autosave data | Use safe file/receipt summaries only. |

## Shared Public Flow Ownership

| Area | Owner files | What to inspect before changing |
| --- | --- | --- |
| Public reusable route | `app/forms/[slug]/page.tsx`, `modules/online-forms/queries.ts` | Loads published reusable form context, active session, Bank summary, Owner Identity summaries, requested document policy, and passes them into `PublicFormShell`. |
| Public individual packet route | `app/forms/packet/[token]/page.tsx`, `modules/online-forms/queries.ts` | Loads active individual packet link/session context, setup snapshot, source application context, Bank summary, Owner Identity summaries, and passes them into `PublicFormShell`. |
| Start / session creation | `components/online-forms/public-form-overview-card.tsx`, `modules/online-forms/actions.ts` | `createPublicSubmissionSession` creates `public_submission_sessions` for reusable or individual packet contexts. |
| Email capture | `components/online-forms/public-form-welcome-card.tsx`, `modules/online-forms/actions.ts` | `capturePublicSubmissionSessionEmail` moves opened sessions into email-captured flow. |
| Shell and step routing | `components/online-forms/public-form-shell.tsx`, `components/online-forms/public-form-packet-shell.tsx` | `PublicFormShell` handles overview/welcome/packet/confirmation state. `PublicFormPacketShell` owns active step selection, completion state, saved local summaries, and handoff between steps. |
| Public Business step | `public-form-business-step.tsx`, `modules/online-forms/actions.ts` | Renders Standard/Fiserv business fields and calls `savePublicSubmissionSessionBusinessInfo`. |
| Public Owner step | `public-form-owners-step.tsx`, `modules/online-forms/actions.ts`, `modules/online-forms/owner-identity-records.ts` | Renders Standard/Fiserv owner fields. Fiserv DOB/SSN are saved separately through Owner Identity records. |
| Public Processing step | `public-form-processing-step.tsx`, `modules/online-forms/actions.ts` | Renders Standard/Fiserv processing fields and calls `savePublicSubmissionSessionProcessingProfile`. |
| Public Bank step | `public-form-bank-step.tsx`, `modules/online-forms/actions.ts` | Fiserv bank details save through the Bank sensitive-data boundary. Standard currently does not require the Bank step. |
| Public Documents step | `public-form-documents-step.tsx`, document modules under `modules/online-forms/` | Documents are stored outside generic autosave JSON; Review displays receipt/status summaries. |
| Review / Submit | `public-form-review-step.tsx`, `modules/online-forms/actions.ts` | Review rows combine draft/autosave data with Bank and Owner Identity summaries. Submit calls `submitPublicSubmissionSession`. |
| Completion handoff / confirmation | `public-form-review-step.tsx`, `public-form-confirmation-step.tsx`, `modules/online-forms/actions.ts` | Path-specific lifecycle is controlled by `docs/first-usable-packet-data-lifecycle.md`. Reusable, legacy, and eligible unsigned paths retain their documented outcomes. Exact eligible signed Full Standard `applications_detail` Application-data completion remains `in_progress`, unsubmitted, keeps `convertedApplicationId` null, and routes to `/review`; the current journey then continues through freeze, accepted execution, durable submission, and authoritative finalization. |
| Pending button states | `public-form-pending-submit-button.tsx`, `public-form-overview-card.tsx`, `public-form-welcome-card.tsx`, `public-form-review-step.tsx` | Start, email capture, and Submit use button-level pending labels. Do not add overlays or new blocking UI patterns without a separate issue. |

## Sensitive Data Ownership

### Bank

- Public render owner: `components/online-forms/public-form-bank-step.tsx`.
- Save owner: `savePublicSubmissionSessionBankInfo` in
  `modules/online-forms/actions.ts`.
- Storage owner: `public_submission_bank_accounts` in `db/schema.ts`.
- Encryption helper: `modules/online-forms/sensitive-data.ts`.
- Public Review owner: `getBankRows` and `getBankSummaryLabel` in
  `public-form-review-step.tsx`.
- Internal review owner: `app/dashboard/applications/[id]/page.tsx` and
  `application-detail-workspace.tsx`.
- Guarded reveal consumer:
  `modules/applications/sensitive-data-reveal.ts`.

Bank account/routing values use the Bank sensitive-data boundary. Raw routing
and account values must not be stored in `public_submission_sessions.autosaveData`
or `applications.draftData`. Review surfaces should display only masked account
and routing endings. Where applicable and saved, the dedicated guarded Sensitive
Data Reveal operation may read the current protected record without changing its
persistence owner.

### Owner Identity

- Public render owner: `SensitiveOwnerIdentityField` in
  `public-form-owners-step.tsx`.
- Save owner: `savePublicSubmissionSessionOwnerIdentityField` in
  `modules/online-forms/actions.ts`.
- Storage owner: `public_submission_owner_identity_records` in `db/schema.ts`.
- Validation, normalization, masked summary owner:
  `modules/online-forms/owner-identity-records.ts`.
- Public summary helper: `components/online-forms/public-owner-identity-summary.ts`.
- Public Review owner: `public-form-review-step.tsx`.
- Internal review owner: `app/dashboard/applications/[id]/page.tsx` and
  `application-detail-workspace.tsx`.
- Guarded reveal consumer:
  `modules/applications/sensitive-data-reveal.ts`.

Fiserv DOB/SSN use Owner Identity sensitive records today. DOB is presence-only.
SSN is last-four only. Raw DOB/SSN must not be stored in `autosaveData` or
`draftData`. Where applicable and saved, the dedicated guarded Sensitive Data
Reveal operation may read the current protected records without changing their
persistence owner.

Standard PreApplication does not currently own the Fiserv protected DOB/SSN/Bank
set. Those protected fields are not applicable to Standard in the current reveal
implementation; this map does not authorize Standard parity.

Personal/home address posture is acknowledged in sensitive-data docs but is not
changed by this map.

## Known Gaps / Follow-up Issues

- Personal/home address posture remains unresolved. It should stay unchanged
  until a separate product/security issue scopes the decision and QA.

## Codex Change Checklist

Before editing Standard or Fiserv public fields:

1. Confirm the Linear issue scopes runtime changes. If it is docs-only or
   review-only, do not edit app code.
2. Read the package contract first:
   `standard-pre-application-field-contract.ts` or
   `fiserv-v2-field-contract.ts`, together with `fiserv-v3-field-semantics.ts`
   for current Full Standard v3 meaning.
3. Check the matching validation and draft helper files.
4. Check the public step component where the field is rendered.
5. Check `modules/online-forms/actions.ts` for save, autosave, sensitive-save,
   and submit behavior.
6. Check `public-form-packet-shell.tsx` and `public-form-review-step.tsx` for
   step completeness, Review rows, and Submit readiness.
7. Check internal review row construction in
   `app/dashboard/applications/[id]/page.tsx` and display/edit behavior in
   `application-detail-workspace.tsx`.
8. For Bank, DOB, SSN, or personal/home address, read
   `docs/sensitive-data-boundaries.md` and
   `docs/public-form-sensitive-data-posture.md` before changing anything.
9. Do not store raw sensitive values in generic autosave JSON, draft JSON,
   logs, analytics, props, action returns, or query params.
10. Keep Standard-specific and Fiserv-specific behavior explicit. Do not assume
    a field contract change automatically updates public render, validation,
    Review, Submit, and internal review behavior.
