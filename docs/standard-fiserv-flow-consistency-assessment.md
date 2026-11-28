# Standard/Fiserv Flow Consistency Assessment

## Purpose

This report assesses whether Standard PreApplication and Fiserv feel
consistently designed across merchant-facing public completion and
agent/internal setup and review. It should be used before creating more
implementation stories that change field order, labels, review rows,
Industry/MCC handling, or shared package patterns.

For the accepted ordering rule that followed this assessment, see
`docs/standard-fiserv-field-order-standard.md`.

This is an assessment only. It does not authorize runtime code changes, UI
refactors, field-order changes, validation changes, schema changes, sensitive
data changes, or new shared package abstractions.

## Executive Summary

Overall consistency status: the public completion flow is broadly aligned, but
the internal Application review field order has drifted enough that teammates
can see Standard and Fiserv as two related but separately designed experiences.

Biggest merchant-facing inconsistency: the shared public step order is good
enough, but Standard and Fiserv organize Business and Processing fields
differently inside those steps. Standard asks for a lighter business profile
and plain-text industry; Fiserv asks for Tax ID/start date/Industry early, then
adds processor-specific fields, legal address, and Bank. Ordinary shared
Application-data Review rows hide pricing; the supported signed Full Standard
journey subsequently presents functional Review/Pricing.

Biggest agent/internal inconsistency: `/applications/[id]` builds Standard and
Fiserv detail rows manually in different orders. Standard internal Business
shows Tax ID before Type of ownership and Industry, while the Standard public
contract places Type of ownership and Industry before EIN. Fiserv internal
Business follows the Fiserv contract more closely, including MCC display,
additional-owner flag, business address, and legal address rows.

Intentional and acceptable differences:

- Standard is lighter and has no Bank step.
- Fiserv has Bank, pricing, review/legal resources, controlled MCC/Industry,
  legal address, additional-owner flag, DOB, and SSN.
- Fiserv should remain heavier where processor packet completion requires it.
- Sensitive summaries should stay package-aware and should not be normalized
  into raw shared fields.

Shared package patterns are not recommended as a broad component extraction
right now. The safer next step is a documented consistency standard and small
helper candidates around review row order, section naming, and safe summary
construction.

## Surfaces Reviewed

Routes and surfaces:

- `/applications/[id]`
- `/forms/packet/[id]`
- `/forms/[slug]`
- `/online-forms`
- `/applications/new`

Docs reviewed:

- `docs/standard-fiserv-public-field-ownership-map.md`
- `docs/first-usable-packet-data-lifecycle.md`
- `docs/first-usable-packet-architecture-scout.md`
- `docs/sensitive-data-boundaries.md`
- `docs/public-form-sensitive-data-posture.md`
- `docs/qa-process.md`
- `docs/qa-scout.md`
- `README.md`

Code areas reviewed:

- `modules/applications/standard-pre-application-field-contract.ts`
- `modules/applications/fiserv-v2-field-contract.ts`
- `modules/applications/fiserv-mcc-options.ts`
- `components/online-forms/public-form-packet-shell.tsx`
- `components/online-forms/public-form-business-step.tsx`
- `components/online-forms/public-form-owners-step.tsx`
- `components/online-forms/public-form-processing-step.tsx`
- `components/online-forms/public-form-bank-step.tsx`
- `components/online-forms/public-form-review-step.tsx`
- `app/forms/[slug]/page.tsx`
- `app/forms/packet/[token]/page.tsx`
- `app/dashboard/applications/[id]/page.tsx`
- `app/dashboard/applications/[id]/application-detail-workspace.tsx`
- `app/dashboard/applications/new/page.tsx`
- `components/online-forms/online-forms-management.tsx`
- `components/online-forms/online-form-detail-management.tsx`

## Merchant-Facing Public Flow Comparison

### Step Order

Standard and Fiserv use the same public shell and mostly the same step spine:

1. Business details
2. Owner information
3. Processing information
4. Bank account, only when the package requires it
5. Documents, when requested documents are configured
6. Review
7. Submit

This alignment is strong. The reusable route (`/forms/[slug]`) and individual
packet route (`/forms/packet/[token]`) both converge into the same public shell
after session setup, so merchants are not learning two unrelated completion
models.

The main intentional difference is that Standard skips Bank. Fiserv includes
Bank. Pricing/legal resources are not part of ordinary shared Application-data
Review; the supported signed Full Standard path presents them in its subsequent
Review/Pricing step.

### Field Grouping

Standard and Fiserv both group public completion into Business, Owner,
Processing, optional Bank, Documents, and Review. That is a good shared product
pattern.

Inside Business, the grouping diverges:

- Standard starts with legal name, DBA, Type of ownership, and Industry, then
  moves into profile fields such as business description, EIN, start date,
  phone, and website.
- Fiserv starts with legal name and DBA, then asks for Tax ID, start date, and
  controlled Industry/MCC before continuing into business email, phone,
  website, company structure, state filed, products/services sold, additional
  owners, business address, and legal address.

This is mostly intentional. Fiserv needs processor-specific details that
Standard does not. The less clear part is whether Standard's plain-text
Industry should be kept as a lightweight free-text field, converted to a
lighter controlled list, or removed from public priority until review needs are
clear.

Inside Owner, both packages collect owner identity/contact, ownership, and
personal address. Standard includes country; Fiserv includes SSN and omits
country. Fiserv DOB/SSN use Owner Identity summaries.

Inside Processing, both packages ask for volume/ticket and payment mix. Fiserv
uses processor-specific labels and four payment channels; Standard uses three
lighter payment mix fields.

### Labels And Help Text

Public labels mostly follow package contracts, which is good. Fiserv has more
processor-specific labels such as `Select Your Industry`, `Gross Monthly Sales
Volume`, and `Sale Transaction Method (total must equal 100%)`. Standard has
lighter, agent-friendly labels such as `Type of ownership`, `Industry`, and
`Average Monthly Card Volume`.

The label drift worth watching is not a bug by itself. The risk is that public
labels, public Review labels, and internal Application labels are not all
driven from one consistent display standard. For example, Standard public
contract labels say `EIN`, while internal review presents `Tax ID (EIN)`.
Fiserv consistently formats MCC/Industry in review with the MCC display helper.

### Required/Optional Feel

Standard feels appropriately lighter. Its public contract covers Business,
Owner, and Processing only. Fiserv feels heavier because it adds processor
requirements, Bank, DOB, and SSN. Signed Full Standard also has functional
Review/Pricing after the shared Application-data Review handoff.

The heavier Fiserv flow is acceptable because the extra fields are package
requirements, not generic platform noise. The public shell already helps keep
the mental model consistent by preserving the same section sequence.

### Review/Submit Display

Public Review is the best-aligned surface. Both packages render application
details in the same section order:

1. Business details
2. Owner information
3. Processing profile
4. Bank account, Fiserv only
5. Documents received

Historical/deferred direction: Fiserv pricing was previously expected inside or
before the shared Application-data Review details. Current runtime keeps those
ordinary rows pricing-free and presents pricing in the supported signed
Review/Pricing step.

The Review row order is closer across packages than the internal Application
detail row order. That supports the current observation that `/forms/packet/[id]`
and `/forms/[slug]` feel more consistent than `/applications/[id]`.

### Sensitive-Data Summaries

Sensitive summaries are consistent at the principle level:

- Bank account and routing values display masked summaries only.
- DOB displays presence-only.
- SSN displays last-four only.
- Saved sensitive values are replaced from scratch rather than redisplayed raw.

The sensitive-data posture is intentionally package-aware. Fiserv has protected
DOB, SSN, and Bank fields. Standard does not currently have the Fiserv protected
DOB/SSN/Bank set. These differences should stay explicit rather than being
hidden behind a broad generic field renderer.

## Agent/Internal Review Comparison

### Business Section

Fiserv internal Business rows closely follow the Fiserv contract:

- Legal Name
- DBA Name
- Tax ID
- Date Business Started
- Select Your Industry, displayed through MCC formatting
- Business email address
- Business phone
- Website
- Company Structure
- State Filed
- Products/services sold
- Additional owners 25%+
- Business address
- Legal address same as business
- Legal address

Standard internal Business rows are usable but not ordered like the Standard
public contract:

- Legal name
- DBA
- Tax ID (EIN)
- Type of ownership
- Industry
- Business description
- Business start date
- Website
- Business phone
- Business address
- City
- State
- Zip

Standard public contract order places Type of ownership and Industry before
EIN, and places Business phone before Website. The internal Standard order is
not obviously wrong, but it does not feel intentionally matched to public
completion.

### Owner Section

Fiserv internal Owner rows show name, contact, personal address, title,
ownership, DOB summary, and SSN summary. The contract order puts title and
ownership after address, so internal review is mostly aligned with the contract.

Standard internal Owner rows show name, contact, personal address, country,
ownership, then title. Standard does not currently collect DOB. The Standard
public contract places title earlier, immediately after name. Moving title to the
end internally is a likely accidental drift unless there is a deliberate review
reason.

### Processing Section

Both packages show a payment mix summary and edit-only component fields.
Standard shows average monthly card volume, average transaction amount, payment
mix, and fulfillment timing. Fiserv shows payment mix,
four payment mix channels, gross monthly sales volume, highest ticket,
transaction-to-delivery timeframe, and refund policy.

This difference is mostly intentional. The one consistency opportunity is
labeling and row sequencing: amount fields before payment mix in Standard,
payment mix before amount fields in Fiserv. Either order can work, but the
difference should be a documented package choice.

### Bank Section

Fiserv has Bank rows and masked summaries. Standard has no Bank section. This
is intentional for the current packet scope.

The Bank pattern is working well enough and should not be abstracted into
Standard without a separate product decision.

### Documents Section

Documents are shared as a concept but package-specific in policy. Standard
PreApplication documents are currently framed as lightweight tracking and do
not block merchant submission in the same way Fiserv packet requirements may.
That difference is acceptable as long as the public Review and internal
Documents surfaces keep required/requested status clear.

### Pricing And Package-Specific Areas

Fiserv has pricing setup and internal pricing review surfaces. Ordinary shared
Application-data Review does not display Full Standard/Fiserv pricing; the
supported signed journey displays pricing in its separate Review/Pricing step.
Standard has no pricing setup. This should stay package-specific.

The current setup flow is consistent at the top: choose package, choose
collection method, then show the relevant setup surface. The Fiserv-only
pricing section is visible only after Fiserv is selected, which keeps Standard
appropriately light.

### Field Order And Grouping

The main internal consistency issue is not that Standard and Fiserv have
different fields. It is that Standard's internal order sometimes differs from
its own public contract, while Fiserv internal order more closely follows its
contract. That makes Fiserv feel more purpose-built and Standard feel more
manually assembled.

### Edit/Replacement Behavior

Sensitive replacement behavior is clear enough:

- Owner Identity rows use blank replacement controls.
- Bank replacement starts from scratch.
- Ordinary review and replacement surfaces do not redisplay raw sensitive
  values. Sensitive Data Reveal is a separate guarded operation rather than a
  replacement or review-row behavior.

This should stay as-is for this assessment. Future implementation should only
centralize safe summary row construction if the next scoped story proves the
benefit.

## Field Order And Grouping Findings

### Finding 1

Area: Public step order

Standard behavior: Business, Owner, Processing, optional Documents, Review,
Submit.

Fiserv behavior: Business, Owner, Processing, Bank, optional Documents,
Review/Pricing/Terms, Submit.

Intentional or accidental: Intentional.

User impact: Positive. Merchants get a consistent progression while Fiserv adds
the sections it needs.

Recommended action: Keep the shared step spine. Do not make Standard add Bank
or pricing just for parity.

### Finding 2

Area: Standard internal Business order

Standard behavior: `/applications/[id]` shows Tax ID (EIN) before Type of
ownership and Industry, even though the Standard public contract asks Type of
ownership and Industry before EIN.

Fiserv behavior: Fiserv internal Business order largely follows the Fiserv
contract, including Tax ID, start date, controlled Industry/MCC, contact fields,
company structure, address, and legal address.

Intentional or accidental: Likely accidental drift.

User impact: Internal reviewers can move between Standard and Fiserv, but
Standard feels less tied to its merchant-facing order. That increases QA effort
because public Review, internal Review, and contract order must be checked
separately.

Recommended action: Create an implementation-ready follow-up to define and
align Standard internal row order with the Standard public contract, unless a
review-specific order is explicitly documented.

### Finding 3

Area: Standard Owner title placement

Standard behavior: Public contract places Owner title near the top, after name;
internal review places Title after ownership. Standard does not collect DOB.

Fiserv behavior: Fiserv internal review places Title and Ownership after
personal address and before DOB/SSN summaries, which matches the Fiserv
contract more closely.

Intentional or accidental: Likely accidental drift.

User impact: Low to medium. The data is visible, but a reviewer comparing the
merchant completion sequence to the internal review sequence can lose context.

Recommended action: Include Owner title placement in the Standard internal row
order follow-up.

### Finding 4

Area: Processing order

Standard behavior: Amount fields come before payment mix in internal review.

Fiserv behavior: Payment mix summary and channels come before amount/timing
fields in internal review.

Intentional or accidental: Unclear; likely a mix of package-specific design and
manual row construction.

User impact: Medium for manual review. Teammates can still process the
application, but QA has to remember different ordering rules.

Recommended action: Document a consistency standard: either amount-before-mix
for both packages where possible, or package-contract order is the source of
truth. Do not change runtime order until that standard is accepted.

### Finding 5

Area: Industry/MCC

Standard behavior: Standard has a required plain-text `Industry` field and does
not use the Fiserv MCC list.

Fiserv behavior: Fiserv uses a controlled MCC-backed Industry list with
formatted MCC display in public Review and internal Application review.

Intentional or accidental: Intentional for now, but product decision still
needed.

User impact: Standard remains fast, but internal review receives less
normalized business classification than Fiserv. That may be fine for a
pre-application, but it should be explicit.

Recommended action: Do not make Standard use the full Fiserv MCC list now.
Choose a lightweight Standard industry model only if review or routing work
needs normalized categories.

### Finding 6

Area: Public Review and sensitive summaries

Standard behavior: Public Review shows Business, Owner, Processing, and
Documents.

Fiserv behavior: Application-data Review shows Business, Owner, Processing,
Bank, Documents, DOB summary, SSN summary, and masked Bank summary. The current
signed Full Standard journey then presents functional Review/Pricing before
freeze and execution; pricing/legal resources do not belong to Standard or the
ordinary shared Application-data Review rows.

Intentional or accidental: Intentional.

User impact: Positive. The same Review card pattern works across both packages
without pretending the packages have identical requirements.

Recommended action: Preserve this pattern. Future helper extraction should
protect safe summary behavior, not flatten package differences.

## Industry/MCC Assessment

Current Standard behavior:

- Standard has a required public `Industry` text field.
- Standard does not use `modules/applications/fiserv-mcc-options.ts`.
- Standard internal review displays the industry text as entered.

Current Fiserv behavior:

- Fiserv requires `business_industry`.
- Fiserv uses the generated MCC option list from `fiserv-mcc-options.ts`.
- Public and internal review format the selected MCC with
  `formatFiservMccDisplay`.

Recommendation: Standard should not use the full Fiserv MCC list now.

Reasoning:

- Standard is a lighter pre-application, not a full processor packet.
- The Fiserv list is processor-oriented and can be heavy for a quick intake.
- Adding MCC to Standard would be a runtime behavior change, validation change,
  and product decision, not an assessment cleanup.
- The current problem is consistency and review confidence, not a proven need
  for Standard processor-grade classification.

Recommended next step: make a product decision between keeping Standard
free-text Industry or adding a lighter Standard industry model. Use the Fiserv
MCC list only if Standard needs processor-like downstream mapping or review
routing.

## Shared Pattern Assessment

### Where Shared Helpers May Help

Small shared helpers may help in these areas:

- Section naming standards for Business, Owner, Processing, Bank, Documents,
  Pricing, Review, and Submit.
- Package-aware review row builders that keep public Review and internal Review
  order explainable.
- Safe summary helpers for Owner Identity and Bank rows.
- A documented rule that internal row order should follow the package contract
  unless a review-specific order is documented.

### Where Package-Specific Behavior Should Remain Separate

These should remain package-specific:

- Fiserv internal pricing setup and signed Review/Pricing presentation.
- Fiserv Bank collection.
- Fiserv MCC/Industry selection.
- Fiserv legal-address same-as-business behavior.
- Fiserv DOB/SSN capture.
- Standard's lighter field set.
- Standard document non-blocking posture.

### What Should Not Be Abstracted Yet

Do not create a generic field engine or broad shared package component layer
yet. The packages are similar enough to need consistency rules, but different
enough that a premature abstraction could hide processor-specific requirements,
sensitive-data boundaries, and Standard's lighter product intent.

## Recommended Follow-Up Stories

### Story 1

Title: Define Standard/Fiserv field order consistency standard

Goal-focused description: Document the intended source of truth for field order
across public contract, public Review, and internal Application review.

Why this matters now: Standard and Fiserv are usable, but internal order is
harder to QA because Standard internal rows do not consistently follow Standard
public contract order.

Acceptance criteria:

- The standard says whether internal row order should follow package contract
  order, public Review order, or a documented review-specific order.
- The standard covers Business, Owner, Processing, Bank, Documents, Pricing,
  and Review.
- The standard explicitly says Standard and Fiserv do not need identical
  fields.
- The standard identifies intentional package-specific exceptions.

Priority: High

Recommended mode: review-only first

### Story 2

Title: Align Standard internal Application review row order

Goal-focused description: Update Standard `/applications/[id]` Business,
Owner, and Processing row order to match the accepted consistency standard.

Why this matters now: Standard currently feels more manually assembled than
Fiserv in internal review, especially around Business Tax ID/Industry and Owner
Title placement.

Acceptance criteria:

- Standard internal Business order matches the accepted source-of-truth order.
- Standard internal Owner order matches the accepted source-of-truth order.
- Standard internal Processing order matches the accepted source-of-truth order
  or documents its review-specific exception.
- No Standard field requirements, validation, labels, sensitive-data behavior,
  or schema are changed.

Priority: High

Recommended mode: implementation-ready after Story 1

### Story 3

Title: Decide Standard Industry model

Goal-focused description: Decide whether Standard should keep free-text
Industry, use a lighter controlled list, or adopt MCC only for a specific
downstream need.

Why this matters now: Fiserv has a controlled MCC-backed Industry field, while
Standard remains free-text. That may be the right product split, but it should
be explicit before more packet work relies on industry classification.

Acceptance criteria:

- Decision states whether Standard uses free text, a lightweight list, or MCC.
- Decision explains why Standard should remain lighter than Fiserv.
- Decision identifies any affected public Review and internal Review surfaces.
- No runtime Industry/MCC behavior is changed unless separately scoped.

Priority: Medium

Recommended mode: review-only first

### Story 4

Title: Map review row helper candidates for Standard and Fiserv

Goal-focused description: Identify small helper boundaries for public Review
and internal Application review rows without extracting a generic package
engine.

Why this matters now: Review rows are working, but row construction is spread
across public Review and internal Application detail builders. Small helper
boundaries could reduce future drift if implementation stories keep touching
both packages.

Acceptance criteria:

- Candidate helpers are limited to review row order, display formatting, and
  safe summaries.
- Bank and Owner Identity summaries remain protected and package-aware.
- Fiserv pricing, Bank, MCC, and legal-address behavior remain package-specific.
- The report recommends implementation only where repeated drift is clear.

Priority: Medium

Recommended mode: review-only first

## What Should Stay As-Is

- Standard should stay lighter than Fiserv.
- Standard should not gain Bank, pricing, DOB/SSN parity, or legal resources
  just for consistency.
- Fiserv should keep its pricing, Bank, MCC/Industry, legal-address, DOB, and
  SSN behavior.
- Public route convergence through the shared shell should stay.
- Sensitive summaries should remain masked/presence-only and replacement from
  scratch.
- The current Bank sensitive-data boundary should not be refactored as part of
  consistency work.
- The current Owner Identity boundary should not be broadened without a
  separate sensitive-data story.

## Not Reviewed / Limits

- No browser QA was performed for this assessment.
- No live database records were inspected.
- No production or preview behavior was reviewed.
- No screenshots were captured.
- No runtime field order was changed.
- No validation behavior was changed.
- No schema or migration behavior was changed.
- The assessment used static code/docs inspection, not a live teammate usability
  session.

## Checks

Required static checks for this docs-only story:

- `git diff --check`
- `git status --short --branch`

Full app build is intentionally not required because this story changes docs
only.
