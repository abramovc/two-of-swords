# Project overview

Two of Swords is a merchant application and intake platform for agents and internal
users. The `two-of-swords` repository contains the current implementation. The
near-term goal is to help internal teams create, review, and prepare merchant
application packets with less manual handoff.

The MVP should stay centered on intake infrastructure:

- Internal authentication and protected app access.
- Local users, organizations, and memberships.
- Merchant and application records.
- Merchant intake fields and internal draft editing.
- Editable pricing inputs.
- A document/PDF packet foundation.
- Scoped public completion routes for reusable forms and individual packet
  completion.
- A supported one-signer Full Standard journey through Review/Pricing, freeze,
  accepted execution, durable submission, authoritative finalization, and
  protected same-browser merchant signed-PDF download. Broader completed-copy
  delivery/recovery and signing generalization remain separately scoped.

The current product direction is not underwriting. The app can collect and
organize application information, but underwriting decisions, risk scoring,
payment disbursement, and downstream funding operations are outside the MVP.

## Working principles

- Keep the product useful for agents and internal operators first.
- Keep workflows explicit and inspectable.
- Prefer small, reversible changes while core data shapes are still settling.
- Keep external user surfaces limited to explicitly scoped public form/session
  routes.
