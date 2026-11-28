# Application Field Change Runbook

## 1. Purpose, authority, and when to use it

Use this process when adding, changing, renaming, removing, conditioning, or
changing the representation or downstream mapping of an Application field.
This runbook is authoritative for the field-change process and routing
checklist. It does not replace the runtime contracts and specialized documents
linked below; those remain authoritative for actual behavior.

Decide package scope first: Full Standard/Fiserv, Standard PreApplication,
another package, or an explicitly approved combination. Do not change an
unrelated package merely for consistency. Treat reusable Online Forms and
Individual Packets as distinct source lifecycles even when they share public
components.

Start with:

- [First Usable Packet data lifecycle](first-usable-packet-data-lifecycle.md)
  for session, autosave, Application, Review, and signed-handoff ownership.
- [Standard/Fiserv public field ownership map](standard-fiserv-public-field-ownership-map.md)
  for the current public and internal consumer map.
- [QA process](qa-process.md) for proof requirements and QA profiles.

There is no universal registry for every Application field. Full
Standard/Fiserv has executable semantic definitions for all 46 current v3
fields. The older 21-field canonical foundation remains a narrower
compatibility/projection seam. Standard PreApplication has separate field,
validation, and draft contracts. Inspect the affected package and trace its
actual consumers before editing.

## 2. Scope and field contract

Record the following decisions in the implementation story or plan before
changing runtime behavior:

- [ ] Name the product and package scope, including reusable, individual,
  unsigned, and signed paths that are applicable.
- [ ] Mark whether the field participates in merchant collection, internal
  display/editing, merchant Review, signed Review, PDF output, or signing
  inputs. Record an intentional exclusion instead of relying on omission.
- [ ] Reuse a stable canonical or field ID when one already represents the
  concept. If none exists, define the smallest package-appropriate identity;
  do not create a parallel semantic field or rename a durable key for display
  copy alone.
- [ ] Record the runtime key, draft path, label and helper text, input kind,
  value type, unit, options, default, normalization, and validation rules that
  apply.
- [ ] Identify required, optional, and conditional behavior separately for
  public collection, server validation, Review readiness, and internal editing.
- [ ] Search for existing aliases, adapters, display helpers, fixtures, PDF
  sources, and historical shapes before adding a new concept.

For Full Standard/Fiserv, begin with the
[v3 field semantics](../modules/applications/fiserv-v3-field-semantics.ts) and
`FISERV_V3_FIELD_DEFINITIONS` in the
[Fiserv field contract](../modules/applications/fiserv-v2-field-contract.ts).
The definitions resolve the existing catalogue for v3; `getFiservFieldById`
and `getFiservFieldsBySection` select them for contract `3`.
`validateFiservPublicField` / `validateFiservPublicSection` and
`normalizeFiservNormalFieldValue` in
[validation](../modules/applications/fiserv-v2-field-validation.ts) consume
that meaning. Requiredness distinguishes `partial_save` from `completion` and
`signed_readiness`; incomplete editing is not proof of completion. Existing
bounded helpers own legal/billing-address normalization, current-processor
clearing, and card-acceptance percentage derivation.

Continue tracing the
[Full Standard package rules](../modules/applications/fiserv-full-standard-field-rules.ts),
[safe-value resolvers](../modules/applications/fiserv-full-standard-safe-values.ts)
and [draft adapters](../modules/applications/fiserv-draft.ts).

735 owns meaning and consumer-category applicability. 737 owns current v3
ordinary answers in `applications.draftData`, with pricing in
`application_pricing`. 738's
[consumer bindings](../modules/applications/fiserv-v3-consumer-bindings.ts) name
the concrete merchant controls, internal display/edit rows, merchant Review,
signed Review, PDF adapter keys and signing-input keys or dependencies. The
[checker](../modules/applications/fiserv-v3-consumer-conformance.ts) compares
these consumer acceptance assertions with 735 and independently observed
targets. Bindings are not field definitions, storage permission, or a renderer.

- [ ] Update the explicit binding for each affected concrete surface. A new
  canonical field must fail conformance until every applicable binding exists.
- [ ] Bind address members to their actual aggregate; bind controls such as
  billing-address selection and current-processing status to their downstream
  dependencies even when the control itself is not printed.
- [ ] An exclusion needs a reason and an exclusion in canonical applicability.
  Do not excuse a missing control or row by adding an exclusion. An approved
  PDF metadata-only entry or launch blank remains an explicit specialized
  participation decision in the mapping contract.
- [ ] Verify actual controls, projections and adapter outputs. Editing the
  acceptance inventory alone is not proof that a consumer changed. Internal
  Business editing also uses the explicit groups in
  [internal Business fields](../modules/applications/fiserv-internal-business-fields.ts).
- [ ] Keep type/unit/option assertions aligned with each consumer's actual
  implementation. Specialized enum adapters require an explicit review of all
  options, not just updating their accepted-option list.

For Fiserv pricing fields, also inspect the
[pricing contract](../modules/pricing/fiserv-v2-pricing-contract.ts), which remains
a separate versioned semantic authority. `isFiservPricingFieldRequired`
distinguishes partial saves from signed disclosure readiness.
Normalization persists canonical `fieldLabels` and `fieldUnits` inside
`pricingData`, and the complete normalized pricing data participates in Full
Standard signing fingerprint and provenance; presentation-only pricing copy
must use an existing display-label seam rather than changing those authorities.

For Standard PreApplication, begin with its separate
[field contract](../modules/applications/standard-pre-application-field-contract.ts),
[validation](../modules/applications/standard-pre-application-field-validation.ts),
and [draft adapters](../modules/applications/standard-pre-application-draft.ts).
Keep Standard-specific and Fiserv-specific behavior explicit.

## 3. Storage and lifecycle

Classify the value before selecting a persistence path. Follow
[Public Form Sensitive Data Posture](public-form-sensitive-data-posture.md) and
[Sensitive Data Boundaries](sensitive-data-boundaries.md); do not invent a new
protected-data pattern when the current Bank or Owner Identity boundary covers
the use case. Semantic classification does not authorize generic persistence;
Owner Identity and Bank retain their specialized writers, storage,
authorization, and safe-output boundaries.

- [ ] Classify the value as normal packet data, business-sensitive normal
  data, protected Owner Identity data, protected Bank data, document/file
  data, or another already approved boundary. Record its storage owner and
  safe-output posture.
- [ ] Current normal answers enter `applications.draftData` (v3).
  `public_submission_sessions.autosaveData` remains historical evidence and
  submission/signing snapshot storage, not a second current-answer writer.
  Protected values must use their protected writer, storage, safe summary, and
  replacement contract.
- [ ] Trace public rendering and client validation in the relevant component
  under [`components/online-forms`](../components/online-forms/).
- [ ] Trace server normalization, validation, autosave, sensitive save, and
  submit/conversion in [online-form actions](../modules/online-forms/actions.ts).
- [ ] For current v3, preserve the 737 Application read/save authority and stale
  editor rejection. The public response's `autosaveData` is a safe transport
  projection, not the persisted session answer authority. Verify omitted fields,
  explicit clears, false and zero through the existing draft adapters; adding a
  binding does not make an explicit parser retain a new field.
- [ ] legacy completion retirement retires v2, markerless and Standard merchant completion, including
  Start, Resume, answer/protected writes, reconciliation and Submit conversion.
  Preserve pure historical projections, document/protected-data resolution and
  artifact readers. Do not activate v3 or re-import session answers. Old
  opportunities pursued again start with a new canonical Application.
- [ ] A protected reclassification must reject ordinary participation. Route it
  through the existing specialized writer and safe-output contract; separately
  resolve historical data/activation requirements before changing persistence.
- [ ] Inspect public completeness and routing in the
  [packet shell](../components/online-forms/public-form-packet-shell.tsx) and
  merchant display, including collapsed/summary presentation and semantic unit
  or currency context, in the
  [Review step](../components/online-forms/public-form-review-step.tsx). Also
  inspect directly surrounding setup, helper, and descriptive copy for stale
  language that names the prior field model or interaction.
- [ ] Inspect both internal row construction in the
  [Application Detail route](<../app/dashboard/applications/[id]/page.tsx>) and
  display/edit behavior in the
  [Application Detail workspace](<../app/dashboard/applications/[id]/application-detail-workspace.tsx>).
  A field change must not accidentally become merchant-only or internal-only.
- [ ] For conditional fields, define what happens when the controlling answer
  changes, then enforce the same rule in UI state, autosave, server
  normalization, Review, draft conversion, and later displays.

Conditional example: if `currentlyProcessesCreditCards` changes from `true` to `false`,
clear or omit `currentProcessor` at the authoritative save boundary. Hiding the
input alone is insufficient because the stale value could otherwise survive in
Review, PDF output, or signing inputs.

Freeze a forward-only field contract at the earliest durable merchant-specific
boundary. When a reusable session can precede its Application, the session
snapshot owns the version until Application creation copies it; after that, the
Application is authoritative and preserved mirrors must match or fail closed.
Enumerate every independent Application-creation writer instead of assuming UI
entry points converge. Keep markerless records on their historical contract;
never infer membership from dates or value shape.

## 4. PDF and signed-input contracts

This section applies when a Full Standard/Fiserv field affects the generated or
signed artifact. PDF intent in a package rule is not a complete mapping.

- [ ] Locate or add the canonical PDF source in the
  [Fiserv PDF mapping contract](../modules/applications/fiserv-pdf-mapping/contract.ts).
- [ ] Identify every exact target, target type, transform, and target-specific
  allocation. Do not assume one product concept maps one-to-one to an AcroForm
  field. Reuse the current
  [transform implementations](../modules/applications/fiserv-pdf-mapping/transforms.ts)
  where they express the approved semantics.
- [ ] Set or review mapping status, confidence, sensitivity metadata, source
  accessor, and any unresolved product gap.
- [ ] Run the existing
  [canonical-link and inventory checks](../modules/applications/fiserv-pdf-mapping/inventory-validation.ts)
  and compare the targets with the canonical
  [template identity](../modules/applications/fiserv-pdf-mapping/template.ts)
  and [template inventory](reference/fiserv/fiserv-citizens-mpa-v2905-2026.md).
- [ ] Run consumer conformance as well as the existing link validator. Link
  validation alone cannot detect a completely omitted applicable field. Preserve
  the distinction between an adapter's input type/unit and its transformed
  output: enum-to-percentage and monthly-to-annual conversions remain explicit
  specialized logic, with representative output assertions.
- [ ] Review the
  [mapping identity](../modules/applications/fiserv-pdf-mapping/identity.ts).
  A material mapping change must rotate its version and checksum together.
- [ ] Add or update recognizable synthetic values and scenarios in the
  [Fiserv PDF fixtures](../modules/applications/fiserv-pdf-fixtures/) and prove
  transform, generation, readback, and visual placement as the change requires.
  The [PDF runtime contract](reference/fiserv/fiserv-pdf-runtime.md) owns the
  deployed writer boundary.
- [ ] If the field intentionally does not map to the PDF, record the decision
  and reason in the appropriate mapping/register metadata.
- [ ] Determine whether the field belongs in ordinary or protected signing
  inputs, and inspect the
  [signing-input snapshot contract](../modules/applications/fiserv-signing-input-snapshots/snapshot.ts)
  for canonical adaptation, fingerprint, provenance, compatibility, and active
  snapshot behavior.
- [ ] Bind signing participation separately from PDF applicability. The
  additional-owner answer remains signing material despite its PDF exclusion.
  Preserve primary-recipient identity overrides and the freeze's ordinary versus
  protected partition (`getFiservOrdinarySigningValues`). Bank name/account type
  remain in encrypted signing storage without redefining their public sensitivity.
- [ ] Prove whether a material value change must advance the signing-input
  revision and invalidate a building or active snapshot. Include template and
  mapping identity compatibility when either changes.

Intentionally-unmapped example: an internal-only operational note may have no
processor PDF target. Record it as not applicable rather than leaving an
unexplained missing mapping, and separately decide whether it is material to
signing inputs.

## 5. Compatibility and schema decision

- [ ] Describe how actual historical records are read after the change. Use a
  fixture that matches the prior persisted shape when claiming compatibility.
- [ ] Removing a current-v3 field removes its current bindings and dependencies;
  an unknown/removed binding must fail. Keep explicitly historical v2/markerless
  consumers and Standard contracts intact. Renaming display copy is not a durable
  field-ID or path rename.
- [ ] Decide whether activation is universal, forward-only, or accompanied by
  a backfill. Do not silently reinterpret old values as a new concept.
- [ ] Identify an existing package, setup, session, draft, snapshot, or contract
  discriminator before introducing a new version marker.
- [ ] If old and new records need different presentation or validation, define
  the dual-render/read path and its authoritative discriminator.
- [ ] Do not infer a new durable choice from legacy values when multiple old
  states could produce the same representation.
- [ ] Do not use `created_at` as the default versioning authority. Use it only
  when repository evidence proves it is the safest existing discriminator and
  the decision is explicit.
- [ ] Prefer existing normal packet/session/Application JSON when it safely
  carries the new normal field. Do not propose a relational schema change only
  because a JSON-backed Application field is new.
- [ ] If a genuine schema change remains necessary, stop and follow the
  [database migration process](database-migrations.md). Migration, deployment,
  environment changes, Production writes, and Production smoke remain
  separately authorized gates.

## 6. Proof and completion

Choose proof from [QA Process](qa-process.md) based on the behavior that changes,
not the file type alone. Record the exact commands, environment, fixtures, and
remaining limitations in the implementation plan and handoff.

| Change risk | Minimum routing |
| --- | --- |
| Documentation, copy, types, or non-runtime metadata | Profile 1 static checks and focused contract tests where applicable |
| Public or internal rendering, form behavior, Review, or navigation | Profile 2 with the real browser path and nearest package regression |
| Autosave, submit, protected writes, lifecycle transitions, snapshot invalidation, or other mutations | Profile 3 with the real writer and Development before/after evidence; include Profile 2 when UI-driven |
| Schema, migration, storage, auth, environment, or Production-sensitive behavior | Profile 4 and the separately authorized migration/environment process |

Completion checklist:

- [ ] Update every affected package contract, validation rule, draft adapter,
  consumer, downstream register, and documentation owner identified above.
- [ ] Run applicable static validators; do not assume existing validators prove
  consumers they do not inspect.
- [ ] Update current-shape, prior-shape, conditional, protected-value, PDF, and
  signing fixtures that the change affects.
- [ ] Prove both reusable Online Forms and Individual Packets when both are in
  scope. Prove Standard PreApplication or another package is unchanged when it
  is the nearest isolation risk.
- [ ] Select focused commands from [package scripts](../package.json) and
  inspect their mechanics. Full Standard routing/integration/write-guard and
  signing-input snapshot suites remain reusable foundations. Consumer updates
  remain explicit; conformance detects finite registered gaps, not arbitrary
  repository references or all possible behavioral differences.
- [ ] For PDF changes, run the applicable inventory/drift commands documented
  in the [template inventory](reference/fiserv/fiserv-citizens-mpa-v2905-2026.md)
  plus synthetic generation/readback and visual proof appropriate to the
  mapping.
- [ ] Review the complete diff, read every complete changed document, map each
  acceptance criterion to evidence, run the selected QA profile, and finish
  with `git diff --check` and `git status --short --branch`.

### Concrete proof commands and limits

Run `npm run test:fiserv-consumer-conformance` after every current-v3 field
change. It checks the 46-field baseline against actual rendered merchant
controls, the production signed-Review read-model connection and both real Review
roots with expanded rows, the production Application page and section editors,
draft round trips, PDF inventory/mapping identity, actual enum/dependency adapter
output and
the ordinary signing partition. Internal protected participation remains the
existing safe summary; it does not authorize an ordinary editor. It includes
fixture-only add/omit/remove/type/options/conditional/protected/exclusion cases.
The add fixture supplies synthetic consumer evidence; it does not temporarily
change the Product contract. Conditional baseline proof exercises both states.
Missing-control and missing-signed-section fixtures must fail after collecting
evidence from the actual rendered editor or expanded Review root. Review evidence
requires rendered label/value cells; projection output, collapsed summaries and
direct row-renderer calls cannot satisfy it. Finite specialized adapter cases
cover all enrolled enum options and billing, tax-ID and recipient
dependencies; changing expected metadata alone is insufficient.

Production page and read-model fixtures mock database/auth reads; they prove
consumer wiring and rendered controls, not authorization, database selection,
interactive editing or save/reload. Expanded Review fixtures temporarily enable
boolean initial state while rendering the real roots, then restore React state
behavior. They prove the expanded child wiring without Product test props, but
do not prove accordion clicks or browser interaction. Adapter/partition tests do
not prove database capture, protected encryption, revision invalidation, active
resolution or Blob behavior. Thread B must independently exercise the actual
affected Product paths under the selected QA Profile.

Reuse these focused commands as applicable:

```sh
npm run test:fiserv-consumer-conformance
npm run test:fiserv-contract-v3
npm run test:fiserv-processing-contract-v2
npm run test:fiserv-pricing-contract
npm run test:fiserv-canonical-contract-v3
npm run test:fiserv-signed-review-render
npm run test:fiserv-processing-pdf-v3
npm run typecheck
```

For Profile 3, first prove the exact Development integration target under
`docs/qa-process.md`, then use the existing
`npx tsx scripts/qa/test-application-current-answers-integration.ts` and applicable
`npm run test:fiserv-signing-input-snapshots-integration` cases with their documented
environment/opt-in requirements. These perform writes; include before/after,
isolation, stale-input and cleanup evidence. The PDF generation test also writes
diagnostic artifacts. Do not run write-producing checks during a review-only task.

The normal sequence is: change 735 semantics if authorized; update existing
adapters and concrete consumers; update their 738 bindings; challenge the checker
with a missing binding and stale reference; run focused contracts and the selected
Product-path proof; document compatibility and specialized mapping decisions;
then follow the Thread A checkpoint / Thread B independent verification workflow.
