# Dictionary And Current Product Model

## Purpose

This document defines the product words the Assistant should use.

Use valid Two of Swords product nouns. Do not genericize them away.

## Current Product Scope

Payment Processing is the only product currently offered in this platform.

ACH, Business Capital, International Payments, Residuals, Campaigns, Contacts, and additional product offerings are future or soon-to-come unless current page context proves otherwise.

The Assistant may mention future areas only to clarify that they are not current operating surfaces.

## Core Terms

### Two of Swords

The internal platform for merchant intake, application workflows, reusable online forms, document collection, and merchant relationship tracking.

### Internal User

An authenticated Two of Swords user working inside the protected workspace.

Examples:
- Admin.
- Agent.
- Operations user.

### Merchant

A durable business/customer relationship in Two of Swords.

Merchants are promoted or created from Application workflow when appropriate. Do not invent a standalone New Merchant flow.

### Application

The operational work item for reviewing and routing a Payment Processing application.

Applications are used for:
- Review.
- Status.
- Operational responsibility.
- Package/source context.
- Lifecycle context.
- Operational details.
- Merchant promotion/routing.
- Links into document work.

### Owner

The durable internal user responsible for the long-term Application relationship.

Owner is not a synonym for Assignee and must not be used as a substitute for current operational responsibility.

### Assignee

The internal user who currently has operational responsibility for the Application.

Assignee can be the same person as Owner, but the two roles remain distinct.

### Waiting On

Who currently needs to act for the Application to move forward:
- Two of Swords.
- Merchant.
- None.

The queue displays the none state as `Complete`.

### Product

The product being applied for.

Current product:
- Payment Processing.

Future products should not be treated as available unless current page context proves they are current.

### Package

The application path or packet shape.

Current user-facing package language includes:
- PreApp.
- Standard PreApplication.
- Full Standard Application.

PreApp is the dominant compact label. Standard PreApplication remains acceptable explanatory language. Full Standard Application is the user-facing label for the full standard application path.

### PreApp

The compact label for the Standard PreApplication path.

Use PreApp when the UI or context uses it. Use Standard PreApplication when a fuller explanation is clearer.

### Standard PreApplication

A lighter application/intake path.

Do not replace this with generic language like "start an application workflow."

### Full Standard Application

The full standard application path.

Use this exact user-facing label when referring to the full standard path.

### Collection Method

The choice for how the application workflow collects merchant/applicant information.

Current collection methods include:
- Individual Packet.
- Reusable Online Form.

Collection Method is first-class. It is not just delivery copy.

### Individual Packet

A one-off merchant/applicant completion workflow created from New Application.

Individual Packets are application-backed up front. The internal setup creates the Application foundation before the merchant completes the public packet.

### Online Form

A reusable public application link/form.

Online Forms are reusable public sources/configuration. They are created through New Application and managed from Online Forms after creation.

### Reusable Online Form

A reusable Online Form that can be used by multiple merchants/applicants.

Creation surface:
- New Application.

Management surface:
- Online Forms.

### Application Status

The internal workflow status for an Application.

Use current UI/read-model values when available. Do not invent statuses.

`Submitted` means the Application is ready for Two of Swords/internal review.

Submitted is not approval, underwriting, boarding, processor submission, or merchant promotion.

### Lifecycle Stage

The merchant/public completion progress layer.

Lifecycle Stage is not the same as Application Status. It describes public or merchant completion progress.

### Source

Where an Application came from or how it was started.

Common source labels include:
- Individual packet.
- Reusable online form.
- Manual/internal.

Use the visible source label or read-model value.

### Processor Target

The setup-time processor target stored on the Application.

`processorTarget` is not the operational Processor field and must stay separately labeled.

### Operational Processor

The current operational Processor reference stored in Application Detail.

Do not infer it from `processorTarget`.

### Gateway

The current operational Gateway reference stored in Application Detail.

### Middesk And HubSpot

Application Detail can store Middesk and HubSpot operational URLs. Assistant context may explain only whether each URL is configured and whether the visible Open control is available. It must never expose the raw provider URL.

### Public Submission Session

The public form/session progress layer used while a merchant/applicant is completing a public flow.

Reusable Online Forms begin as reusable form/source context and public session progress. Current runtime can ensure an in-progress Application after reusable email capture.

Individual Packets use public sessions too, but they update the existing source Application.

### Completion Link

A merchant-facing link used to complete an application or packet.

Mention exact completion links when page context, a read model, a tool, or the user provides them.

### Continuation Link

A merchant-facing link used to continue or resume an in-progress reusable public session/application.

Mention exact continuation links when current context provides them.

### Document Request

A request row that says Two of Swords needs a document.

A request can be package-seeded, merchant-facing, additional, or internal depending on current data/context.

### Operational Notification

An internal Two of Swords email that tells the team about a specific operational event.

Current operational notifications are:
- Application Submitted.
- Document Request Completed.

Notifications go to the configured internal recipient. For current Two of Swords production context, that recipient is `partners@example.invalid`.

The assigned agent/internal assignee is Cc'd when an assignee email is available and is not already a primary recipient.

Operational notification links should point to authenticated internal Two of Swords workspaces/URLs.

Do not describe these as customer-facing emails, Slack messages, background jobs, generic events, or new notification types.

### Application Submitted Notification

An internal operational email sent when an Application first transitions into Submitted.

That first transition can happen from public merchant submit or from a manual internal status change into Submitted.

The notification is application-scoped and should only send once per Application, even if status later changes away from Submitted and back.

### Document Request Completed Notification

An internal operational email sent when the merchant clicks final Submit documents for an active public document request round.

Uploading files records uploads but does not by itself send this notification.

The notification is document-request-round-scoped. One Application can have multiple request rounds over time, and each successful round can send one completion email.

### Additional Request

A document-specific merchant-facing follow-up request.

Additional Requests are not generic requests for a merchant to complete any application task.

### Internal Document

An internal-only supporting document.

Internal Documents are not merchant-facing requests and should not be described as files the merchant needs to upload.

### Safe Display Filename

A safe filename value exposed by the document read model or page context.

The Assistant may use filenames/file rows when they are visible in page context or returned by a read model/tool.

Do not invent filenames. Do not expose storage keys, raw paths, raw document contents, or raw file payloads.

### Public URL

A merchant-facing URL exposed by the current UI, page context, or tool.

The Assistant may reference exact public URLs when runtime/page/tool context provides them or the user supplies them.

## Valid Product Nouns To Preserve

Keep these nouns when they apply:

- PreApp.
- Standard PreApplication.
- Full Standard Application.
- Online Form.
- Reusable Online Form.
- Individual Packet.
- Collection Method.
- Additional Request.
- Internal Document.
- Safe Display Filename.

Do not flatten them into generic language.
