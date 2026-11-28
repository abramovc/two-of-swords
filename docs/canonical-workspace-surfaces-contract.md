# Canonical Workspace Surfaces Contract

## Purpose and authority

This document is the product contract for the canonical authenticated Dashboard,
global Activity surface, bottom user-action menu, and Software Intelligence
surface. It defines route, visibility, ownership, and product-state boundaries.

It does not authorize runtime code, schema, migrations, data changes,
infrastructure, or Production changes by itself. Implementation stories must
scope those changes explicitly and follow `docs/codex-rules.md` and
`docs/qa-process.md`.

For visual hierarchy, interaction behavior, copy, layout, and representative
states, use the pinned v0 design evidence identified below. For runtime data,
authorization, routing, economics, and read models, Two of Swords contracts and
runtime remain authoritative.

## Canonical Dashboard

Production has one canonical Dashboard at `/`.

`/agent`, `/dashboard-exploration`, `?fixture=...`, and fixture selectors are
design or QA scaffolding. They are not Production routes or controls and must not
create competing Dashboard implementations.

The Admin Dashboard contains these chapters, in this order:

1. Monthly Recurring Revenue
2. Estimated Monthly Recurring Revenue
3. Submitted Applications
4. Pre-Submitted Applications
5. Partners

The Dashboard is an orientation, inspection, and handoff surface. Owning domain
workspaces remain authoritative for record editing, detailed history, and
workflow mutations.

## Agent and Standard Dashboard states

Admin, Agent, and Standard users share the same Dashboard system. Agent and
Standard states use the common visual and interaction grammar where applicable,
with lifecycle-aware chapter suppression or replacement.

Under monthly earnings, Standard Chapter 01 is
**Monthly Earnings**, superseding earlier earnings contract's Merchant-gated
realized-MRR chapter. It appears only when that authenticated organization/user
has at least one published completed-month earnings snapshot. No history means
no chapter; an explicitly published zero is visible. Publication is the guarded
manual snapshot write, not a separate workflow. Current-book lifecycle and
first-Merchant incentive authorities remain independent of earnings history.

Show the month above `earnings period` in the upper-right, the earnings hero,
and the independently supplied MID count. Preserve the six-period trajectory
and its hover/focus/selection behavior with both earnings and MIDs. Omit
portfolio-MRR provenance, earnings/MID, ARPA, GPV, and multiplicative explanations.
Chapter 02 and current Application behavior retain their existing authorities;
dashboard launch baseline separately owns Chapter 02 changes. Admin Chapter 01 is unchanged.

The representative Agent fixture states in the v0 handoff are design evidence
for lifecycle posture. Their names, dates, identities, counts, IDs, and economic
values are not Production contracts.

## Dashboard economics boundary

Dashboard economic facts are governed by
`docs/payment-processing-economics-v1-contract.md`.

- Completed-period realized economics initially come from durable manually
  supplied completed-month snapshots.
- Estimated Monthly Recurring Revenue uses Payment Processing Economics v1.
- Fixture MRR, eMRR, `$400/Merchant`, and promotion calculations in v0 are not
  Production authority.
- For Admin, Monthly Recurring Revenue and MID count are the authoritative manually
  supplied initial facts. Average revenue per MID is derived from them.
- Gross Processing Volume may be unavailable until a coherent authoritative
  source exists. Its eventual presence does not by itself add a new resting
  Dashboard element beyond the approved v0 design.

## Global Activity

`/activity` is available to all authenticated users.

It is a global workspace feed assembled from domain-owned Activity. It is a
combined read surface: it may normalize ordering, labels, actor display, safe
metadata, and record handoffs across approved domain sources.

The owning record page remains authoritative for its detailed history and the
owning domain record remains authoritative for its facts and current state.

`/activity` is not a universal Event, Event Store, audit-log, event-bus,
workflow-engine, analytics, or observability architecture. It does not require
every visible row to originate from one generic event table. Application-owned
Activity remains governed by
`docs/application-activity-and-attention-contract.md`.

## Bottom user-action menu

All authenticated users have these product actions:

1. Activity
2. Account Settings
3. Log out

Admins additionally have Software Intelligence. Software Intelligence appears
before Activity in the approved product-action group.

Account Settings invokes the existing Clerk account-management experience. It
does not create a separate Two of Swords settings page. Log out uses the real Clerk
sign-out behavior.

The v0 utility items such as Docs, Support, Theme, Feedback, and Platform Status
are outside this contract and must not ship as product actions unless separately
approved.

## Software Intelligence

`/software-intelligence` is Admin-only.

The surface may present trustworthy product, runtime, analytics, deployment, and
reliability evidence according to the authority and freshness of each source.
The v0 values are static calibration fixtures, not live Production facts or a
runtime data contract.

Software Status is deferred. Software Intelligence must not manufacture a
synthetic health verdict or imply that deferred Software Status exists.

## Design evidence

Use the approved design handoff for route and component inventories, fixture
catalogs, interaction specifications and visual implementation detail. Design
source and maintenance provenance are retained separately by the maintainers.

Intentional Production deviations from the prototype include real role checks,
real Clerk behavior, exact record destinations, canonical Two of Swords routes,
whole-number Basis Points validation, and the authoritative economics contract.

## Explicitly deferred

- Software Status.
- A Production `/agent` route.
- Production fixture selectors or fixture query parameters.
- `/residuals` ingestion and the broader residual-payments architecture.
- Post-promotion Payment Processing economics editing.
- Agent or payee residual split.
- Agent realized MRR until an authoritative attribution source exists.
- Concrete child modeling for future MIDs or processors beneath the Payment
  Processing product.
