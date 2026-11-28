# QA Scout Runbook

## Purpose

QA Scout is a periodic, read-only-first integrated product QA pass used after one
or more stories have accumulated. It looks for behavior that story-level QA can
miss once independently delivered changes share the same product:

- regressions;
- cross-story contradictions;
- authorization or scope leaks;
- data and read-model inconsistencies;
- interaction and responsive defects;
- stale product assumptions;
- known bugs whose actual blast radius is broader than documented; and
- practical UX friction.

QA Scout complements the delivery workflow in `docs/codex-rules.md` and the
story-level QA in `docs/qa-process.md`; it does not replace either one. Thread A
and Thread B prove a story. QA Scout stress-tests the integrated product after
stories interact.

## Scope Authority

The calling scout prompt defines the bounded test plan:

- time window;
- Linear stories;
- PRs;
- routes and surfaces;
- environments;
- known bugs; and
- special risk areas.

Before testing, read the current relevant product and operating contracts, the
scoped Linear issues, the merged PRs, and the applicable deployment history.
Use the current controlling sources and deployed state rather than stale story
assumptions. Do not hardcode a permanent route list, package list, or product
lane into the scout.

If current controlling sources conflict, stop and report the conflict. Do not
silently choose one source, invent the intended behavior, or use QA to settle a
missing product decision.

## Operating Boundaries

- Begin with read-only observation and reconciliation.
- Do not edit runtime code, tests, schema, migrations, configuration, or product
  data as a response to a finding during an ordinary scout.
- Do not create commits, branches, or pull requests unless the calling prompt
  separately authorizes repository changes.
- Do not test an unscoped destructive action.
- Do not create or update Linear unless the calling prompt explicitly authorizes
  that follow-up.
- Preserve the authorization, organization-isolation, sensitive-data,
  browser-tooling, and cleanup rules in `docs/codex-rules.md` and
  `docs/qa-process.md`.

## Production And Synthetic Data

This policy is governed by `docs/qa-process.md`:

- Production may be inspected read-only using existing authorized real records
  when necessary to verify the actual integrated product.
- Production read-only means observation and reconciliation only. Do not create,
  edit, delete, submit, promote, archive, sign, upload, correct, or otherwise
  mutate Production records during an ordinary QA Scout.
- Do not create Production test users or synthetic Production records.
- Do not expose real customer, bank, identity, document, token, credential, or
  other sensitive values in scout reports or retain them in screenshots, copied
  evidence, fixtures, logs, or tool output used for the report.
- Any test requiring mutation, lifecycle progression, concurrency, rollback,
  side-effect verification, synthetic fixtures, or destructive behavior runs
  only in the approved non-Production environment using synthetic data and the
  repository's guards.
- Never copy real values into synthetic fixtures.
- Clean all synthetic database and external-resource residue, then verify scoped
  counts return to baseline and zero matching residue remains.

A mutating Production operation remains governed by the separate exact
Production-write authority in `docs/codex-rules.md`. QA Scout and its test
requirements never grant that authority.

## Environment Strategy

Choose the smallest combination that proves the scoped integrated behavior:

1. current Production for authorized read-only reality checks;
2. canonical Development for synthetic mutation and lifecycle testing;
3. Preview when remote deployment behavior must be verified; and
4. local runtime for focused browser or reproduction work.

Record the exact environment used for each material observation. Local success
does not prove Preview or Production behavior, and a deployed route rendering
does not prove its mutation path.

Use Codex Chrome for authenticated browser QA as required by
`docs/qa-process.md`. Resolve safe routine setup and tooling friction directly,
including starting or restarting a local runtime and retrying stale browser state.
Do not require the owner to restart or operate tooling Codex can safely handle.

## Test Preparation

Build the scout plan from the calling scope before opening routes:

1. Map each scoped story and PR to its observable product behavior, authority
   boundary, durable facts, read models, and likely neighboring seams.
2. Read known bugs in scope and record their documented behavior and assumed
   blast radius.
3. Identify which checks are read-only and which require synthetic mutation in
   an approved non-Production environment.
4. Identify the allowed, denied, narrower, and cross-organization contexts
   required for authorization proof.
5. Choose representative records and fixture markers without exposing sensitive
   values.
6. Record access, guard, or environment limits that could prevent proof.

## Integrated Seam Testing

Prioritize interactions between recent stories, not only each story in
isolation. Useful seams include:

- lifecycle state ↔ Dashboard and other read models;
- archive behavior ↔ current populations ↔ historical facts;
- auth or role ↔ shell discovery ↔ direct server authorization;
- durable domain facts ↔ presentation surfaces;
- source provenance ↔ Activity;
- provider adapters ↔ rendered observability;
- canonical route changes ↔ redirects, auth, Assistant, and navigation; and
- Clerk or session changes ↔ analytics, Sentry, and Assistant identity cleanup.

These are examples, not permanent product scope. Select seams from the current
stories, contracts, known bugs, and risk areas named by the calling prompt.

For each selected seam, compare the same fact or permission across every relevant
writer, reader, aggregate, navigation entry, and historical surface. Distinguish
durable product truth from a presentation derivation and from provider telemetry.

## Browser QA

Physically exercise visible behavior when browser access exists. Source or CSS
inspection alone is not evidence for claims about:

- hover;
- focus;
- keyboard behavior;
- Escape;
- disclosures;
- menu open and close;
- navigation;
- responsive or mobile behavior;
- clipping or overflow;
- action buttons; or
- route exits.

Use the real route and interaction, including relevant viewport changes, keyboard
input, and open/close or navigation cycles. Review console and server errors where
applicable. Use source inspection to explain a reproduced finding, not as a
substitute for reproduction when browser access exists.

Follow the standalone Playwright restrictions and authenticated-browser recovery
rules in `docs/qa-process.md`. A page loading or an element existing in source is
not interaction proof.

## Authorization And Isolation

Test shell and UI discovery separately from direct server authorization. Hidden
navigation is not proof that a route, action, or read model is protected.

Where roles or scopes matter, verify both:

- an allowed user or context; and
- a denied, narrower, or cross-organization user or context.

Look specifically for:

- hidden UI with permissive direct access;
- visible UI with server denial;
- aggregate or read-model leakage;
- organization or record-isolation failure; and
- stale identity, role, organization, analytics, Sentry, or Assistant context
  after session switches.

Do not use a real customer's sensitive values to prove denial or isolation.

## Known Bugs

- Read known bugs in scope before testing.
- Confirm matching behavior against the existing Linear issue without creating a
  duplicate.
- Report a new finding only when the behavior is new, broader than the existing
  bug, contradicts the bug's assumed scope, or warrants separate ownership.
- Distinguish a known bug from a regression introduced by a recent story or
  deployment.

QA Scout must never create or update Linear unless the calling prompt explicitly
authorizes a follow-up. A recommendation in the report is not authorization to
mutate Linear.

## Observability

When relevant to the calling scope, inspect current first-party observability
read-only, including:

- Vercel deployments, runtime errors, and log patterns;
- Sentry;
- PostHog; and
- other approved current providers.

Correlate suspicious behavior with deployments and PRs where evidence permits,
and label inference as inference. Absence of errors is not proof of correct
product behavior. Provider readiness, telemetry, and aggregate trends do not
replace direct product-path reproduction or durable-state evidence.

## Evidence And Finding Classification

For each material finding, preserve enough safe evidence for another person to
reproduce and own it. Include:

- severity: `P0`, `P1`, `P2`, or `P3`;
- affected story and PR when known;
- environment;
- role or context;
- route or surface;
- reproduction;
- expected behavior;
- actual behavior;
- evidence;
- classification:
  - new regression;
  - pre-existing issue;
  - known Linear bug; or
  - contract or documentation contradiction; and
- recommended owning Linear story, or whether a new Bug story is warranted.

Sanitize screenshots, record identifiers, payloads, logs, URLs, and copied
provider evidence. Do not automatically create issues.

## Reporting Format

Use one integrated verdict:

- `SAFE`;
- `SAFE WITH FOLLOW-UP`;
- `AT RISK`; or
- `BLOCKER`.

Report in this order:

1. **Integrated verdict**
   - verdict and concise rationale;
   - scope, time window, environments, roles, stories, PRs, and surfaces tested.
2. **Material findings**
   - use every field in **Evidence And Finding Classification**.
3. **Known bugs confirmed**
   - existing Linear issue, confirmed scope, and any observed blast-radius change.
4. **Non-blocking polish/accessibility**
   - reproducible P3 or accessibility observations that do not change the verdict.
5. **Areas tested with no findings**
   - exact areas and contexts exercised; do not overstate what each check proves.
6. **Tests that could not be performed and why**
   - blocked test, environment/context, attempted recovery, exact blocker, and
     remaining proof gap.
7. **Highest-value permanent regression coverage**
   - the three to five most valuable regression tests or harness cases suggested
     by the scout.

Explicitly report everything not tested and why. Do not imply proof where access,
guards, unavailable data, or missing authority prevented it.

## Efficiency

Keep QA Scout adversarial but bounded. It is not a manual retest of the entire
application after every batch.

Prioritize:

1. recently changed behavior;
2. cross-story seams;
3. high-risk authority and data boundaries;
4. known weak spots; and
5. representative nearby regressions.

Avoid broad exploratory wandering unrelated to the calling prompt. Expand only
when observed evidence shows a wider blast radius, an authority leak, a product
contract conflict, or a neighboring regression necessary to classify a finding.
