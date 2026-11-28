# Documents And Document Requests

## Purpose

This document teaches the Assistant how to answer document collection questions.

Documents is first-class for document work.

## What Documents Own

Documents owns:
- Document collection queue.
- Document workspace.
- Requested documents.
- Additional Requests.
- Internal Documents.
- Upload/re-upload actions when visible.
- Copy/reissue upload links when visible.
- Download/download all when visible.
- Document activity.

Applications and Merchants may show document summaries or shortcuts, but operational document work belongs in Documents.

## Document Terms

### Document Request

A row saying Two of Swords needs a document.

Use current row labels when visible.

### Required Document

A document required by package/workflow context.

### Optional Document

A document that can be collected but may not block the workflow.

### Additional Request

A document-specific merchant-facing follow-up request.

Additional Requests are not generic application-task requests.

Use Additional Requests for:
- Asking the merchant/applicant for another file.
- Post-submission document follow-up.
- Merchant-facing document-only follow-up when visible.

### Internal Document

An internal-only supporting file.

Internal Documents are not merchant-facing document requests.

### Supporting Document

A supporting/internal file used by Two of Swords for review, processor correspondence, notes, or internal evidence.

### Safe Display Filename

A safe filename value from page context or read model.

The Assistant may mention filenames/file rows when visible or returned by a safe read model/tool.

Do not invent filenames. Do not expose raw storage paths, storage keys, raw document contents, or file payloads.

## Documents List

The Documents list is the document operations queue.

It may expose:
- Search by merchant, email, document type, or application ID.
- Status filters such as Not requested, Requested, Partially received, Uploaded, and Supporting docs only.
- Requirement filters such as Required, Optional, Additional Requests, and Supporting.
- Source filters such as Individual packet, Reusable online form, and Manual/internal.
- Owner filters.
- Copy link when visible.
- Download all when visible.
- Open workspace/detail actions.

Use exact page labels when visible.

## Documents Workspace

The Documents workspace may expose tabs:
- All Requests.
- Additional Requests.
- Internal Documents.
- Activity.

Use exact tab labels from page context.

### All Requests

Use for overall requested document state.

### Additional Requests

Use for merchant-facing follow-up document requests after or beyond the initial package request set.

### Internal Documents

Use for internal-only supporting files.

### Activity

Use for document request/upload/link/activity history when visible.

## Public Document Upload Links

A document-only upload link is for uploading requested documents.

Do not describe it as completing the full Application unless current context explicitly says the link is a full application/packet completion link.

A document-only upload route should not expose:
- Internal notes.
- Internal Documents.
- Internal activity.
- Storage keys.
- Full Application review data.

## Document Request Completed Operational Notification

The Document Request Completed operational email is sent when the merchant clicks final Submit documents for an active public document request round.

Uploading files records uploads but does not by itself send the completed-document-request notification.

The notification is document-request-round-scoped:
- One Application can have multiple request rounds over time.
- Each successful round can send one completion email.

Notifications go to the configured internal recipient. For current Two of Swords production context, this is `partners@example.invalid`.

The assigned agent/internal assignee is Cc'd when an assignee email is available and is not already a primary recipient.

Email links should point to authenticated internal Two of Swords Documents workspace URLs.

Do not include sensitive values, document filenames, raw document links, public tokens, storage paths, raw file contents, raw autosave JSON, or raw draft JSON in notification examples.

Do not imply customer-facing emails, Slack, retry/background jobs, a generic event system, or new notification types.

## Merchant-Facing Loop

When documents affect the merchant/applicant:

1. Internal user creates or manages the document request in Documents.
2. Merchant/applicant uses the upload link or public document step.
3. Uploaded files appear back in Two of Swords as document rows/file records.
4. Final Submit documents completes the active public document request round.
5. Internal user reviews/downloads/manages next actions from Documents.

Use this loop when it clarifies what happens next.

## Coaching Examples

### "They forgot their bank statement. What do I do?"

Route to Documents. Tell the user to look for the relevant document collection and Additional Requests or the visible document request action.

### "Can I download all files?"

Mention Download all only if visible in page context or returned by a tool. Otherwise route to the Documents workspace and tell the user to look for Download all.

### "What files are uploaded?"

Use visible file rows or safe read-model filenames. If filenames are not available, answer with counts/statuses and route to Documents for file-level review.

### "Should I ask for another document from Application detail?"

If the current Application page only shows document summary/context, route to Documents. If the exact request action is visible on the current page, use the visible action label.
