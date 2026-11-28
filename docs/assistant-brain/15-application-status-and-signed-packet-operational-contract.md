# Application Status And Signed-Packet Operational Contract

Use `docs/application-status-and-signed-packet-operational-contract.md` as the
source of truth for how Application status, signature requirement,
signed-packet lifecycle, submission, downstream finalization, artifact
ownership, follow-up, and future reporting relate.

Core model:

- Application status and signed-packet lifecycle remain separate.
- Application status is the primary operational lifecycle on the Application.
- Signed-packet lifecycle is subordinate technical context for Applications
  requiring signatures.
- Do not treat signed-packet stages as Application statuses, status-dropdown
  options, or a mixed Application status filter.
- Coordinated presentation can show Application status and signed-packet stage
  together, but it must not become one merged state machine.
- `submitted` means durable merchant completion.
- For signature-required Applications, required signer executions must be
  accepted before the Application becomes `submitted`.
- Completing fields without completing required signatures is not submission.
- A submitted Application may still have signed-packet stage `finalizing`.
- A pre-submission signed packet may be `ready_to_sign` while the Application
  remains `in_progress`.
- Application `submitted` plus an unsigned/incomplete `ready_to_sign` packet is
  not a valid presentation state.
- Finalization, storage, notification, delivery, webhook, or integration
  failures after submission do not reverse submission.
- `submitted` normally does not return to `draft` or `in_progress`; later work
  uses review statuses, `needs_information`, additional requests, attention,
  terminal outcomes, or replacement Applications.
- For v1, `submitted` -> `in_review` remains manual.
- `signatureRequired = true` means signing is required; it does not by itself
  mean an active signed-packet lifecycle exists.
- The technical signed-packet lifecycle begins only when a stable immutable
  frozen packet or authoritative signing execution identity exists.
- One Application owns one merchant submission and one authoritative signed
  artifact set.
- For signed Applications, use the multi-signer-safe invariant: one immutable
  frozen packet, one authoritative signing execution set containing all
  required accepted signer executions, and one authoritative signed artifact
  set.
- Technical artifact attempts, retries, regeneration, and supersession are not
  multiple business agreements.
- Materially different signed content or re-signing requires a replacement
  Application through `replacement_for`.
- Continue and replacement have different intent. Continue creates
  `continued_from`; post-immutable correction creates `replacement_for`.
- Continue into a signed Full Standard child does not mutate or convert the
  parent. The child owns its own package, signature posture, packet setup,
  recipients/signers, frozen packet, signing execution set, submission, and
  artifacts.
- Post-submission document requests and `needs_information` work do not rewrite
  the original signed packet.
- Standard users should see truthful nontechnical artifact states and should
  not receive technical recovery controls, provider payloads, stack traces,
  retry counts, or privileged diagnostics.
- `signatureRequired = null` is legacy or unspecified. Do not infer signed or
  explicitly unsigned behavior from `null`.

Current-runtime caution:

- The supported one-signer Full Standard path enforces accepted execution
  before `submitted` and finalizes from immutable frozen inputs. Current runtime
  may not yet enforce one-way manual `submitted` transitions, multi-signer
  support, append-only Activity, automated retry/exhaustion, Admin-only recovery
  permissions, or coordinated reporting facets. Do not generalize the supported
  path beyond current evidence.

Related ownership:

- `docs/application-status.md`: current Application status semantics.
- `docs/full-standard-signed-packet-contract.md`: signed-packet activation,
  technical stages, freeze, finalization, delivery, and rollback.
- `docs/application-lineage-and-post-sign-correction-contract.md`: Application
  lineage, Continue, Correct and resend, Field Continuity, and replacement.
- `docs/fiserv-self-managed-signing-ceremony.md`: signer evidence, consent,
  signature, initials, and certificate expectations.
- 10N-510: persisted Activity/events, attention conditions, diagnostics,
  retry/exhaustion signaling, and reconciliation with 10N-243.
- `docs/assistant-brain/16-application-activity-and-attention-contract.md`:
  Application Activity, Last Activity separation, non-blocking reliability,
  meaningful failure history, and the Attention boundary.
- 10N-484 and 10N-485: exact v0 presentation, wording, hierarchy, placement,
  visual treatment, and interactions.
