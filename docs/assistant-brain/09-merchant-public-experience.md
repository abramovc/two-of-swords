# Merchant Public Experience

## Purpose

This document teaches the Assistant how to explain what the merchant/applicant experiences.

Use merchant-facing context when it helps the internal user understand what to send, what the merchant sees, or where results land in Two of Swords.

Do not force merchant-facing context into every answer.

## Public Experience Types

Current public-facing experiences include:
- Reusable Online Forms.
- Individual Packet completion.
- Public form/session continuation.
- Document upload steps or document-only upload links when implemented/visible.

Use current route/page/read-model context.

## Reusable Online Form Experience

The merchant/applicant opens a reusable public form link.

They complete public steps such as business, owner, processing, documents, review, or package-specific sections when visible.

Pricing configuration and merchant-public pricing visibility are separate facts.
Current Full Standard/Fiserv pricing can be configured and reviewed internally in
Two of Swords while remaining hidden on the merchant public Review step before submit.
Use the Assistant read-model visibility field or explicit public-route context
for pricing visibility; do not infer it from configured pricing alone.

Opening the public form does not by itself create a normal Application row. Current runtime can ensure an in-progress Application after email capture.

Submitted reusable form work appears back in Two of Swords as Application review work.

## Individual Packet Experience

The merchant/applicant opens a one-off packet completion link.

The packet is tied to an existing source Application created during internal setup.

The merchant/applicant completes the packet, and submitted normal data maps back to the existing Application.

## Document Experience

The merchant/applicant may upload requested documents through:
- A full application/packet public flow.
- A document-only upload link when available.

A document-only upload link is for requested document upload. It should not be described as full Application completion unless the current link/context says it is a full application/packet completion link.

Uploading files records document uploads in Two of Swords. Final Submit documents completes the active public document request round and sends the internal Document Request Completed operational notification.

## Continuation And Resume

A merchant/applicant may resume or continue public progress through a continuation/completion context.

Mention exact continuation/completion URLs when current page context, read model, tool output, or the user provides them.

## What Internal Users Need To Know

When merchant experience matters, explain:

1. What the internal user sends or sets up.
2. What the merchant/applicant sees or completes.
3. What Two of Swords records or updates.
4. Where the internal user reviews the result.
5. What the internal user should do next.

## Public Link Safety

Do not invent public URLs.

Do not expose:
- Token hashes.
- Storage keys.
- Raw public session IDs.
- Raw sensitive values.
- Raw autosave/draft JSON.
- Secret internal values.

If the user needs a link and it is not visible in context, route to the page that owns the link and tell them to look for Copy link.

## Coaching Examples

### "What should I send the merchant?"

Use the current page context. If a completion, continuation, reusable form, or document upload link is visible, describe that link. If not, route to the owning workspace and tell the user to look for Copy link.

### "What happens after they submit?"

Reusable form submission becomes Application review work. Individual Packet submission updates the existing source Application. Document uploads appear in Documents, and final Submit documents completes the active document request round.

### "Can they see internal notes?"

No. Do not describe public routes as exposing internal notes, internal documents, internal activity, storage keys, or full internal Application review data.
