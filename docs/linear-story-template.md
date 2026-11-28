# Linear Story Template

Linear keeps work aligned. It is not the complete product specification,
architecture document, QA runbook, or Codex prompt.

A story should normally be understandable in one or two minutes. Target roughly
100–300 words. Link durable decisions and designs instead of repeating them.

## Template

### Title

Use plain language:

**Verb + recognizable product object + result**

Examples:

- Freeze the reviewed packet before signing
- Show signing progress on Application Detail
- Prevent duplicate merchant submissions
- Store the final signed PDF and certificate

Technical titles are appropriate when the work is genuinely technical. Do not
turn every title into architecture language.

### Outcome

What changes for the product, user, system, or operator when this story is done?

Keep this to a short paragraph.

### Acceptance criteria

Use 3–7 observable checks that prove the outcome.

- Describe results, not an exhaustive implementation plan.
- Include safety or data requirements only when they are specific to the story.
- Link canonical contracts for shared rules.

### Out of scope

List only the nearest areas that could reasonably be mistaken as part of the
story.

### References

Link only what materially controls the work:

- approved design;
- canonical product or lifecycle contract;
- decision register;
- relevant prior issue or PR;
- specific implementation runbook.

### Parent And Child Stories

Use the same template for standalone, parent, and child stories.

A parent owns one durable product or system outcome, its scope, settled
decisions, and controlling references. It may require several children and
need not correspond to one PR. Keep decisions concise and link their canonical
detail. Parent acceptance criteria prove the overall outcome, not merely that
all children are closed.

A child represents independently completable work or a gate needed for the
parent outcome. Link its parent and applicable controlling references. Give it
a bounded outcome and observable acceptance criteria. Implementation children
usually produce one cohesive PR; research, design, or verification children may
instead produce a linked, durable handoff, decision, or proof artifact.

Optional child patterns include Design / v0 Handoff, Technical Research,
Architecture / Data, Implementation, Independent Verification, and Operations /
Release. Use only those with a distinct deliverable or gate; do not create a
child for every activity or thread.

Use Linear blocking relationships for actual prerequisites. State the required
artifact or decision and what allows dependent work to proceed. Parent/child
membership alone does not express a dependency. A completed research artifact
may identify a blocker without clearing the implementation gate.

For v0-backed work, link the pinned source, parity ledger, and approved
adaptations required by `docs/v0-implementation-rules.md`. A completed handoff
does not replace Thread A's source inspection or required parity proof.

### Optional Independent Technical Research A/B

Use two pre-implementation research children when a wrong technical approach
would be costly, such as unfamiliar provider capabilities or material
architecture, lifecycle, or sensitive-data questions. Do not require this for
ordinary low-risk work.

- **Research A — Solution Study:** inspect the actual goal, repository,
  controlling contracts, current first-party documentation, and useful analogous
  patterns. Recommend the simplest durable solution and identify assumptions,
  failure modes, and unresolved product or architecture decisions.
- **Research B — Independent Challenge:** independently restate and investigate
  the same goal and sources. Record a provisional recommendation before reading
  A's findings, then compare. Challenge goal fit, current/native alternatives,
  inherited implementation assumptions, and relevant lifecycle, failure, retry,
  privacy, security, and data boundaries.

When Independent Research A/B is selected, both research children gate
implementation. Link their findings and the reconciled recommendation, including
reasons for resolving material differences. Material disagreement or a missing
product or architecture decision keeps affected implementation blocked; escalate
decisions under `docs/codex-rules.md`.

An implementation child may become Agent Ready when all selected prerequisite
research, design, architecture/data, and human decision gates are satisfied.
Agreement alone is insufficient. Readiness does not grant implementation or
Production-write authority.

Research A/B evaluates the proposed solution. It does not replace implementation
Thread A / Thread B, the pre-coding risk model, fresh-context review, or required
QA under `docs/codex-rules.md` and `docs/qa-process.md`.

## Rules

- One story should represent one coherent outcome.
- An implementation story will usually produce one cohesive PR.
- Implementation delivery follows the default Thread A / Thread B workflow in
  `docs/codex-rules.md` unless the issue or prompt explicitly authorizes an
  override. A separate Verification child is optional; required independent
  verification and completion gates still apply.
- Do not repeat standard repository guardrails, QA instructions, or final-report
  formats inside every story.
- Do not pre-design speculative architecture in Linear.
- Let repository inspection, controlling contracts, and accepted research
  determine implementation details. Stop if they materially conflict.
- When several independent outcomes are required, use separate stories.
- Keep inseparable implementation pieces together; use children for separately
  completable work or explicit gates toward the parent outcome.
- If a story needs thousands of words to be understood, revisit its boundary or
  move durable decisions into a linked canonical document.
