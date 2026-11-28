# Evergreen Online Forms

This is the concept/reference document for evergreen online forms. For the
controlling implementation order across online forms, application sources,
merchant-facing secure completion, public submission sessions, and
cross-product merchant data reuse, use
[Online Forms Implementation Sequence](online-forms-implementation-sequence.md).
For the current MVP sensitive-data posture used by evergreen forms and future
individual packets, use
[Public Form Sensitive Data Posture](public-form-sensitive-data-posture.md).
For current First Usable Packet MVP lifecycle behavior, including the runtime
split between reusable online forms and application-backed individual packets,
use
[First Usable Packet Data Lifecycle](first-usable-packet-data-lifecycle.md).

## 1. Overview

Evergreen online forms are reusable form/source configurations created by an
agent. They sit upstream of Merchant and Product Application records and are
intended for website placement, shareable links, embeds, campaign tracking, and
lead/application intake that may later become a real merchant application.

An evergreen online form is not itself a normal application. Opening one should
not immediately create a normal application row. Current First Usable Packet
runtime still starts with a public submission session, but reusable email
capture can create or ensure an in-progress Application for that session and
submit updates that Application. Do not use older public-session-first language
in this concept doc to override the current lifecycle doc.

This document captures product architecture, UI/UX direction, data-model
thinking, and security boundaries. It does not authorize implementation.

## 2. Product Goal

Agents need a way to:

- Create a reusable online application from familiar packet setup concepts.
- Place the form on their website.
- Send the form as a link.
- Use the form as a PreApplication.
- Later support full merchant processing agreement flows.
- Preserve source attribution and campaign tracking through UTM parameters,
  referrer data, and form/source metadata.

The goal is to extend the current internal packet-builder model without
splitting evergreen forms into a separate product too early. The current
internal packet-builder tab work should keep moving separately.

## 3. Core Distinction

### Individual Merchant Packet

An individual merchant packet is a packet setup for a known merchant or
recipient. It is tied to the agent's current internal packet flow and shows
Recipient / Signer setup when delivery or signature routing is needed.

### Reusable Evergreen Online Form

A reusable evergreen online form is a source/configuration that can be reused
across many visitors. It may produce many public submission sessions over time.
It is not itself a Merchant, Product Application, or normal application row.

Evergreen forms should remain separate because they are reusable sources, while
applications are merchant-specific records. Storing an evergreen form as a
normal application would blur source configuration, visitor sessions, and real
merchant/application state.

## 4. Relationship To Current Packet Builder

Evergreen online forms should eventually be supported from `/applications/new`
as a second packet-use mode.

Shared setup concepts:

- Agent assigns agent.
- Agent chooses packet/package.
- Agent configures pricing.
- Agent chooses packet use mode.

Mode-specific setup:

- Individual merchant packet shows Recipient / Signer.
- Reusable evergreen online form shows reusable online form setup.

Assigned Agent, Packet Package, and Pricing remain shared setup concepts.
Pricing stays on Start.

## 5. Recommended Start Page UX

Recommended Start page order:

1. Assigned Agent.
2. Application Package.
3. Pricing setup.
4. Packet use / delivery mode.
5. Conditional setup panel.

Packet use / delivery mode should appear below Pricing setup and above the
conditional setup panel. It should use two large selectable cards.

### Card: Individual Merchant Packet

Label: Individual merchant packet

Helper copy: Create a packet for a specific merchant or recipient. Use this when
you know who should receive or sign the packet.

Selected behavior: Show Recipient / Signer setup.

### Card: Reusable Online Form

Label: Reusable online form

Helper copy: Create a reusable form link or embed that can collect public
submissions before a merchant/application exists.

Selected behavior: Show online form setup.

The right rail/readiness summary should reflect the selected mode. Individual
mode can summarize Recipient / Signer readiness. Evergreen mode can summarize
form name, package/pricing, publish status, and whether URL/embed output is
ready.

## 6. Evergreen Online Form Setup UI

When Reusable online form is selected, replace the current Recipient / Signer
container with a reusable online form setup container.

Fields and controls:

- Online form name.
- Optional internal description.
- Optional public-facing title.
- UTM parameter builder.
- Generated URL.
- Generated embed script.
- Copy URL.
- Copy embed.
- Future status: Draft / Published / Archived.

The Online form name should be required before a stable URL or embed preview is
generated. Package and pricing changes should be treated as part of the form
configuration and should be snapshotted or versioned before public use.

PreApplication setup can be lighter and lead-capture oriented. CardConnect,
Fiserv, and High Risk setup may eventually require more package-specific fields,
document expectations, processor routing, or signature behavior.

## 7. Conceptual Data Model

This section is conceptual only. It is not implemented and does not authorize
schema work or migrations.

### `online_application_forms`

Conceptual reusable form/source configuration:

- `organizationId`
- `assignedAgentUserId`
- `name`
- `slug`
- `productType`
- `packetPackage`
- `processorTarget` now, or `processorTargets` later if needed.
- Pricing configuration or pricing snapshot.
- `signatureRequired` default.
- Default UTM parameters.
- `status`: draft, published, archived.
- Created/updated timestamps.

### `online_form_sessions`

Conceptual public visitor session:

- `onlineApplicationFormId`
- `status`
- Session token hash.
- Email, nullable initially.
- First name and last name, nullable initially.
- UTM parameters.
- Referrer.
- Embed origin.
- Created and last-seen timestamps.

### Eventual Merchant/Application Source Fields

Resulting applications may later store:

- `sourceType`
- `sourceOnlineFormId`
- `sourceOnlineFormSessionId`
- `sourceOnlineFormNameSnapshot`
- `utmParamsSnapshot`

These fields preserve attribution after a session creates or chains into real
merchant/application records.

## 8. URL, Embed, And UTM Mechanics

URL pattern concept:

- `/forms/{formSlug}`
- `/forms/{formSlug}?utm_source=agent-site&utm_campaign=spring`

The exact public URL pattern remains open.

Embed recommendation:

- Use an iframe-first embed approach.
- Generate a small embed snippet that points to the canonical public form URL.
- Avoid complex script behavior until security, domain, and session boundaries
  are clearer.

UTM mechanics:

- The setup UI should use key/value rows.
- Agents can add and remove rows.
- The generated URL updates when UTM parameters change.
- Submission sessions capture UTM parameters, referrer, and embed origin.
- Resulting merchant/application records can snapshot source and UTM data later.

Future domain allowlist rules may be needed for embedded forms.

## 9. Public Submission Session Lifecycle

Expected lifecycle:

1. Form opened.
2. Anonymous session created.
3. Email captured.
4. Data autosaved.
5. Submitted.
6. Converted or chained later.

A visitor should not need OTP to start. Email should be captured early so the
session can support follow-up, resume, attribution, and later review, but the
initial start should stay low-friction.

## 10. Save/Resume Mechanics

Same-browser resume can be low-friction by using a local session token or
similar session continuity mechanism.

The current MVP decision is Option A, defined in
[Public Form Sensitive Data Posture](public-form-sensitive-data-posture.md):
Bank and Documents do not require OTP before entry, sensitive values must use a
separate protected storage boundary, and saved sensitive values are shown only
as masked summaries.

Email capture enables future magic link or resume flows. OTP or magic link
verification is future Option B work for cross-browser or cross-device
sensitive resume and stronger replacement flows, not a blocker for MVP Bank or
Documents.

## 11. Conversion And Chaining

An evergreen submission can later create or chain into a real Merchant and
Product Application.

PreApplication can be used as an upstream lead/application intake step. After
agent review, it may chain into a full merchant processing agreement for
CardConnect, Fiserv, High Risk, or another future packet/package path.

`processorTarget` should remain optional now. It may become `processorTargets`
later if package policy or routing requires multiple possible targets, but that
should not be overbuilt in the first planning slice.

Agent review/conversion likely sits between public submission and full packet
creation. That review step can decide whether to create a merchant, create a
product application, chain into a full packet, or abandon/archive the session.

## 12. Security And Sensitive Data Boundaries

Principles:

- No OTP to start.
- No OTP before MVP Bank or Documents entry.
- Same-browser/session continuation for MVP.
- Cross-browser or cross-device sensitive resume deferred to future Option B.
- Sensitive values must not be stored in
  `public_submission_sessions.autosaveData`.
- Raw sensitive values are never displayed back after save.

Sensitive areas requiring additional care:

- Bank data.
- SSN.
- DOB.
- Owner/principal personal information.
- Documents.
- Signature steps.

Evergreen online forms and future individual online packets should share the
same merchant-facing completion flow and the same Option A sensitive-data
posture. The source/setup context differs, but sensitive-data storage, masking,
same-browser/session resume, and future Option B verified resume rules should
stay aligned.

## 13. Future Implementation Sequence

Recommended staged sequence:

1. Docs/modeling.
2. Internal UI exploration.
3. Schema design.
4. Internal persistence for online form configs.
5. Public form route shell.
6. Session creation.
7. Email capture.
8. Autosave.
9. Conversion to Merchant/Product Application.
10. Embed support.
11. Analytics/source reporting.

Dependencies:

- Keep current `/applications/new` core tab work moving separately.
- Do not block packet-builder Start, Business, Owners/Recipient-Signer,
  Processing, Bank, Documents, and Review work on evergreen forms.
- Do not build public merchant flows before packet package policy and secure
  merchant form architecture are clearer.

## 14. Open Questions

- What is the exact canonical URL pattern?
- Does form management live under Applications, a new Online Forms nav item, or
  both?
- Should the model use `processorTarget` now and migrate to `processorTargets`
  later?
- Exactly when should Merchant and Product Application records be created?
- How much public form data can be saved before email capture?
- When does verification become required?
- How should abandoned sessions be handled?
- How should default UTM parameters interact with URL-level overrides?
- How should package/pricing changes affect already-published forms?
- What domain allowlist rules are needed for embeds?

## 15. Guardrails

This document does not authorize:

- Code implementation.
- Schema implementation.
- Migrations.
- Public merchant form implementation.
- OTP implementation.
- E-sign.
- PDF generation.
- Processor submission.
- Underwriting.
- Risk scoring.
- Production Send behavior.
