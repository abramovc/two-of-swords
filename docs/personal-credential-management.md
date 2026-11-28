# Personal credentials

Active Two of Swords Admin and Standard users open Developer Settings in the ordinary
Production account menu. Test and Production tabs use one modal. Test management
needs no Sandbox account, OTP, invitation or redirect. Production always requires
an explicit active Workspace Admin approval, including for Admin recipients. This
contract supersedes the manager-only restriction for personally owned integrations;
legacy engineer authority remains unchanged. No customer Organizations feature.

## Ownership and actual actors

`partner_principals` identifies a bound Production user by issuer, local UUID and
Clerk subject. It is not a Sandbox login. `partner_personal_integrations` maps that
owner to one environment/issuer-specific caller; caller identity survives all key
operations. Never infer ownership from shared engineer admission or email. The
credential ledger accepts exactly one legacy local actor or explicit Production
principal, and similarly records the actual revoker. Provider `createdBy` is
omitted for a foreign principal, never replaced with a fictional Sandbox user.

The existing 906 ledger remains authoritative. Reservation and dispatch commit
before Clerk creation. Secrets are ephemeral; issuance commits before the only
secret response. Acknowledgment reauthorizes. No recovery reveals a secret;
reconciliation revokes an identified undelivered key before new issuance. A
replacement does not revoke its predecessor. Metadata contains no secrets.

Provisioning reserves stable local identity, commits dispatch, then creates an
empty Clerk organization with private correlation metadata and no human member.
One request may dispatch. Repeated/uncertain requests reconcile that exact marker
through a bounded inventory; zero or multiple matches require review, never a
second create. Only the invocation that won durable dispatch may return its
still-unbound reservation to reserved after a known pre-invocation failure
(including client setup/authorization) or a definitive typed provider rejection. A crash between dispatch and invocation remains uncertain. Do not
reset pending operations on absence alone. Local tenant/binding/caller and ready
state commit together; uncertain local commits are read back on the next request.
Production finalization locks canonical membership before the integration row,
then reads the current grant in that transaction. Approval/disable writers use
the same membership-first order, preventing a newly committed binding from
missing an approval that raced its creation.

## Authorization and lifecycle

Browser POST `/api/developer-settings/credentials` requires the Production session,
exact origin, active bound internal membership and verified identity. Its allowlist
accepts `environment: sandbox|production` and the existing overview/issue/
acknowledge/check/revoke intent. It does not accept a caller, actor, scopes, provider
subject, endpoint or approval from the browser. Test is a label for sandbox.

Production executes locally. Test uses only the configured Sandbox HTTPS origin
and `/api/internal/developer-credentials`. Separate per-direction service secrets
sign purpose, audience, path, timestamp, nonce and exact body. The receiver checks
its environment and commits nonce consumption before external effects. Never
retry an ambiguous create automatically. Sandbox can call only the authenticated
read-only `/api/internal/developer-eligibility` on Production; it cannot approve
Production access. TLS authenticates replies. Do not forward service credentials
through redirects. Do not capture these requests/responses in telemetry.

Current Production membership/ownership is checked on every new personally owned
Sandbox API/partner-browser authorization; no positive eligibility cache or browser
session requirement for machine use. Credential operations recheck at each guarded
phase and before release, including the Production forwarding response. An 8-second
eligibility timeout fails closed; credential forwarding is bounded to 45 seconds.
This adds network latency and makes these Sandbox operations unavailable during
Production eligibility outages. Previously authorized operations may finish.
Independent binding/capability restrictions still apply. Legacy shared integrations
are not suspended merely because a former key creator changes account status.

| Event | Required effect |
| --- | --- |
| Production approval removed | No Production issuance/replacement or new API authorization. Active owner retains metadata, safe check/revoke; no recovery issuance or release. Test unchanged. |
| Two of Swords membership disabled | No owner management; personally owned API access suspended in both environments. Database trigger withdraws Production grant and records disablement. Authorized operator cleanup remains. |
| Explicit reactivation | Restore Test eligibility/otherwise-valid Test keys only. Preserve independent restrictions. |
| Fresh explicit Production approval | Restore otherwise-valid, unexpired, nonrevoked Production keys. |
| Explicit key revocation | Permanent. No reactivation/reapproval revives the key. |

`POST /api/developer-settings/approval` is the minimal Admin operating action:
same-origin JSON `{ "ownerUserId": "<bound Production local UUID>", "approved": true|false }`.
The authenticated actor must currently be Admin; role is checked server-side.
No approval-request workflow or automatic grant exists. The transaction locks
canonical memberships, writes the grant and matching personal Production binding,
and appends actual-actor history. Never call this as an operational test without
explicit authorization. Developer Settings tells an unapproved user to contact
Workspace Admin. Admin status alone has no effect on the recipient's grant.

For authorized operator cleanup, the same credentials route accepts
`cleanupOwnerUserId` only for an active Admin and only overview/check/revoke. It
resolves the target internally, retains the real Admin principal, never provisions
an absent integration or releases a secret, and works for disabled owners. This
is not permission for an operator to obtain a user's secret or broaden scopes.

## Manual Sandbox browser attachment (915; automation is 917)

Under separate provider/database provisioning authority:

1. Resolve the exact existing owner tuple and sandbox personal integration/caller.
   Read back its binding and Clerk organization. Record existing test Application
   IDs/counts in sanitized evidence. If ownership is missing/conflicting, stop;
   never claim a shared engineer integration automatically.
2. Verify the intended person's Production identity and Sandbox verified identity
   through provider authority plus the operator's approved mapping. Email alone
   is not an ownership grant. Create/invite a Sandbox browser user only if needed
   and authorized; do not create another organization, tenant or caller.
3. Attach that Sandbox user as `org:member` to the existing Clerk organization.
   Bind its own environment-local `users` row and enabled engineer admission to
   the existing binding. Do not put the Production subject into that login row.
   The existing admission is the explicit browser-identity-to-integration mapping.
4. Open the existing `/partner-access/<caller>` with the Sandbox session; inspect
   the original test Applications. Verify a foreign caller is denied. Repeat after
   key revocation: visibility follows admission/ownership, not key possession.
5. Disable the Production owner and prove the personal browser/API guard denies;
   preserve explicit operator inspection authority. Restore only the authorized
   synthetic fixture state. Retain original caller/Application identities.

Manual browser admission does not confer key management via the old manager route
on personal callers. Key management stays in Production. 917 owns automatic
verified-email/OTP admission; 916 owns presentation parity.
