# Codex Rules

These are the default engineering rails for Two of Swords.

The Linear story defines the outcome. The repository, canonical documents,
approved designs, and existing runtime define implementation truth.

## Engineering Standard

Work with senior engineering judgment:

- Understand the product outcome before editing.
- Inspect the relevant implementation before choosing a solution.
- Prefer the smallest correct change that fits existing patterns.
- Reuse proven code and contracts instead of creating parallel systems.
- Avoid speculative abstractions, generalized frameworks, and unrelated cleanup.
- Make code earn its place in the repository.
- Stop when a missing product decision would otherwise be replaced with an
  architectural guess.

More code, documentation, tests, or narration are not automatically more
rigorous. Use only what improves correctness, clarity, or product value.

For a bounded bug or small Product change, stop and reassess before continuing
when the implementation begins creating disproportionate machinery, such as a
generalized framework, repository-wide scanner or analyzer, broad abstraction
unrelated to the Product outcome, hundreds or thousands of lines for a narrow
fix, or a large blast-radius expansion caused primarily by the chosen
architecture. This is not a hard line-count rule. Disproportionate implementation
growth is a signal that the architecture may be wrong; re-evaluate it instead of
rationalizing the complexity.

For provider-backed behavior such as Clerk, Next.js, Vercel, Neon, Sentry, or
PostHog, prefer the current first-party provider contract over inventing
compensating infrastructure.

## Focused Start

Begin with the minimum context required to complete the story.

Before editing, inspect the current branch and working tree. If safe and not
already on the task branch, update `main` and create or check out an
issue-specific branch; otherwise preserve existing work and stop.

1. Read the Linear story.
2. Read only the documents directly linked by the story or clearly controlling
   the changed behavior.
3. Inspect the existing implementation, tests, and relevant recent history for
   the affected area.
4. Identify:
   - what already exists;
   - the smallest correct change;
   - the one or two highest-risk behaviors;
   - how those risks will be proven.
5. Start implementation once the path is clear.

Do not:

- inventory every available skill, plugin, or project document;
- scan the entire repository without a specific question;
- reread the same sources repeatedly;
- continue exploring merely because more context exists;
- replace implementation progress with broad narration.

Expand the search only when concrete repository evidence creates a blocker or
material ambiguity.

## Scope

- Read the Linear story before editing.
- Treat `review-only`, `docs-only`, `Linear-only`, `local/visual-only`, and
  similar boundaries literally.
- Do not broaden the story because adjacent code looks related.
- Preserve unrelated user and branch changes.
- Use `docs/linear-story-template.md` when creating or updating stories.
- Keep stories concise and link canonical contracts instead of repeating them.

## Default Delivery Workflow

Broad, lifecycle-sensitive, security-sensitive, persistence-sensitive,
auth-sensitive, compatibility-sensitive, or otherwise meaningful implementation
work uses the delegated A/B workflow unless the issue or prompt explicitly
authorizes an override.

Thread A is the primary Codex agent responsible for implementation and additive
corrections. After creating its implementation checkpoint, Thread A delegates
independent verification to Thread B, a separate QA subagent within the same Codex
conversation. Separate top-level conversations are not required. Prefer one
independent QA subagent; additional specialists are optional only when
demonstrated scope or risk warrants them. Thread B retains responsibility for
the consolidated verdict and publication.

Independence comes from a separate reviewer context that did not design or
implement the change, not from a separate conversation. Thread A cannot
independently certify its own implementation, and Thread B cannot implement its
own corrections.

Thread A owns review and implementation:

1. Begin with review. A review-only instruction remains a literal no-write
   boundary.
2. If the review is clean and implementation is then authorized, the same
   Thread A implements. Ending the review phase does not require a new thread.
3. Run the minimal implementation QA defined in `docs/qa-process.md`.
4. Create a local checkpoint commit containing only the story-owned change.
5. Do not push or open a PR.
6. Do not duplicate the full selected QA Profile that Thread B will execute.

The local checkpoint is an immutable review target, not approval. Do not call it
verified, independently approved, review-ready, or safe to merge.

Thread B owns independent verification and publication:

1. Confirm the exact checkpoint SHA and base, then independently review the
   implementation and execute the full QA Profile selected under
   `docs/qa-process.md`.
2. Do not edit or fix the implementation under review. After completing safe QA,
   consolidate findings and classify the exact reviewed SHA using the verdicts
   below.
3. Thread A owns every implementation and correction commit. After Thread B
   begins review, corrections in the automatic loop must use additive commits,
   without amending or rewriting the reviewed checkpoint.
4. Independently review and retest every corrected SHA, including any required
   remote-only evidence.
5. Approve only the exact SHA for which all required local and remote proof
   passed. Any content-changing commit, amendment, rebase, or merge invalidates
   prior approval.
6. Push the approved branch and open one draft PR against `main`, or update the
   existing verification draft PR, without changing the approved state.
7. Do not merge. the owner remains merge authority.

An unapprovable finding does not by itself end Thread B's review. Thread B must
continue every remaining check that is safe, independently meaningful,
accessible, non-Production-mutating, and not dependent on a missing Product or
architecture decision. Return one consolidated finding set for the exact
checkpoint; follow the specific defer and reporting rules in
`docs/qa-process.md`.

Thread B uses three review verdicts:

- `APPROVED`: all required proof passed for the exact SHA. Proceed to exact-SHA
  publication and the draft PR under these rules; the owner remains the
  merge gate.
- `CORRECTION REQUIRED`: implementation findings are all bounded by the accepted
  Product contract, scope, material architecture, and agreed Product behavior.
  Thread B must send the consolidated findings directly to the existing Thread
  A without another human prompt.
- `HUMAN DECISION REQUIRED`: a missing Product decision, contract change or
  contradiction, material scope expansion, material architecture change or
  ambiguity, or change to agreed Product behavior requires the owner's
  decision. Stop correction implementation and escalate. This verdict takes
  precedence in a mixed finding set; safe independent QA must still continue.

For bounded corrections within an authorized implementation task, Thread A runs
focused author-side QA and sends the exact additive correction SHA directly to
the existing Thread B. This handoff automatically authorizes retargeting after B
validates task identity, the fixed base, ancestry, correction scope, and exact
SHA under **Corrections During QA** in `docs/qa-process.md`. B immediately resumes
independent verification; repeat the A/B loop as many times as necessary without
additional the owner authorization. A changed branch `HEAD` alone never
retargets B. Until a valid handoff is accepted, the prior checkpoint remains the
only valid review target. If A encounters a decision boundary while correcting,
stop correction implementation and escalate under the same rule.

These verdicts are not the entire execution-state model. Record operational
blockers separately under **Findings And Deferrals** in `docs/qa-process.md`.
Explicit task-specific restrictions override the default automatic loop. The
loop does not waive independent verification, publication, high-risk, or
separately human-authorized Production-write gates.

If repository evidence changes the intended product boundary, stop and report
before coding.

### Verification-Publication Exception

Thread B may publish the exact reviewed checkpoint only to the minimum extent
required to obtain mandatory remote-only verification. Prefer the least-public
mechanism that can produce the evidence.

- If pushing the branch is sufficient for required Preview or CI proof, Thread B
  may push the exact reviewed SHA without opening a PR.
- If the required proof runs only after PR creation, Thread B may open a draft PR
  for verification before final independent approval.
- A verification push or verification draft PR is not approval and must not be
  described as review-ready or independently approved.
- Before publishing, Thread B must confirm the branch `HEAD` is the exact SHA it
  reviewed. It must not modify, amend, rebase, merge, format, or otherwise change
  that state while publishing it.
- Final approval remains pending until all mandatory local and remote QA for the
  selected Profile passes.
- Remote findings enter the same verdict and correction loop above. Thread B
  does not fix them; after a valid correction handoff, B independently reviews
  the new exact SHA and repeats all affected remote verification. Reuse any
  existing verification draft PR.

Do not use this exception to publish ordinary implementation work before Thread
B has independently inspected the local checkpoint.

### Explicit Low-Risk Exception

Clearly bounded low-risk work may proceed without an independent QA subagent,
with Thread A owning review, implementation, proportionate QA, commit, push, and
draft PR, only when the issue or prompt explicitly authorizes that simplified
workflow. Examples may include docs-only changes, tiny copy changes, or isolated
low-risk visual cleanup.

Do not use the exception when scope or risk is ambiguous. Lifecycle,
persistence, auth, sensitive-data, migration, compatibility, or otherwise
meaningful work defaults to the delegated A/B workflow.

## Production Migration Authority

Production migrations require a dedicated review-only Production preflight under
`docs/database-migrations.md`. Production migrations are human-approved, not
necessarily human-executed: The owner decides whether the Production write occurs,
and Codex may never independently decide to migrate Production.

Use the [coordinated migration workflow](database-migrations.md#coordinated-sandbox-and-production-migrations)
for applicable Sandbox and Production scopes in one conversation. Dedicated
Production preflight means a distinct read-only scope, not a separate human
exchange. One populated packet and one explicit approval may contain separately
scoped Sandbox and conditional Production authorizations. The primary agent
coordinates executor and independent verifier subagents under that workflow;
automatic correction handoffs never grant rollout retry or repair authority.

A normal implementation task, PR approval, merge approval, deployment approval,
Development or Preview migration approval, successful Development QA, or generic
language such as "proceed" does not authorize a Production write. Authorization
must separately freeze the exact Production target, commit, migration filenames
and hashes, Drizzle bookkeeping, and any mutating smoke or cleanup scope.

After a successful preflight and the owner's exact Production-write authorization,
Codex may:

- execute only the approved named migrations through the verified Production SQL
  surface;
- perform only the specifically approved append-only Drizzle bookkeeping;
- perform the required schema and data verification;
- perform only explicitly approved Production smoke and cleanup; and
- report the result without exposing secrets or sensitive data.

That authority does not extend to another migration, data correction, repair,
retry after an ambiguous result, deployment, environment change, destructive
change not separately and specifically authorized under the Tier 3 rules, or
unrelated cleanup. Stop and report on changed authorization facts, failed required
assertions or migration-specific safety invariants, exceeded approved
execution/proof bounds, or unexpected or ambiguous execution outcomes under
[Live-Traffic Evidence](database-migrations.md#live-traffic-evidence).
Observational changes alone do not invalidate authorization. Never infer that an
exception means a Production transaction did not commit; reconcile persisted
schema and history before requesting any new authority.

Reports must not include connection strings, credentials, tokens, encryption
keys, or sensitive customer data. Destructive or irreversible Production work
requires stronger explicit authorization naming the effect and the approved
backup/restore, rollback, or fix-forward posture.

## High-Risk Independent Verification Gate

This gate applies when a change introduces or materially changes a high-risk
boundary and a defect could cause unauthorized access, organization-isolation
failure, protected-data exposure, incorrect durable state, duplicated or
irreversible effects, external-resource loss, an unrecoverable lifecycle state,
or incompatible persisted data.

High-risk boundaries include:

- migrations and database functions or triggers;
- material multi-table writes;
- concurrency, leases, ownership, idempotency, or retries;
- recovery and cleanup after partial failure;
- external effects such as Blob storage, email, APIs, or queues;
- protected or sensitive data;
- auth or organization isolation;
- submission, signing, finalization, or other irreversible actions;
- backward compatibility with persisted data or artifacts.

The gate does not activate merely because code calls an established guarded
writer, renders existing data, changes UI or copy, or makes a
behavior-preserving refactor. It activates only when the relevant contract or
high-risk boundary changes.

Before coding, record a compact risk model covering:

- durable invariants;
- production callers, writers, resolvers, and consumers;
- transaction and external-side-effect boundaries;
- ambiguous outcomes, including committed-but-response-lost behavior;
- ownership and concurrency races;
- cleanup and retry after recoverable failures;
- existing persisted data and prior-version compatibility;
- the real product operation required for QA;
- existing high-risk tests that must retain parity.

The story defines scope, not an exhaustive failure inventory. Identify missing
failure cases and unsafe assumptions within the affected contract without
broadening the product outcome.

Before final independent approval:

1. Complete the proof and applicable failure matrices required by
   `docs/qa-process.md`.
2. Prove parity before deleting, replacing, or substantially rewriting existing
   high-risk tests.
3. Have Thread B review the exact checkpoint diff and proof mechanics from a
   fresh context that did not design or implement the change.
4. Return every material finding to Thread A for a correction commit and rerun
   affected proof against the new exact SHA.
5. Repeat the independent review after every material correction.

An implementation-author self-review does not satisfy the fresh-context
requirement. If a fresh context is unavailable or a material proof cannot be
completed, do not give final approval or describe the work as review-ready.
Report the exact incomplete gate.

Never infer that an exception proves a database transaction did not commit.
Reconcile ambiguous outcomes from persisted state before compensating for an
external side effect.

## Local Checkpoint And Verified Publication

Before Thread A creates the local checkpoint:

1. Review the exact diff against the story and confirm the implementation remains
   inside scope.
2. Run minimal implementation QA and resolve obvious coherence failures.
3. Stage only story-owned paths or hunks and inspect the staged content.
4. Preserve unrelated user and branch changes. Do not stash, reset, overwrite,
   or silently include them. Stop if the changes cannot be separated safely.
5. Commit locally using the Linear issue key when one exists.

Under the default delegated A/B workflow, the checkpoint intentionally precedes
full independent QA. It must not be pushed or used to claim completion by Thread
A.

After Thread B completes the selected QA Profile and approves the exact SHA,
Thread B may push that unchanged state and open the draft PR. If mandatory proof
requires earlier remote publication, follow the Verification-Publication
Exception and keep approval pending.

Do not report implementation complete merely because code exists, a checkpoint
exists, or commands are green. When work cannot be independently verified,
report the exact blocker without claiming approval.

## QA

Follow `docs/qa-process.md`.

Codex owns implementation QA across Thread A and Thread B. Thread A owns minimal
author-side coherence checks; Thread B owns the full independent QA gate. Do not
defer required testing to the owner when Codex has the tools and access to perform it.

Use synthetic data for QA mutations and fixtures. Authorized read-only Production
verification may inspect existing records under `docs/qa-process.md`, but real
customer, bank, identity, document, or other sensitive values must never be
exposed in reports or copied into synthetic fixtures. QA requirements never
authorize a Production mutation.

## Canonical Product Rules

Use the controlling documents rather than copying their contents into every
story:

- Public forms: `docs/public-form-sensitive-data-posture.md`
- Packet lifecycle: `docs/first-usable-packet-data-lifecycle.md`
- Sensitive data: `docs/sensitive-data-boundaries.md`
- Online Forms sequence: `docs/online-forms-implementation-sequence.md`
- Database migrations: `docs/database-migrations.md`
- v0 implementation: `docs/v0-implementation-rules.md`

Do not change schema, migrations, routes, auth, environments, deployments,
Linear, or unrelated documentation unless the story explicitly requires it.

## Final Report

Keep the handoff concise and role-specific:

- outcome;
- files changed;
- acceptance criteria status;
- QA evidence;
- anything not proven;
- Thread A checkpoint SHA, or Thread B reviewed SHA and verdict (or pending
  verification);
- next owner/action and any operational blocker;
- approved SHA and draft PR link only as applicable.

Use **Final Handoff** in `docs/qa-process.md` for correction handoff details.

For review-only work, lead with the verdict and concrete findings.
