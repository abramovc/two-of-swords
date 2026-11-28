# Next steps

This list is intentionally narrow so the next product pass can start from a
clear foundation.

## Product build order

1. Stabilize internal auth, users, organizations, and route protection.
2. Expand applications and merchant intake fields around the real agent
   workflow.
3. Add editable pricing sections for internal preparation.
4. Use [Online Forms Implementation Sequence](online-forms-implementation-sequence.md)
   for the next major track: online forms, application sources,
   merchant-facing secure completion, public submission sessions, and
   cross-product merchant data reuse.
5. Continue signed-packet work from the approved contracts. The supported
   one-signer Full Standard journey now includes Review/Pricing, immutable
   freeze, accepted execution before Submitted, authoritative finalization,
   internal artifact access, and protected same-browser merchant signed-PDF
   download. Multi-signer generalization, completed-copy email, generalized
   return-later recovery/access, and broader notification policy remain
   separately scoped.

## Code-health priorities

- Keep app routes thin and push reusable workflow logic into modules.
- Keep database reads and writes organization-scoped.
- Keep Clerk objects, secrets, database URLs, and unnecessary internal IDs out
  of user-facing output.
- Prefer focused migrations and small UI changes over broad refactors.
- Run `npm run typecheck`, `npm run lint`, and `npm run build` before shipping.

## Deferred areas

- Merchant login.
- API keys.
- Impersonation.
- Advanced RBAC.
- Underwriting or automated decisioning.
- Payment disbursement.
- Public merchant access outside scoped public form/session routes.
