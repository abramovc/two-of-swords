# Application and Signed-Packet Master Decision Register

Use
`docs/application-and-signed-packet-master-decision-register.md` as the
cross-contract orientation layer for Application lineage, Application status,
signed-packet lifecycle, submission, artifacts, Activity, Last Activity,
Attention, Assignment boundaries, Field Continuity boundaries, and current
runtime gaps.

This Assistant Brain summary is not a replacement for the register or the
detailed owning contracts.

10N-620 qualification: Application lineage material in this summary and the
register is preserved prior design. No Application-to-Application lineage
persistence or Related Applications read model ships. `continued_from` and
`replacement_for` are deferred and unsettled for current Operational
Intelligence, do not control Activity architecture, and are not dependencies
for 10N-621 or 10N-622.

Core model:

- Application is the primary operational object.
- Application status and signed-packet lifecycle remain separate.
- `submitted` is the durable merchant-completion boundary.
- For signature-required Applications, required signatures and initials must be
  durably accepted before submission.
- Submission is normally one way. Runtime may not yet enforce every target
  transition rule.
- Public Resume is shipped same-session behavior. The contrasting Application
  Continue and lineage model remain deferred prior design.
- `/forms/continue/[token]` is currently public Resume. It returns to the same
  public session and same Application, creates no lineage, and has not yet been
  renamed to `/forms/resume/[token]`.
- The preserved `continued_from`, `replacement_for`, and material-correction
  semantics are not current implementation requirements. The original executed
  Application and its authoritative artifacts remain immutable and accessible;
  future correction semantics require deliberate reconsideration.
- Artifact supersession is technical generation history. It is not Application
  replacement.
- One Application has one authoritative signed artifact set for the merchant
  submission.
- Signature-required Full Standard v1 supports exactly one signer and up to
  three owners.
- Signer and Owner 1 remain separate persisted concepts even when
  `signerIsOwner = true` initializes Owner 1 from signer values; later changes
  to one must not silently rewrite the other.
- Activity, Last Activity, Attention, and Assignment remain distinct.
- No generic Activity table is mandated. Activity may use explicit events where
  history would otherwise be lost plus durable domain projections where those
  records already prove the fact.
- Current Application Detail Activity is a fixed state/checklist projection,
  not the approved normalized combined history. Notes, Documents, signing,
  finalization, artifacts, notifications, and responsibility history remain in
  separate domain records and surfaces.
- Assignment and Waiting On responsibility history is adjacent operational
  history, not part of the current approved Activity catalog. Last Activity is
  broader recency, and current list and Assistant derivations are not identical.
- Merchant/session submission, finalized artifact availability, protected
  completed-copy access, and merchant-copy delivery are distinct facts. Do not
  infer access or delivery from submission or artifact availability.
- Field Continuity remains future work. It is reviewed carry-forward, not
  silent reuse, and previous answers or documents do not automatically satisfy
  new requirements.
- Sensitive-data, authentication, token, protected-link, raw-value,
  document-access, and private-storage boundaries override broader product or
  design language.
- The register records approved direction and includes temporary runtime gaps.
  Do not describe approved future behavior as current runtime unless the current
  page, read model, route, or tool proves it.

Current signed-packet design sequence:

1. 10N-484 - Internal Full Standard v0.
2. 10N-485 - Merchant Full Standard v0.
3. 10N-487 - Fiserv Mapping Workbench.

Related ownership:

- `docs/application-lineage-and-post-sign-correction-contract.md`: Application
  lineage, Application Continue, public Resume vocabulary, Correct and resend,
  replacement, and Field Continuity boundaries.
- `docs/application-status-and-signed-packet-operational-contract.md`:
  Application status, submission, signed-packet lifecycle, artifact ownership,
  and status/stage separation.
- `docs/application-activity-and-attention-contract.md`: Activity, Last
  Activity, Notes projection, Attention, non-blocking reliability, and
  Assignment exclusion.
- `docs/full-standard-signed-packet-contract.md`: Full Standard signed-packet
  activation, freeze, stages, finalization, completed-copy delivery, and
  rollback.
