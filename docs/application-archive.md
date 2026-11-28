# Application Archive Contract

## 1. Purpose

This document is the controlling product and engineering contract for
Application Archive in Two of Swords. It defines the first usable boundary for moving
an Application out of active operational work while preserving the Application,
related records, public-link safety, signed evidence, and manual recovery.

This is a documentation-only contract. It does not authorize runtime code,
schema, migration, route, UI, server-action, data, environment, deployment, or
test changes by itself. Future implementation stories must explicitly scope
those changes and follow `docs/codex-rules.md`, `docs/qa-process.md`, and
`docs/database-migrations.md`.

## 2. Canonical definition

> Archive removes an Application from active operational work without changing
> its Application status or deleting its history.

Archive is an Application-level operational visibility and active-work boundary.
It is not a status, not hard delete, not public-link revocation, not Merchant
archive, not document-row removal, and not signed-packet lifecycle state.

## 3. First usable scope

The first usable version must be technically reversible:

- Soft archive rather than deletion.
- No destructive cascades.
- Enough metadata to reverse manually.
- No automatic deletion of documents, Merchants, submitted data, public
  sessions, notes, Activity, files, signed artifacts, certificates,
  completed-copy records, or other history.

The first usable implementation should include:

- `applications.archivedAt`.
- `applications.archivedByUserId`.
- Admin-only archive permission.
- Server-side authorization.
- A small standard accessible confirmation dialog.
- Removal from default active operational surfaces.
- Associated Documents collection disappearing from default Documents work
  through Application visibility.
- Preserved direct admin inspection.
- Safe public-link unavailable behavior.
- Active-work mutation guards.
- Documented manual recovery.

## 4. Explicit non-goals

The first version does not require:

- A user-facing Archived view.
- User-facing Unarchive.
- Archive reasons.
- Bulk archive.
- Automatic Merchant archive.
- Hard delete.
- Retention rules.
- Permanent purge.
- Destructive cleanup.
- Dedicated archive-management UI.
- Application status changes.
- Signed-packet lifecycle changes.
- A parallel Activity system.

## 5. Data model and reversibility

Use fields directly on `applications`, not a separate archive metadata table.

Approved first-version fields:

| Field | Shape | Required behavior |
| --- | --- | --- |
| `applications.archivedAt` | Nullable timestamp with time zone | `null` means not archived. Non-null means archived from active operational work. |
| `applications.archivedByUserId` | Nullable user reference | References `users`; deletion behavior should be restricted to preserve the actor reference. |

Archiving should update `applications.updatedAt` because archive is a
meaningful record change. Manual recovery should also update
`applications.updatedAt`.

Future implementation should evaluate an active/default-list index such as:

- `(organization_id, archived_at)`.
- `(organization_id, archived_at, updated_at)`.

This model is preferred for the first version because it supports simple
default visibility filtering, direct lookup, minimal joins, manual
reversibility, enough auditability, and no premature archive-cycle/event model.

A separate archive table is deferred until the product needs multiple
archive/unarchive cycles, richer audit history, archive reasons, user-facing
restore events, or other features that cannot be represented safely by the two
first-version fields.

## 6. Permissions and confirmation

Only admins may archive Applications.

Required permission behavior:

- Standard users must not see an actionable Archive affordance.
- Server-side authorization is required for every archive attempt.
- Unauthorized direct action attempts must fail safely.
- Authorized admins may open an archived Application through a known direct URL.
- Standard users should receive a safe not-found or unavailable result for
  archived direct Application and Documents URLs.

Use a small standard accessible confirmation dialog.

Title:

```text
Archive this Application?
```

Body:

```text
It will be removed from active work, but its history and related records will be preserved.
```

Actions:

- Cancel
- Archive Application

Do not add archive reason, text entry, multi-step confirmation, delete
language, or a bespoke archive workflow.

## 7. Application status and signed-packet lifecycle separation

Archive remains separate from Application status.

Rules:

- Do not add `archived` to the Application status enum.
- Do not change the existing Application status during archive.
- Do not substitute `closed`.
- Do not change signed-packet lifecycle state.
- Do not add `archived` as a signed-packet stage.
- Do not rewrite signed-packet artifact authority or lifecycle history.

An archived Application keeps its prior Application status and signed-packet
facts. The archived state is presented as an overlay or banner on authorized
direct inspection, not as a replacement status.

## 8. Access visibility versus active operational eligibility

Implementation must keep two concepts separate:

Access visibility
: Whether a user is authorized to inspect an Application or related evidence.

Active operational eligibility
: Whether an Application participates in active queues, searches, public
completion, link creation, document request work, signing work, or other
mutable operational workflows.

Use a shared pattern such as:

- `getApplicationAccessWhere(appContext)`.
- `getActiveApplicationVisibilityWhere(appContext)`.
- Or an explicit `includeArchived` option where direct inspection requires it.

Do not scatter isolated `isNull(applications.archivedAt)` checks across the
codebase without shared helpers.

Archived Applications are excluded by default from:

- `/applications`.
- Dashboard counts and summaries.
- `/documents`.
- Application search and default lookup.
- Assistant Application context/search.
- Merchant active-Application summaries.
- Operational queues.
- Public/internal link-creation and reissue eligibility.

Archived Applications may remain available to authorized admins for:

- Direct Application detail.
- Direct Documents detail.
- Historical notes.
- Artifact and certificate inspection.
- Preserved document/file downloads.
- Manual recovery verification.

## 9. Internal surface behavior matrix

| Surface | Default behavior | Admin direct behavior | Standard-user behavior | Active mutation behavior | Preservation requirements |
| --- | --- | --- | --- | --- | --- |
| `/applications` | Exclude archived Applications from the active queue. | No dedicated archive view required first version. | No archived rows by default. | Archive affordance is admin-only. | Application row remains stored. |
| Dashboard | Exclude archived Applications from active counts, summaries, and recency metrics. | No special dashboard entry required. | Same default exclusion. | No dashboard mutation. | Dashboard exclusion must not delete history. |
| `/applications/[id]` | Not reached from default active lists. | Known direct URL opens, shows Archived state, and keeps historical data inspectable. | Safe not-found or unavailable result. | Active operational actions disabled or server-rejected; admin notes allowed. | Status, notes, public sessions, documents, files, and signed evidence remain. |
| `/documents` | Exclude Application-backed collection rows through Application visibility. | No default archived queue required. | No archived collection rows by default. | No separate document-row archive. | Requirements, rows, uploads, metadata, storage references, and files remain. |
| `/documents/[id]` | Not reached from default Documents work. | Known direct URL opens for authorized admin inspection. | Safe not-found or unavailable result. | Request, reissue, message, and upload actions disabled or server-rejected. | Existing file downloads may remain available when authorized. |
| Merchant summaries | Active Application counts and summaries exclude archived Applications. | Historical archived presentation deferred unless needed for direct inspection. | Same active-summary exclusion. | No Merchant archive/delete caused by Application archive. | Merchant and other Applications remain intact. |
| Assistant context | Default context/search excludes archived Applications. | Future admin direct lookup may include archived only if explicitly scoped. | No archived context by default. | Assistant must not claim to archive unless implementation exposes approved UI/action. | Assistant must not expose sensitive or internal-only data. |
| Packet completion | Active incomplete packet links for archived Applications resolve unavailable. | Internal admin can inspect source records. | Standard internal users do not gain archived direct access. | Merchant completion/start/resume/sign work blocked. | Link/session records and submitted data remain. |
| Continuation | Active Resume links for archived Applications resolve unavailable. | Internal admin can inspect source records. | Same safe public behavior; no internal details. | Resume and save/submit work blocked. | Continuation/session records remain. |
| Evergreen existing sessions | New public form starts are unaffected by unrelated archived Applications. Existing sessions tied to an archived converted Application stop. | Internal admin can inspect source records. | Same safe public behavior. | Existing session saves/submission blocked for archived converted Application. | Public session and autosave history remain. |
| Document-only uploads | Link shows safe unavailable if backing Application is archived. | Internal admin can inspect link/request evidence. | Same safe public behavior. | Upload and submit blocked. | Token record, rounds, rows, uploads, and files remain. |
| Signing | Signing entry/start/submit stops for archived incomplete work. | Admin may inspect signed-packet context and evidence. | No public/internal signing reactivation. | No signing, finalization restart, or re-signing caused by archive. | Accepted signing facts remain unchanged. |
| Artifacts | Not shown in active queues solely because archived. | Admin can inspect/download preserved signed PDFs and certificates when otherwise authorized. | Safe not-found/unavailable unless authorized by existing route contract. | Destructive artifact actions, including voiding, disabled unless a future controlling contract permits. | Artifact versions, objects, checksums, certificates, and attempts remain. |
| Completed copy | Archive does not revoke protected completed-copy access by itself. | Internal admin can inspect delivery/access evidence where scoped. | Merchant access remains governed by completed-copy contract. | Resend/reissue follows completed-copy contract, not archive side effects. | Completed-copy records and delivered copies remain. |

## 10. Active-work mutation rules

Implementation should add one shared server-side guard, such as
`assertActiveApplicationForMutation`, for active operational actions.

The guard should protect, as applicable:

- Status changes.
- Packet setup changes.
- Pricing edits.
- Recipient or signer changes.
- Continuation-link creation.
- Document-request creation, reissue, and message changes.
- Merchant public saves and submission.
- Public document uploads.
- Signing start or signing actions.
- Finalization triggers that would improperly restart work.
- Destructive artifact actions such as voiding unless a future controlling
  contract explicitly permits them.

Historical reads, admin notes, preserved artifact downloads, and preserved
document downloads may remain available according to authorization.

Admins may add notes to archived Applications. Notes are historical and
operational context, not active packet mutation. Adding a note must not trigger
or imply public packet reactivation.

Repeated archive requests must be safe. They should not corrupt metadata,
overwrite the original archive actor/time without explicit product approval, or
mutate related records.

## 11. Documents behavior

Do not archive or delete Documents collection rows separately.

Rules:

- `/documents` default visibility follows Application archive visibility.
- Preserve document requirements, rows, metadata, storage references, and files.
- Authorized admins may inspect preserved Documents detail directly.
- Active request, reissue, message, and upload actions are disabled or rejected
  while archived.
- Individual document requirement removal remains a separate concept.
- Archiving must not change document requirement status merely to hide the
  Application.
- Document-only upload remains upload-only and must not become a full
  completion, internal workspace, or completed-copy route.

## 12. Merchant behavior

Never archive or delete the Merchant automatically.

Rules:

- A Merchant may have multiple Applications.
- Merchant active-Application counts and summaries exclude archived
  Applications.
- Historical archived-Application presentation on Merchant detail is deferred
  unless needed for direct admin inspection.
- Archiving one Application must not affect other Applications for the Merchant.
- Merchant archive, if ever needed, requires a separate contract and must guard
  multiple-Application relationships.

## 13. Public completion, continuation, upload, and signing behavior

Use one calm, generic public unavailable experience where practical. Public copy
must not expose:

- Internal archive terminology.
- Internal routes.
- Raw errors.
- Authorization details.
- Sensitive information.

Acceptable product shape:

```text
This link is no longer available. Contact the person who sent it if you need help.
```

Do not disclose that the Application was archived.

Apply archive checks at public resolver/action boundaries rather than relying
only on UI.

Expected behavior:

- `/forms/packet/[token]`: draft/in-progress merchant completion stops and the
  route shows a safe unavailable state.
- `/forms/continue/[token]`: Resume stops and redirects/renders unavailable.
- Existing `/forms/[slug]` sessions tied to an archived converted Application:
  public saves, completion, and submission stop; new starts for unrelated
  published forms are not blocked by an archived Application.
- Full-flow document uploads under `/forms/[slug]/documents` and
  `/forms/packet/[token]/documents`: upload work stops for archived backing
  Applications.
- `/forms/documents/[token]`: document-only upload stops with safe unavailable
  behavior.
- Signing entry/start/submit actions: signing work stops for archived
  incomplete work.
- Current protected same-browser completed-copy download remains intact unless
  its controlling contract explicitly requires revocation. Future generalized
  return-later access should follow the same archive-preservation principle.

Archive does not automatically revoke token records. Submitted, signed, and
finalized evidence is preserved. Downstream behavior must never ask the
merchant to sign again because an Application was archived.

## 14. Submitted, signed, finalized, and completed-copy evidence

Archive must preserve:

- Submitted data.
- Public sessions.
- Signatures and accepted signing facts.
- Signed PDFs.
- Certificates.
- Finalization records.
- Completed-copy records.
- Document/file evidence.
- Notes and historical internal context.

Archive must never cause re-signing. If completed signed content later needs
material correction, use the approved replacement/correction contracts, not
archive recovery.

Protected completed-copy access remains governed by its own contract. Archive
does not convert Resume into completed-copy access, and it does not revoke
completed-copy access by itself.

## 15. Activity and audit behavior

`archivedAt` and `archivedByUserId` are sufficient first-version audit metadata.

Do not create a one-off Activity system for archive.

If persisted Application Activity exists before implementation, a future
implementation may emit `application_archived` through the approved Activity
model. Activity availability must not block the first usable archive feature.

Adding an `application_unarchived` event is deferred with user-facing recovery.
Manual recovery can rely on the metadata reset and approved operational record
of the recovery procedure until an approved Activity foundation exists.

## 16. Manual recovery procedure

The first version has no user-facing Unarchive UI.

Technical/manual recovery requires an approved admin/operator database procedure
that:

- Clears `archivedAt`.
- Clears `archivedByUserId`.
- Updates `updatedAt`.
- Verifies restored internal visibility.
- Reviews every relevant public link/session state separately.

Placeholder example only; do not run against production without an approved
procedure, target environment confirmation, and exact reviewed identifiers:

```sql
update applications
set
  archived_at = null,
  archived_by_user_id = null,
  updated_at = now()
where id = '<application-id>'
  and organization_id = '<organization-id>';
```

Recovery rules:

- Expired links remain expired.
- Revoked links remain revoked.
- Explicitly disabled links remain disabled.
- Signed/finalized evidence remains unchanged.
- Protected completed-copy access remains governed by its own contract.
- Active, unexpired links require explicit review before relying on them again.
- Resend/regeneration should use existing link contracts where applicable.
- Do not assume all links reactivate automatically.

Recovery verification should prove the Application returns to intended internal
visibility, status remains unchanged, archived metadata is cleared, public link
states are reviewed, and no related records were deleted or unexpectedly
mutated.

## 17. Implementation sequence

Recommended delivery sequence:

1. Approve this `docs/application-archive.md` contract.
2. Create one implementation story:
   `Implement admin Application archive metadata and active visibility gates`.
3. Keep one story initially, but allow implementation to use two reviewable PRs
   if necessary:
   - PR 1: schema, authorization, internal visibility, direct inspection, and
     archive action.
   - PR 2: public-link gates, Documents/public mutation guards, and
     cross-surface hardening.
4. Do not split into additional Linear stories unless implementation review
   finds a genuine independent boundary.

Do not create the implementation story from this contract task unless Linear
explicitly scopes that action.

## 18. QA strategy

This docs/contract story uses Profile 1 from `docs/qa-process.md`.

Required docs-only QA:

- Manual review for consistency with Application archive.
- `git diff --check`.
- `git status --short --branch`.
- Docs/source lint only if repo convention or the issue requires it.

Future runtime implementation should use Profile 2, Profile 3, and Profile 4
because archive touches UI, server actions, DB mutations, public routes,
storage-adjacent document behavior, authorization, schema, migration, and
production-sensitive lifecycle behavior.

Future implementation QA must cover:

- Admin archive success.
- Standard-user rejection.
- Server-side authorization.
- Application status unchanged.
- Archive metadata persisted.
- `applications.updatedAt` updated.
- Default `/applications` exclusion.
- Dashboard/count exclusion.
- `/documents` derived exclusion.
- Direct admin inspection.
- Standard-user direct safe not-found/unavailable behavior.
- Archived-state presentation on detail.
- Active-work mutations disabled or server-rejected.
- Admin notes allowed without public reactivation.
- Merchant preservation.
- Documents/files preservation.
- Public completion unavailable state.
- Public document upload unavailable state.
- Submitted/signed/finalized evidence preservation.
- Protected completed-copy behavior.
- Repeated archive request safety.
- Manual recovery proof.
- Migration/dev/Preview/Production plan.
- No unrelated row changes.

## 19. Migration, rollout, and production checks

Future schema implementation must follow `docs/database-migrations.md`.

Expected migration posture:

- Additive schema change.
- Generated SQL reviewed before applying anywhere.
- Development migration before Preview QA.
- Preview environment confirmed against the correct Neon development branch.
- Production migration and deployment follow the exact-artifact, separately
  authorized gates in `docs/database-migrations.md`; this document does not
  authorize a coordinated or "during deployment" exception.
- Production smoke is a separate authorization gate after the applicable
  migration and deployment verification.

Production checks should use synthetic or approved test records only and must
not expose raw tokens, raw sensitive values, storage keys, protected URLs,
private file paths, real customer data, or production-only secrets.

Rollout should include a clear stop condition if public unavailable behavior,
direct admin inspection, status separation, signed evidence preservation, or
manual recovery semantics are not approved.

## 20. Future enhancements

Deferred enhancements:

- Archived view/filter.
- User-facing Unarchive.
- Archive reasons.
- Bulk archive.
- Merchant archive.
- Retention policy.
- Hard purge/permanent deletion.
- Rich archive/unarchive event history.
- `application_archived` and `application_unarchived` Activity events after
  the approved Activity foundation exists.
- Archived Application presentation on Merchant detail beyond active-summary
  exclusion.
- User-facing recovery workflow.
- Completed-copy revocation controls if a future completed-copy contract needs
  them.

## 21. Guardrails

- Application Archive is not Online Form archive/restore.
- Do not merge Application Archive into reusable Online Form lifecycle behavior.
- Do not change Application status.
- Do not add `archived` as an Application status.
- Do not use `closed` as archive.
- Do not change signed-packet lifecycle.
- Do not delete data or cascade destructive changes.
- Preserve Merchants and all related Application history.
- Preserve signed/submitted/finalized evidence.
- Preserve public/internal route safety boundaries.
- Enforce authorization server-side.
- Keep standard-user archive unavailable.
- Do not automatically revoke public tokens.
- Do not ask the merchant to sign again because of archive.
- Do not implement a user-facing Archived page or Unarchive action in the first
  version.
- Do not block the first version on Activity unless the approved Activity
  foundation already exists.

## 22. Related documents and Linear stories

Related documents:

- `docs/application-status.md`.
- `docs/application-status-and-signed-packet-operational-contract.md`.
- `docs/full-standard-signed-packet-contract.md`.
- `docs/first-usable-packet-data-lifecycle.md`.
- `docs/public-link-contracts.md`.
- `docs/document-collection-contract.md`.
- `docs/application-activity-and-attention-contract.md`.
- `docs/application-lineage-and-post-sign-correction-contract.md`.
- `docs/sensitive-data-boundaries.md`.
- `docs/database-migrations.md`.
- `docs/qa-process.md`.

Related Linear stories:

- Application archive: Define Application archive contract and first usable boundary.
- form archive actions: Implement Online Form archive/restore actions. This owns reusable
  Online Form archive/restore and must remain separate from Application
  Archive.
- Applications operational queue: Design Full Standard Applications list operational queue.
- application activity: Define persisted Application activity and signed-packet event model.
- Application document handoff: Move Application document management to Documents workspace.
- Application status filtering: Update Application status options and filtering.
