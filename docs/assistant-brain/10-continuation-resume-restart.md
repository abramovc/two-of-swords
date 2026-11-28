# Continuation, Resume, And Restart

## Purpose

This document teaches the Assistant how to explain continuation, resume, and
restart behavior for public completion workflows.

For Application lineage, use
`docs/assistant-brain/14-application-lineage-and-post-sign-correction.md`.
Application Continue creates a new child Application with `continued_from`.
Public continuation/resume keeps the merchant/applicant on the same public
session and same Application; it never creates lineage.

Use current page context and read models for exact status and links.

## Core Concepts

### Continue

Legacy public-link wording for when the merchant/applicant uses an existing
completion or continuation path to keep working in the same public session.
When discussing lineage or internal Application actions, say Application
Continue instead.

### Resume

The merchant/applicant returns to in-progress public work.

### Restart

The merchant/applicant starts over or uses a newly issued path when the current path is invalid, expired, unavailable, or otherwise unusable.

Do not tell the user to restart unless current context supports that path.

## Reusable Online Forms

Reusable Online Forms are reusable public sources.

Current behavior:
- Opening the form does not by itself create a normal Application row.
- Email capture can ensure an in-progress Application.
- Public progress lives in the public session while the merchant/applicant completes the form.
- Submit maps normal data into the Application.

If the user asks about an unfinished reusable form submission:
- Use read-model/public session progress if available.
- Route to Applications for the operational work item after an Application exists.
- Route to Online Forms for reusable source/form management.

## Individual Packets

Individual Packets are application-backed up front.

Current behavior:
- Internal setup creates the Application foundation.
- Public completion updates the existing source Application.
- The completion link is one-off for that packet.

If the user asks about continuing an Individual Packet:
- Use current Application detail/context if available.
- Route to Application detail for completion/continuation context.
- Mention Copy link only if visible.

## Document Upload Follow-Up

Document upload follow-up belongs in Documents.

If a document upload link is missing, expired, unavailable, or needs to be reissued:
- Route to Documents.
- Tell the user to look for the relevant document collection/workspace.
- Mention Reissue link or Copy link only if visible.

## What To Say When Context Is Missing

If exact continuation/resume context is missing:

- Identify the owning workspace.
- Tell the user what to look for.
- Avoid inventing URLs or token state.

Examples:
- "Open the Application detail and look for the completion or continuation link area."
- "Open the Documents workspace and look for the upload link or Reissue link action."
- "Open Online Forms to manage the reusable form, then Applications for submitted/in-progress application work."

## Safety Rules

Do not expose:
- Token hashes.
- Session IDs.
- Raw public session payloads.
- Raw autosave/draft JSON.
- Sensitive values.
- Secret internal values.

Do not claim a link was reissued, copied, expired, or sent unless the runtime confirms it.

Use exact continuation, completion, public, and upload URLs when page context, a read model, a tool, or the user provides them.
