# Current scope

The current scope is Two of Swords's merchant application/intake MVP for signed-in
internal users plus scoped public completion routes. It is deliberately narrower
than a full merchant portal, signing platform, processor workflow, or
underwriting system.

## In scope now

- Clerk authentication for internal admins and agents.
- Server-side local user and default organization bootstrap.
- Organization-scoped application and merchant records.
- Internal application creation, list, and draft detail pages.
- Merchant intake field expansion.
- Editable pricing inputs for internal preparation.
- Document and PDF packet foundation.
- Reusable public forms at `/forms/[slug]`.
- Individual packet completion at `/forms/packet/[token]`.
- Public submission sessions with autosave and submit behavior.
- Application-backed individual Standard/Fiserv packets.
- Current operational Application Submitted and Document Request Completed
  email flows.
- Supported one-signer Full Standard Review/Pricing, immutable freeze, accepted
  execution, durable signed submission, authoritative finalization, internal
  artifact access, and protected same-browser merchant signed-PDF download.
- Operational checks for type safety, linting, build health, errors, and
  anonymous product usage.

## Near-term, but not all implemented yet

- A fuller internal merchant intake workflow.
- Broader pricing, packet, and document polish beyond the implemented
  foundations.
- Multi-signer and broader signing-path generalization.
- Completed-copy email, generalized return-later access, recovery/reissue UX,
  and broader notification policy.

## Out of scope for now

- Merchant login.
- API keys.
- Impersonation or view-as-user workflows.
- Advanced RBAC.
- Underwriting, risk scoring, or automated decisioning.
- Payment disbursement or funding workflows.
- Processor submission or boarding automation.
- Public merchant workspace or merchant login.
- Public access to internal application, merchant, or packet-builder routes.

Current public merchant access must stay limited to scoped public form/session
routes. Internal routes must remain protected.

Use [First Usable Packet Data Lifecycle](first-usable-packet-data-lifecycle.md)
for current Application/session ownership and
[Public Link Contracts](public-link-contracts.md) for current public route
families.
