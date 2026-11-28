# First Usable Packet Architecture Scout

## Executive Summary

Overall codebase health for the First Usable Packet MVP is good enough for continued Standard and Fiserv packet testing. The implementation has real end-to-end shape now: internal setup creates usable packet work, public reusable and individual packet flows converge through shared public shell components, and sensitive bank plus Fiserv owner identity values have dedicated encrypted storage and safe summary patterns.

The biggest architectural strength is the sensitive-data boundary for bank account and Fiserv owner identity values. Raw values are kept out of public autosave JSON and application draft JSON in the intended flows, while review surfaces use masked or presence-only summaries.

The biggest architectural risk is source-of-truth ambiguity. Field ownership, requiredness, validation, public capture, review rows, session conversion, and internal review display are spread across field contracts, draft helpers, public step components, server actions, schema tables, and large route/workspace files. Codex can still update this code, but future packet requirements will need excessive context unless the ownership map is made explicit.

We should create follow-up stories now, but they should be small and goal-focused. Recommended number of follow-up stories: 5.

## Product Boundary

This scout covers architecture and maintainability for the first usable Standard and Fiserv packet workflows: agent/internal packet setup, merchant-facing public completion, public session persistence, submission/conversion into internal application review, and sensitive-data safety.

This scout is not a generic tech debt hunt. It does not recommend rewriting working flows, changing sensitive-data policy, changing validation rules, introducing new schema, or expanding product scope beyond first usable Standard/Fiserv packet work.

## Findings

### Finding 1 — Field ownership is split across too many layers

* Area: Standard and Fiserv field definitions, public capture, validation, and review.
* What I found: Field contracts exist for Standard and Fiserv, but the effective behavior of important fields is not fully owned by those contracts. For example, Fiserv DOB/SSN are marked protected and hidden from public/review contract visibility but are manually rendered and saved in the owner step. Review gating then manually adds missing DOB/SSN errors based on owner identity summaries.
* Why it matters: Future packet changes require the engineer or Codex agent to know which layer is authoritative for each behavior: contract metadata, draft helper, public component, sensitive-data action, review helper, or internal review presenter.
* Product impact: New Standard/Fiserv packet requirements can accidentally be added in one surface but missed in another, causing public capture, review readiness, and internal review to disagree.
* Engineering impact: Changes to a single field require reading several large files and understanding package-specific exceptions before making a safe edit.
* Risk level: High
* Suggested action: Create a first usable packet field ownership map that identifies, per field group, the source of truth for capture, autosave/draft persistence, sensitive storage, validation, review display, internal display, and replacement behavior. Use it before implementing more packet field work.
* Files involved: `modules/applications/standard-pre-application-field-contract.ts`, `modules/applications/fiserv-v2-field-contract.ts`, `modules/applications/standard-pre-application-field-validation.ts`, `modules/applications/fiserv-v2-field-validation.ts`, `components/online-forms/public-form-owners-step.tsx`, `components/online-forms/public-form-review-step.tsx`, `modules/online-forms/owner-identity-records.ts`.

### Finding 2 — Public session lifecycle docs and runtime behavior have drifted

* Area: Individual packet flow, public submission sessions, and application conversion.
* What I found: The online forms implementation sequence still describes a public-session-first model and says individual packet link creation should not create normal Application records. The current internal packet actions create draft Application rows, packet setup rows, recipients, pricing for Fiserv, and individual packet completion links before the merchant starts. Public session start then links back to that application and moves draft applications to in-progress.
* Why it matters: The current implementation may be the right MVP path, but the docs now describe a different lifecycle than the runtime. That makes it hard to reason about whether future application records, conversion behavior, or submitted review states are intended.
* Product impact: Internal users may increasingly treat an individual packet as an application from creation time, while older docs frame application creation as a later conversion step.
* Engineering impact: Future work could duplicate conversion logic or accidentally preserve obsolete public-session-first assumptions.
* Risk level: High
* Suggested action: Decide and document the First Usable Packet lifecycle as it exists now: reusable online forms create/convert applications from public sessions, while individual packets are application-backed from internal setup through public completion. If this is not the intended product direction, create a separate product decision before implementation changes.
* Files involved: `docs/online-forms-implementation-sequence.md`, `docs/product.md`, `modules/applications/actions.ts`, `modules/online-forms/actions.ts`, `db/schema.ts`.

### Finding 3 — Sensitive-data boundaries are strong, with personal address still needing classification

* Area: Sensitive-data storage and safe summaries.
* What I found: Bank account values and Fiserv owner identity values use dedicated encrypted records with masked summaries. Public owner capture clears raw Fiserv DOB/SSN values after successful save, and review/internal surfaces read safe summaries. Standard no longer collects DOB. Personal/home address posture remains classified as normal contact/application data, and the docs already flag it as needing explicit classification if the product posture changes.
* Why it matters: The secure patterns are clear where they have been implemented, but partially sensitive or policy-ambiguous fields are exactly where future changes can regress.
* Product impact: Merchant and internal review can stay usable without showing raw bank, SSN, or Fiserv DOB values, but owner home address policy needs an explicit product/security decision before more reuse or prefill work expands.
* Engineering impact: The code currently has to encode special cases: Fiserv DOB/SSN are protected, Standard omits DOB, and home address remains in normal draft/autosave paths. Without a written map, future Codex work may make the wrong assumption.
* Risk level: Medium
* Suggested action: Preserve the bank and Fiserv owner identity record patterns. Keep Standard DOB omitted unless a future package/workflow explicitly needs it. Create a focused sensitive-field classification follow-up for personal/home address before adding broader prefill, reuse, export, or PDF work.
* Files involved: `docs/sensitive-data-boundaries.md`, `docs/public-form-sensitive-data-posture.md`, `db/schema.ts`, `components/online-forms/public-form-owners-step.tsx`, `components/online-forms/public-form-review-step.tsx`, `app/dashboard/applications/[id]/page.tsx`, `app/dashboard/applications/[id]/application-detail-workspace.tsx`.

### Finding 4 — Public reusable and individual flows converge well, but the shared shell is overloaded

* Area: Public reusable form flow and public individual packet flow.
* What I found: Reusable and individual public flows mostly converge through `PublicFormShell` and `PublicFormPacketShell`, which is a good product shape. However, `PublicFormPacketShell` owns step selection, saved autosave mirrors, bank and owner identity summary mirrors, document completion state, return-to-review behavior, focus/scroll behavior, progress state, and step rendering. Several public step components are also large: business, owner, processing, and review each carry significant package-specific behavior.
* Why it matters: The shared flow is working, but the concentration of responsibilities means small UX or field changes can require high-context edits in hydration-sensitive client components.
* Product impact: Public route transitions and resume behavior are central to merchant completion. Overloaded client state makes regressions more likely when adding new packet requirements.
* Engineering impact: Codex has to load and reason about large client components before making even narrow changes, increasing the chance of missing a coupled state path.
* Risk level: Medium
* Suggested action: Do not rewrite the public flow. Instead, extract or document small source-of-truth helpers for packet step completeness, package-specific required sections, and review summary rows before the next wave of field additions.
* Files involved: `components/online-forms/public-form-shell.tsx`, `components/online-forms/public-form-packet-shell.tsx`, `components/online-forms/public-form-business-step.tsx`, `components/online-forms/public-form-owners-step.tsx`, `components/online-forms/public-form-processing-step.tsx`, `components/online-forms/public-form-review-step.tsx`, `modules/online-forms/actions.ts`.

### Finding 5 — Internal application review display is usable but fragmented

* Area: Internal application detail and review surfaces.
* What I found: The internal application detail route builds review data from application draft data, public submission autosave data, public submission bank summaries, Fiserv owner identity summaries, pricing, documents, and packet setup records. The route file and workspace component are large, and display/replacement behavior for safe summaries lives close to broad UI rendering logic.
* Why it matters: Internal review is where the first usable packet becomes operationally useful. Reviewers need a consistent explanation of which values came from draft setup, public autosave, submitted data, or sensitive summary records.
* Product impact: Internal users may not always know whether a missing value means the merchant skipped it, it was intentionally masked, it lives behind a summary, or it came from internal setup rather than public submission.
* Engineering impact: Replacement behavior for sensitive fields follows the right Bank-style pattern, but the logic is embedded in a very large workspace file. Future sensitive field additions could accidentally prefill or display raw values if the pattern is copied incompletely.
* Risk level: Medium
* Suggested action: Add an internal review data map before adding more sensitive or processor-specific fields. If implementation follows, keep it narrow: centralize safe summary row construction and replacement-field metadata rather than refactoring the whole workspace.
* Files involved: `app/dashboard/applications/[id]/page.tsx`, `app/dashboard/applications/[id]/application-detail-workspace.tsx`, `modules/online-forms/bank-accounts.ts`, `modules/online-forms/owner-identity-records.ts`, `modules/applications/actions.ts`.

### Finding 6 — Large action and component files are becoming a Codex maintainability drag

* Area: Developer workflow and future packet requirement work.
* What I found: Several core files are now large enough that narrow changes require broad context: `modules/online-forms/actions.ts` is over 4,000 lines, `app/dashboard/applications/[id]/application-detail-workspace.tsx` is over 5,000 lines, and multiple public form step components are near or above 1,000 lines.
* Why it matters: The current size is not an MVP blocker, but it slows every future scout, QA fix, and field requirement change. The risk is not file length by itself; it is mixed ownership in files that handle public session creation, sensitive saves, conversion, review display, replacement editing, and UI.
* Product impact: Slower, higher-risk iteration on Standard/Fiserv packet requirements.
* Engineering impact: Agents need repeated large-file reads to make small edits safely, and reviewers have fewer obvious module boundaries for assessing blast radius.
* Risk level: Medium
* Suggested action: Avoid broad cleanup. When touching these files for real product work, extract only the helper being changed: public session lifecycle helpers, review row builders, sensitive summary builders, or field metadata adapters.
* Files involved: `modules/online-forms/actions.ts`, `app/dashboard/applications/[id]/application-detail-workspace.tsx`, `app/dashboard/applications/[id]/page.tsx`, `components/online-forms/public-form-business-step.tsx`, `components/online-forms/public-form-owners-step.tsx`, `components/online-forms/public-form-processing-step.tsx`, `components/online-forms/public-form-review-step.tsx`.

### Finding 7 — Documentation is useful but no longer fully current for first usable packet reality

* Area: Product docs and Codex operating guidance.
* What I found: The docs are unusually helpful for QA, sensitive data, and Codex scope control. Some product and sequence documents still describe planned/future states that have now partially landed, including hosted merchant intake forms and richer packet/application lifecycle behavior.
* Why it matters: Codex prompts for this repo rely heavily on docs. Stale product docs are not harmless here; they can steer future agents toward obsolete architecture assumptions.
* Product impact: Stakeholders may disagree about whether current behavior is a temporary bridge, the MVP architecture, or a violation of earlier sequencing.
* Engineering impact: More prompt text is needed to override stale docs, and future agents may choose the wrong source of truth.
* Risk level: Low
* Suggested action: Add a short First Usable Packet architecture map or update the existing product/online-forms docs to mark what is current, what is intentionally deferred, and what has been superseded.
* Files involved: `README.md`, `docs/product.md`, `docs/online-forms-implementation-sequence.md`, `docs/codex-rules.md`, `docs/qa-process.md`, `docs/qa-scout.md`.

## What Is Working Well Enough

* The Bank sensitive-data pattern is clear and should not be refactored for MVP.
* The Fiserv owner identity sensitive-data record pattern is clear and should be preserved.
* Reusable online forms and individual packet links share enough public flow infrastructure to avoid separate product experiences.
* Public review and submit are good enough for continued First Usable Packet testing.
* Existing QA docs are strong enough to guide protected-route, public-route, and sensitive-data verification.
* Field contracts exist for both Standard and Fiserv and are a better base than fully ad hoc field rendering.
* Internal application review surfaces are operationally usable; the next step should be clarity and safe helper extraction, not a broad rewrite.

## Suggested Linear Issues

### Issue 1

* Title: Define First Usable Packet data lifecycle source of truth
* Goal-focused description: Document the current lifecycle for reusable online forms and individual packets from internal setup through public session, submission, application status, and internal review.
* Why this matters now: The docs still describe a public-session-first model in places, while individual packets are now application-backed from internal setup. Future packet work needs one accepted lifecycle.
* Acceptance criteria: The lifecycle document distinguishes reusable online form sessions from individual packet sessions; it states when Application rows are created or updated; it states how draftData, autosaveData, submitted public data, convertedApplicationId, and source application IDs relate; it marks superseded sequence assumptions; it includes QA pointers for verifying lifecycle behavior.
* Suggested priority: High
* Suggested project: First Usable Packet MVP
* Recommended mode: review-only first

### Issue 2

* Title: Create Standard/Fiserv public field ownership map
* Goal-focused description: Produce a field ownership map for first usable Standard and Fiserv packet fields that identifies the authoritative layer for capture, validation, persistence, review, and internal display.
* Why this matters now: The next Standard/Fiserv requirements will be risky until field behavior is easier to trace across contracts, draft helpers, public steps, sensitive records, and review surfaces.
* Acceptance criteria: The map covers Standard owner/business/processing fields, Fiserv business/owner/processing/bank fields, Fiserv MCC/Industry, Fiserv DOB/SSN, and Bank fields; it marks sensitive fields and their storage boundary; it identifies review summary ownership; it identifies validation ownership; it calls out fields that intentionally differ by package.
* Suggested priority: High
* Suggested project: First Usable Packet MVP
* Recommended mode: review-only first

### Issue 3

* Title: Resolve personal address sensitive-data posture
* Goal-focused description: Make a focused product/security decision for personal/home address handling before broader packet reuse, prefill, export, or document work.
* Why this matters now: Fiserv DOB/SSN and Bank values have strong protected storage patterns, and Standard omits DOB, but personal/home address remains policy-ambiguous.
* Acceptance criteria: Owner home/personal address classification is explicit; docs say whether the value may be autosaved, drafted, prefilled, displayed, exported, or converted; QA guidance is added for the selected posture; no recommendation requires showing raw SSN, raw Fiserv DOB, or raw bank values.
* Suggested priority: High
* Suggested project: First Usable Packet MVP
* Recommended mode: review-only first

### Issue 4

* Title: Centralize public packet review readiness and safe summary helpers
* Goal-focused description: Reduce public review ambiguity by centralizing section readiness and safe summary row construction for Standard and Fiserv packet review.
* Why this matters now: Review readiness currently combines draft validation with bespoke sensitive-summary checks, especially for Fiserv DOB/SSN and Bank. A small helper layer would lower regression risk without rewriting the public flow.
* Acceptance criteria: Public review section readiness uses package-aware helper functions; Fiserv DOB/SSN readiness is based on owner identity summaries only; Bank readiness is based on masked bank summary only; Standard does not show Fiserv-only indicators; review rows remain safe and never include raw DOB, SSN, or bank values; reusable and individual packet public review flows continue to use the same helpers.
* Suggested priority: Medium
* Suggested project: First Usable Packet MVP
* Recommended mode: implementation-ready after Issues 1 and 2

### Issue 5

* Title: Map internal application review data sources for packet processing
* Goal-focused description: Document and, if needed, lightly centralize how internal application review reads setup draft data, public autosave data, submitted packet data, documents, pricing, Bank summaries, and Fiserv owner identity summaries.
* Why this matters now: Internal review is usable, but the relationship between draftData, autosaveData, submitted public data, and sensitive summaries is hard to see from the UI code.
* Acceptance criteria: The data source map identifies each internal review section and its source; sensitive summary rows are explicitly marked; replacement-from-scratch behavior is documented for Bank and Fiserv owner identity; missing-value states distinguish not filled, masked/saved, and not applicable where practical.
* Suggested priority: Medium
* Suggested project: First Usable Packet MVP
* Recommended mode: review-only first

## Suggested Sequencing

1. Define First Usable Packet data lifecycle source of truth.
2. Create Standard/Fiserv public field ownership map.
3. Resolve personal address sensitive-data posture.
4. Centralize public packet review readiness and safe summary helpers.
5. Map internal application review data sources for packet processing.

## Not Reviewed / Limits

* I did not run browser QA for this architecture scout.
* I did not inspect every line of the largest public form and internal review components.
* I did not validate live database contents.
* I did not review production or Vercel preview behavior.
* I did not deeply review pricing template internals beyond the paths relevant to Fiserv packet setup and public review.
* I did not review document upload storage internals beyond the public flow and internal review relationship.
* I did not run the full app build because this change is markdown-only.
