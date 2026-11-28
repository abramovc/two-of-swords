# Auth model

Authentication establishes authentication as application infrastructure for
internal two-of-swords users.

## Current model

- Clerk owns identity, login, sessions, and auth UI.
- Internal admins and agents use Clerk accounts.
- The `/dashboard` route is protected and requires a signed-in Clerk session.
- Public marketing or landing routes remain public.
- Merchant and applicant users do not get application accounts yet.
- Internal user app access also requires local Neon user and membership rows;
  use the [Internal User Provisioning](internal-user-provisioning.md) runbook for
  the current manual process.

## Recent first-factor assurance

Sensitive Data Reveal uses a narrow Clerk recent-authentication contract. The
server may record the assurance label `clerk_recent_first_factor` only when the
request has an authenticated Clerk session and Clerk's signed
`factorVerificationAge[0]` value is a valid, nonnegative integer strictly less
than 10 whole minutes. Missing, malformed, negative, or 10-minute-and-older
values fail closed.

A session that already satisfies this rule, including a newly authenticated
Google-backed Clerk session, does not require a redundant challenge. When the
first-factor age is stale, the client intentionally selects the exact verified
email-code factor configured for the authorized operator, completes Clerk's
first-factor email-code verification, and requests a fresh session token with
cache bypass before retrying the server boundary. It must not fall back to a
different email, password, phone, MFA, or another strategy.

This contract is recent first-factor assurance, not MFA and not server-side
proof that the recent factor used `email_code`. It does not use Clerk's
`auth.has({ reverification: ... })` convenience policy, an application-owned
timer, or `reverification_id`. Before an operator receives the Sensitive Data
Reveal capability, their actual Clerk identity must be checked for the
authorized user's expected verified email and eligible `email_code` factor.

## Sensitive Data Reveal authorization

Two of Swords owns a narrow database-backed authorization boundary for Sensitive
Data Reveal. The `can_reveal_sensitive_data` capability belongs to an
organization membership, defaults false, and is independent of membership role.
`admin` alone is insufficient. At release time the server also requires the
membership to be active, rechecks normal Application authorization and
eligibility, and requires the dedicated sensitive-access audit to commit before
returning raw values.

This capability is not generalized RBAC. It does not grant broader Application
access, public-link access, support impersonation, or authority to bypass the
recent-first-factor contract.

## Later model

- Merchants will later use secure hosted links and/or OTP flows.
- The two-of-swords database may later own broader business permissions; today it
  owns the narrow Sensitive Data Reveal membership capability described above.
- The two-of-swords database will later own merchant and application ownership.
- The two-of-swords database will later own support access controls.
- Broader audit logging remains later work; today Two of Swords owns the dedicated
  Sensitive Data Reveal security audit.
- View-as-org or impersonation can be added later if explicitly scoped.

## Guardrails

- Do not implement merchant login in this auth layer.
- Do not implement API keys in this auth layer.
- Do not implement impersonation yet.
- Do not implement detailed RBAC yet.
- Do not add database schema for auth in this issue.
