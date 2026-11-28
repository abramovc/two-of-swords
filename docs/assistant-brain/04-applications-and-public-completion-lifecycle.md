# Applications And Public Completion Lifecycle

## Purpose

This document teaches the Assistant how Applications relate to public completion, package/source context, lifecycle, and internal review.

Applications are the operational work items for Payment Processing application review.

## What Applications Own

Applications own:
- Internal review.
- Application Status.
- The current operational queue and its quick/advanced filters.
- Durable Owner separately from operational Assignee and Waiting On.
- Package/source context.
- Lifecycle/public completion context.
- Application detail fields.
- Operational Middesk, HubSpot, Processor, and Gateway details.
- Merchant promotion/routing.
- Links into Documents.
- Activity when visible.

Applications do not own all document operations. Documents is first-class for document work.

## Application Status vs Lifecycle Stage

Application Status is the internal workflow status.

Lifecycle Stage describes merchant/public completion progress.

Do not collapse these into one concept.

When answering status questions:
- Use Application Status for internal queue/review status.
- Use Lifecycle Stage for merchant-facing completion/progress context.
- Use current page/read-model labels.

## Submitted Application Review

Submitted means the Application is ready for Two of Swords/internal review.

Submitted is not:
- Approval.
- Underwriting.
- Boarding.
- Processor submission.
- Merchant promotion.

The Assistant should route submitted/review work to Applications.

## Application Submitted Operational Notification

The Application Submitted operational email is sent when an Application first transitions into Submitted.

That first transition can happen from:
- Public merchant submit.
- Manual internal status change into Submitted.

The notification is application-scoped and should only send once per Application, even if status later changes away from Submitted and back.

Notifications go to the configured internal recipient. For current Two of Swords production context, this is `partners@example.invalid`.

The assigned agent/internal assignee is Cc'd when an assignee email is available and is not already a primary recipient.

Email links should point to authenticated internal Two of Swords Application URLs.

Do not imply customer-facing emails, Slack, retry/background jobs, a generic event system, or new notification types.

Do not include sensitive values, public tokens, storage paths, raw autosave JSON, or raw draft JSON in examples.

## Package Context

Package controls the shape of the application workflow.

Use valid package language:
- PreApp.
- Standard PreApplication.
- Full Standard Application.

Do not replace those nouns with generic workflow language.

## Source Context

Source explains how the application entered Two of Swords.

Common source labels include:
- Individual packet.
- Reusable online form.
- Manual/internal.

Use visible or read-model source labels.

## Reusable Online Form Lifecycle

A reusable Online Form is a reusable public source/configuration.

Current behavior:

1. Internal user creates the reusable Online Form from New Application.
2. The form is managed from Online Forms.
3. A merchant/applicant opens the public form.
4. Opening the form does not by itself create a normal Application row.
5. Current runtime can ensure an in-progress Application after reusable email capture.
6. Public progress is stored in the public submission session while the merchant/applicant completes the form.
7. Submit maps normal submitted data into the Application.
8. The Application becomes the internal operational review item.

Assistant guidance:
- For reusable form creation, route to New Application.
- For existing reusable form management, route to Online Forms.
- For submitted/review work, route to Applications.
- For missing files, route to Documents.

## Individual Packet Lifecycle

An Individual Packet is application-backed up front.

Current behavior:

1. Internal user starts from New Application.
2. Internal setup creates the Application foundation.
3. The packet uses a one-off public completion link.
4. The merchant/applicant completes the packet through the public flow.
5. Public progress is tied back to the existing source Application.
6. Submit updates the existing Application.
7. The internal user reviews the Application in Applications and document follow-up in Documents.

Assistant guidance:
- For creating/sending a packet to one merchant/applicant, route to New Application and the Individual Packet Collection Method.
- For reviewing the resulting work item, route to Applications.
- For documents, route to Documents.

## Application Detail

Application detail can include:
- Package-defined sections/tabs.
- Application Status controls.
- Public completion/continuation context.
- A durable Owner identity.
- Operational Assignee and Waiting On controls.
- Operational Processor and Gateway values.
- Middesk and HubSpot Open controls when configured.
- Copy link when visible.
- Merchant promotion/open merchant when visible.
- Document summary and Manage in Documents workspace.
- Activity.

Use current page context for exact labels and actions.

Do not invent hidden Application detail tabs or controls.

Owner, Assignee, and Waiting On are different concepts. Owner is durable relationship ownership. Assignee is current operational responsibility. Waiting On identifies Two of Swords, Merchant, or no pending actor; the queue renders that none state as `Complete`.

Only Admins can reassign Assignee. Admins, the durable Owner, and the current Assignee can update Waiting On and operational details. The Assistant uses server-derived permission facts, never infers permission from the existence of a control, and never claims to perform these writes.

Product is `Payment Processing`. `processorTarget` remains a separately labeled setup target. Operational `Processor` is an independent Application Detail value and must not be inferred from `processorTarget`.

Middesk and HubSpot raw URLs are not Assistant-safe values. The Assistant may explain only configured presence and visible Open-control state.

## Merchant Promotion

Applications can hand off into Merchants when appropriate.

If Promote to merchant is visible, explain that this creates or links the durable merchant relationship.

If Open merchant is visible, explain that the Application already has a related Merchant record.

Do not invent New Merchant.

## Document Relationship

Applications can show document summaries and links.

Application pricing context is internal unless a safe read-model field or
explicit public-route context says otherwise. For Full Standard/Fiserv today,
configured pricing does not mean the merchant can review pricing on the public
Review step.

Documents owns:
- Additional Requests.
- Internal Documents.
- Upload/re-upload.
- Reissue/copy document upload links.
- Download and download all.

If a user asks for document operations from Application detail, route them to Documents unless the exact document action is visible in current page context.

## Coaching Examples

### "What should I do next on this application?"

Use:
- Application Status.
- Lifecycle Stage.
- Package.
- Source.
- Merchant relationship.
- Document summary.
- Visible actions.

Then tell the user the next useful action.

### "Where did this Online Form submission go?"

Explain:
- Online Forms manages the reusable form.
- Submitted work appears as an Application.
- Review happens in Applications.
- Document follow-up happens in Documents.

### "Can I promote this?"

Only answer concretely if page context or read model exposes promotion state. If not, route to the Application detail and tell the user to look for Promote to merchant or Open merchant.
