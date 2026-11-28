# Applications API v1 — partner pilot contract

## Status, authority and reviewed base

**Draft intended contract for Product review, not an implemented API or activation
approval.** Documentation tracking: Applications API,
Applications API project in Developer Platform. Repository documentation is the
authoritative specification; Linear and developer documentation should link here.

The website-specific Opportunity assignment default does not become an
Application API default. The contract review includes optional Bank prefill and
reissue restrictions.
Product has settled optional all-or-none Bank prefill, masked merchant display
and replacement, and the reissue restrictions below. This is source inspection,
not an API-prefill or browser execution claim.

Authority: pilot decisions,
API research,
and the subsequent authorized contract/pricing decisions captured below.
Later decisions supersede research suggestions: partner screens are inspection-only;
independent environment login is accepted; Developer Platform owns pilot foundations;
API numeric pricing null/blank means zero; explicit eligible unsigned handoff
reissue is in scope; known PDF pricing omissions are accepted pending Fiserv.

| Boundary | Implemented at reviewed base | Intended API delta |
| --- | --- | --- |
| Application creation | Human creator/Owner/Assignee; Legal Business Name can start a partial Full Standard draft | Machine provenance, optional allocation and durable partner receipt |
| Pricing | Four-model defaults, decimal strings; internal partial-save nulls may block Review | Resolve defaults once; normalize explicitly empty numeric overrides to zero at the API boundary |
| Completion access | Stored recoverable packet URL; current ensure/replay does not renew expired/revoked access | Explicit guarded reissue operation; ordinary recovery remains nonrenewing |
| Protected data | Specialized encrypted stores; restricted human reveal and public masked summaries | Secure API prefill and full authorized retrieval across lifecycle |
| Signing | Owner 1 as sole signer; frozen input, accepted execution and independent finalization | Preserve that lifecycle with truthful machine provenance and no partner signing shortcut |
| Pilot access | Existing tenant/read-action assumptions do not admit this pilot safely | Partner/support admission, isolation, inspection-only screens and environment-local capabilities |

No application code, migration, provider/configuration change, provisioning,
credential issuance, Production write, merge or implementation issue is authorized
by this document. Endpoint names and response shapes below are the proposed v1
wire contract, not existing routes.

## Personal Developer Settings

The [personal credential contract](personal-credential-management.md) governs
active Admin/Standard self-service, Production approval, actual-actor evidence,
current owner eligibility and suspension/reactivation. It supersedes older
manager-only credential restrictions for personally owned callers. Legacy shared
engineer admission remains supported. Test credentials are managed from Production
without a Sandbox login; manual Sandbox browser attachment uses the same caller.

## Scope and authorization

The initial cohort is canonical Full Standard/Fiserv, field contract 3, with the
existing executable Owner 1/sole-signer relationship and signature required.
Other packages, additional signing roles/ceremonies, processor submission and
partner updates to an existing Application are not introduced. Accept all
applicable merchant-entered fields in this cohort, not just Opportunity intake's
four ordinary fields. Accepting a field never manufactures merchant verification,
consent, approval, a Review acknowledgment or a signature.

Use one persistent isolated Sandbox with separate logical partner tenants, plus
separately authorized Production. The deployment, verified Clerk instance/org,
local tenant and stable caller grant determine environment and scope; no request
body/header can select a database, tenant or Production activation. Environment
navigation may require destination login. Do not require different passwords,
compare passwords, synchronize passwords or carry credentials across environments.
Actual sandbox origin/resource binding remains provisioning work, not an existing
fact; examples use reserved `.example` origins.

Every API operation verifies an Organization API key and current local capability.
Bind the backend-issued stable caller identity to its verified subject, tenant and
environment; never use the replaceable key ID as sender identity. Reuse the
caller/grant principles of [Opportunity intake](opportunity-api-intake.md), not
its intake scope, Source or human-default exception. Proposed operation scopes:
`applications:create`, `applications:read`, `applications:handoff:reissue` and
`applications:eligible-users:read`. Read includes authorized sensitive fields and
signed artifacts; these are not separately optional Product entitlements.

One authoritative Two of Swords Production approval governs both credential issuance
and API capability use. It is checked at issuance and through current local
grants on every API request, including recovery. Organization Admin and support
inspection do not confer Production approval authority. Show-once credential
delivery, replacement and revocation remain as settled in API research; no later secret
reveal or staff-delivered secret is introduced. Key revocation does not revoke an
already-issued merchant URL; merchant access is a distinct grant. Local access
disablement must order against API operations; remote revocation cannot promise
to cancel work already authenticated before it occurred.

For the minimum pilot, API record access is the caller's authorized integration
scope in its tenant/environment. Admitted engineers share inspection of their
partner's approved caller set, including machine-created Unassigned records.
Membership, Owner/Assignee identity or a guessed ID alone does not broaden API
scope. Partner UI list/detail, protected inspection and downloads are read-only;
no create/edit/assign/archive/reissue/finalization action follows from UI admission.
Reissue is a distinct API capability. Two of Swords inspection retains the actual
platform actor and explicitly authorized target, without impersonation.
Application access grants no linked Opportunity/Merchant workspace, Notes,
staff directory, search or Assistant access by implication.

Developer Platform owns tenant/Clerk mapping, engineer admission, caller binding,
read/action separation, machine/Unassigned visibility, context isolation and
Two of Swords inspection needed for this pilot. Broader Organization Workspaces rollout
and general organization switching are not prerequisites. Resource isolation,
worker ingress, synthetic seeds and controlled external effects must be proved
before provisioning/activation; preserve ordinary engineering Development/Preview
mapping under [database migrations](database-migrations.md).

## Operations and transport

All paths are relative to the authorized environment's HTTPS origin. JSON requests
use `Content-Type: application/json`; API authentication uses `Authorization:
Bearer <key>`. JSON responses and downloads are private and `Cache-Control:
no-store`. Never put API keys, protected values or merchant tokens in telemetry,
errors or query parameters. The merchant URL's path token remains the existing
explicit public-link exception, not a general permission to log it.

| Method/path | Capability | Result |
| --- | --- | --- |
| `POST /api/v1/applications` | create | Create or recover one logical Application |
| `GET /api/v1/applications/{applicationId}` | read | Current authorized merchant data, resolved pricing, allocation, lifecycle and artifact metadata |
| `GET /api/v1/applications/{applicationId}/status` | read | Safe lifecycle/artifact readiness for polling, without raw protected data or bearer URL |
| `GET /api/v1/applications/{applicationId}/handoff` | read | Recover current handoff state and usable URL; never issue/renew |
| `POST /api/v1/applications/{applicationId}/handoff/reissue` | reissue | Explicitly replace eligible unsigned access, preserving Application data/pricing |
| `GET /api/v1/applications/eligible-users` | eligible-users read | Narrow current Owner/Assignee candidates |
| `GET /api/v1/applications/{applicationId}/artifacts/{artifactVersionId}/{kind}` | read | Authorized immutable `signed_pdf` or `esignature_certificate` bytes |

No PATCH/PUT, deletion, merchant-field update, document-upload API, signing API or
processor-action API is added. Required uploads remain in the merchant journey.
Polling is the initial integration model; obey returned `Retry-After`, back off
on unavailable/rate-limited responses, and stop when the desired durable state is
observed. Webhooks are deferred. Exact capacity limits are a deployment proof
item, not an unlimited-service promise.

## Creation input and merchant fields

| Field | Type and rule |
| --- | --- |
| `requestId` | Required client-generated UUID v4; generated/persisted before first attempt; reusable only for that logical creation |
| `merchantData` | Required object keyed by the canonical field IDs below; `business_legal_name` is the only unconditional required merchant input |
| `pricing.model` | Required enum: `ic_plus`, `flat_rate`, `surcharge`, `cash_discount` |
| `pricing.overrides` | Optional object; omitted/empty object means no overrides; null object is invalid; only selected-model numeric fields, shared Advanced fields and four pricing settings below |
| `ownerUserId`, `assigneeUserId` | Independently optional local user UUIDs; omission or null means Unassigned; blank/malformed/ineligible supplied IDs fail before creation |

Reject unknown envelope/field keys and system-owned facts, including tenant,
environment, creator, status, pricing contract/revision, provenance, recipient
verification, approvals, consent, signatures and artifact/storage identifiers.
Owner/Assignee are internal work responsibilities, not merchant ownership or
signer identity. No implicit user assignment follows from API-key management.

The field-ID inventory and existing validation/conditional semantics are
[`FISERV_V3_FIELD_DEFINITIONS`](../modules/applications/fiserv-v2-field-contract.ts)
and [v3 semantics](../modules/applications/fiserv-v3-field-semantics.ts) at the
reviewed base. The API adapts these canonical IDs, not arbitrary `draftData` paths:

| Wire type/unit | Canonical IDs |
| --- | --- |
| Text strings | `business_legal_name`, `business_dba`, `products_services_sold`, `business_address`, `business_city`, `legal_address`, `legal_city`, `owner_first_name`, `owner_last_name`, `owner_home_address`, `owner_home_city`, `owner_title`, `current_processor`, `bank_name` |
| EIN/SSN digit strings | `business_tax_id`, `owner_ssn`; retain leading zeros, existing field-specific validation/storage classification |
| Date strings | `business_start_date`, `owner_date_of_birth`; calendar date `YYYY-MM-DD`, existing date validation |
| Email/phone/URL strings | `business_email`, `owner_email`; `business_phone`, `owner_phone`; `business_website` respectively |
| State/ZIP strings | `state_filed`, `business_state`, `legal_state`, `owner_home_state`; `business_zip`, `legal_zip`, `owner_home_zip` respectively |
| Enumerated strings | `business_industry`, `company_structure`, `has_additional_owners_25_pct`, `billing_address_source`, `card_acceptance_method`, `transaction_to_delivery_timeframe`, `refund_policy_type`, `bank_account_type`; use the v3 catalogue's option values, not display-label aliases |
| JSON booleans | `legal_address_same_as_business`, `currently_processing_credit_cards`; false is a value, never absence |
| Decimal strings, percent | `owner_ownership_pct` |
| Decimal strings, currency | `processing_average_ticket`, `gross_monthly_sales_volume`, `highest_ticket_amount` |
| Protected digit strings | `bank_routing_number`, `bank_account_number`; existing ABA checksum and account-number validation |

The singular `owner_*` fields describe current Owner 1. Do not accept invented
owner arrays, arbitrary guarantors or derived `sale_transaction_method` values;
the existing v3 card-acceptance rule owns that derivation. Preserve additional-owner
disclosure as an answer without promising additional signer execution.

Trim/normalize supplied merchant values through their existing field semantics;
do not globally apply pricing's empty-to-zero rule. Optional missing/null/blank
ordinary answers mean absent; false and valid zero remain answers. Invalid
nonblank values fail, even when lossy normalization would otherwise erase them.
Partial data does not trigger every completion-required field at creation.
Existing dependent validation still applies: supplying
`currently_processing_credit_cards: true` requires a valid `current_processor`;
legal-address and card-acceptance normalization retain their existing rules.
Merchant completion later enforces applicable completeness.

Protected Owner DOB and SSN can be independently omitted or supplied. **Bank
prefill is optional and all-or-none**, an explicit exception to independent
partial merchant fields. Omit all four keys, or supply all four valid values:
`bank_name`, `bank_account_type`, `bank_routing_number`, `bank_account_number`.
If any Bank key is present, missing, null, empty, whitespace-only or invalid
members produce field-specific `422 validation_failed` errors before creation.
Even all four null/blank values are not equivalent to omitting the group. Do not
default a missing account type, silently drop partial input, store raw values in
draft JSON or invent placeholder Bank values. Apply existing Bank normalization,
account-type, routing-checksum and account-number validation. The merchant can
supply an omitted group later. The existing merchant form's account-number
confirmation is a UI entry check, not a fifth API Bank field.

API prefill must establish authoritative protected-record lineage before first
merchant open without falsely recording that the merchant opened, verified,
reviewed or signed. Raw DOB/SSN/bank values go only through protected validation
and encrypted stores, never ordinary Application/session JSON or plaintext retry
receipts. Existing human/public adapters cannot simply be called with a fabricated
human/session. Machine provenance and the compatible pre-open authority are
implementation prerequisites. Public saved-value display remains masked; complete
prefill skips entry only where existing rules permit. Documents, Review, consent
and signature remain required.

### Merchant Bank display and replacement

**Existing behavior, verified by source inspection:** an authoritative saved Bank
record can satisfy the Bank step without re-entry. The
[packet page](../app/forms/packet/[token]/page.tsx) obtains the effective session's
masked metadata through
[`getCurrentPublicSubmissionBankSummaryForSlug`](../modules/online-forms/queries.ts),
not decrypted numbers. The [Bank component](../components/online-forms/public-form-bank-step.tsx)
shows bank name, account type and account ending; the
[editable Review](../components/online-forms/public-form-review-step.tsx) and
[signed Review projection](../modules/online-forms/fiserv-signed-review.ts) also
show routing ending when available. No full saved routing/account-number reveal
or raw rehydration is added. Full authorized partner API retrieval is unchanged.

Editable Review already has a Bank Change action. Replace bank account starts
with empty name/routing/account/confirmation inputs and a fresh checking-type
default, not saved values. The entire valid group must be entered from scratch,
including the existing UI account-number confirmation. The old record remains
until a valid replacement succeeds. The [public Bank action](../modules/online-forms/actions.ts)
checks session/lineage, prior Business/Owner/Processing completeness and Bank
validation; the [guarded Bank writer](../modules/online-forms/bank-account-records.ts)
replaces the encrypted group and masked summary together under current Application
write authority. This is merchant replacement while intake is editable, not a
partner update endpoint or permission to bypass signing locks.

The [packet shell](../components/online-forms/public-form-packet-shell.tsx) treats
the summary as saved Bank data and can advance past entry to remaining steps and
editable Review. The subsequent [signing journey](../components/online-forms/fiserv-signed-review-journey.tsx)
is display-only; [base-route resolution](../modules/online-forms/fiserv-signed-review-base-route.ts)
redirects there when active signing input or accepted execution exists. Replacement
is not promised at every unsigned stage, and frozen-input reopening is not added.
Preserve the existing editable-review/replacement opportunity before freeze;
complete prefill must not bypass it. Keep general Review/consent/signing requirements
and the existing account-number entry check; add no Bank checkbox or acknowledgment.

**Future implementation gap:** there is no API/protected-record initialization
path today. Bank rows and summary lookup are public-session-bound, while the
merchant save action assumes prior intake steps are complete. The API adapter
must initialize encrypted data, masked summary and authoritative Application/session
lineage without fabricating merchant-open/completion facts, resolve it on first
open/resume and preserve it through eligible reissue. Reuse existing display and
guarded replacement controls. If adapter routing skips editable Review, retain
that existing entry/replacement path rather than add a reveal or confirmation
flow. A client-supplied summary is not authority. Real API-prefill integration
proof remains future work; no merchant UI redesign is justified by this inspection.

## Pricing resolution and API-only normalization

Use `fiserv_v3` / `four_model_v1` on new API creations. The server resolves the
selected model's configured defaults **once**, overlays only explicitly supplied
allowed overrides and persists the resulting pricing snapshot. Historical
revision-less records retain their historical semantics; no read/replay upgrades
them. `custom` is the existing storage mode, not a fifth business pricing model.

For numeric pricing overrides only:

1. Omitted key retains the resolved default, including an optional null default.
2. Explicit null, empty string or whitespace-only string becomes decimal string
   `"0"`. This intentionally differs from current internal partial-save behavior.
3. Trim decimal strings and prefix a leading decimal point (`" .1250 "` becomes
   `"0.1250"`). Preserve decimal-string precision; never round through binary
   floating point. `"0"` and `"0.00"` remain valid values.
4. Reject JSON numbers/booleans/objects/arrays and malformed numeric text, including
   `-1`, `1e2`, `NaN`, `Infinity`, `$0.10`, `3%` and comma-formatted numbers, using
   existing pricing validation. Add no floor, ceiling or cross-field rate rule.
5. Validate resolved pricing and existing merchant disclosure readiness before
   durable creation. Do not globally change the editor, public form or validator's
   existing null/blank semantics to achieve API normalization.

All numeric rows below accept string zero. Core rows are required by existing
signed Review; Advanced rows are optional but must be valid when populated.
User-facing labels are shown; shared canonical keys are preserved.

| Core key | IC Plus label / Flat Rate label | Unit | IC Plus default | Flat Rate default |
| --- | --- | --- | --- | --- |
| `authorization_fee` | Authorization Fee | currency | `"0.10"` | `"0.10"` |
| `transaction_fee` | Transaction Fee | currency | `"0.10"` | `"0.10"` |
| `visa_qualified` | Visa Discount / Visa Qualified | percent | `"0.50"` | `"2.75"` |
| `mastercard_qualified` | Mastercard Discount / Mastercard Qualified | percent | `"0.50"` | `"2.75"` |
| `discover_qualified` | Discover Discount / Discover Qualified | percent | `"0.50"` | `"2.75"` |
| `amex_qualified` | Amex Discount / Amex Qualified | percent | `"0.50"` | `"3.50"` |

| Core key | Surcharge / Cash Discount label | Unit | Surcharge default | Cash Discount default |
| --- | --- | --- | --- | --- |
| `credit_card_surcharge` | Credit Card Surcharge | percent | `"3"` | `"4"` |
| `credit_card_discount_fee` | Credit Card Discount Fee | percent | `"3"` | `"4"` |
| `credit_card_per_transaction_fee` | Credit Card Per Transaction Fee | currency | `"0.10"` | `"0.10"` |
| `debit_card_discount_fee` | Debit Card Discount Fee | percent | `"1.50"` | `"1.50"` |
| `debit_card_transaction_fee` | Debit Card Transaction Fee | currency | `"0.10"` | `"0.10"` |

| Advanced key (all models, currency) | Label | Default |
| --- | --- | --- |
| `batch_fee` | Batch Fee | `"0.30"` |
| `avs` | AVS | `"0.05"` |
| `voice_auth` | Voice Auth | `"1.00"` |
| `application_fee` | Application Fee | `"0"` |
| `statement_fee` | Statement Fee | `"5.00"` |
| `minimum_fee` | Minimum Fee | `"25.00"` |
| `pci_program_cost` | PCI Program Monthly | `"7.00"` |
| `etf` | ETF | `"375.00"` |
| `chargeback_retrieval_fee` | Chargeback & Retrieval Fee | `"25.00"` |
| `gateway_setup` | Gateway Setup | null |
| `gateway_monthly` | Gateway Monthly | `"10.00"` |
| `gateway_transaction` | Gateway Transaction | `"0.10"` |
| `wireless_activation_fee` | Wireless Activation Fee | null |
| `wireless_fee_monthly` | Wireless Fee Monthly | null |

The allowed nonnumeric settings keep their own validation. `discount_method`
accepts `monthly|daily` (default monthly for IC Plus/Flat Rate, daily otherwise);
`pin_debit` and `accept_ebt` accept `yes|no` (defaults yes and no). Explicit
null/blank/invalid values for these enums fail. `dns_number` is optional trimmed
text, default null, preserving leading zeros; null/blank becomes null, not zero.
DNS is shown conditionally for EBT in the current UI, but existing validation
does not require it when EBT is yes. These four settings are not merchant-disclosed
pricing rows. `fiservSetup.adminDefaults`, equipment, internal costs and generated
field-label metadata are not additional caller-editable pricing keys.

With no overrides, the selected core column + shared Advanced table + settings
defaults is the complete resolved input. All four pass the current pricing
disclosure gate: six core rows for IC Plus/Flat Rate, five for Surcharge/Cash
Discount, eleven populated Advanced rows for each. The three optional nulls do
not block signing. Known PDF pricing-field omissions are accepted for this API;
do not substitute models, block the API or claim complete PDF mapping. The wider
PDF update remains separate pending Fiserv.

## Creation examples and response

Minimal request (fictional merchant; all IDs below are illustrative):

```json
{
  "requestId": "6de50264-993b-4ac3-9232-1b8ca6d784c1",
  "merchantData": { "business_legal_name": "Sandbox Cedar Shop LLC" },
  "pricing": { "model": "ic_plus" }
}
```

Partial merchant prefill and pricing override:

```json
{
  "requestId": "09a18e23-e682-4a86-b450-e2aa23125ee3",
  "merchantData": {
    "business_legal_name": "Sandbox Cedar Shop LLC",
    "business_email": "merchant@example.test",
    "owner_first_name": "Alex",
    "owner_last_name": "Example",
    "owner_email": "signer@example.test",
    "owner_date_of_birth": "1990-01-02",
    "currently_processing_credit_cards": false
  },
  "pricing": {
    "model": "surcharge",
    "overrides": {
      "credit_card_per_transaction_fee": " .1250 ",
      "debit_card_discount_fee": null,
      "batch_fee": " ",
      "gateway_setup": "0.00"
    }
  },
  "ownerUserId": null,
  "assigneeUserId": "fc2b124d-1842-4f11-9e87-903ce77dddb2"
}
```

This resolves `credit_card_per_transaction_fee` to `"0.1250"`,
`debit_card_discount_fee` and `batch_fee` to `"0"`, and `gateway_setup` to
`"0.00"`. Omitted `credit_card_surcharge`/`credit_card_discount_fee` stay `"3"`,
`debit_card_transaction_fee` stays `"0.10"`; other defaults remain unchanged.
An explicit null `transaction_fee` would similarly become `"0"` for IC Plus/Flat
Rate. Null/blank optional Advanced overrides become zero too, even where the
configured default is null. DOB alone does not require SSN at creation.

`201 Created` only after Application, requested data/protected data, setup,
pricing, retry receipt and initial handoff are durable and coherent:

```json
{
  "requestId": "6de50264-993b-4ac3-9232-1b8ca6d784c1",
  "applicationId": "b5179bc5-4fa8-4f7d-8c05-5220842d3f20",
  "disposition": "created",
  "status": "draft",
  "handoff": {
    "id": "71a6b94b-e538-494f-a7cb-e61dbe9a9871",
    "state": "active",
    "url": "https://sandbox.example.test/forms/packet/illustrative-token",
    "issuedAt": "2026-10-26T20:00:00Z",
    "expiresAt": "2026-11-25T20:00:00Z",
    "purpose": "completion_or_signing"
  }
}
```

An equivalent retry returns `200`, `disposition: recovered`, the same Application
and the **current** status/handoff projection. This is identity recovery, not a
byte-for-byte cached response. API-provided signer details remain unverified
prefill; no email delivery or processor effect is implied by creation.

## Creation retry identity and uncertain outcomes

Durable uniqueness is `(environment, tenant, stable caller, requestId)`. Replacing
a key keeps that identity; using a different stable caller is a different sender.
The server must not let credential replacement accidentally mint a new caller.
The request ID is not a merchant Resume credential or an authorization grant.

Persist the normalized **original creation intent** and its normalization version
separately from mutable merchant data, together with the once-resolved pricing.
Compare model, supplied normalized merchant answers, supplied pricing override
intent, and independent allocation IDs. Object key order is irrelevant. UUIDs
normalize to canonical form. Ordinary absent/null/blank answers compare as absent;
optional allocation omission/null compare as Unassigned. Numeric pricing
null/blank compares as explicit zero; omitted override remains a distinct intent
from explicit zero/default. Decimal equality for receipt comparison removes
insignificant leading/trailing zeros using string arithmetic, without rounding
or changing the persisted first accepted precision. Thus `".10"` and `"0.100"`
are equivalent; defaults omitted versus explicitly requested are distinguishable.

Never compare against merchant-edited answers, reassigned users, current pricing
or newly configured defaults. An authorized recovery does not revalidate current
assignment eligibility as a new creation or overwrite original allocation.
Compare protected intent through a versioned keyed digest or encrypted protected
receipt material; no plaintext raw request, low-entropy unkeyed hash or generic
JSON copy. Retain the ability to compare after encryption/digest key maintenance.

Concurrent equivalent attempts have one durable winner and one Application;
changed intent with the same identity returns `409 request_conflict`, without
values or the differing sensitive content. Validate a new request and supplied
allocation IDs before creation. Reject deterministic input failures without
creating an Application. Lock/recheck current grants and eligible memberships at
the durable boundary, not just at discovery time.

Prefer one atomic durable creation boundary. If orchestration must span commits,
the same receipt owns every phase: pending setup, protected storage or URL work
must not leave a second create path, expose incomplete state as success, or
silently drop accepted input. A failure/timeout is not proof of rollback. Reconcile
persisted state; continue only missing eligible phases against the same Application.
Return `503 operation_unconfirmed` with `retryable: true` when success cannot yet
be established; include Application identity only when durably known and currently
authorized. Retry the original request ID/payload, never generate another ID to
resolve an ambiguous outcome. No compensating deletion of the original receipt.

Recovering a completed create after merchant signing, archive, link expiry or
revocation acknowledges the same Application and current access state; it performs
no new issuance. Do not forget receipts on a short timeout or reuse them after
cleanup. Retain a non-reusable identity/tombstone wherever retention removes data;
data-retention policy cannot silently turn an old retry into new work. Deliberate
new Applications require a new request ID, not a changed payload on the old ID.

## Handoff recovery and explicit reissue

Every issued grant has the existing **30-day** lifetime from issuance. Recover the
stored token-bearing `public_path` under current authorization; the hash alone is
not a recoverable URL. Do not log/expose that path in safe status/activity output.

| Current state | Recovery behavior |
| --- | --- |
| Active unsigned grant | Same URL/expiry, including after first merchant open; no second grant |
| Expired or explicitly revoked | State `expired`/`revoked`, `url: null`; Application identity remains recoverable |
| Signing accepted | `purpose: confirmation`, never another ceremony; return URL only if independently still usable for existing confirmation behavior |
| Missing/pending grant after uncertain create | State `pending`, no fabricated URL; only the guarded create-recovery path may complete missing initial issuance |
| Archived, unsupported or ambiguous authority | State `unavailable`, `url: null`; no inferred reactivation |

Signing acceptance and URL validity are independent: expiry/revocation does not
erase acceptance, and acceptance does not extend a URL or guarantee cross-browser
merchant artifact access. Partner API retrieval is independent of the merchant
cookie/URL and remains available under its own current authorization.

Reissue is an explicit access-control operation, not an Application-data update.
Proposed request:

```json
{
  "requestId": "6e037ebc-8094-4dc9-83e3-dcf3b9bb7505",
  "expectedHandoffId": "71a6b94b-e538-494f-a7cb-e61dbe9a9871"
}
```

Require current reissue capability and an authorized canonical unsigned
Application, `draft`/`in_progress`, not archived or merchant-linked, with a known
active, expired or explicitly revoked predecessor and no signing execution/ceremony
or frozen/building signing input. A merchant-opened session alone does not
disqualify it. For unsigned access reissue, the owner explicitly approved reissue of revoked unsigned access on
October 28, 2026. This supersedes the original revoked-access exclusion: current
reissue capability may replace an explicitly revoked predecessor with fresh
credentials, never revive its old URL or cookies. Separate disabled caller/binding,
missing capability, archive and invalid authority remain denied.
Frozen unsigned
work returns `409 signing_input_locked`; this API does not introduce reopening.
Accepted signing returns `409 already_signed`, even if finalization failed.

Serialize reissue with merchant writes, freeze/sign acceptance and other reissues.
Under the same authority check, atomically retire the predecessor and activate one
new grant with a fresh 30-day expiry; preserve Application identity, answers,
protected data, pricing, allocation, documents, recipient and audit history.
Invalidate prior link access, cookies and delayed writes at the server boundary;
do not rely on hiding an old URL or cookie expiry. Preserve protected-record
authority without copying secrets into ordinary JSON or resetting merchant progress.
If authority preservation cannot be proved, fail closed, not a lossy reissue.

The same receipt retains the replacement session credential encrypted through the
existing protected JSON boundary. Unsigned replacement-link entry sets that
credential in the existing HttpOnly packet cookie through a transparent redirect;
it never returns the credential in JSON/page props or rotates it on Resume. This
preserves the same-browser signed confirmation/copy boundary after signing.
After accepted signing, a new browser cannot acquire that credential from the
link. No new merchant step, consent or signing fact is introduced.

Reissue receipt uniqueness additionally includes operation and Application ID;
the request ID is separate from create identity. Same normalized reissue request
recovers that operation without a third grant or extended expiry. Two different
reissue requests for the same expected predecessor cannot both win: loser gets
`409 handoff_changed`. On response loss, reconcile both retirement and activation
before retrying; never revoke a predecessor with no recoverable replacement.
An old successful reissue replay after a later reissue recovers its receipt and
returns the current handoff projection, never restores the old grant. Response:
`200` with `requestId`, `applicationId`, `disposition: reissued|recovered` and the
same handoff shape used by create. GET/retry never implicitly invokes reissue.

## Retrieval, polling and artifacts

`GET /applications/{id}` returns current authorized merchant answers, including
sensitive and merchant-added fields regardless of their original author, plus
resolved pricing, Owner/Assignee (nullable), existing status, signing and artifact
state. Use the same canonical `merchantData` IDs and typed values; an explicitly
guarded no-store response may contain raw protected fields. Do not reuse a generic
page/SSR serializer or widen ordinary internal/public projections. Field absence
is null with a `fieldStates` entry (`absent|not_applicable`); available fields use
`available`. Unreadable/ambiguous protected authority is an explicit unavailable
error, never a masked substitute, false absence or fallback to frozen evidence.

Durable sensitive-access audit commits before releasing raw data. Record actual
machine caller/key or user/support actor, tenant/environment/Application and access
class/result, never values or tokenized URLs. Do not fabricate human recent-auth
assurance. Existing optional internal reveal flags and finalization restrictions
do not limit this purpose-specific partner retrieval grant. Public merchant
rehydration and unrelated internal reveal remain unchanged.

Current answers are not the signed snapshot. Signing freezes exact values;
accepted execution and its artifacts remain immutable. Current retrieval must not
substitute snapshot-protected values when current authority is corrupt, or
regenerate signed artifacts from changed current data.

Illustrative excerpt from the authorized data response (remaining canonical
fields, pricing and lifecycle members are omitted here only for readability):

```json
{
  "applicationId": "b5179bc5-4fa8-4f7d-8c05-5220842d3f20",
  "merchantData": {
    "business_legal_name": "Sandbox Cedar Shop LLC",
    "owner_date_of_birth": "1990-01-02",
    "owner_ssn": null
  },
  "fieldStates": {
    "business_legal_name": "available",
    "owner_date_of_birth": "available",
    "owner_ssn": "absent"
  }
}
```

The full response includes every applicable canonical merchant field and its
state, `pricing` with model/contract/revision and complete resolved values,
`ownerUserId`, `assigneeUserId`, and the status/signing/artifact members below.
The returned DOB may have been supplied by the API or subsequently by the merchant;
that distinction does not mask or deny an authorized retrieval.

Safe polling example, after durable signing acceptance but before artifact completion:

```json
{
  "applicationId": "b5179bc5-4fa8-4f7d-8c05-5220842d3f20",
  "status": "submitted",
  "archivedAt": null,
  "ownerUserId": null,
  "assigneeUserId": null,
  "signing": { "accepted": true, "acceptedAt": "2026-10-26T21:00:00Z", "disposition": null },
  "artifacts": { "state": "finalizing", "versionId": null, "items": [] }
}
```

`accepted` is derived from authoritative accepted execution, never merely from
Application status or a started ceremony. `acceptedAt` is an ISO-8601 timestamp
or null. Do not erase accepted history if later marked voided/superseded; surface
that disposition in `signing.disposition` (`voided|superseded`, otherwise null).
Artifact state is one of `not_started`, `finalizing`, `finalization_failed`,
`finalized`, `voided`, `superseded`, `unavailable`; it is a read projection, not a new persisted
Application status. Contradictory state returns unavailable, not false acceptance.
Finalized metadata identifies version and available objects with `kind`, media
type and authenticated API download path. A failed finalization does not require
another signature and gives the partner no finalization mutation permission.

Existing Application statuses remain `draft`, `in_progress`, `submitted`,
`in_review`, `needs_information`, `pending`, `approved`, `declined`, `boarded`,
`live`, `dormant`, `closed`. None is caller-writable. `submitted` records durable
merchant acceptance, not artifact readiness, delivery, processor submission or
approval. No persisted `signed_packet_stage` is introduced.

Artifact requests independently validate current grant, tenant/environment,
Application, immutable version and kind before private bytes/integrity checks.
Do not require merchant same-browser completed-copy credentials or expose Blob
URLs/keys. Not-ready, missing and unavailable are distinguishable for authorized
callers. Historical signed versions remain immutable and must not be silently
replaced; current authority/disposition accompanies metadata.

## Eligible users and errors

Discovery returns only active same-tenant eligible candidates: local `id`, `name`
(nullable), `email`, `eligibleFor` (`owner`, `assignee`, or both). It is not a Clerk
directory, role-management grant or support-member import. Platform staff are not
assignable merely because they can inspect. Deterministic opaque cursor pagination
must remain tenant/environment scoped. Example:

```json
{
  "items": [{
    "id": "fc2b124d-1842-4f11-9e87-903ce77dddb2",
    "name": "Example Engineer",
    "email": "engineer@example.test",
    "eligibleFor": ["owner", "assignee"]
  }],
  "nextCursor": null
}
```

IDs must be revalidated under current active membership at creation. Disabled,
invited, deleted and foreign-tenant IDs produce field-specific validation errors
without revealing why an inaccessible user exists. Omission stays Unassigned;
never substitute the credential issuer, platform operator or a fake human.

| HTTP | Safe code/meaning | Client action |
| --- | --- | --- |
| 400 | `invalid_request`: malformed JSON/envelope/unknown key | Correct syntax; no creation |
| 401 | `unauthenticated`: absent/invalid/expired/revoked credential | Authenticate appropriately |
| 403 | `capability_denied`: disabled grant, wrong capability, Production not enabled | Resolve admission; do not change request identity |
| 404 | `not_found`: nonexistent or inaccessible Application/artifact | Do not disclose cross-tenant existence |
| 409 | `request_conflict`, `handoff_changed`, `signing_input_locked`, `already_signed`, `reissue_ineligible`, `artifact_not_ready` | Inspect authorized current state; no implicit mutation |
| 413 / 415 | `payload_too_large` / `unsupported_media_type` | Use documented deployment bounds / JSON |
| 422 | `validation_failed`: field-specific input/eligibility errors | Correct rejected new input; no partial Application |
| 429 | `rate_limited` | Honor `Retry-After` |
| 503 | `operation_unconfirmed`, `service_unavailable`, `protected_data_unavailable`, `artifact_unavailable` | Back off; for uncertain creation/reissue reuse original identity |

Example rejected responsibility (no submitted value or raw payload echoed):

```json
{
  "error": {
    "code": "validation_failed",
    "message": "One or more fields are invalid.",
    "fields": [{ "path": "assigneeUserId", "code": "ineligible_user" }],
    "retryable": false
  },
  "supportReference": "example-support-reference"
}
```

All errors use this envelope; `fields` may be empty. Field paths/codes are safe,
never submitted values, credentials, decrypted data, provider internals or a
token-bearing URL. Uncertain operations may additionally include the authorized
durably known `applicationId`. Missing data and infrastructure failure must not
be conflated. Validation of a changed retry does not overwrite a committed receipt.

## Compatibility, delivery and acceptance

This is a documentation checkpoint. Later delivery must preserve prior human
creator/default behavior and historical pricing/link/artifact semantics while
adding machine provenance and independent nullable allocation. Null-safe
list/detail/search/history queries must make authorized Unassigned Applications
visible without broadening edit authority. Current creator/Owner/Assignee NOT NULL
columns, inner joins, human link readiness/audit attribution and session-bound
protected storage require coordinated compatibility work. Do not simply relax
guards or fake a human to make an API adapter pass.

Bounded later sequence: approve the contract; deliver pilot tenant/caller/read-action
foundations; compatible machine
creation/protected prefill/receipts/pricing; recovery/reissue; full retrieval and
inspection UI; isolated-environment proof and separately authorized activation.
Migration target/history/rollback and Production preflight gates remain in
[database-migrations.md](database-migrations.md). Do not roll back to readers that
cannot represent machine records after activation; preserve receipts, audit and
immutable evidence. No implementation issues are created by this documentation PR.

Documentation QA uses independent A/B Profile 1: exact-base diff, source/evidence
consistency, example JSON, local links, whitespace and scope. The following matrix
is **required future implementation proof**, not tests passed by this PR. Use two
synthetic partners A/B, independent callers/keys, admitted engineers, a real-actor
authorized Two of Swords inspector and a denied staff identity. Do not copy customer data.

| Claim/path | Required acceptance and durable assertion |
| --- | --- |
| Minimum/partial/complete create | Name + each model + request ID creates one Application/link; protected prefill persists securely; complete valid prefill still requires documents/Review/consent/signature |
| Optional atomic Bank prefill | All four keys omitted succeeds; all four valid succeeds; partial/missing/null/blank/invalid members return field-specific 422 before creation, without partial protected rows, default-filling, plaintext or placeholders |
| Merchant Bank reuse/replacement | API-prefilled authority resolves on first open/resume/reissue; bank name/type and masked endings display without re-entry; existing editable Review/Bank replacement stays reachable before freeze; blank replacement controls never receive saved secrets; invalid replacement preserves old group, valid replacement updates it atomically; stale sessions/signing locks still deny writes; no new checkbox or reveal; authorized partner retrieval returns updated values |
| Pricing normalization | All four no-override defaults; partial override; omitted vs explicit null/empty/whitespace; zero and high-precision decimal; malformed/type/foreign-model keys; nonnumeric enums/DNS; unchanged internal blank-to-null behavior |
| Responsibility | Independently omitted/supplied Owner/Assignee; invited/disabled/foreign IDs rejected before create; removal between discovery and create; no hidden Unassigned records or manufactured actor |
| Idempotency | Independent sessions/barriers: equivalent vs conflicting concurrent requests; before commit failure; commit/response loss; protected/setup/link phase uncertainty; one durable Application; retry after merchant edits/default changes/archive/signing/key replacement |
| Explicit reissue | Active/expired/revoked unsigned predecessor; response loss; repeated request; two contenders; preserve ordinary/protected data/pricing/documents; old URL/cookies/delayed saves/uploads/freeze/submit denied; no stranded grant; race with signing acceptance |
| Reissue restrictions | Disabled capability/binding, archive, merchant link, frozen/building input, accepted execution and failed finalization cannot be bypassed; ordinary GET/create retry never renews access |
| Current/full retrieval | Sensitive and merchant-added values before/after signing/finalization; audit commits before release; missing vs unreadable; immutable signed versions; no raw logs/ordinary props/caches; status polling contains no protected values/token |
| Signing/artifact separation | Submitted with finalizing/failed/finalized artifacts; retry finalization from same evidence; no re-sign from partner API; accepted PDF omissions do not reject any model |
| Isolation/read-action split | A cannot read B via ID/receipt/URL/discovery/artifact substitution; wrong environment rejected; partner UI/direct actions stay inspection-only; authorized support preserves actual actor; no Opportunity/Merchant/Notes/Assistant leakage |
| Credentials/environment | Show-once replacement/revocation, stable caller across replacement, one Production approval at issuance/use; persistent sandbox authenticates independently; no password comparison/sync; isolated DB/Blob/encryption/worker/effects |
| Compatibility/cleanup | Prior human records, historical revisions, signed packets and ordinary public/human flows unchanged; exact target/SHA and authorized fixture cleanup retain active receipts/evidence and prove zero unintended residue |

## Remaining proof gaps

**Product decisions: none unresolved in this draft.** Optional all-or-none Bank
prefill is settled. Existing merchant masked display and replacement controls
are sufficient in editable intake; future API initialization/session authority
and routing must integrate them correctly. That API-prefill journey is not
implemented or certified by this source inspection.

No new Product decisions are requested for pricing empties/zero, PDF omissions,
full sensitive retrieval, polling, inspection-only UI, separate authentication or
pilot initiative ownership. Reissue is intentionally bounded to unfrozen unsigned
active/expired/revoked access with fresh credentials; frozen-input reopening remains excluded.
Actual environment/account configuration, operational limits, exact membership
mapping and real lifecycle/concurrency proof remain implementation/provisioning
evidence gaps, not claims supplied by this document.

## Controlling repository evidence

- [Pricing](fiserv-v2-pricing-contract.md) and [runtime definitions/validators](../modules/pricing/fiserv-v2-pricing-contract.ts): defaults, precision, phase-specific requiredness; [four-model tests](../scripts/qa/test-fiserv-four-model-pricing.ts).
- [Lifecycle](first-usable-packet-data-lifecycle.md), [current create writer](../modules/applications/full-standard-draft-write.ts), [link writer](../modules/applications/full-standard-completion-link-write.ts), [link action/lifetime](../modules/applications/full-standard-completion-link-action-core.ts).
- [Protected boundaries](sensitive-data-boundaries.md), [public posture](public-form-sensitive-data-posture.md), [Bank records](../modules/online-forms/bank-account-records.ts), [current human reveal](../modules/applications/sensitive-data-reveal.ts).
- [Signed contract](full-standard-signed-packet-contract.md), [status contract](application-status-and-signed-packet-operational-contract.md), [public links](public-link-contracts.md), [schema](../db/schema.ts), [responsibility eligibility](../modules/applications/responsibility.ts).
