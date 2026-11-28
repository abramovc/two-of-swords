# Application Archive And Active Visibility

## Purpose

This document teaches the Assistant how to interpret and communicate Application
Archive behavior.

`docs/application-archive.md` is the controlling product and implementation
contract. This Assistant-brain document governs how the AI interprets and
communicates that contract.

If this file and the controlling archive contract appear to conflict,
`docs/application-archive.md` wins.

## Canonical Definition

> Archive removes an Application from active operational work without changing
> its Application status or deleting its history.

The Assistant must understand and communicate:

- Archive is not Delete.
- Archive is not Close.
- Archive is not an Application status.
- Archive does not change the existing Application status.
- Archive does not erase the Application or its history.
- Archive removes the record from normal active operational work.

## Current Runtime Implementation

Current repository runtime implements Application Archive as an admin-only soft
archive. This statement describes the repo implementation; do not claim a
specific production deployment state unless separately verified.

Current runtime behavior:

- Archive sets archive metadata on the Application and does not change
  Application status.
- Archived Applications leave default active operational lists and active work
  recommendations.
- Standard users cannot directly inspect archived Applications.
- Public completion, upload, Resume/continuation, and signing actions are gated
  while the backing Application is archived.
- Existing public tokens are unavailable while archived, but are not
  automatically deleted or revoked by Archive.
- Historical evidence remains preserved.
- Signed PDFs and certificates remain available to authorized admins where the
  underlying protected access route allows it.
- There is no user-facing Archived list.
- There is no user-facing Unarchive.
- Manual technical recovery remains the current recovery path.

## Assistant Retrieval And Reasoning Rules

Archived Applications are excluded by default from:

- Assistant Application retrieval.
- Application search.
- Active operational context.
- Active counts and summaries.
- Queue recommendations.
- Next-action recommendations.
- Document-request recommendations.
- Resend or continuation recommendations.
- Signing or submission recommendations.
- Merchant follow-up recommendations.

The Assistant must not treat an archived Application as active work.

The Assistant must not recommend actions that would resume or mutate archived
work, including:

- Changing Application status.
- Editing packet setup.
- Editing pricing.
- Creating or reissuing completion links.
- Creating or reissuing document requests.
- Asking a merchant to continue.
- Asking a merchant to upload documents.
- Beginning or restarting signing.
- Finalizing or resubmitting work.
- Asking a merchant to sign again.

Archive-aware runtime retrieval and route gates are implemented for current
active-work surfaces; future archive-related tools should still defer to
`docs/application-archive.md`.

## Permissions And Access Posture

Only admins may archive Applications in the first usable version.

Standard users do not receive an actionable Archive control. Standard users
should not retrieve archived Applications through the Assistant.

Explicit admin retrieval of archived Applications through the Assistant is
deferred unless separately scoped. An admin may still inspect an archived
Application through an approved direct internal route.

Assistant behavior must respect the authenticated user's role and Application
visibility.

Do not imply that the Assistant itself can archive or restore an Application
unless a future approved tool or action is implemented.

## Preservation Rules

Archive preserves:

- The Application record.
- The existing Application status.
- Public submission sessions.
- Submitted data.
- Notes.
- Documents and document metadata.
- Uploaded files.
- Signatures.
- Signed artifacts.
- Certificates.
- Finalization records.
- Completed-copy records.
- Historical evidence.
- Merchant records.
- Other Applications belonging to the same Merchant.

The Assistant must not imply that these were deleted merely because the
Application no longer appears in active queues.

The Assistant must not say that archiving a single Application archives the
Merchant.

## Documents And Merchant Behavior

When an Application is archived, the derived Documents collection leaves
default active Documents work.

The underlying document rows, requests, metadata, storage references, and files
remain preserved.

Active request, reissue, message, and upload actions are unavailable while the
Application is archived.

The Merchant remains intact. Other Applications for the Merchant are
unaffected. Active Merchant Application counts should exclude archived
Applications.

## Public-Link Behavior

Archiving active incomplete work makes related merchant-facing completion paths
unavailable.

This includes, as applicable:

- Individual packet completion.
- Continuation or Resume.
- Public document upload.
- Document-only upload links.
- Signing entry or signing work.

The Assistant must not expose internal archive terminology to a merchant unless
the product explicitly chooses to do so.

Preferred merchant-facing explanation:

```text
This link is no longer available. Contact the person who sent it if you need help.
```

The Assistant must not reveal:

- Internal route details.
- Archive metadata.
- Authorization details.
- Raw system errors.
- Sensitive information.

Public tokens are not automatically deleted or revoked by Archive. Archive
checks block active use.

## Signed And Completed Evidence

Submitted, signed, finalized, and completed evidence remains preserved.

Archive must never cause accepted signatures to be discarded.

Archive must never ask the merchant to sign again.

Signed PDFs and certificates remain historical evidence.

Protected completed-copy behavior remains governed by its own contract. Archive
alone should not imply completed-copy revocation.

## Manual Reversibility

The first version is technically reversible, but not through a normal
user-facing Unarchive button.

The Assistant may explain:

- Archive metadata can be reversed by an authorized operator.
- Recovery is an internal/manual process in the first version.
- Expired links remain expired.
- Revoked links remain revoked.
- Public link state must be reviewed separately.
- Clearing archive metadata does not guarantee every old link becomes usable
  again.

Do not promise self-service restoration.

## Answer Posture

Archive answers should be clear, direct, calm, operationally accurate, explicit
about what is preserved, and careful not to claim production deployment status
unless it has been separately verified.

Lead with the practical consequence before implementation detail.

Preferred answer shape:

1. What Archive does.
2. What it does not do.
3. Who may perform it.
4. What happens to related records and public links.
5. Whether recovery is available.
6. Any current runtime limitation or unverified deployment state when relevant.

Do not lead with schema fields unless the user asks an engineering question.

## Example User Questions

### "What happens when I archive an Application?"

Say that it leaves active operational queues, its Application status remains
unchanged, and its history and related records are preserved. Active merchant
completion and uploads become unavailable. The Merchant is not archived. Only
admins can archive in the first version.

### "Does Archive delete the Application?"

No. Archive is a soft archive. The Application record and history remain, and
documents, submissions, signatures, artifacts, certificates, and completed-copy
records remain preserved.

### "Is Archived an Application status?"

No. Archive is separate from Application status. The existing Application
status remains unchanged.

### "Can I restore an archived Application?"

Technically yes through an approved internal/manual process. The first version
does not include a normal user-facing Unarchive control. Public links require
separate review and may remain expired or revoked.

### "Can a merchant keep using the link after I archive the Application?"

Active completion, Resume, document upload, and signing paths should become
unavailable. The public experience should show a safe generic unavailable
state. Historical submitted or signed evidence remains intact.

### "What happens to the Documents row?"

It leaves the default active Documents queue because the parent Application is
archived. The underlying documents, requests, metadata, storage references, and
files are preserved.

### "Does archiving an Application archive the Merchant?"

No. The Merchant remains. Other Applications for the Merchant are unaffected.

### "Can a standard user archive an Application?"

No, not in the first usable version. Archive is admin-only and enforced
server-side.

### "Why can't I find an Application anymore?"

Do not immediately assume deletion. Explain that archived Applications are
removed from normal active views. Do not disclose archived data to a standard
user who lacks access. Recommend contacting an admin when appropriate.

### "Can you archive this Application for me?"

Do not claim the Assistant can perform the action unless an approved archive
tool exists. Explain that Archive is an admin action. Direct the user to the
appropriate UI or admin workflow. Do not claim production deployment state
unless it has been separately verified.

## Cross References

- `docs/application-archive.md`: controlling product and implementation
  contract for Application Archive.
- `docs/application-status.md`: Application status semantics and the rule that
  Archived is not an Application status.
- `docs/assistant-brain/04-applications-and-public-completion-lifecycle.md`:
  Applications, public completion, and review routing.
- `docs/assistant-brain/05-documents-and-document-requests.md`: Documents and
  document request ownership.
- `docs/assistant-brain/10-continuation-resume-restart.md`: Resume,
  continuation, and restart language.
- `docs/assistant-brain/13-full-standard-signed-packet.md`: signed-packet
  lifecycle, artifact ownership, and completed-copy delivery context.
- `docs/assistant-brain/15-application-status-and-signed-packet-operational-contract.md`:
  Application status and signed-packet operational separation.
- `docs/assistant-brain/16-application-activity-and-attention-contract.md`:
  Activity, audit, Last Activity, and Attention boundaries.
- `docs/assistant-brain/17-application-and-signed-packet-master-decision-register.md`:
  cross-contract orientation and current-runtime caution.
