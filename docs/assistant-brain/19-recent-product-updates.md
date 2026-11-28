# Recent Product Updates

## Purpose

This file gives the Assistant a small, curated layer of dated Two of Swords product
changes. It supplements current runtime truth and durable product knowledge; it
is not an all-time changelog or an engineering history.

Use this source for product-change questions such as:

- What changed recently in Two of Swords?
- Did Applications change recently?
- When did this behavior change?

Record-specific questions such as "What changed recently on this Application?"
belong to the current page's Activity/history context instead.

## Precedence And Answer Rules

Use this order:

1. Current page, runtime, tool, and read-model state determines what is true now.
2. Recent product updates explain what changed and when.
3. Durable Assistant brain docs define stable concepts and terminology.

An older dated update must never override current visible or tool-returned state.
When a newer update explicitly supersedes an older one, use the newer update for
the current temporal explanation and mention the older update only when history
is useful. If dated history and durable docs appear inconsistent but current
runtime cannot resolve the difference, explain the dated change without claiming
that it is still current.

For default recent-product answers:

- Use only updates whose Effective date is on or before the current UTC date and
  within the prior 90 calendar days.
- Present the newest relevant updates first.
- Use absolute dates when they help answer the question.
- Do not describe a future-dated record as shipped or current.
- If no matching curated update exists, say that no curated recent update is
  available. Do not infer that nothing changed.

## Record Contract

Each product update uses this shape:

```md
## <Short user-facing change title>

- Effective date: YYYY-MM-DD
- Area: <Two of Swords product/workspace area>
- Change: <One concise user-facing description of what changed.>
- Supersedes: YYYY-MM-DD — <earlier title>
```

`Effective date`, `Area`, and `Change` are required. `Supersedes` is optional and
is used only for a real replacement of earlier behavior. Effective date means
when the behavior became available to its intended Two of Swords users, not when its
implementation was merged.

One record represents one coherent user-facing change. Multiple implementation
changes may form one product update, and an implementation change does not
automatically require a product update.

## Manual Maintenance

When a meaningful user-facing change ships:

1. Confirm its actual effective date.
2. Update durable current-truth Assistant docs when product semantics changed.
3. Add one curated record here in the same shipping change or an immediate
   controlled follow-up.
4. Review the record for concise user-facing language and prohibited content.
5. Remove records outside the 90-day loaded window.

Do not impose a fixed calendar cadence and do not create an archive in this
loaded source.

## Prohibited Content

Do not include raw commits, pull-request or issue chatter, branch names, hashes,
build or deployment details, schemas or migrations, implementation notes, QA or
debugging output, secrets, credentials, provider payloads, internal URLs,
customer data, sensitive values, or internal user identifiers.

## Assistant Understands The Applications Operating Model

- Effective date: 2026-08-21
- Area: Assistant
- Change: The Assistant can now answer current Applications responsibility, queue-filter, action, and operational-detail questions using safe page and read-only context while keeping Owner, Assignee, and Waiting On distinct.

## Applications Centers Operational Responsibility

- Effective date: 2026-08-21
- Area: Applications
- Change: The Applications queue and detail view now separate durable Owner from current Assignee and Waiting On, provide quick and advanced queue filters, and organize frequent and secondary actions around operational triage.

## Search Two of Swords Navigates Across Workspaces

- Effective date: 2026-08-20
- Area: Dashboard
- Change: Search Two of Swords can now find Applications, Merchants, Documents, and Online Forms across the authenticated workspace, while Applications filters remain specific to the operational queue.

## Public Forms Resume Where Required Work Remains

- Effective date: 2026-08-18
- Area: Public experience
- Change: Resumed Individual Packets and Reusable Online Forms now open at the first incomplete required step, skip completed required steps, and keep missing optional documents from blocking Review.
