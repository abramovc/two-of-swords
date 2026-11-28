# Application Status Model

## Purpose

Application statuses are internal operating labels. They help product, sales,
onboarding, review, and engineering teammates understand where an Application
stands in the queue.

Statuses do not automate underwriting, processor submission, boarding, Merchant
promotion, reminders, or downstream actions. They are internal workflow labels
for the Application record.

For broader product/read-model context, use the current product and data-model
docs in this repository.

## Core Concepts

The Applications table and Application detail page keep three concepts
separate.

Signed-packet lifecycle note: Application Status remains the internal status
dropdown. Signed-packet stage, append-only events, and derived attention
conditions are separate concepts; see
[Application Status And Signed-Packet Operational Contract](application-status-and-signed-packet-operational-contract.md)
and
[Full Standard Signed Packet Contract](full-standard-signed-packet-contract.md).
For Activity, Last Activity separation, and the Attention boundary, see
[Application Activity And Attention Contract](application-activity-and-attention-contract.md).
For signature-required Applications, `submitted` is the durable
merchant-completion boundary after every required signer execution has been
durably accepted. It does not mean finalized, delivered, processor-submitted,
approved, or boarded.

Lineage note: Application lineage, replacements, and related Applications are
separate from Application Status; see
[Application Lineage And Post-Sign Correction Contract](application-lineage-and-post-sign-correction-contract.md).
`replaced` and `replacement in progress` are derived relationship
presentation, not Application statuses.

### Application status

Answers:

> What internal workflow label is assigned to this Application?

This is the status field on the Application. It is separate from Lifecycle
Stage, which describes public/merchant completion progress.

### Status date / Since date

Answers:

> When did this Application enter this status?

This is powered by `applications.statusChangedAt` / `status_changed_at`.

The UI shows this as:

```text
Since Jun 7
```

Non-status updates should not change this date.

### Last Activity

Answers:

> When did anything meaningful last happen on this Application?

This is powered by `applications.updatedAt`.

The UI shows this as:

```text
Updated Jun 7
```

Examples of things that can update Last Activity:

- document changes
- note creation
- status change
- internal business edits
- other meaningful Application updates

## Status List

| Status | Type | Meaning | How it is set |
|---|---|---|---|
| Draft | Programmatic | Internal Application exists, but merchant has not started/submitted completion. | Created by internal new Application / individual packet creation. |
| In progress | Programmatic + manual | Merchant/public flow has started or acquired signature remains outstanding; prior submission history is independent. | Reusable email capture creates/resolves in-progress Application; individual packet Start moves draft to `in_progress`; users can also set manually. |
| Submitted | Programmatic + manual | Merchant submitted the Application and it is ready for Two of Swords/internal review. | Eligible unsigned/legacy public submit from `draft`/`in_progress`; later signed submit after accepted execution; users can also set manually. |
| In review | Manual | Internal team is actively reviewing or preparing next step. | Manual. |
| Needs information | Manual | Waiting on merchant, agent, or internal team for missing information/documents. | Manual. |
| Pending | Manual | Waiting on external/downstream/manual step, such as processor, partner, pricing, or follow-up. | Manual. |
| Approved | Manual | Application has been manually marked approved or cleared to move forward. | Manual. |
| Declined | Manual | Application has been manually marked as not moving forward. | Manual. |
| Boarded | Manual | Merchant/application has been manually marked as boarded with downstream provider/platform. | Manual. |
| Live | Manual | Merchant/account has been manually marked live or ready for production use. | Manual. |
| Dormant | Manual | Stale or inactive, but potentially recoverable. | Manual. |
| Closed | Manual | Intentionally closed out and no longer active. | Manual. |

## Programmatic Status Behavior

Programmatic status behavior exists only for the core intake path:

- New internal Applications get `draft` plus `statusChangedAt`.
- Reusable public form email capture creates or resolves an Application as
  `in_progress`.
- Individual packet Start moves the linked Application from `draft` to
  `in_progress`.
- Eligible unsigned and legacy public submit sets `submitted` only from `draft`
  or `in_progress`.
- Exact signed `applications_detail` Full Standard completion keeps the
  Application and public session `in_progress`, leaves submission/conversion
  facts unset, and routes to Review.
- Public submit does not overwrite later/manual statuses.
- No-op same-status updates should avoid rewriting timestamps.

| Event | Application status behavior |
|---|---|
| Internal user creates individual packet | `draft` |
| Merchant opens individual packet link only | stays `draft`; progress may show Opened |
| Merchant clicks Start Application on individual packet | `draft` -> `in_progress` |
| Reusable form Start only | session starts/opens; Application is not created prematurely unless current model says otherwise |
| Reusable email capture | creates/resolves Application as `in_progress` |
| Eligible unsigned/legacy public submit from `draft`/`in_progress` | `submitted` |
| Signed `applications_detail` Full Standard completes Application Review | remains `in_progress`; routes to `/review` |
| Signed Review, Pricing, or current pre-sign snapshot work | remains `in_progress` |
| Accepted signed execution and intentional merchant submission | durably transitions the Application to `submitted` before finalization |
| Public submit after manual downstream status | submission facts update, but status is not overwritten |

Current-runtime boundary: the exact signed `applications_detail` Full Standard
cohort already cannot become `submitted` through Application-data completion.
It remains `in_progress` through Review, Pricing, and pre-sign snapshot work.
Accepted signature execution and merchant intent now durably transition the
Application to `submitted` before finalization. Finalization and authoritative
artifact availability remain separate from Application Status. An authoritative
finalized signed PDF/certificate pair ends Sensitive Data Reveal eligibility
under [Sensitive Data Boundaries](sensitive-data-boundaries.md), but does not
create another Application status. Neighboring legacy, reusable, non-Fiserv,
and unsigned paths retain their scoped behavior.

## Manual Status Behavior

The Applications table and Application detail page use the same status update
action.

Manual status changes update:

- `applications.status`
- `applications.statusChangedAt`
- `applications.updatedAt`

Access control uses the existing app context and Application visibility rules.
Standard users should only update Applications they can access.

Manual statuses do not trigger downstream actions. Changing an Application to
Approved, Boarded, Live, or any other manual status is a queue-management label,
not a processor, underwriting, boarding, email, or Merchant promotion event.

For canonical v3 unsigned Full Standard Applications, merchant
submission is the existing uniquely Application-bound public session with a
non-null original `submittedAt`. Its exact session ID, `convertedApplicationId`,
timestamp and accepted merchant contact context identify the occurrence.
Operational status, Review acknowledgement and email markers are not evidence
of that occurrence. Detail, Activity and merchant confirmation retain it when
status changes or later requirements become outstanding.

Canonical acceptance moves `draft`/`in_progress` to `submitted`; it preserves an
existing downstream operational status. Replay preserves all operational
status/timestamps and the original occurrence. Manual Submitted without a
merchant occurrence neither sends nor consumes the canonical notification.

Canonical Add Signature is a one-way setup acquisition, allowed only
from `draft`, `in_progress`, or `submitted` on explicit v3 / `fiserv_v3` Applications
with Application-owned documents. It preserves the Application and the original
741 occurrence. Acquisition moves current `submitted` work to `in_progress`;
`draft` and `in_progress` remain unchanged. Setup actor/time identify acquisition;
accepted ceremony/artifact evidence identifies signature completion. Status alone
identifies neither. The original unsigned acknowledgement is not signing consent.
See [the data lifecycle](first-usable-packet-data-lifecycle.md#canonical-signature-acquisition).

Historical paths retain the narrow exception: the first transition into
Submitted can send the internal Application Submitted operational email from
public submit or a manual internal status change. Historical records are not
backfilled or reinterpreted as canonical merchant acceptance.

The Application Submitted notification is application-scoped and should only
send once per Application, even if status later changes away from Submitted and
back.

Canonical notification is post-commit. Replay may recover an absent marker
through the existing claim/send path. Existing `sent`, `pending`, `failed` or
`skipped` markers suppress another attempt; ambiguous delivery is not retried
automatically. Delivery failure cannot undo accepted submission.

## Downstream / Upstream Protection Rules

Programmatic `in_progress` only moves from `draft`.

It should not overwrite:

- `submitted`
- `in_review`
- `needs_information`
- `pending`
- `approved`
- `declined`
- `boarded`
- `live`
- `dormant`
- `closed`

Eligible unsigned/legacy public submit only moves `draft` or `in_progress` to
`submitted`. Signed Full Standard Application-data completion does not perform
that transition. No public completion should overwrite later/manual operational
statuses.

These rules protect users' manual queue management. Once a teammate has moved an
Application into a downstream/manual status, public-flow events should not move
the lifecycle label backward.

## Lifecycle Stage vs Application Status

Lifecycle Stage describes public/merchant completion progress. It is separate
from Application Status.

Legacy and unsigned individual packet Lifecycle Stages:

- Link available
- Opened
- In progress
- Submitted

Reusable online form / merchant continuation Lifecycle Stages:

- Link available
- Progress saved
- Submitted

Opened means an individual packet public link was opened. Progress saved means a
reusable online form or continuation flow has saved merchant progress. Opened,
Progress saved, and Link available are not Application statuses. Viewed, Sent,
Archived, and Canceled are not Application statuses in the current model.

An individual packet Lifecycle Stage can show Opened while the Application
status remains Draft. After Start Application, the Lifecycle Stage should show
In progress. After an eligible unsigned/legacy submit, the Lifecycle Stage
should show Submitted. Exact signed `applications_detail` completion remains In
progress and hands off to Review.

| Event | Application status | Individual packet Lifecycle Stage |
|---|---|---|
| Agent creates individual packet | Draft | Link available |
| Merchant opens link only | Draft | Opened |
| Merchant clicks Start Application | In progress | In progress |
| Eligible unsigned/legacy merchant submits | Submitted | Submitted |
| Signed `applications_detail` merchant completes Application Review | In progress | In progress / Review handoff |
| Internal user changes status to Pending after merchant starts | Pending | In progress |

Conceptual signed-packet lifecycle, signing-input snapshot status, signing
ceremony status, and artifact status are separate technical concepts. Current
schema does not persist a `signed_packet_stage` or equivalent current-stage
field. Snapshot `active` does not mean Application `submitted`, and artifact
`finalizing` is neither an Application Status nor, by itself, proof of merchant
completion, lineage, or Sensitive Data Reveal eligibility. The supported signed
merchant journey is operational, but its accepted execution and authoritative
artifact records—not a conceptual stage label—establish those facts.

## Application Table Semantics

- Status column = current Application Status.
- Status subtext = `Since <date>`, from `statusChangedAt`.
- Last Activity column = `Updated <date>`, from `updatedAt`.
- Default sort = most recent activity, `updatedAt DESC`.

## Not Application Statuses

Do not add these labels as Application statuses in the current model:

- Link ready
- Link available
- Opened
- Progress saved
- Viewed
- Sent
- Archived
- Canceled
- Replaced
- Replacement in progress
- Awaiting signature
- Ready to sign
- Signing
- Finalizing

Why:

- Link ready, Link available, Opened, Progress saved, and Viewed belong to
  link/progress or engagement state.
- Sent belongs to future send/reminder behavior.
- Archived belongs to Application Archive, which is separate from status; see
  [Application Archive Contract](application-archive.md).
- Canceled is not part of the current Application lifecycle model.
- Replaced and replacement in progress belong to Application lineage
  presentation. They are derived from `replacement_for`, not stored as
  Application status values.
- Awaiting signature, Ready to sign, Signing, and Finalizing belong to
  signed-packet technical lifecycle context when applicable, not Application
  status.

## Guardrails

- Status changes do not perform underwriting.
- Status changes do not submit to processors.
- Status changes do not board merchants.
- Status changes do not promote Applications to Merchants.
- Ordinary status changes do not send emails/reminders, except the first
  transition into Submitted sends the internal Application Submitted operational
  email.
- Status changes do not create Activity timeline entries yet.
- Public session statuses remain separate from Application statuses.
- Lifecycle Stage and progress/link state remain separate from Application
  Status.

## Future Follow-ups

Likely future work:

- Application archive Application Archive behavior; see
  [Application Archive Contract](application-archive.md).
- activity timeline persisted activity timeline.
- Potential future move of Boarded/Live concepts toward Merchant/product/account
  views.
- Potential reporting around status aging and queue health.
