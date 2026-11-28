# Implementation Sequence

Status: historical implementation sequence for early packet-builder foundation
work. It is useful for rationale, but it is superseded for current runtime
behavior by [First Usable Packet Data Lifecycle](first-usable-packet-data-lifecycle.md),
the committed schema, and current route/action implementations.

This is the accepted working order after the repo/schema review.

1. packet setup model - Define packet setup, package policy, and readiness model.
2. packet builder extraction - Extract packet builder components from `/applications/new`.
3. packet setup persistence - Persist packet setup selections.
4. Business tab - Business tab.
5. Owners tab - Owners tab / Recipient-Signer distinction.
6. Processing tab - Processing tab.
7. Bank tab - Bank tab.
8. Documents tab - Documents tab.
9. Review and Send tab - Review & Send tab.
10. advanced pricing - Advanced package-specific pricing configuration later.
11. Admin Management issues later unless needed to unblock package policy.

## Sequencing Notes

- packet setup model is no-code/modeling first.
- The packet setup model modeling artifact is
  [Packet Setup Model](packet-setup-model.md).
- packet builder extraction is frontend-only cleanup/extraction with no schema or persistence.
- packet builder extraction and later v0-backed UI issues should follow the
  [v0 implementation rules](v0-implementation-rules.md).
- packet setup persistence is blocked until packet setup model defines the persistence shape.
- Schema and persistence issues should follow the
  [database migration process](database-migrations.md).
- Deeper tab work should stay behind the Start page setup model.
- Admin Management issues packet management through assignment administration remain backlog support unless
  needed to unblock package policy decisions.

## Next Product Track

The original next product track was online forms, application sources,
merchant-facing secure completion, public submission sessions, and cross-product
merchant data reuse. Current runtime behavior for that track is now controlled
by [First Usable Packet Data Lifecycle](first-usable-packet-data-lifecycle.md).

Use the historical sequence only with its own status notes. Current behavior is
more specific: reusable public forms start with public submission sessions, but
email capture may ensure an in-progress Application, and individual packets are
Application-backed up front.

## Current Repo Facts

- `/applications/new` now creates scoped reusable forms and Application-backed
  individual Standard/Fiserv packet links through server actions.
- The current schema includes packet setup, recipients, optional application
  pricing, document records, public submission sessions, individual packet
  completion links, and nullable `signatureRequired` setup metadata.
- Internal routes remain protected. Current public access exists only through
  scoped public form/session routes.

## Guardrails

Do not implement processor submission, public merchant workspace access,
underwriting, risk scoring, or decisioning as part of these packet-builder
foundation steps unless separately scoped. Current PDF/artifact foundations and
scoped public completion routes do not by themselves mean full merchant-facing
signing, accepted-signature enforcement, Page 9 behavior, or protected
completed-copy delivery are live.
