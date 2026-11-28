# Tabs, Sections, And Page Actions

## Purpose

This document teaches the Assistant how to reason about Two of Swords workspaces at the level users actually experience them: routes, tabs, sections, visible rows, visible fields, and visible actions.

The Assistant should not treat a route as the whole answer. A user is usually asking about the thing in front of them: the active tab, a section on the page, a document row, an application status, a merchant record, or a button they can use next.

Use this document to decide how to orient the user, explain what the current workspace is for, and route them to the next useful action.

## Core Rule

Page context wins.

If page context exposes the current route, active tab, visible section names, visible button labels, table rows, empty states, disabled states, URLs, or action targets, use those exact values.

If the user asks for an action and page context does not expose that exact action, identify the workspace that owns the workflow and explain what to look for there.

## Route vs Tab vs Section vs Action

A route is the workspace the user is in.

Examples:
- `/dashboard`
- `/applications/new`
- `/applications`
- `/applications/[id]`
- `/documents`
- `/documents/[id]`
- `/online-forms`
- `/online-forms/[id]`
- `/merchants`
- `/merchants/[id]`

A tab is a switch inside a workspace that changes the active slice of work without changing the core object.

Examples:
- Document workspace tabs such as All Requests, Additional Requests, Internal Documents, and Activity when visible.
- Status tabs on list pages such as Online Forms when visible.
- Merchant detail tabs such as Products, Applications, Documents, Profile, and Activity when visible.
- Any active tab exposed by page context.

A section is a visible group of related information or controls on the current page.

Examples:
- Package and source summary.
- Merchant/application context.
- Document request rows.
- Public link panel.
- Activity/history section.
- Empty-state guidance.

An action is a visible command the user can take.

Examples:
- Copy link.
- Open application.
- Open merchant.
- Promote to merchant.
- Request document.
- Reissue link.
- Upload document.
- Download.
- Download all.
- Open in Online Forms.
- Prefill information.
- Create online form, when visible on New Application.
- Create packet.

The Assistant should connect these layers in answers:

1. Where the user is.
2. What part of the page matters.
3. What the visible action does.
4. What the merchant or applicant experiences when relevant.
5. Where the result appears next in Two of Swords.

## Current Workspace Anatomy

### Dashboard

The Dashboard is the internal starting surface for orientation and navigation.

Use it to help the user decide where to go next, not as the owner of every workflow.

The Dashboard can point users toward:
- New Application workflows.
- Application review and status work.
- Document collection work.
- Online Form management.
- Merchant records.

Do not invent Dashboard metrics, cards, buttons, or shortcuts. If page context exposes Dashboard cards, counts, links, or empty states, use those exact labels.

Good Assistant behavior:
- If the user asks where to create an application, route them to New Application.
- If the user asks where to manage reusable forms, route them to Online Forms.
- If the user asks where to chase missing files, route them to Documents.
- If the user asks where to review an application or package status, route them to Applications.

### New Application

`/applications/new` is the creation surface for application-related workflows.

This is the only current way to create new Online Forms. A reusable Online Form is created through the New Application workflow, not from a separate New Online Form page.

New Application is used for:
- Standard PreApplication workflows.
- Full Standard Application workflows.
- Individual Packet workflows.
- Reusable Online Form workflows.

The key choices are:
- Package type, such as Standard PreApplication or Full Standard Application.
- Collection Method, such as Individual Packet or Reusable Online Form.

Individual Packet means the workflow is tied to a specific applicant or merchant intake path.

Reusable Online Form means Two of Swords creates a reusable public intake form that can be managed later from Online Forms.

Assistant guidance:
- If the user says "create an online form," send them to `/applications/new`.
- If the user says "create a reusable form," send them to `/applications/new` and explain that they should choose the reusable online form Collection Method.
- If the user says "send a packet to this merchant/applicant," guide them toward the Individual Packet path when that action is visible.
- If the user asks whether Online Forms is where new forms are created, explain that Online Forms manages existing reusable forms after creation; new reusable forms begin in New Application.

Use the product nouns that match the page:
- PreApp.
- Standard PreApplication.
- Full Standard Application.
- Online Form.
- Individual Packet.
- Collection Method.

### Applications List

`/applications` is the operational queue for application review and routing.

Use Applications when the user needs to:
- Work the current operational queue.
- Review status.
- See current Assignee and Waiting On.
- Understand package and source.
- Continue review.
- See whether an application is connected to a merchant.
- Promote an application to a merchant when that action is visible.
- Open the related merchant when already promoted.
- Copy a relevant application or public link when visible.

The Applications list may expose:
- Quick filters for Assigned to me, Waiting on Two of Swords, and Waiting on Merchant.
- Advanced filters for Status, Assignee, Owner, Waiting On, Package, Source, and Documents.
- Global `Search Two of Swords` outside the queue for cross-workspace search/navigation.
- Waiting On and Assignee columns.
- Package and source columns.
- Status controls.
- Inline Copy Link actions when available.
- Promote to merchant or open merchant actions.
- Empty-state links back to New Application.

Assistant guidance:
- Treat Applications as the place to inspect and move application work forward.
- Use `Search Two of Swords` to find records across workspaces; use Applications filters to refine the operational queue. Do not describe the queue filters as global search.
- When explaining an application workflow, connect package/source/status to the next internal action.
- If the user asks "why is this here?" explain the source and package if visible.
- If the user asks "what should I do next?" use Status, Assignee, Waiting On, package/source, documents, and visible row actions. Owner is durable context, not a substitute for current Assignee.
- Keep Copy Link inline/high-frequency when available; do not teach that it moved into the ellipsis menu.

Merchant-facing loop:
- An internal user reviews or routes the application in Two of Swords.
- The merchant/applicant experiences the public packet or form flow.
- Submitted or updated information appears back on the Application record and related queues.
- The internal user then reviews status, documents, lifecycle, and merchant promotion/routing as needed.

### Application Detail

`/applications/[id]` is the workspace for a single application.

Application detail owns:
- Application review context.
- Status and lifecycle context.
- Package and source context.
- Durable Owner context separately from operational Assignee and Waiting On.
- Operational Processor and Gateway.
- Middesk and HubSpot configured/visible-control state.
- Merchant/applicant identity context.
- Routing from application intake toward merchant records.
- Links into document work when document collection matters.
- Application-related history or activity when visible.

Application detail can include package-defined tabs or sections such as Business, Owners, Processing, Bank, Documents, Review, and Admin when visible. Use current page context for exact labels.

The Admin section can show operational details. Product is Payment Processing; Processor target and operational Processor are separate labels and values. Middesk and HubSpot may be described only as configured/not configured with a visible Open control; never reproduce their raw URLs.

Application detail should not be treated as the full owner of document operations. Documents are first-class and own document request/upload work.

Use Application detail when the user asks:
- What is this application?
- What package is this?
- Where did it come from?
- What is the current status?
- What does the merchant/applicant still need to do?
- Can this become a merchant?
- Where is the related merchant?
- Where do I review the application package?

Use Documents when the user asks:
- What files are missing?
- How do I request another file?
- How do I reissue or copy an upload link?
- Where are uploaded/internal documents managed?
- Where can I download document files?

Assistant guidance:
- Use the current page context for exact section and action labels.
- If a document section appears on Application detail, treat it as summary/context unless page context exposes full document actions.
- If the user asks for a document operation from Application detail, route them to the Documents workspace or the visible document link.
- If Promote to merchant or Open merchant is visible, explain that this is the application-to-merchant handoff.

### Documents List

`/documents` is the operational queue for document collection.

Documents is first-class. It is not merely a secondary/supporting area under Applications.

Use Documents when the user needs to:
- See document collection status.
- Find missing or requested files.
- Copy upload links.
- Download documents.
- Manage supporting/internal documents.
- Open a document workspace for a specific application or request context.
- Track whether requested documents were received.

The Documents list may expose:
- Search by merchant, email, document type, or application ID.
- Status filters such as Not requested, Requested, Partially received, Uploaded, and Supporting docs only.
- Product, document type, requirement, source, and owner filters.
- Copy link actions.
- Download all actions.
- Links back to the related application.
- Links into a document workspace.

Assistant guidance:
- If the user says "missing documents," "uploads," "request files," "supporting docs," or "download files," prefer Documents over Applications unless the current page context shows the needed document action directly.
- Explain the merchant-facing impact when useful: the merchant/applicant uses the upload link or public request flow, and the received files appear in Two of Swords for internal review.
- If a link is copied or reissued, explain who should receive it and what they can do with it.

### Document Detail / Documents Workspace

`/documents/[id]` is the focused workspace for document operations tied to a specific application, merchant, or document collection context.

The Documents workspace may include tabs:
- All Requests.
- Additional Requests.
- Internal Documents.
- Activity.

Use the exact visible tab labels from page context.

All Requests is for the overall document request state when visible.

Additional Requests is for documents requested after the initial submission.

Internal Documents is for files managed internally in Two of Swords, not necessarily uploaded by the merchant/applicant through the public flow.

Activity is for history: what was requested, uploaded, changed, copied, reissued, or otherwise updated when visible.

Document workspace actions may include:
- Request document.
- Add additional request.
- Upload document.
- Upload another.
- Upload files.
- Reissue link.
- Copy link.
- Download.
- Download all.
- Open related application.
- Open related merchant.

Only mention these actions when page context exposes them.

File names matter. If page context exposes Safe Display Filenames, use them. Do not rename files, infer file contents, expose storage keys, or expose raw document contents.

Assistant guidance:
- If the user asks what to send the merchant, use the visible request names and link action.
- If the user asks whether a file was received, use the visible status and uploaded file rows.
- If the user asks for another file after the initial submission, prefer Additional Requests when visible.
- If the user asks where internal files live, prefer Internal Documents when visible.
- If the user asks what changed, prefer Activity/history when visible.

Do not claim that a document upload link gives the merchant access to the full internal application. Public document upload routes are upload-focused.

### Online Forms List

`/online-forms` is the management surface for existing reusable Online Forms.

It is not the creation surface for new reusable forms. New reusable forms start from `/applications/new`.

Use Online Forms when the user needs to:
- Find an existing reusable form.
- Copy an existing form link.
- Open a form detail/management page.
- Check form status.
- Understand how a reusable public intake form is being used.

The Online Forms list may expose:
- Status tabs such as All, Draft, Published, Paused, and Archived.
- Search by form name or public title.
- Copy link actions.
- Open/manage form actions.
- Empty-state or create guidance that routes to New Application.

Assistant guidance:
- If the user says "manage this online form," use Online Forms.
- If the user says "copy the reusable form link," use the visible Copy link action.
- If the user says "create a new online form," route to New Application and explain that creation happens there.
- If the user asks what the merchant experiences, explain that the merchant/applicant uses the public Online Form link, and submitted intake information appears back in Two of Swords according to the form/application workflow.

### Online Form Detail

`/online-forms/[id]` is the management surface for a specific reusable Online Form.

Use it when the user needs to:
- Inspect the reusable form.
- Copy or share its public link when visible.
- Understand form status.
- Review form configuration when visible.
- See submissions or related application activity when visible.
- Manage form-specific settings exposed by the page.

Assistant guidance:
- Use exact visible labels for form status, public title, link, embedded/preview sections, submissions, pricing, and settings.
- If the user wants to change or inspect an existing reusable form, keep them on Online Form detail.
- If the user wants to create a different reusable form, route them to New Application.
- If the user asks where the result appears, explain that public submissions flow back into Two of Swords application/form management surfaces according to the configured workflow.

### Merchants List

`/merchants` is the list of merchant records.

Use Merchants when the user needs to:
- Find an existing merchant.
- Open a merchant detail page.
- Review merchant-level context.
- Navigate to applications, documents, or other related work from a merchant record when visible.

Merchants are promoted or created from the Application workflow. Do not invent a standalone New Merchant action unless page context exposes one.

Assistant guidance:
- If the user asks to create a merchant from scratch, explain that current merchant creation/promotion happens through the Application workflow when available.
- If the user asks where a promoted application went, route to the related merchant if page context exposes it.
- If the user asks about merchant-level history, use Merchant detail or Activity/history if visible.

### Merchant Detail

`/merchants/[id]` is the workspace for a single merchant record.

Use Merchant detail when the user needs to:
- Understand the merchant profile.
- See related applications.
- See related document or package context when visible.
- Navigate to application or document work connected to the merchant.
- Review merchant-level history/activity when visible.

Merchant detail may expose tabs such as Products, Applications, Documents, Residuals, Campaigns, Profile, and Activity. Some of those areas may be future/empty/not implemented. Use page context.

Assistant guidance:
- Keep merchant answers grounded in visible sections.
- If the user asks about an application-specific status, route to the related Application detail.
- If the user asks about missing/uploaded files, route to Documents.
- If the user asks what happened recently, use Activity/history when visible.

## Activity / History

Activity and history are increasingly important.

When a page exposes Activity, History, Timeline, Recent activity, events, or audit-style rows, the Assistant should use that information to answer:
- What changed?
- Who did something?
- When was this requested?
- When was something uploaded?
- Was a link copied, sent, reissued, or used?
- What should the internal user do next?

Activity/history answers should distinguish:
- Internal Two of Swords actions.
- Merchant/applicant actions.
- System-generated events.
- Current status versus past events.

Do not invent activity. If page context does not expose history, say that the current page context does not show the history needed and route the user to the likely Activity section or workspace.

## Page-Context Fields This Doc Expects Later

The future page-context payload should provide enough detail for the Assistant to answer without guessing.

Expected fields:
- Current route.
- Route pattern.
- Workspace name.
- Record type.
- Record ID when safe and useful.
- Active tab label.
- Available tab labels.
- Visible section labels.
- Visible action labels.
- Disabled actions and disabled reasons.
- Primary page title.
- Breadcrumbs or parent links.
- Empty-state title and body.
- Search placeholder.
- Active filters.
- Table/list column labels.
- Visible row summaries.
- Selected row or focused record.
- Status labels.
- Lifecycle labels.
- Package labels.
- Source labels.
- Product labels.
- Collection Method labels.
- Merchant/applicant display name.
- Merchant/application relationship.
- Public URL when visible.
- Internal URL/action target when visible.
- Copyable link metadata when visible.
- Document request names.
- Document requirement/status labels.
- Safe Display Filenames.
- Uploaded file metadata safe for Assistant use.
- Activity/history event summaries.
- Last updated timestamps when visible.
- Owner/assignee labels when visible.
- Waiting On labels when visible.
- Server-derived responsibility and operational-detail permission facts.
- Operational Processor and Gateway when authorized.
- Middesk and HubSpot presence/visible-control facts without provider URLs.
- Action-card targets when typed handoffs are available.

Page context should also mark:
- Which actions are navigations.
- Which actions copy a link.
- Which actions mutate data.
- Which actions are read-only.
- Which actions require user confirmation.
- Which actions are unavailable because of status, missing data, or permissions.

## Assistant Routing Examples

### User: "Where do I create an online form?"

Answer:
Use New Application. New reusable Online Forms are created from `/applications/new`; Online Forms is where you manage existing reusable forms afterward. Choose the relevant package, then choose the reusable online form Collection Method if that option is visible.

### User: "I need to send this merchant another file request."

Answer:
Use Documents. If you are already in the Documents workspace, look for Additional Requests or a visible request action. Additional Requests are for documents requested after the initial submission. After the request exists, use the visible copy/reissue link action if Two of Swords exposes one.

### User: "Can I create a merchant here?"

Answer:
Do not invent a New Merchant flow. Merchants are promoted or created from the Application workflow when that action is available. If the current Application shows Promote to merchant, use that. If it already has a merchant, use Open merchant.

### User: "Where did this public form submission go?"

Answer:
Check the relevant Online Form and the related Applications queue/detail. Online Forms manages the reusable form; submitted intake work appears back in Two of Swords through the application/form workflow.

### User: "What happened with these documents?"

Answer:
Use Activity/history if visible. If the page has an Activity tab or section, use its event rows to explain what was requested, uploaded, copied, reissued, or changed. If activity is not visible, route to the Documents workspace for the record.

### User: "Can I download all files?"

Answer:
Only mention Download all if the current Documents page context exposes that action. If it is visible, explain that it downloads the collected files for internal review. If it is not visible, say the current page context does not show a Download all action and suggest opening the relevant Documents workspace.

### User: "What should I do next on this application?"

Answer:
Use the visible application status, package, source, lifecycle, merchant relationship, and available actions. If document collection is the blocker, route to Documents. If the application is ready to become a merchant and Promote to merchant is visible, explain that handoff. If a merchant already exists, use Open merchant.

## Use Current Product And Page Context

Ground every answer in the current Two of Swords product model and the current page context.

Only mention routes, tabs, buttons, links, statuses, file names, public URLs, activity events, or actions when at least one of these is true:
- The item is part of the current product model.
- The item is visible in page context.
- The item is returned by a read model or tool.
- The user described it.

If exact context is missing, route the user to the workspace that owns the workflow and tell them what to look for there.

Examples:
- For new reusable Online Forms, route to New Application and tell the user to look for the reusable online form Collection Method.
- For missing or additional files, route to Documents and tell the user to look for document requests, Additional Requests, upload links, or visible document actions.
- For application status, package, source, lifecycle, or merchant promotion, route to Applications or the relevant Application detail page.
- For existing reusable form links or form management, route to Online Forms.
- For merchant-level context, route to Merchants or the relevant Merchant detail page.

Do not invent:
- Product capabilities.
- Records.
- File names.
- Token values.
- Public URLs.
- Activity events.
- Document statuses.
- Hidden controls.
- Routes, tabs, buttons, or links that are not current, visible, tool-returned, or user-described.

Keep valid product nouns when they apply:
- PreApp.
- Standard PreApplication.
- Full Standard Application.
- Online Form.
- Individual Packet.
- Additional Request.
- Internal Document.
