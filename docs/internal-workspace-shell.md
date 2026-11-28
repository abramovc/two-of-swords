# Internal Workspace Shell Direction

Status: historical shell direction, superseded for canonical Dashboard routes,
workspace Activity, user actions, and Software Intelligence by
`docs/canonical-workspace-surfaces-contract.md`. Do not use this document's
former `/dashboard` target or Dashboard deferral as current product authority.
Current runtime remains authoritative until separately scoped implementation
ships.

## Overview

The Internal New Application Packet Builder is now strong enough that the rest
of the authenticated two-of-swords workspace should feel cohesive around it. This
document defines how the v0 internal workspace shell direction should translate
into the current app before implementation work begins.

This is a direction reference for workspace shell. It does not authorize route, auth,
schema, migration, packet-builder, Send, or merchant-facing behavior changes.

## Current repo and app facts

- The current production shell is
  `components/dashboard/dashboard-shell.tsx`.
- `components/shell/*` exists in the v0 handoff source mirror, not production.
- The current left nav includes Overview, Applications, Merchants, Residuals,
  and Products.
- The current left nav does not yet include New Application.
- Both `app/dashboard/*` and `app/(workspace)/*` exist.
- Route-group pages mostly re-export dashboard pages.
- Middleware currently redirects some `/dashboard/...` paths to shorter
  workspace routes.
- `/applications`, `/merchants`, `/residuals`, `/products/*`, and
  `/dashboard/*` are protected by Clerk middleware.
- Clerk login currently lives at `/sign-in`; `/login` is a future route
  decision for canonical routes.

## Adopted v0 patterns

- Cohesive shell structure: left navigation, top utility bar, and content
  canvas.
- Internal-app density: compact headers, compact controls, denser work queues,
  and lower-emphasis chrome.
- Left navigation direction: Home, New Application, Applications, Merchants,
  and Residuals.
- Top-right `+ Create` menu, with New application as the first action.
- Apps/product launcher shell for product access and product discovery.
- Assistant drawer shell later, once its behavior is intentionally scoped.
- v0 table structure for Applications, Merchants, and Residuals, including
  search/filter rows, status indicators, and stable row action affordances.

## Deferred v0 patterns

- Collapsible sidebar and hover flyouts.
- Merchant-facing secure routes.
- OTP, uploads, signing, Send behavior, PDF generation, and processor
  submission.
- Product activation flows.
- Fully interactive Assistant behavior.
- Empty settings or notifications chrome when no supported behavior exists.

## v0 implementation fidelity

`docs/v0-implementation-rules.md` is the source of truth for v0-backed
implementation work. App Shell + Core Workspace Polish issues must follow that
document.

- v0 source files are implementation references, not mood boards.
- Codex should inspect relevant v0 source mirror files, route map, component
  inventory, and screenshots before coding.
- Codex should port v0 layout, spacing, hierarchy, component composition, and
  classes as directly as practical.
- Deviations should be limited to current routes, Clerk auth, Tailwind
  differences, real data constraints, accessibility, and explicit project
  guardrails.
- Codex should report v0 files inspected, what was ported directly, and
  intentional deviations.

## Workspace shell principles

- Treat the workspace as internal operating software, not marketing UI.
- Keep the Application Packet as the core product object.
- Prioritize navigation stability before visual flourish.
- Prefer real org-scoped data where it exists.
- Use honest placeholders where data does not exist.
- Do not touch packet-builder behavior unless a packet-builder issue
  specifically scopes it.
- Translate v0 closely, but adapt to current Clerk, Tailwind, shadcn/ui, and
  route constraints.

## Canonical route direction

This document's earlier `/` to `/dashboard` direction is superseded. Use
`docs/canonical-workspace-surfaces-contract.md`: the Production target is one
canonical Dashboard at `/`. Current runtime routing must not be described as
already migrated before a separately scoped implementation ships.

## Left navigation direction

- Dashboard -> `/`
- New Application -> `/applications/new`
- Applications -> `/applications`
- Merchants -> `/merchants`
- Residuals -> `/residuals`
- Products / Apps can remain secondary or launcher-led.

Preserve New Application as a dedicated left-nav row even after `+ Create`
exists. Starting a new application is a primary workflow, so it can exist both
as a direct left-nav shortcut and as an option inside the global `+ Create`
menu.

## Top navigation direction

- Compact global search placeholder.
- Apps launcher.
- Assistant/help.
- Notifications placeholder only if useful.
- Settings/user/account controls.
- `+ Create` menu.

The first `+ Create` action should be New application. Defer New merchant,
Upload residual report, Invite user, and Request product setup unless they
route to honest placeholders or supported flows.

## Page header, card, and table styling principles

- Use compact page headers.
- Pair page titles with short muted descriptions.
- Place the primary action on the right side where relevant.
- Use dense tables for work queues and operating lists.
- Use muted uppercase table headers.
- Use status badges or status dots for scan-friendly state.
- Keep a stable action column for row utilities.
- Avoid nested cards.
- Do not rewrite packet-builder-specific styling as part of shell work.

## Implementation order

- left navigation: left navigation and workspace layout.
- top navigation: top nav utilities and `+ Create`.
- product launcher: apps/product launcher.
- Home dashboard: Home dashboard.
- Applications queue: Applications work queue.
- Merchants table: Merchants table.
- Residuals dashboard: Residuals dashboard/table.
- Assistant drawer: Assistant drawer shell.
- workspace polish: final QA/polish.
- canonical routes: canonical route cleanup and redirect implementation.

## Guardrails

- No route changes from this doc.
- No auth changes.
- No schema changes.
- No migrations.
- No packet-builder behavior changes.
- No merchant-facing public flow.
- No Send behavior.
- No processor submission.
- No underwriting.
- No risk scoring.
