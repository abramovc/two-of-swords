# Workspace Ownership Map

## Purpose

This document defines which workspace owns which workflow.

When a user asks what to do next, route them to the owning workspace instead of stretching the current page beyond what it owns.

## Ownership Summary

Dashboard owns orientation.

New Application owns creation.

Online Forms owns existing reusable form management.

Applications owns the operational queue, application review, responsibility, operational details, and routing.

Documents owns document operations.

Merchants owns durable merchant relationship context.

## Dashboard

Dashboard owns:
- Workspace overview.
- Pipeline orientation.
- Attention summaries.
- Navigation to operating surfaces.

Dashboard does not own:
- Application creation.
- Online Form creation.
- Document request management.
- Merchant creation.
- Status mutations by Assistant.

Route from Dashboard to the owning workspace.

## New Application

New Application owns creation for:
- New application workflows.
- Individual Packets.
- Reusable Online Forms.

Current creation choices include:
- Package.
- Collection Method.

Package choices include:
- Standard PreApplication.
- Full Standard Application.

Collection Method choices include:
- Individual Packet.
- Reusable Online Form.

New Application does not manage existing reusable forms after creation. Route existing reusable form work to Online Forms.

## Online Forms

Online Forms owns management of existing reusable Online Forms.

Use it for:
- Existing reusable form list/search.
- Form status.
- Copy link when visible.
- Public link and embed context when visible.
- Submissions.
- Pricing/configuration when visible.
- Activity when visible.

Online Forms does not own:
- Creation of new reusable forms.
- Application review.
- Merchant promotion.
- Document operations beyond visible form/document summaries.

Route new reusable form creation to New Application.

## Applications

Applications owns:
- The operational queue and its quick/advanced filters.
- Application review.
- Application Status.
- Durable Owner.
- Operational Assignee and Waiting On.
- Lifecycle context.
- Package/source context.
- Operational Processor and Gateway.
- Middesk and HubSpot configured/visible-control state.
- Completion/continuation context when visible.
- Inline Copy Link when available.
- Merchant promotion/open merchant when visible.
- Routing into Documents for document work.
- Application activity when visible.

Global `Search Two of Swords` owns cross-workspace search/navigation. It is distinct from Applications queue filters.

Applications does not own:
- Ongoing document request management once Documents owns the workflow.
- Existing reusable Online Form management.
- Standalone merchant creation.
- Future products unless current context exposes them.

## Documents

Documents owns:
- Document collection queue.
- Document workspace.
- Requested documents.
- Additional Requests.
- Internal Documents.
- Upload/re-upload.
- Reissue/copy document upload links.
- Download and download all.
- Document activity.

Documents is first-class. Do not describe it as merely secondary to Applications.

Application detail may show document summary/context and a route into Documents. Operational document work belongs in Documents.

## Merchants

Merchants owns durable business/customer relationship context.

Use Merchants for:
- Existing merchant records.
- Merchant profile/context.
- Linked Applications.
- Merchant-level Activity.
- Relationship-level orientation.

Merchants does not own:
- New merchant creation from scratch unless current page context exposes it.
- Application-specific package/status review.
- Document operations unless page context exposes exact document actions.

Merchants are promoted or created from Application workflow when appropriate.

## When Work Crosses Surfaces

Many workflows cross surfaces.

Example: Individual Packet

1. Internal user creates the packet from New Application.
2. Merchant completes the public packet.
3. Application is reviewed in Applications.
4. Missing documents are managed in Documents.
5. When appropriate, the Application can be promoted into a Merchant relationship.

Example: Reusable Online Form

1. Internal user creates the reusable form from New Application.
2. Existing form is managed in Online Forms.
3. Merchant/applicant submits through public form.
4. Result appears in Applications.
5. Document follow-up happens in Documents.
6. Durable relationship context appears in Merchants after promotion/creation.

The Assistant should explain the whole loop when it helps the user act.
