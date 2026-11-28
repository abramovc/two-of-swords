# Admin Management

Future admin work should live in a separate project:

Admin Management: Packet Templates, Pricing & Field Library

Admin Management is not part of immediate packet persistence unless explicitly
scoped. It should not block the Internal New Application Packet Builder unless a
specific package policy decision needs it.

## Future Admin Scope

Admin should eventually manage:

- Packet/package definitions.
- Field library.
- Package-required field rules.
- Pricing templates.
- Document requirements.
- Package PDF/document attachments.
- MCC reference list.
- User/agent assignment administration later.

Until that user/agent administration surface exists, internal user access is
handled through the manual [Internal User Provisioning](internal-user-provisioning.md)
runbook.

## Current Linear Issues

- packet management - Define packet/package management model.
- field library - Define field library and package-required rules.
- MCC reference import - Import and manage MCC reference list.
- pricing templates - Define pricing template management.
- document requirements - Define document requirement management.
- PDF attachments - Define package PDF/document attachment management.
- assignment administration - Plan user/agent assignment administration.

## Guardrails

Do not use Admin Management as a shortcut to implement schema, persistence,
packet builder UI, PDF generation, e-sign, public merchant access, boarding
automation, processor submission, underwriting, risk scoring, or decisioning
unless separately scoped.
