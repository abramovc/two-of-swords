# v0 Implementation Rules

## Reference Of Record

Pinned v0 source is the presentation and interaction reference of record for
v0-backed work, not inspiration. Preserve its approved hierarchy, composition,
copy, layout, styling, behavior, and designed states.

Two of Swords’ established contracts govern actual field identities, inventories,
labels, dropdown values, validation, permissions, sensitive-data handling,
persistence, routing, lifecycle behavior, and economics. Implementation must
combine these contracts with the approved v0 presentation, interaction patterns,
navigation experience, and designed states.

v0 may use representative fields and dropdown choices, synthetic values, simulated
behavior, and simplified data states to demonstrate UX; it need not reproduce the
full Two of Swords runtime contract. A difference determined by faithfully applying
an established Two of Swords contract is not by itself a parity failure. Account for
meaningful such differences in the parity ledger as **Approved production
adaptation**, citing the controlling contract; separate Product approval is not
required for ordinary field, label, or dropdown differences already determined by
that contract.

Contract authority covers only the differences it determines; it does not
authorize unrelated changes to or omissions of approved design elements. Genuine
Product adaptations beyond that authority require story-specific Product
approval. Fixture content and the current DTO/read model do not authorize redesign.

## Parity Ledger Before Coding

Use the applicable shared parity ledger (new design work must establish its own exact pinned source and ledger)
as the single maintained ledger for Workspace Refresh work, organized by story
and shared concerns. Do not require separate per-story ledger documents. Before
coding an affected surface, its section must identify the design repository,
immutable source commit, exact files and relevant shared dependencies, production
route, scoped states and meaningful adaptations. Pin the handoff separately if
its revision differs. Stories must link the source, relevant shared-ledger section
and approved Product adaptations. Other v0-backed work may use a relevant section
of a shared ledger rather than creating a separate ledger for every story.

A Handoff Scout may prepare the ledger, but Thread A must independently inspect
the pinned source and reconcile its affected section before implementation.
The shared ledger is maintained incrementally: add meaningful findings, source
clarifications, contract-authorized adaptations and approved scope decisions as
they are discovered. Do not require a new ledger or an exhaustive visual/field
inventory for each implementation task. Repeated patterns may reference shared
entries, but each story's distinct outcomes and states must remain accounted for.

Give each meaningful visible element, designed state, and interaction exactly
one disposition:

- **Port exactly** — preserve the designed presentation and behavior.
- **Approved production adaptation** — implement the specific replacement
  authorized by a linked product decision or controlling contract.
- **Explicitly out of scope** — exclude only as authorized by linked scope,
  accounting for the effect on surrounding presentation.
- **Blocked — stop and ask** — resolve missing authority, source access, or a
  product decision before implementing the affected behavior.

For each entry, record its source location, expected observable behavior,
disposition, any approval/scope authority, production mapping, and required proof.
Record verification results separately: a disposition is not proof of parity.
Existing explicit approval is sufficient; an agent's rationale alone is not.

Inventory observable requirements at a useful Product level, not every DOM node.
Cover hierarchy, copy, ordering, spacing, states, disclosures, hover/focus,
destinations, keyboard behavior, responsive structure, motion, and other relevant
designed behavior. Identical repeated elements may share an entry; distinct
conditional behavior must remain accountable.

Anything unaccounted for cannot be silently removed, changed, or added. Record
newly discovered requirements in the shared ledger and obtain any needed approval
before implementing the affected behavior. Incremental updates do not authorize
unapproved deviations or rewriting the ledger simply to match implementation.

## Port Presentation, Then Connect Data

Trace data feasibility before coding. Start from the actual pinned v0 component
structure, composition, layout, classes, and styling, then connect authoritative
production data. Do not rebuild presentation around the DTO/read model.

Internal wiring may change when observable behavior is preserved. Do not ship
fixture facts, prototype destinations, or fake production behavior. Preserve the
designed identity hierarchy, formatting, grouping, and ordering when replacing
fixtures with real values.

Apparent missing data is a trace-or-stop condition. Trace the real model and
approved read paths; if the required authority or in-scope mapping cannot be
established, stop for a decision. Do not substitute generic values, infer a proxy,
simplify presentation, remove designed behavior, or broaden scope to fill the gap.

Approved empty, zero, unavailable, partial, and stale states remain valid behavior;
they are not missing implementation authority. Preserve their distinctions. If
production needs a state the design does not define, obtain an explicit adaptation.

## Rendered Proof And Delivery Gates

Before creating its checkpoint, Thread A must perform focused rendered and
behavioral parity proof against the pinned v0 source for the ledger's required
states at the same relevant viewport sizes and equivalent data/interaction
conditions. Retain paired rendered evidence and record the interactions exercised
and results. Exercise disclosures, hover/focus, keyboard operation, destinations,
responsive behavior, and designed data/source states where applicable; merely
rendering the default page is insufficient.

Every visible or interactive difference, including additions, must map to an
approved ledger adaptation or exclusion. Thread A cannot checkpoint or claim
completion while an in-scope difference remains unexplained or unapproved, or
required pre-checkpoint parity proof is missing. Link the ledger and evidence in
the handoff and identify what the proof does and does not establish.

Under the default two-thread workflow, Thread B must independently inspect the
pinned source and audit both implementation parity and the completeness of the
affected story section and shared entries, including omitted requirements and
approval authority. Thread A's report and
green tests are not proof of parity. Thread B must independently verify the
required rendered states and interactions before approval.

Follow `docs/codex-rules.md` and `docs/qa-process.md` for workflow exceptions,
immutable-SHA review, corrections, the full selected QA Profile, and publication.
Author-side parity proof does not replace independent approval.
