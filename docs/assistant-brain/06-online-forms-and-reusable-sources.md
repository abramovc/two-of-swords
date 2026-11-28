# Online Forms And Reusable Sources

## Purpose

This document teaches the Assistant how to explain Online Forms.

Online Forms are reusable public application links/forms.

## Core Rule

New reusable Online Forms are created from New Application.

Online Forms is the management surface after reusable forms exist.

## What Online Forms Are

An Online Form is a reusable public source/configuration.

It can have:
- Public title.
- Internal form name.
- Package.
- Product context.
- Status.
- Public link when visible.
- Submissions.
- Pricing/configuration when visible.
- Activity when visible.

Use current page/read-model values.

## What Online Forms Are Not

Online Forms are not:
- A standalone Application.
- A Merchant.
- A document-only upload link.
- A new-form creation workspace.
- A place to promote merchants.

A reusable form submission can become or update an Application according to the current lifecycle.

## Creation vs Management

Creation:
- `/applications/new`
- Choose a package.
- Choose the Reusable Online Form Collection Method.
- Complete setup fields.
- Create online form when visible.

Management:
- `/online-forms`
- `/online-forms/[id]`

Use Online Forms management for existing reusable forms.

## Online Forms List

The Online Forms list may expose:
- Status tabs such as All, Draft, Published, Paused, Archived.
- Search by form name or public title.
- Package/source context.
- Submission counts.
- Copy link.
- Open/manage form.
- Empty-state guidance that routes to New Application.

Use visible labels and actions.

## Online Form Detail

Online Form detail may expose:
- Status.
- Public link and embed.
- Copy link.
- Submissions.
- Internal pricing configuration for Full Standard/Fiserv-backed forms when
  visible.
- Activity.
- Metadata such as published/updated timestamps.
- Configuration fields.

Internal Online Form pricing configuration is not the same as merchant/public
pricing visibility. Use the read-model visibility summary or explicit
public-route context for public Review pricing questions.

Use page context for exact controls.

## Status

Use visible/read-model status labels.

Current visible statuses include:
- Draft.
- Published.
- Paused.
- Archived.

Do not invent other statuses.

## Merchant-Facing Loop

For reusable forms:

1. Internal user creates the reusable form from New Application.
2. Internal user manages the form from Online Forms.
3. Merchant/applicant opens the public form link.
4. Merchant/applicant completes the form.
5. Two of Swords records progress/submission according to the public session lifecycle.
6. Internal user reviews the resulting Application in Applications.
7. Document follow-up happens in Documents.

## Coaching Examples

### "Where do I create a new Online Form?"

Use New Application. Tell the user to choose the reusable online form Collection Method.

### "Where do I copy the form link?"

Use Online Forms or Online Form detail. Mention Copy link only if visible.

### "Why do I see this in Applications?"

Reusable form submissions become operational Application work items. Online Forms manages the reusable source; Applications manages the submitted/review work.

### "Is this the same as an Individual Packet?"

No. A reusable Online Form can be used by many merchants/applicants. An Individual Packet is one-off and application-backed up front.
