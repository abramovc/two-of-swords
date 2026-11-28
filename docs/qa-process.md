# QA Process

## QA Ownership

Codex owns implementation QA across the delivery workflow. The story and changed
behavior select the required QA Profile; agent assignment does not lower it.

For the default delegated A/B workflow, Thread A is the primary Codex agent and
Thread B is the independent QA subagent delegated within the same conversation
after Thread A's implementation checkpoint:

- Thread A runs minimal implementation QA before creating a local checkpoint.
  Its goal is internal coherence, not independent certification.
- Thread B independently reviews the exact checkpoint and is the primary
  executor of the full selected Profile, including applicable browser, database,
  lifecycle, sensitive-data, compatibility, integration, migration, and remote
  proof.
- Thread A's results may orient Thread B but do not certify the implementation or
  substitute for independent execution.
- Thread B does not fix its own findings. Thread A owns every implementation and
  correction commit; Thread B reviews and retests each new exact SHA.

The full selected Profile must pass before final independent approval. Do not
assume the owner or another human will complete required QA after handoff, and do not
hand the owner a checklist of behavior Codex has the tools and access to test.

When an explicitly authorized low-risk exception proceeds without an independent
QA subagent, Thread A runs the complete proportionate Profile before publishing
the draft PR.

## Proof Integrity

QA must prove the mechanics of the claimed behavior, not merely produce passing
test names or commands.

A material claim is an acceptance criterion or PR statement whose failure could
change authorization, organization isolation, protected-data handling, durable
state, lifecycle progression, concurrency ownership, external side effects,
recovery, or compatibility. Closely related cases using the same product path
and proof mechanism may be grouped. Routine file lists and static-check results
do not require individual proof-matrix entries.

A real production operation means the actual repository route, action, service,
or writer used by the product, executed with synthetic fixtures against the
approved non-Production environment. It never authorizes Production database,
Blob, email, queue, API, or browser mutations.

QA requirements themselves never authorize a Production mutation. Read-only
Production verification may follow the applicable QA rules. Codex may perform a
mutating Production smoke test or cleanup only when the owner's exact
Production-write authorization separately includes those writes in its frozen
scope. If mutating Production QA was not explicitly authorized, stop before
performing it.

Lower-level fixtures may supplement proof, but a material claim about a product
mutation must exercise its actual repository writer or route boundary with
synthetic non-Production data. If that cannot be done safely:

- identify the blocker;
- use the closest substitute;
- state exactly what the substitute does not prove;
- do not make the broader full-path claim.

For work covered by the High-Risk Independent Verification Gate in
`docs/codex-rules.md`, record a compact contract-to-proof matrix for each
material claim:

- production path;
- test mechanism;
- durable assertion;
- real operation or synthetic substitute;
- result;
- remaining limitation.

For other work, the short proof checklist below remains sufficient. A passing
test name or command is not proof unless its mechanics exercise the claimed
behavior.

## Before Implementation

Translate the acceptance criteria into a short internal proof checklist.

Identify the one or two highest-risk behaviors first. Examples include:

- authorization or organization isolation;
- sensitive-data boundaries;
- lifecycle transitions;
- database writes;
- migration compatibility;
- concurrency;
- browser interactions;
- responsive behavior.

Decide how those risks will be proven before completing the surrounding
implementation.

Do not add this internal checklist to Linear unless it contains a durable product
decision.

## Thread A Minimal Implementation QA

Thread A must not hand obviously broken work to Thread B. Before creating the
local checkpoint, run only the smallest checks needed to show the implementation
is internally coherent:

- typecheck where relevant;
- lint for affected source where relevant;
- focused unit or contract tests directly related to the changed behavior;
- `git diff --check`;
- exact diff, scope, and staged-content inspection;
- the smallest build or runtime sanity check needed when static and focused
  checks cannot establish basic coherence.

For v0-backed implementation, the focused rendered and behavioral parity proof
required by `docs/v0-implementation-rules.md` is part of Thread A's pre-checkpoint
coherence gate. This does not require Thread A to duplicate Thread B's full
selected QA Profile.

Minimal implementation QA is not Profile 1 and does not downgrade or partially
satisfy the Profile selected for final approval. Thread A may perform additional
focused proof when needed to understand or repair its implementation, but should
not automatically duplicate Thread B's full browser, database, lifecycle,
sensitive-data, compatibility, integration, signing, PDF, or migration matrices.

Before committing, Thread A must remove unrelated work, stage only story-owned
paths or hunks, inspect the staged delta, and stop if story-owned and unrelated
changes cannot be separated safely. The local checkpoint is an immutable review
target, not approval, review readiness, or evidence that the change is safe to
merge.

## Thread B Independent QA

Thread B normally front-loads verification in this order:

1. **Identity and contract:** confirm the exact checkpoint SHA and base, clean
   worktree and index, current Linear story, and controlling documents or
   approved Product contract.
2. **Static high-leverage review:** inspect the complete base-to-checkpoint diff,
   scope, blast radius, architecture, relevant provider-contract assumptions,
   auth, security, and data boundaries, and applicable migration, persistence,
   or external-effect boundaries.
3. **Proof-mechanics audit:** inspect changed or new tests before trusting them
   and mechanically challenge high-risk proof, including negative or adversarial
   cases when proportionate.
4. **Cheap executable checks:** run focused tests, typecheck, lint,
   `git diff --check`, and a build when relevant.
5. **Real Product QA:** exercise applicable browser interaction, database
   before-and-after state, lifecycle, auth, sensitive-data, Blob or other
   external effects, and cleanup.
6. **Remote-only checks:** complete applicable Preview, CI, deployment, and
   Sentry or release-correlation proof.

This is a default efficiency heuristic, not a rigid sequence when the story
requires otherwise. Find broad, cheap problems before spending time on expensive
runtime proof, while still executing the complete selected QA Profile, nearest
likely regression, and applicable failure or compatibility matrices.

Thread B reports findings without changing the implementation. Apply the review
verdicts and automatic retargeting authority in **Default Delivery Workflow** in
`docs/codex-rules.md`. On a valid handoff from the existing Thread A, Thread B
immediately resumes independent review of the exact correction SHA and reruns
every affected local and remote proof under **Corrections During QA** below.
Final approval applies only to the exact SHA for which every mandatory check
passed.

Any content-changing commit, amendment, rebase, or merge invalidates prior
approval. Thread B never approves its own code correction.

### Proof-Mechanics Audit

For auth, security, persistence, lifecycle, concurrency, external-effect, or
other high-risk work, review the proof mechanics before relying on passing
commands. Ask:

- Can this test pass while the invariant is false?
- Can an unsupported export, wrapper, helper, or control-flow shape escape it?
- Does it prove authority, ordering, or control-flow dominance, or only that an
  auth or helper name exists?
- Does it verify failure paths as well as happy paths?
- Can an adversarial negative fixture defeat it?
- Is the test more complex than the behavior it protects?

Challenge a new test's broad security claim before moving into expensive
browser, database, or Blob QA. Do not require generalized static-analysis
machinery when a smaller direct proof is more appropriate.

### Findings And Deferrals

A finding that makes a checkpoint unapprovable does not automatically end QA.
Thread B must continue every remaining review or test step that is safe,
independently meaningful, not physically or access blocked, not
Production-mutating, and not dependent on a missing Product or architecture
decision. The goal is one consolidated finding set for the exact checkpoint so
Thread A can correct all known defects in one bounded pass.

Only a specific test may be deferred when that exact test is unsafe, impossible,
Production-only, access blocked, or invalid without a missing decision. Record
the exact reason and remaining proof. "The checkpoint was already failing" is
not a valid reason to skip safe QA.

A compact finding report includes:

- exact fixed base SHA, reviewed SHA, and review verdict;
- consolidated findings from completed safe review;
- tests and proof actually completed;
- specifically deferred verification and the exact reason;
- proof that must be rerun after correction;
- why all corrections are bounded for `CORRECTION REQUIRED`, or the exact
  decision needed from the owner for `HUMAN DECISION REQUIRED`;
- next owner/action, including direct delivery of bounded findings to existing
  Thread A under **Corrections During QA**.

Record execution phase, operational blocker, next owner, and remaining proof
separately from the review verdict. Unavailable browser access, pending CI,
failed message delivery, or inaccessible commits are not automatically
implementation defects or Product decisions. If only verification is blocked,
leave the verdict pending; never infer `APPROVED` from missing evidence. Resolve
safe routine blockers and resume; report any required access or action without
misclassifying it as a Product decision or routing it as a code correction.

### Fresh-Context Independent Audit

For work covered by the High-Risk Independent Verification Gate, Thread B must:

- compare the exact checkpoint diff with the base;
- inspect deleted and replaced test logic;
- review proof mechanics, not only test names;
- compare material PR claims with the contract-to-proof matrix;
- record the reviewer or context, exact SHA, and result.

An implementation-author self-review does not satisfy this gate. Any material
correction invalidates the affected audit result. Thread B must rerun affected
proof and repeat the independent review against the new SHA.

Fresh-context independence means independence from implementation authorship,
not a separate top-level conversation. A separate reviewer context in a delegated
QA subagent satisfies this requirement when it did not design or implement the
change; Thread A cannot independently certify its own implementation.
The same Thread B may review successive Thread A correction SHAs; exchanging
findings and handoffs does not itself compromise independence. B must not take
over implementation design or corrections and then certify its own work.

### Remote-Only Verification

Follow the Verification-Publication Exception in `docs/codex-rules.md` when
mandatory Preview or CI evidence cannot exist before publication.

- Prefer the least-public mechanism that produces the required proof.
- Inspect the local checkpoint before publishing and confirm the remote branch
  `HEAD` equals the exact reviewed SHA.
- Treat a verification push or verification draft PR as pending verification,
  not approval or review readiness.
- Record the remote run or deployment and the exact SHA it exercised.
- Apply the same verdict and correction loop to remote findings without fixing
  them. After a valid handoff, repeat affected review and remote proof against
  the exact correction SHA, reusing any existing verification draft PR.

## Browser QA

When the selected Profile covers a route, screen, form, interaction, navigation,
layout, or visible behavior, Thread B normally tests the real product path in the
browser. Thread A does so for basic coherence (including the required v0 parity
proof above) or focused repair.

Use the Codex Chrome extension for authenticated routes and the Codex browser
or Chrome extension for public routes. Do not use standalone Playwright browser
QA unless the owner explicitly approves it.

Use the owner’s existing local development server when it is healthy.

If no usable local server is running, start:

```bash
npm run dev
```

Use the active port reported by Next.js.

After `npm run build`, `npm run pre-pr`, or unexpected local behavior, assume the
current development server may be stale.

If the browser shows stale chunks, old behavior, a blank page, hydration errors,
a runtime overlay, or a connection failure:

1. restart `npm run dev`;
2. use the active port;
3. hard refresh the scoped route;
4. confirm the current change is present;
5. inspect the browser console and relevant server output;
6. complete the actual user interaction;
7. test the nearest likely regression.

A stale build is not a reason to skip browser QA or defer it to the owner.

A page compiling, loading, or rendering without the relevant interaction is not
browser QA.

Resolve safe, routine setup and tool friction yourself. Report a blocker only
when access, approval, destructive action, or a missing decision genuinely
prevents progress.

## Database Side-Effect QA

For server actions, submissions, lifecycle transitions, inserts, updates,
deletes, or other mutations:

- inspect the relevant state before the action;
- perform the real action;
- inspect the resulting state;
- confirm expected rows or tables changed;
- confirm nearby unrelated rows or tables did not change;
- verify organization and record isolation when relevant.

A success message in the UI does not prove that the correct database mutation
occurred.

Use synthetic data only.

## Evidence Must Prove The Claim

A passing test counts only when its mechanics prove the claimed behavior.

### Existing-Test Parity

Before replacing or substantially rewriting a high-risk test:

- inspect the base version;
- enumerate removed assertions, barriers, independent actors, and durable-state
  checks;
- map each invariant to retained or replacement coverage;
- keep the old test until parity is demonstrated;
- report intentionally removed coverage and why it no longer applies.

Reviewing only the replacement test is insufficient.

### Distributed Side Effects

For database work combined with external effects, prove the applicable cases:

- failure before database commit;
- database committed but the response was lost;
- external write succeeded but database activation failed;
- source data or revision changed during work;
- ownership or lease was lost;
- cleanup failed;
- retry after failure;
- retry after abandonment;
- prior-version persisted records or artifacts.

Compensation must be based on reconciled persisted state, not the presence of an
exception alone.

### Concurrency

Concurrency proof requires:

- independent pinned database sessions or equivalent independent actors;
- observable barriers or locks that control the interleaving;
- assertions for winner and loser outcomes;
- final durable-state assertions after both operations finish;
- fail-closed behavior for stale or conflicting operations.

`Promise.all` using one shared client is not independent-session concurrency
proof. Do not rely on timing-only sleeps where a controlled barrier is possible.

### Coupled Side Effects

When one product operation updates multiple records or invokes multiple
triggers or hooks:

- exercise the actual product writer;
- assert the total combined effect;
- do not infer combined correctness from isolated trigger or table tests.

Examples include one save producing one revision, one submission producing one
event, or one retry producing one active artifact.

### Authorization And Isolation

Test both:

- an allowed organization or user;
- a denied or cross-organization attempt.

### Sensitive Data

Prove that raw protected values do not enter generic JSON, browser props, logs,
analytics, URLs, debug output, or safe read models.

### Prior-Version Compatibility

Claims of backward compatibility must use a fixture matching the actual prior
persisted shape. Current data with an older filename, Blob key, or version label
is not sufficient.

If compatibility is intentionally unsupported, Production preflight must make
incompatible persisted state an explicit halt condition.

### Cleanup And Residue

Tests that create database rows or external objects must:

- record before counts or scoped baselines;
- use a stable run marker or independently derived resource prefix;
- discover interrupted or partially persisted external objects even when no
  successful database row recorded them;
- clean up all scoped fixture records and external objects;
- verify scoped counts return to baseline;
- verify zero matching residue.

### Browser Behavior

Exercise the real route and interaction. Do not describe a helper-level or mocked
test as browser or end-to-end proof.

### Migrations

Verify the exact database target, migration history, resulting schema, and
focused runtime behavior.

Do not infer proof from a command merely returning green. Inspect what it
actually exercised.

Do not weaken a test to make it pass.

## QA Profiles

Select the Profile from the story and changed behavior. Thread B must
independently satisfy the complete selected Profile before final approval;
Thread A's minimal implementation QA is not a lower Profile or a substitute. An
explicitly authorized low-risk exception without an independent QA subagent
requires Thread A to satisfy the complete proportionate Profile itself.

### Profile 1 — Static

Use for docs, copy, types, and non-runtime refactors.

Run as applicable:

- focused tests;
- typecheck;
- lint;
- build when runtime code changed;
- `npm run pre-pr` when available;
- `git diff --check`;
- `git status --short --branch`.

### Profile 2 — Browser

Use for user-visible routes and interactions.

Required:

- Profile 1;
- browser extension QA;
- actual happy path;
- nearest regression path;
- console and server-error review;
- narrow/mobile behavior when relevant.

### Profile 3 — Database Side Effects

Use for mutations and lifecycle changes.

Required:

- Profile 1;
- Profile 2 when UI-driven;
- targeted before-and-after database evidence;
- expected changed and unchanged state;
- isolation checks when relevant.

### Profile 4 — Migration And Environment

Use for schema, migrations, storage, environment variables, and
Production-sensitive behavior.

Required:

- exact Development target verification;
- generated migration review;
- migration history and schema verification;
- focused integration proof;
- relevant regression proof;
- the human-approved Production workflow in `docs/database-migrations.md`.

For migrations, follow the authoritative
[coordinated workflow](database-migrations.md#coordinated-sandbox-and-production-migrations)
for explicit Sandbox applicability, target-specific evidence and independent
persisted verification by a verifier that did not execute the rollout. Exact-SHA
artifact approval follows required implementation/Development/Preview proof and
precedes operational authorization. Post-write verification is a subsequent
rollout gate, not a prerequisite requiring Production execution before artifact
approval. Report the artifact verdict separately from each target's operation
status, current schema/bookkeeping readiness, remaining proof and merge readiness;
preserve verified partial success under that workflow's stop rules.

## Corrections During QA

Follow the verdicts and authority in **Default Delivery Workflow** in
`docs/codex-rules.md`:

1. Thread B records the finding, continues every remaining safe and independently
   meaningful step under **Findings And Deferrals**, then consolidates findings
   and classifies the exact reviewed SHA without editing the implementation.
2. For `CORRECTION REQUIRED`, B sends that consolidated set directly to the
   existing A, identifying the task, A/B pair, fixed base, and reviewed SHA.
   For `HUMAN DECISION REQUIRED`, stop correction implementation and escalate
   the decision to the owner instead.
3. Thread A reproduces bounded defects as needed, fixes them with additive
   commits, runs focused author-side QA, and sends the correction handoff below
   directly to existing B. A must stop and escalate if a decision boundary
   emerges; a correction request does not authorize changing the agreed contract.
4. B validates the handoff, records the accepted exact target, and immediately
   resumes independent verification without another human prompt. Review the
   correction delta, rerun failing and affected adjacent local or remote proof,
   complete any previously deferred required proof when possible, and review the
   complete fixed-base-to-new-SHA diff again.
5. Consolidate and classify again; repeat until `APPROVED` or a decision boundary
   stops correction implementation. Operational blockers remain separately
   recorded and never imply approval.

Thread A's correction handoff must contain:

- task identity and the existing A/B pair: the primary agent and designated QA
  subagent;
- fixed base SHA;
- previously reviewed SHA;
- new exact additive correction SHA;
- findings addressed and the correction summary;
- focused Thread A QA performed and results;
- remaining limitations.

B must verify that the handoff belongs to the active task and existing A/B pair,
matches the fixed base and currently reviewed SHA, and identifies an accessible
exact commit that is an additive descendant of that reviewed SHA. Inspect its
ancestry for history replacement or a changed base, confirm a clean worktree and
index at the exact target before executing proof, and independently confirm the
correction remains within scope. A's claim of boundedness is not sufficient.

Keep one active review target. Reject stale, duplicate, backward, malformed,
wrong-task, non-descendant, or otherwise invalid handoffs without retargeting or
restarting completed review. Record the reason and request a valid handoff from
A when repair is needed. A failed delivery or inaccessible commit leaves the
handoff pending, not accepted. Record delivery and B's acceptance; branch movement
alone cannot substitute for either. Explicit task-specific restrictions still
apply.

Do not rerun unrelated broad suites unless the correction affects them.

A substantive defect found after verification publication or PR creation keeps
approval pending or withdraws prior approval, as applicable. Determine what proof
was missed and apply the same verdict and correction loop before approval.

## Scope And Efficiency

QA should be focused, not shallow and not broad.

- Prove the changed behavior.
- Check the nearest regression.
- Test the real product path.
- Do not wander through unrelated routes or systems.
- Do not replace focused proof with broad narration.
- Run expensive full checks against a stable Thread A checkpoint, then rerun only
  affected proof after a correction unless the correction changes the broader
  risk surface.

## Final Handoff

Thread A's initial checkpoint handoff reports:

- checkpoint SHA;
- files and behavior changed;
- minimal implementation QA performed;
- anything not yet proven;
- confirmation that the checkpoint was not pushed or described as approved.

For a correction, A sends the fields required by **Corrections During QA**
directly to existing B, with the same no-push and no-approval confirmation.

Thread B's final report includes:

- fixed base SHA, reviewed SHA, and review verdict (or pending verification);
- behavior tested;
- environment and browser routes used;
- database records or tables checked;
- evidence for the highest-risk acceptance criteria;
- static checks passed;
- correction SHAs independently reverified;
- anything genuinely not proven;
- execution phase, any operational blocker, next owner/action, and remaining
  proof;
- consolidated findings and routing, or the exact human decision required, as
  applicable;
- exact approved SHA only for `APPROVED`, and draft PR link when one exists
  (identify a verification draft PR as pending approval).

For work covered by the High-Risk Independent Verification Gate, also report:

High-risk gate, when applicable:

- Independent reviewer:
- Exact reviewed SHA (approved only for `APPROVED`):
- Material claims proved through real product paths:
- Synthetic substitutes and their limitations:
- Existing-test parity result:
- Distributed-failure and prior-version coverage:
- Complete-diff audit result:
- Unresolved proof gaps:

A review-ready high-risk handoff requires `Unresolved proof gaps: None` for the
exact approved SHA. Do not duplicate the complete working proof matrix in the
final handoff.

Do not report “QA passed” without the evidence supporting the claim.

Do not convert QA Codex can perform into a checklist for the owner. If required QA is
genuinely blocked, state the exact blocker and remaining verification without
claiming merge readiness.
