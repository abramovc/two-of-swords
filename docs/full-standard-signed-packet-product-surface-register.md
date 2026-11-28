# Full Standard Signed Packet Product Surface Register

## Purpose

The Product Surface Register is the completeness map for the First Usable Full
Standard Signed Packet initiative.

It inventories the meaningful product surfaces, operational artifacts, and
cross-cutting capabilities affected by the initiative so design,
implementation, QA, and rollout can be planned without omissions.

It is not a replacement for the Master Decision Register, Linear, or
implementation documentation.

## Scope

This first pass covers the Two of Swords Full Standard signed-packet initiative only.
It is structured so future Two of Swords initiatives can add domains or rows later
without changing the purpose of this document.

The register is a completeness map, not a story list. Route-level surfaces are
primary rows. Controls, chips, indicators, actions, previews, and most states
usually appear as requirements, key variants, or notes under the owning route or
artifact row.

## Design Preview Workflow

`/explorations` preserves design history, alternatives, rationale, and rejected
directions. `/design-preview` is the canonical approved future-state product
direction, while production routes represent currently shipped behavior.
Applications is the first Approved reference surface; other routed preview
surfaces are Planned unless separately promoted. This register is a
product-surface completeness and responsibility map, not a Design Preview
maturity tracker.

## Surface Family Map

The following product families orient Design Preview work. The existing register
domains remain the completeness and responsibility buckets; this map does not
require renaming or restructuring their rows, specify routes, or require every
item to have a standalone preview.

### Shared Foundations

- App Shell
- Global Search

### Operator Workspace

- Applications
- Application Detail
- Activity
- Activity Detail
- Documents
- Merchants

### Creation & Merchant Journey

- Create
- Application Setup
- Merchant Entrance
- Sections 7-9
- Signing
- Completion

### Internal Tooling

- PDF Mapping Fixture / Workbench

App Shell and Global Search are represented on the `/design-preview` index as
Shared Foundations. They are established within the approved Applications
direction, but are not standalone routed preview surfaces: they are compact,
non-interactive foundations rather than normal product-surface cards. They are
not yet validated across all future surfaces, should be reviewed in context and
inherited by future surfaces, and Global Search is product navigation rather
than Applications list filtering. No `/design-preview/shell` or
`/design-preview/search` routes exist or are implied.

## Primary Connected Journey

`/applications` -> `+ New Application` -> choose **Full Standard Application**
or **Full Standard Application with Signature** -> durable draft ->
`/applications/[id]` -> four-field internal setup -> public link after setup
and default-pricing readiness -> merchant completion -> Review -> signing when
required -> finalization and artifact access is one connected pilot journey,
not a set of isolated screens.

## Governing Documents

- [Master Decision Register](application-and-signed-packet-master-decision-register.md)
- [Full Standard Signed Packet Contract](full-standard-signed-packet-contract.md)
- [Product Direction](product.md)
- [Data Model Direction](data-model.md)
- [Packet Builder](packet-builder.md)
- [Packet Setup Model](packet-setup-model.md)
- [First Usable Packet Data Lifecycle](first-usable-packet-data-lifecycle.md)
- [v0 Implementation Rules](v0-implementation-rules.md)
- [Sensitive Data Boundaries](sensitive-data-boundaries.md)
- [Public Form Sensitive Data Posture](public-form-sensitive-data-posture.md)
- [QA Process](qa-process.md)
- [Application Status And Signed-Packet Operational Contract](application-status-and-signed-packet-operational-contract.md)
- [Application Activity And Attention Contract](application-activity-and-attention-contract.md)
- [Application Lineage And Post-Sign Correction Contract](application-lineage-and-post-sign-correction-contract.md)
- [Public Link Contracts](public-link-contracts.md)

## Register Fields

Each row uses these first-pass fields:

- Domain
- Surface
- Route / Location
- Audience
- Purpose
- Current State
- Required Design / Product Change
- Key States / Variants
- Governing Contracts
- Notes

Execution tracking fields such as Design status, Implementation status, Linear
story, v0 reference, QA status, and Rollout status are intentionally excluded.
Design Preview maturity is tracked in `/design-preview`, not in this register.

## Merchant Completion

### 1. Merchant Packet Entry, Start, Resume, And Unavailable States

- Domain: Merchant Completion
- Surface: Merchant packet entry, start, resume, and unavailable states
- Route / Location: `/forms/packet/[token]`; current resume behavior through `/forms/continue/[token]`; unavailable states on public packet routes
- Audience: Merchant signer or merchant participant
- Purpose: Let the merchant safely open, start, resume, or understand why they cannot access a packet.
- Current State: Existing Forms v1 packet route and public Resume behavior exist. Current route naming still uses `continue` for Resume. Signed-packet entry states are not fully modeled.
- Required Design / Product Change: Preserve public Resume as same-session return, not Application Continue or completed-copy access. Add signed-packet-aware entry, resume, expired, revoked, invalid, already-submitted, feature-disabled, and legacy/not-configured treatment.
- Key States / Variants: Valid link; already started; resume; submitted; expired; revoked; invalid token; unavailable; feature disabled; mobile.
- Governing Contracts: Public Link Contracts; First Usable Packet Data Lifecycle; Full Standard Signed Packet Contract; Application Lineage Contract; Sensitive Data Boundaries.
- Notes: Public Resume must not become completed-copy retrieval or lineage.

### 2. Business Details

- Domain: Merchant Completion
- Surface: Business details
- Route / Location: Forms v1 public packet flow, Business step
- Audience: Merchant participant
- Purpose: Collect package-required business facts for the Full Standard Application.
- Current State: Existing Forms v1 Business step. Current runtime maps normal submitted data into `applications.draftData`.
- Required Design / Product Change: Preserve existing package-aware collection while aligning Review, freeze, and signed-packet readiness with the signed-packet journey.
- Key States / Variants: Empty; saved; validation blocked; return from Review; return from signing before signature execution acceptance; legacy package blanks.
- Governing Contracts: First Usable Packet Data Lifecycle; Full Standard Signed Packet Contract; Packet Setup Model; Sensitive Data Boundaries.
- Notes: Business/contact email remains distinct from signer email even when the value matches.

### 3. Owner Information

- Domain: Merchant Completion
- Surface: Owner information
- Route / Location: Forms v1 public packet flow, Owner step
- Audience: Merchant participant
- Purpose: Collect owner/principal facts required for the Full Standard Application.
- Current State: Existing Owner step is primarily single-owner in public UI and review behavior. Owner identity sensitive records support `ownerIndex`, but current UI commonly uses owner index `0`.
- Required Design / Product Change: For the pilot, Owner 1 is the signer. The public Owner 1 step collects the package-required title and other supported owner facts; missing title blocks Review, not public-link creation. Future owner/signer separation and additional-owner capability remain outside the pilot presentation.
- Key States / Variants: Owner 1 title missing; owner validation; protected DOB/SSN replacement; mobile owner cards; Review return.
- Governing Contracts: Signer and Owner Contract in Full Standard Signed Packet Contract; Public Form Sensitive Data Posture; Sensitive Data Boundaries; Data Model Direction.
- Notes: Signer identity must not be shown throughout the public form; it appears only in Adopt and sign for confirmation.

### 4. Processing Information

- Domain: Merchant Completion
- Surface: Processing information
- Route / Location: Forms v1 public packet flow, Processing step
- Audience: Merchant participant
- Purpose: Collect processing profile values needed for review, pricing, and packet generation.
- Current State: Existing Forms v1 Processing step.
- Required Design / Product Change: Keep package-driven fields and make the signed-packet Review/Pricing/Adopt sequence consume the same submitted facts without silent mutation after freeze.
- Key States / Variants: Empty; saved; validation blocked; return from Review; return before accepted signature; legacy missing values.
- Governing Contracts: First Usable Packet Data Lifecycle; Full Standard Signed Packet Contract; Packet Setup Model.
- Notes: Do not introduce processor submission, underwriting, risk scoring, or approval behavior.

### 5. Bank Account

- Domain: Merchant Completion
- Surface: Bank account
- Route / Location: Forms v1 public packet flow, Bank step
- Audience: Merchant participant
- Purpose: Collect protected bank information needed for the packet without exposing raw values.
- Current State: Existing Bank step and protected Bank boundary store encrypted payloads and masked summaries.
- Required Design / Product Change: Preserve protected-value posture through Review, signing readiness, finalization, and any pre-freeze replacement flow.
- Key States / Variants: Not saved; saved masked summary; replacement; validation blocked; unavailable protected storage; return before freeze; mobile.
- Governing Contracts: Sensitive Data Boundaries; Public Form Sensitive Data Posture; First Usable Packet Data Lifecycle; Full Standard Signed Packet Contract.
- Notes: Raw bank values must not enter generic autosave, draft JSON, logs, analytics, or public props.

### 6. Documents

- Domain: Merchant Completion
- Surface: Documents
- Route / Location: Forms v1 public packet flow, Documents step; packet document upload route
- Audience: Merchant participant
- Purpose: Collect required supporting documents before signed-packet readiness.
- Current State: Existing Forms v1 Documents step and private document upload/storage behavior.
- Required Design / Product Change: Preserve requested-document behavior and make document readiness feed Review, signing readiness, Activity, and Attention without collapsing document state into signed-packet status.
- Key States / Variants: No documents required; required documents missing; upload pending; uploaded; upload failed; submitted; post-freeze blocked unless separately scoped.
- Governing Contracts: First Usable Packet Data Lifecycle; Sensitive Data Boundaries; QA Process; Full Standard Signed Packet Contract.
- Notes: Supporting documents are distinct from final signed artifacts.

### 7. Review Application

- Domain: Merchant Completion
- Surface: Review application
- Route / Location: Forms v1 public packet flow, Review step
- Audience: Merchant participant
- Purpose: Let the merchant review application facts before pricing, terms, signing, and submission.
- Current State: The supported signed Full Standard path has functional Review/Pricing, requires completed Owner 1 title, resolves the immutable freeze, and does not submit until accepted execution plus merchant intent.
- Required Design / Product Change: Preserve package-required sections, safe protected summaries, explicit return before signature execution acceptance, and the separation between Review/freeze and durable submission.
- Key States / Variants: Complete; missing Owner 1 title; missing required fields; missing documents; pricing missing; protected summaries present; edit section; return from signing before acceptance; locked after accepted signature.
- Governing Contracts: Full Standard Signed Packet Contract; Application Status And Signed-Packet Operational Contract; First Usable Packet Data Lifecycle; v0 Implementation Rules.
- Notes: Review acknowledgement alone must not mean signed or submitted.

### 8. Pricing And Terms

- Domain: Merchant Completion
- Surface: Pricing and terms
- Route / Location: Forms v1 signed-packet Review/Pricing flow
- Audience: Merchant signer or merchant participant
- Purpose: Present the pricing and legal/terms material that the signer must review before adopting and signing.
- Current State: The supported signed Full Standard flow presents functional Review/Pricing from the frozen signing-input contract. Ordinary shared Application-data Review rows remain separate and do not gain Fiserv pricing/legal content.
- Required Design / Product Change: Preserve approved pricing snapshots and legal/disclosure copy without inventing processor submission or approval semantics.
- Key States / Variants: Pricing available; pricing unavailable; pricing modified; disclosure copy pending approval; return to application; locked after signature execution acceptance.
- Governing Contracts: Full Standard Signed Packet Contract; Application Status And Signed-Packet Operational Contract; Packet Setup Model; Sensitive Data Boundaries.
- Notes: Exact legal copy and certificate implications remain owned by signing/legal contracts.

### 9. Adopt And Sign

- Domain: Merchant Completion
- Surface: Adopt and sign
- Route / Location: Forms v1 signed-packet step before submission
- Audience: Signer
- Purpose: Let the one v1 signer confirm stored signer identity, adopt their full legal name and initials, consent, and complete Sign and submit.
- Current State: The supported one-signer merchant ceremony is implemented and binds accepted execution to frozen signer/Owner 1 identity, public session, completion link, and Application.
- Required Design / Product Change: Preserve signer identity confirmation and the rule that signing consumes the frozen Owner 1 title rather than collecting a different title.
- Key States / Variants: Signing requirements satisfied; signer confirmation; consent; adopted full legal name; adopted initials; authority confirmation; Sign and submit; return to application before accepted signature; blocked after accepted signature; mobile.
- Governing Contracts: Full Standard Signed Packet Contract; Fiserv Self-Managed Signing Ceremony; Sensitive Data Boundaries; Application Status And Signed-Packet Operational Contract.
- Notes: Multiple signers, ordering, and countersignatures are future scope.

### 10. Signed And Submitted Confirmation

- Domain: Merchant Completion
- Surface: Signed and submitted confirmation
- Route / Location: Page 9 in the Forms v1 signed-packet flow
- Audience: Signer or merchant participant
- Purpose: Confirm merchant signing and submission have succeeded, then explain next steps, operator-owned finalization, delivery, and return-later access.
- Current State: The supported signed journey reaches submitted confirmation and current completed-copy readiness/download behavior while finalization remains a separate post-submission state.
- Required Design / Product Change: Preserve the submitted boundary and honest finalizing, available, or operator-owned failure states. Downstream operator-owned failure must not ask the merchant to sign again.
- Key States / Variants: Signed and submitted; finalizing; completed copy available; delivery pending; operator-owned downstream failure; protected access available; return-later access; support copy; mobile.
- Governing Contracts: Full Standard Signed Packet Contract; Application Status And Signed-Packet Operational Contract; Activity And Attention Contract; Sensitive Data Boundaries.
- Notes: Finalization or delivery failure must not undo durable merchant submission.

### 11. Protected Completed-Copy Access

- Domain: Merchant Completion
- Surface: Protected completed-copy access
- Route / Location: Current same-browser protected signed-PDF download under the packet Review route; future generalized return-later destination/email
- Audience: Signer or other explicitly authorized merchant recipient
- Purpose: Provide the current purpose-scoped signed-PDF download and define future generalized return-later artifact availability without conflating the two.
- Current State: Merchant same-browser protected signed-PDF download and internal signed PDF/certificate downloads are implemented. Completed-copy email, merchant certificate-sharing policy, and generalized return-later recovery are not.
- Required Design / Product Change: Preserve separation from public Resume. Define future generalized return-later expiration, revocation, reissue, recovery, and unavailable states without weakening the current purpose-scoped boundary.
- Key States / Variants: Authorized; unauthorized; expired; revoked; artifact finalizing; signed PDF available; certificate available; delivery pending; unavailable; feature disabled.
- Governing Contracts: Full Standard Signed Packet Contract; Public Link Contracts; Sensitive Data Boundaries; Application Status And Signed-Packet Operational Contract.
- Notes: The current download is a distinct purpose-scoped endpoint, not public Resume or a generalized shareable destination.

## Internal Application Operations

### 12. `/applications/new`

- Domain: Internal Application Operations
- Surface: New Application setup
- Route / Location: `/applications/new`
- Audience: Internal user
- Purpose: Preserve the existing Application creation flow.
- Current State: Existing route collects package, mode, DBA, one recipient first/last/email, and Fiserv pricing.
- Required Design / Product Change: None for the new draft-first pilot journey.
- Key States / Variants: Existing route behavior and authorization remain unchanged.
- Governing Contracts: Existing Application creation behavior; First Usable Packet Data Lifecycle.
- Notes: `/applications/new` is outside the new draft-first pilot journey and is not filtered or gated by the pilot allowlist.

### 13. `/applications`

- Domain: Internal Application Operations
- Surface: Applications list and operational queue
- Route / Location: `/applications`
- Audience: Internal user
- Purpose: Let operators scan Applications and, for eligible pilot users, start a new Full Standard draft-first workflow.
- Current State: Existing table has Application status, package/source, documents, Last activity, Owner, actions, and the gated `+ New Application` Full Standard draft choices. It does not have Assignee, `waitingOn`, full Attention, lineage indicators, or a persisted signed-packet stage.
- Required Design / Product Change: Preserve the two current Full Standard draft choices, durable draft creation, default-pricing foundation, signature-requirement persistence, and navigation to `/applications/[id]`. No recipient, title, pricing editing, link, public session, or Online Form setup occurs in the creation action. Keep Application status primary; do not invent signing statuses.
- Key States / Variants: Pilot entry available; pilot entry unavailable; Full Standard Application; Full Standard Application with Signature; draft; in progress; submitted; legacy; signed-packet eligible; not configured; waiting on Two of Swords; waiting on Merchant; attention; related Applications; mobile card list; empty list; loading/error.
- Governing Contracts: Master Decision Register; Application Status And Signed-Packet Operational Contract; Activity And Attention Contract; Application Lineage Contract; Assignment And Workflow Ownership project.
- Notes: Only eligible pilot users see and can invoke the new entry in Production. Assignment and smart inbox behavior are dependencies, not owned by the signed-packet initiative.

### 14. `/applications/[id]`

- Domain: Internal Application Operations
- Surface: Application detail
- Route / Location: `/applications/[id]`
- Audience: Internal user
- Purpose: Review and operate one Application, including pilot setup, merchant-link payoff, signed-packet facts, assignment context, Activity preview, Attention, artifacts, lineage, and recovery actions.
- Current State: Existing detail workspace has the four-field pilot setup and public-link readiness, package data sections, notes, derived Activity preview, narrow admin Attention, Assignment rail, pricing, source rows, and authoritative signed PDF/certificate access for finalized Applications. It does not have lineage runtime, `waitingOn`, first-class Attention, or a persisted signed-packet stage.
- Required Design / Product Change: Preserve the setup containing exactly legal business name and Owner 1/signer first name, last name, and email. Do not expose signer title or Owner/signer separation there. Preserve public-link readiness after setup/default pricing and the remaining signed-packet facts, recovery actions, and legacy/not-configured behavior.
- Key States / Variants: Setup incomplete; setup and default pricing ready; public link available; in progress; ready for signer action as a contextual fact, not Application status; submitted/finalizing; completed; finalization failed; delivery failed; related Application exists; no lineage; feature disabled; mobile.
- Governing Contracts: Master Decision Register; Full Standard Signed Packet Contract; Application Status And Signed-Packet Operational Contract; Activity And Attention Contract; Application Lineage Contract; Assignment And Workflow Ownership project.
- Notes: Activity preview, signed artifact rail, lineage presentation, and row/detail actions live here as requirements rather than duplicate route rows.

### 15. Application Readiness And Blockers

- Domain: Internal Application Operations
- Surface: Application readiness and blockers
- Route / Location: `/applications` pilot entry and draft-creation action; `/applications/[id]` setup and link readiness
- Audience: Internal user; Two of Swords operations
- Purpose: Prevent pilot draft creation or later signing readiness when the respective required facts are missing.
- Current State: Current runtime has partial readiness checks for setup/public completion, but not one complete signed-packet readiness predicate.
- Required Design / Product Change: Gate only new pilot entry and draft creation by the Production allowlist. Link readiness requires the four-field setup and valid default-pricing foundation, not Owner 1 title. Review/freeze requires the completed Owner 1 title. Ordinary Application/org authorization governs existing drafts and downstream work.
- Key States / Variants: Pilot entry unavailable; draft creation unavailable; link ready; blocked by missing default pricing; blocked by Owner 1 title at Review/freeze; blocked by documents; blocked by protected values; blocked by template/mapping; legacy.
- Governing Contracts: Full Standard Signed Packet Contract; Packet Setup Model; Application Status And Signed-Packet Operational Contract; Sensitive Data Boundaries.
- Notes: `signatureRequired = true` alone must not activate the signed-packet lifecycle.

## Activity And Attention

### 16. `/activity`

- Domain: Activity And Attention
- Surface: Activity operating area
- Route / Location: Future `/activity`
- Audience: Internal user; operations
- Purpose: Provide an Application-level operating view of recent Activity and current Attention across Applications, with one primary result per Application.
- Current State: No current `/activity` route. Application detail has projected Activity; list has Last activity. Current Linear may not yet represent this first-class route.
- Required Design / Product Change: Define the route around Application identity, latest meaningful Activity fact, current Attention condition when present, actor and time, Application status, Assignee and `waitingOn` context where useful, filtering, and search. Do not turn it into a universal audit-log stream, one row per event, an Assignment workspace, or a generic task inbox.
- Key States / Variants: One result per Application; latest Activity fact; current Attention condition; actor/time; filters by Application, package, status, Attention, Assignee, and `waitingOn`; search; empty; loading; error; permission; mobile.
- Governing Contracts: Activity And Attention Contract; Master Decision Register; Application Status And Signed-Packet Operational Contract.
- Notes: Activity is durable facts that happened; Attention is a current unresolved operational condition requiring awareness or action.

### 17. `/activity/[id]`

- Domain: Activity And Attention
- Surface: Application Activity timeline
- Route / Location: Future `/activity/[id]`
- Audience: Internal user; operations
- Purpose: Provide the durable chronological Activity timeline for one Application, including actor attribution, notes, failures, recoveries, and related Attention history.
- Current State: No current route.
- Required Design / Product Change: Show timeline items for notes, status changes, document events, signing events, finalization and delivery events, failures, recoveries, Attention opened/resolved context, and links to relevant Application surfaces or artifacts. Individual Activity events may later use anchored timeline states, drawers, or inline detail treatments, but this register does not define a separate event-detail route.
- Key States / Variants: Application timeline; actor attribution; notes; status changes; document events; signing events; finalization events; delivery events; failure; recovery; Attention opened; Attention resolved; linked Application surfaces; linked artifacts; unauthorized; not found; mobile.
- Governing Contracts: Activity And Attention Contract; Sensitive Data Boundaries; Master Decision Register.
- Notes: Do not make Activity recording block successful business actions.

### 18. Attention Presentation And Recovery

- Domain: Activity And Attention
- Surface: Attention presentation and recovery
- Route / Location: `/activity`, `/activity/[id]`, `/applications`, `/applications/[id]`
- Audience: Internal user; operations
- Purpose: Surface current unresolved operational conditions that require awareness or action, and show safe recovery paths when recovery is available.
- Current State: Current runtime has narrow document/admin Attention and artifact failure/retry UI, not a general Attention model.
- Required Design / Product Change: Represent technical failures, merchant blockage, required follow-up, finalization or delivery failure, open Attention, Assignee, `waitingOn`, recovery actions, recovery Activity facts, and clearing/resolved states while keeping Attention distinct from Activity, Assignment, Application status, and general task management.
- Key States / Variants: Invitation failed; merchant blocked; follow-up required; finalization failed; delivery failed; retrying; exhausted retry; resolved; waiting on Two of Swords; waiting on Merchant.
- Governing Contracts: Activity And Attention Contract; Full Standard Signed Packet Contract; Application Status And Signed-Packet Operational Contract; Assignment And Workflow Ownership project.
- Notes: Failure can create Activity, create/update Attention, have Assignee and `waitingOn`, later record recovery Activity, and clear Attention.

## Assignment And Workflow Ownership

### 19. Assignment Awareness Across `/applications`

- Domain: Assignment And Workflow Ownership
- Surface: Assignment awareness on Applications list
- Route / Location: `/applications`
- Audience: Internal user
- Purpose: Let operators distinguish durable Owner/source metadata, current Assignee, and `waitingOn` without redesigning the list later.
- Current State: Existing list has an `Owner` column, but not full Assignee or `waitingOn`. Assignment project exists separately.
- Required Design / Product Change: Reserve design space and language for Owner, Assignee, and `waitingOn` while deferring implementation rules to the separate Assignment project.
- Key States / Variants: Owner known; Assignee known; unassigned; waiting on Two of Swords; waiting on Merchant; attention; mobile list.
- Governing Contracts: Master Decision Register; Assignment And Workflow Ownership project; Activity And Attention Contract.
- Notes: This row is design-awareness scope only, not the Assignment implementation plan.

### 20. Assignment Awareness Across `/applications/[id]`

- Domain: Assignment And Workflow Ownership
- Surface: Assignment awareness on Application detail
- Route / Location: `/applications/[id]`
- Audience: Internal user
- Purpose: Show who owns source/provenance, who is currently assigned, and who needs to act next.
- Current State: Existing detail has an Assignment rail using assigned-agent data and a non-wired Reassign affordance. No `waitingOn` model.
- Required Design / Product Change: Align detail layout with future Owner, Assignee, `waitingOn`, Attention, and Activity relationships without settling persistence or reassignment workflows here.
- Key States / Variants: Assigned; unassigned; reassignment unavailable; waiting on Two of Swords; waiting on Merchant; attention; legacy missing assignment.
- Governing Contracts: Assignment And Workflow Ownership project; Master Decision Register; Activity And Attention Contract.
- Notes: Assignment remains separately owned from signed-packet implementation.

### 21. Smart Inbox / Grouped Queue Affordances

- Domain: Assignment And Workflow Ownership
- Surface: Smart inbox and grouped queue affordances
- Route / Location: Future evolution of `/applications`
- Audience: Internal user; operations
- Purpose: Support operational grouping or filtering without replacing Application status or signed-packet facts.
- Current State: Separate Linear project/stories exist for smart inbox and Waiting On grouping. Current `/applications` is a table/filter queue, not grouped by `waitingOn`.
- Required Design / Product Change: Preserve future grouping/filtering by Waiting on Two of Swords and Waiting on Merchant as a design dependency.
- Key States / Variants: Waiting on Two of Swords; waiting on Merchant; assigned to me; unassigned; attention; dormant/stale; no results.
- Governing Contracts: Assignment And Workflow Ownership project; Master Decision Register; Application Status And Signed-Packet Operational Contract.
- Notes: Do not let signed-packet v0 invent a full queue ownership model.

## Application Lineage

### 22. Related Applications

- Domain: Application Lineage
- Surface: Related Applications presentation
- Route / Location: `/applications/[id]`; contextual disclosure on `/applications`
- Audience: Internal user
- Purpose: Show explicit Application relationships without inferring lineage from similar data.
- Current State: Approved lineage docs exist. Runtime has no persisted lineage model, lineage-aware query, or related-record UI.
- Required Design / Product Change: Show related Applications only when explicit lineage exists, with relationship, Application identity, status, package, and relevant date or Last Activity.
- Key States / Variants: No lineage; continued from; continued to; replacement for; replaced by; multiple continuations; existing replacement; mobile.
- Governing Contracts: Application Lineage Contract; Master Decision Register; Activity And Attention Contract.
- Notes: Matching merchant, email, package, copied data, or public Resume must not infer lineage.

### 23. Continue

- Domain: Application Lineage
- Surface: Continue action
- Route / Location: `/applications/[id]`; possibly `/applications` row overflow
- Audience: Internal user
- Purpose: Create a new child Application that intentionally follows an earlier Application without treating the parent as incorrect.
- Current State: Approved in docs. Runtime Continue action for Application lineage is not implemented. Existing public `/forms/continue/[token]` is Resume and creates no lineage.
- Required Design / Product Change: Design eligibility, action placement, confirmation, child creation context, and relationship copy for `continued_from`.
- Key States / Variants: Eligible; ineligible; confirmation; child created; open existing child where applicable; parent remains valid; no data carry-forward by default.
- Governing Contracts: Application Lineage Contract; Public Link Contracts; Master Decision Register.
- Notes: Continue is not merchant Resume and not Field Continuity.

### 24. Correct And Resend / Replacement

- Domain: Application Lineage
- Surface: Correct and resend / replacement action
- Route / Location: `/applications/[id]`; possibly `/applications` row overflow
- Audience: Internal user
- Purpose: Create or open a replacement Application for material correction after execution begins or completion.
- Current State: Approved in docs. Runtime replacement lineage is not implemented.
- Required Design / Product Change: Design eligibility, confirmation, existing-replacement handling, parent immutability messaging, child lifecycle, and relationship copy for `replacement_for`.
- Key States / Variants: Eligible; ineligible before execution; replacement already exists; replacement draft; replacement completed; parent replaced by child; chain grows.
- Governing Contracts: Application Lineage Contract; Full Standard Signed Packet Contract; Application Status And Signed-Packet Operational Contract.
- Notes: Artifact supersession is not Application replacement.

## Mapping And Signed Artifacts

### 25. PDF Mapping Fixture / Workbench (Fiserv)

- Domain: Mapping And Signed Artifacts
- Surface: PDF Mapping Fixture / Workbench (Fiserv)
- Route / Location: `/dashboard/dev-tools/fiserv-pdf`
- Audience: Admin/internal builder; implementation and QA users
- Purpose: Inspect and verify Fiserv PDF mapping, fixture generation, protected-value prerequisites, and mapping gaps.
- Current State: Existing admin-only synthetic fixture verification tool. It is currently more fixture/tooling surface than full productized mapping workbench.
- Required Design / Product Change: Treat the workbench as an internal product/tooling surface with mapping status, source/target clarity, protected-value posture, failure visibility, and QA usefulness.
- Key States / Variants: Fixture ready; fixture not ready; generation success; missing source; target missing; low confidence; product decision required; protected values; download available; admin unauthorized.
- Governing Contracts: Full Standard Signed Packet Contract; Sensitive Data Boundaries; QA Process; Fiserv mapping/runtime references.
- Notes: This row should not reopen processor-specific product decisions.

### 26. Signed Artifact Operations

- Domain: Mapping And Signed Artifacts
- Surface: Signed artifact operations
- Route / Location: Internal artifact records and `/applications/[id]` signed agreement rail
- Audience: Internal user; operations
- Purpose: Present and operate generated signed PDF, certificate/audit artifact, internal authorized access, finalization, retry, recovery, and failure.
- Current State: Signing ceremony, final artifact version/object/attempt tables exist. Application detail has a partial signed artifact rail with finalized download and retry for finalization failure.
- Required Design / Product Change: Present signed PDF and certificate/audit artifact as distinct authoritative artifacts while preserving one user-facing authoritative artifact set per Application and no silent regeneration of materially changed facts.
- Key States / Variants: No evidence; finalizing; finalized; finalization failed; retrying; voided; superseded; synthetic fixture; internal unauthorized; download unavailable.
- Governing Contracts: Full Standard Signed Packet Contract; Application Status And Signed-Packet Operational Contract; Activity And Attention Contract; Sensitive Data Boundaries.
- Notes: Downstream finalization failure does not undo durable merchant submission and should create Activity and Attention.

### 27. Merchant Completed-Copy Email And Delivery

- Domain: Mapping And Signed Artifacts
- Surface: Merchant completed-copy email and delivery
- Route / Location: Completed-copy delivery workflow; protected access link destination
- Audience: Merchant recipient; Two of Swords operations
- Purpose: Deliver or direct the merchant to completed signed artifacts after finalization.
- Current State: Future signed-packet delivery capability. Current operational emails exist for other submission/document flows, but completed-copy delivery is not implemented as the final signed-packet experience.
- Required Design / Product Change: Define delivery content, protected link behavior, attachment policy, delivery failure, retry, Activity, Attention, and support messaging.
- Key States / Variants: Delivery queued; delivered; delivery failed; protected link available; attachment omitted; attachment included only if approved; retry; feature disabled.
- Governing Contracts: Full Standard Signed Packet Contract; Sensitive Data Boundaries; Public Link Contracts; Activity And Attention Contract.
- Notes: Completed-copy email should link to protected access rather than exposing raw storage URLs or attaching by default unless separately approved.

## Release, Observability, And Rollout

The rows in this domain describe product/operations coverage requirements.
Observability, cohorts, rollout, recovery, eligibility, and similar controls are
not automatically Design Preview screens; they become UI surfaces only when
separately scoped.

### 28. Signed-Packet Feature Enablement

- Domain: Release, Observability, And Rollout
- Surface: Signed-packet feature enablement
- Route / Location: Server-side `/applications` pilot entry and new draft-creation action
- Audience: Internal users; operations; developers
- Purpose: Enable the new pilot draft-first workflow only for compatible new packets.
- Current State: Runtime implements a narrow Production switch and stable-local-user-ID allowlist only for the new entry and draft-creation action; it is not a general feature-flag framework.
- Required Design / Product Change: Preserve that creation-only gate. Ordinary authorization continues to govern existing drafts, public completion, signing, finalization, artifacts, and completed-copy access after draft creation.
- Key States / Variants: Disabled; configured pilot user; non-allowlisted user; existing pilot draft; legacy not configured; incompatible packet.
- Governing Contracts: Full Standard Signed Packet Contract; Master Decision Register; QA Process.
- Notes: This row describes capability requirements, not a schema or flag implementation choice.

### 29. Manual Rollout Cohorts And Allowlists

- Domain: Release, Observability, And Rollout
- Surface: Manual rollout cohorts and allowlists
- Route / Location: New `/applications` pilot entry and draft-creation action
- Audience: Operations; developers; internal release owners
- Purpose: Support staged expansion without enterprise-grade release engineering.
- Current State: The configuration-backed pilot allowlist is implemented for creation; no cohort-management tooling or UI exists.
- Required Design / Product Change: Keep the allowlist narrowly assigned and limited to the new entry and new draft creation. Do not extend it to existing drafts, public routes, signing, finalization, artifacts, completed-copy access, or Online Forms.
- Key States / Variants: Allowed pilot user; unavailable user; allowlist missing; pilot creation disabled; existing pilot draft remains usable.
- Governing Contracts: Full Standard Signed Packet Contract; QA Process; Master Decision Register.
- Notes: Do not build a sophisticated cohort-management UI unless separately scoped.

### 30. Deployment And Release Error Visibility

- Domain: Release, Observability, And Rollout
- Surface: Deployment and release error visibility
- Route / Location: Sentry, deployment metadata, operational monitoring
- Audience: Developers; operations
- Purpose: Make signed-packet production errors recognizable during staged rollout.
- Current State: Sentry exists for Next.js error monitoring when configured. Signed-packet-specific release tags/error taxonomy are not established.
- Required Design / Product Change: Add recognizable signed-packet error context and deployment/release visibility without exposing sensitive values.
- Key States / Variants: Release identified; signed-packet error tagged; finalization failure tagged; delivery failure tagged; missing env; safe redaction.
- Governing Contracts: Full Standard Signed Packet Contract; Sensitive Data Boundaries; Operational QA; Activity And Attention Contract.
- Notes: Do not log raw sensitive values, tokens, storage keys, or provider payloads.

### 31. Signed-Packet Funnel And Failure Observability

- Domain: Release, Observability, And Rollout
- Surface: Signed-packet funnel and failure observability
- Route / Location: PostHog events, workflow analytics, Activity/Attention
- Audience: Product; operations; developers
- Purpose: Track a small funnel and operational failure signals during rollout.
- Current State: Anonymous PostHog/workflow analytics exist. Current docs state feature flags, experiments, session replay, and custom taxonomy are out of scope for baseline operational QA.
- Required Design / Product Change: Define a small signed-packet funnel and failure event set while preserving analytics sanitization.
- Key States / Variants: Packet created; link opened; review viewed; pricing viewed; sign started; signature accepted; finalization succeeded; finalization failed; completed copy opened; delivery failed.
- Governing Contracts: Full Standard Signed Packet Contract; Activity And Attention Contract; Sensitive Data Boundaries; Operational QA.
- Notes: Product analytics must not include email, raw form data, sensitive values, or raw errors.

### 32. Rollout And Rollback Runbook

- Domain: Release, Observability, And Rollout
- Surface: Rollout and rollback runbook
- Route / Location: Operational runbook artifact
- Audience: Operations; developers; release owner
- Purpose: Explain how to expand, pause, rollback, and support signed-packet activation.
- Current State: Approved contract defines activation and rollback direction; no final runbook artifact in this register.
- Required Design / Product Change: Create a practical runbook that covers smoke checks, rollback triggers, support steps, finalization/delivery failures, and in-flight handling.
- Key States / Variants: Preflight; activate developers; expand internal; expand trusted; expand everyone; pause; rollback; support escalation; post-rollback verification.
- Governing Contracts: Full Standard Signed Packet Contract; QA Process; Sensitive Data Boundaries.
- Notes: Keep practical; do not require automated promotion gates unless later justified.

### 33. In-Flight Behavior When The Feature Is Disabled

- Domain: Release, Observability, And Rollout
- Surface: In-flight behavior when feature disabled
- Route / Location: New `/applications` pilot entry and draft-creation action; existing internal and public lifecycle paths
- Audience: Merchant participant; internal user; operations
- Purpose: Define safe behavior when signed-packet enablement is turned off after some work exists.
- Current State: The creation gate blocks only the new entry/draft action; downstream setup deliberately does not recheck the pilot allowlist.
- Required Design / Product Change: Preserve existing draft setup, public completion links, merchant completion, signing, finalization, artifact access, completed-copy access, and ordinary internal authorization when new pilot creation is disabled.
- Key States / Variants: New entry blocked; existing draft setup available; public completion available; signing/finalization available; completed access preserved.
- Governing Contracts: Full Standard Signed Packet Contract; Application Status And Signed-Packet Operational Contract; Sensitive Data Boundaries.
- Notes: Rollback must not delete or rewrite immutable artifacts.

## Cross-Cutting States And Compatibility

### 34. Legacy And Not-Configured Compatibility

- Domain: Cross-Cutting States And Compatibility
- Surface: Legacy and not-configured compatibility
- Route / Location: `/applications`, `/applications/[id]`, public packet routes, signed-packet predicates
- Audience: Internal user; merchant participant
- Purpose: Keep older Applications safe to open without implying signed-packet readiness.
- Current State: Current runtime has legacy `signatureRequired = null` records and older Forms v1 behavior.
- Required Design / Product Change: Render legacy/not-configured states honestly and tolerate missing signer, owner, Activity, Attention, lineage, artifact, and signed-packet lifecycle data.
- Key States / Variants: `signatureRequired = null`; no signer; no owners; no artifact; old submitted Application; incompatible template; missing setup; unknown package.
- Governing Contracts: Full Standard Signed Packet Contract; First Usable Packet Data Lifecycle; Master Decision Register.
- Notes: `signatureRequired = null` must not imply signed-packet readiness or unsigned approval.

### 35. Invalid, Expired, Revoked, Unauthorized, And Unavailable Access

- Domain: Cross-Cutting States And Compatibility
- Surface: Invalid, expired, revoked, unauthorized, and unavailable access
- Route / Location: Public packet links; public Resume; protected completed-copy access; internal artifact routes
- Audience: Merchant participant; internal user
- Purpose: Provide safe, honest access states without leaking tokens, ids, storage paths, or sensitive facts.
- Current State: Existing public link and document upload unavailable states exist in parts of Forms/Documents. The current same-browser completed-copy download has a guarded availability boundary; generalized return-later access states are future.
- Required Design / Product Change: Normalize access failure states across signed-packet entry, Resume, completed-copy access, and artifact downloads.
- Key States / Variants: Invalid token; expired token; revoked token; unauthorized; not found; submitted; completed but unavailable; feature disabled; support contact.
- Governing Contracts: Public Link Contracts; Sensitive Data Boundaries; Full Standard Signed Packet Contract; QA Process.
- Notes: Access-state copy must not reveal whether an unrelated Application exists.

### 36. Loading, Empty, Error, Retrying, And Mobile Behavior

- Domain: Cross-Cutting States And Compatibility
- Surface: Loading, empty, error, retrying, and mobile behavior
- Route / Location: All merchant and internal signed-packet surfaces
- Audience: Merchant participant; internal user
- Purpose: Preserve core state coverage that is easy to lose when stories focus only on happy paths.
- Current State: Existing signed-packet and neighboring surfaces have varied loading/error/mobile behavior.
- Required Design / Product Change: Ensure each owning route captures mobile, loading, empty, retrying, and failed states without creating duplicate surface rows for every variant.
- Key States / Variants: Loading; empty; validation error; network/server error; retrying; disabled action; mobile stepper; desktop layout; unavailable dependency.
- Governing Contracts: v0 Implementation Rules; QA Process; Full Standard Signed Packet Contract.
- Notes: These are usually variants under owning rows, preserved here as a cross-cutting reminder.

### 37. Go-Forward-Only Activation And Historical-Data Posture

- Domain: Cross-Cutting States And Compatibility
- Surface: Go-forward-only activation and historical-data posture
- Route / Location: Signed-packet activation predicates; Application list/detail; future migrations/read models
- Audience: Internal user; developers; operations
- Purpose: Ensure signed-packet behavior applies prospectively without unsafe historical inference.
- Current State: Approved in contract and current docs. Runtime still contains historical and legacy Application shapes.
- Required Design / Product Change: Design and implement new behavior for newly created or newly enabled compatible Applications only.
- Key States / Variants: New compatible packet; historical Application; missing signer; missing lineage; missing Activity; missing artifact; no backfill; no synthesized history.
- Governing Contracts: Full Standard Signed Packet Contract; Master Decision Register; First Usable Packet Data Lifecycle.
- Notes: Do not backfill historical signer records, synthesize historical Activity, or retrofit lineage onto unrelated old Applications.

### 38. Public Sensitive-Value Replacement And Future Multi-Owner Safety

- Domain: Cross-Cutting States And Compatibility
- Surface: Public sensitive-value replacement and future multi-owner safety
- Route / Location: Owner information; Bank account; Review; internal review; finalization prerequisites
- Audience: Merchant participant; internal user; operations
- Purpose: Preserve protected-data posture for the current Owner 1 = Signer pilot while keeping future owner expansion safe.
- Current State: Bank and Owner Identity protected boundaries exist. The current v1 product presents Owner 1 as the signer and does not expose owner-count setup or signer/owner decoupling. Storage retains future multi-owner flexibility.
- Required Design / Product Change: Keep current Owner 1 replacement and freeze behavior safe. Treat additional-owner UX and signer/owner decoupling as future capability, not current initiative scope.
- Key States / Variants: Owner 1 DOB saved; Owner 1 SSN saved; masked summary; replacement; protected storage unavailable; Review summary; finalization prerequisite missing; mobile; future additional-owner safety.
- Governing Contracts: Public Form Sensitive Data Posture; Sensitive Data Boundaries; Full Standard Signed Packet Contract; First Usable Packet Data Lifecycle.
- Notes: Any future multi-owner support must not weaken protected-data boundaries.

## How To Use This Register

Use this register as the first completeness pass before creating v0 design
stories, reconciling Linear, drafting implementation plans, or defining QA and
rollout coverage.

For each future design or implementation story:

1. Identify the owning surface row.
2. Copy only the relevant requirements and key variants into the story.
3. Link back to the governing contracts rather than duplicating product
   decisions.
4. Preserve route-level ownership: do not split every chip, card, or state into
   a separate story unless omission would create a design, QA, or rollout gap.

This register does not replace:

- the Master Decision Register;
- the detailed owning contracts;
- Linear story descriptions;
- implementation documentation;
- schema/migration plans;
- QA test plans;
- rollout runbooks.

A later pass may add execution columns such as Design status, Implementation
status, Linear story, v0 reference, QA status, and Rollout status only when
needed. This document remains a scope and completeness map.

## Local Review Checklist

- Page 9 is represented as a signed-and-submitted confirmation surface, not a
  generic success screen.
- Protected completed-copy access is represented separately from Page 9 and
  Public Resume.
- Owner, Assignee, and `waitingOn` design awareness is present without
  absorbing the Assignment implementation project.
- Activity and Attention remain distinct from Assignment and lineage.
- Application lineage, Continue, and Correct and resend are represented without
  inferring lineage from shared data.
- Mapping Workbench, signed artifacts, certificate/audit artifact, delivery,
  finalization, retry, and recovery are represented.
- Rollout, observability, feature-disabled behavior, and compatibility edges
  are represented.
- No schema, migration, worker, or feature-flag implementation choice is locked
  by this register.
