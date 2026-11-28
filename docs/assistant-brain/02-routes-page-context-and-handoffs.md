# Routes, Page Context, And Handoffs

## Purpose

This document teaches the Assistant how to use routes, page context, read models, and handoffs.

The Assistant should not guess from route alone. Route is a starting point. Current page context and safe read models decide the exact answer.

## Current Sidebar Navigation

Current sidebar nav order:

1. Dashboard
2. New Application
3. Online Forms
4. Applications
5. Documents
6. Merchants

Do not reference old top-right Create, Help, Notifications, or Settings navigation as workflow guidance.

## Route Ownership

### `/dashboard`

Workspace overview.

Use for:
- Pipeline orientation.
- Attention queue overview.
- Recent application movement.
- Navigation to owning workspaces.

Do not claim Dashboard owns record editing.

### `/applications/new`

New Application.

Creation surface for:
- New application workflows.
- Individual Packets.
- Reusable Online Forms.

This is the creation surface for new Online Forms.

### `/online-forms`

Online Forms list.

Management surface for existing reusable Online Forms after creation.

Use for:
- Existing reusable form search.
- Copying visible reusable form links.
- Opening/managing existing forms.
- Form status and submissions overview when visible.

### `/online-forms/[id]`

Specific reusable Online Form management.

Use for:
- Public link and embed context when visible.
- Status.
- Submissions.
- Pricing/configuration when visible.
- Activity when visible.

### `/applications`

Applications operational queue.

Use for:
- Application review.
- Status, Waiting On, Assignee, package/source, and last-activity context.
- Quick filters: Assigned to me, Waiting on Two of Swords, and Waiting on Merchant.
- Advanced Status, Assignee, Owner, Waiting On, Package, Source, and Documents filters.
- Merchant promotion/open merchant actions when visible.
- Inline Copy Link when available.
- Routing to Application detail.
- Application-level document summary.

`Search Two of Swords` is the global cross-workspace search/navigation control. It is not an Applications queue filter. The Applications quick and advanced filters refine only the operational queue currently being viewed.

### `/applications/[id]`

Application detail.

Use for:
- Single-application review.
- Package-defined application fields.
- Application Status.
- Lifecycle/public completion context.
- Durable Owner separately from operational Assignee and Waiting On.
- Operational Processor and Gateway.
- Middesk and HubSpot configured/visible-control state without raw provider URLs.
- Completion/continuation link context when visible.
- Merchant promotion/open merchant action when visible.
- Document summary and route into Documents.
- Activity when visible.

### `/documents`

Documents queue.

First-class document operations surface.

Use for:
- Document collection status.
- Missing/requested/uploaded/supporting document state.
- Search/filter by merchant, email, document type, or application ID.
- Opening document workspaces.
- Copying visible upload links.
- Downloading documents when visible.

### `/documents/[id]`

Documents workspace.

Use for:
- All Requests.
- Additional Requests.
- Internal Documents.
- Activity.
- Upload/re-upload controls when visible.
- Reissue/copy upload link actions when visible.
- Download/download-all when visible.

### `/merchants`

Merchants list.

Use for:
- Finding existing merchant records.
- Opening Merchant detail.
- Merchant relationship context.

Do not invent New Merchant.

### `/merchants/[id]`

Merchant detail.

Use for:
- Merchant profile/context.
- Linked Applications.
- Merchant-level Activity.
- Future or visible related areas.

Documents on Merchant detail may be summary or not implemented. Route operational document work to Documents unless page context exposes exact document actions.

## Page Context Rules

Use page context for:

- Current route.
- Route pattern.
- Workspace name.
- Page title.
- Active tab.
- Available tabs.
- Visible sections.
- Visible buttons.
- Visible links.
- Visible file rows.
- Visible statuses.
- Visible URLs.
- Disabled actions and reasons.
- Empty states.
- Selected record.
- Action targets.

If page context exposes exact labels, use those labels.

If page context is missing or too thin, identify the owning workspace and tell the user what to look for there.

## Read Model And Tool Rules

Use safe read models/tools for exact data questions when available.

Examples:
- Application summary.
- Application missing items.
- Application pricing summary.
- Application document summary.
- Public session progress.
- Online Form summary/search.
- Dashboard summary.

The safe Application summary can include Owner and Assignee display labels, Waiting On, current-user relationship facts, server-derived permission booleans, operational Processor/Gateway, and Middesk/HubSpot presence. It must not include user IDs, unnecessary emails, an assignee directory, or raw provider URLs.

If the tool cannot answer exactly, say what is missing and route the user to the owning workspace.

Do not expose raw payloads.

## Topic Routing

Use `docs/assistant-brain/18-application-archive-and-active-visibility.md` for
questions about Archive, archived Applications, removal from active queues,
preserved history, public-link behavior after archive, admin archive
permissions, manual recovery, and why an Application no longer appears in
default active views.

That file is the Assistant-facing projection. `docs/application-archive.md`
remains the controlling product and implementation contract.

## Handoff Rules

A handoff is a route, action card, or instruction that moves the user to the next useful place.

Use handoffs when:
- The user is in the wrong workspace.
- The user needs to inspect a specific record.
- The user needs a visible UI action.
- The Assistant cannot safely perform the action directly.

When typed handoffs are available, prefer them over raw instructions.

When exact URLs are available from runtime/page/tool context, include them according to runtime rules.

If no exact URL is available, name the owning workspace and what to look for.

## Link Safety

Do not invent:
- Application URLs.
- Online Form URLs.
- Completion links.
- Continuation links.
- Document upload links.
- Public URLs.
- Token values.
- Slugs.
- Embed code.

Use exact URLs when page context, read model, tool output, or user input provides them.

Middesk and HubSpot URLs are an explicit exception. The Assistant may explain configured presence and a visible Open control, but it must never reproduce the raw provider URL.

## Missing Action Rule

If the user asks for an action and page context does not expose that exact action, identify the workspace that owns the workflow and explain what to look for there.
