# Two of Swords Application and Signed-Packet Master Decision Register

## Purpose

This register records approved Two of Swords product decisions across Application lineage, Continue, Resume, correction, submission, Application status, signed-packet lifecycle, artifacts, Activity, Attention, and related Full Standard design boundaries.

It is a cross-contract orientation layer.

It does not replace the detailed owning contracts.

## Approved direction and current runtime

This register records approved product direction.

Some decisions are already implemented, some are partially implemented, and others are near-term implementation targets.

Current runtime behavior may therefore be aligned, partial, missing, or temporarily inconsistent with the approved contract.

Implementation work should close those gaps without silently redefining the product model.

### current-state reconciliation lineage qualification

For current Operational Intelligence work, the Application lineage sections in
this register preserve prior design material rather than settled implementation
requirements. Application-to-Application lineage persistence and a Related
Applications read model do not ship. `continued_from` and `replacement_for` are
deferred and unsettled, do not control Activity architecture, and are not
dependencies for activity implementation or attention implementation. Future lineage work must deliberately
reconsider the preserved decisions before implementation.

## Cross-cutting security override

Sensitive-data, authentication, token, protected-link, raw-value, document-access, and private-storage boundaries always control when broader product, design, or implementation language could otherwise weaken them.

In particular:

* Raw sensitive values must not enter generic draft or autosave payloads.
* Raw saved sensitive values remain masked on public and ordinary internal
  surfaces. The only current raw redisplay exception is the dedicated guarded
  Application-level Sensitive Data Reveal boundary owned by
  `docs/sensitive-data-boundaries.md`.
* Public tokens must remain scoped to their approved purpose.
* Public Resume must not silently become completed-artifact access.
* Completed signed artifacts require an explicitly protected access model.
* Field Continuity must not weaken protected-data boundaries.

## Decisions that should not be casually reopened

* Application remains the primary operational object.
* Application status and signed-packet lifecycle remain separate.
* Signing stages do not belong in applications.status.
* submitted is the durable merchant-completion boundary.
* Required signatures and initials must be durably accepted before submission for signature-required Applications.
* Submission is normally one way.
* Downstream finalization or delivery failure does not undo submission.
* Public Resume remains a shipped same-session behavior. The contrasting
  Application Continue and lineage semantics remain deferred prior design.
* Preserved lineage, Continue, and Correct-and-resend decisions below are not
  controlling current Operational Intelligence architecture.
* The original executed Application and its authoritative artifacts remain
  immutable and accessible; future correction semantics remain unsettled.
* Artifact supersession is not Application replacement.
* One Application has one authoritative signed artifact set.
* Signature-required Full Standard v1 has exactly one signer.
* Signature-required Full Standard v1 presents Owner 1 as the signer.
* The current product does not expose signer/owner decoupling or owner-count
  setup; storage retains future flexibility for those capabilities.
* Historical Applications are not backfilled or retroactively inferred into the
  v1 signer/owner relationship.
* Activity is selective human-readable business history.
* Last Activity is a broader recency signal, not a visible-event source.
* Attention represents unresolved exceptional conditions, not ordinary workflow.
* Assignment, Assigned User, and Waiting On remain separately owned.
* Field Continuity is reviewed carry-forward, not silent reuse.
* Prior documents or answers do not automatically satisfy a new requirement.

## Master Decision Register

### 1. Application model

Question	Decision	Why	Design consequence	Canonical source
What is the primary operational object?	The Application is the primary operational object.	Internal users need one durable unit for onboarding, documents, submission, review, signing, artifacts, and future operational work.	Internal experiences remain Application-centered rather than packet-, signer-, PDF-, or artifact-centered.	Application status and signed-packet operational contract
What does one Application represent?	One Application represents one merchant submission.	This preserves clear history, accountability, and signed-record immutability.	Material corrections create related Applications instead of mutating an earlier submission.	Application lineage and post-sign correction contract
Is there one canonical Application across a lineage?	No. There is no universal canonical Application in v1.	Different related Applications may remain valid for different purposes and periods.	UI must not label one record as the universal master or silently redirect every related record to one child.	Application lineage and post-sign correction contract
Can an Application remain valid after a child is created?	Yes. A continuation does not invalidate the parent. A replacement does not erase the parent.	History must remain durable, and continuation does not imply error.	Parent records remain accessible with their own status, Activity, documents, and artifacts.	Application lineage and post-sign correction contract
Should packet, signer, and artifact concepts become equal top-level operational objects?	No for Full Standard v1. Application remains the coordinating object.	Splitting the operator experience across several equal objects would add unnecessary complexity.	Supporting concepts may have subordinate containers or views, but Application remains the list and page anchor.	Application status and signed-packet operational contract

### 1A. Signer and owner relationship

Question	Decision	Why	Design consequence	Canonical source
How many signers does signature-required Full Standard v1 support?	Exactly one signer.	This keeps the first usable signed packet narrow while preserving future multi-signer expansion.	Do not design routing, ordering, countersignatures, or multiple signer confirmation in v1.	Full Standard signed-packet contract
How many owners does Full Standard v1 present?	One: Owner 1.	The first usable signed packet keeps owner and signer presentation deliberately narrow.	Do not expose owner-count setup or additional-owner UI in the current pilot; storage may retain future capacity.	Full Standard signed-packet contract
How are signer and Owner 1 related in v1?	Owner 1 = Signer. `application_recipients` is the authoritative persisted signing identity.	The current creation and public journey use one supported identity relationship.	Do not ask agents to configure signer/owner separation during initial setup.	Full Standard signed-packet contract
Is signer/owner decoupling supported in the current journey?	No.	The storage model may retain future flexibility, but future technical capacity is not current product support.	Do not present `signerIsOwner = false` or a separate signer journey in v1.	Full Standard signed-packet contract
Is business/contact email the same as signer email?	No. They are distinct concepts even when the value is identical.	Contact routing and signing identity have different product meanings.	Do not use business/contact email as proof of signer identity or vice versa.	Full Standard signed-packet contract
Is signer title required?	Package-dependent and required for the supported signature-enabled Full Standard path.	Some packages may not need the same signing-title facts, but the current Full Standard resolver does.	Keep title package-specific; do not generalize it to Standard or collect a second title in the signing ceremony.	Full Standard signed-packet contract

### 2. Application lineage

Question	Decision	Why	Design consequence	Canonical source
What creates lineage?	Only explicit Application Continue and Correct-and-resend actions create lineage.	Deliberate ancestry must be distinguishable from ordinary data reuse or merchant similarity.	Do not infer lineage from copied values, shared merchant identity, email, package, template, or similar fields.	Application lineage and post-sign correction contract
What lineage relationships exist in v1?	continued_from and replacement_for.	They represent materially different user intent.	UI and copy must distinguish continuation from correction.	Application lineage and post-sign correction contract
When does lineage identity begin?	Only when the first explicit relationship is created.	Standalone Applications do not need meaningless one-record lineage structures.	Do not show empty lineage containers on unrelated Applications.	Application lineage and post-sign correction contract
Does lineage merge?	No. Lineage does not merge in v1.	Merging creates difficult authority, data-conflict, artifact, and history questions.	Do not design merge controls, converging ancestry, or graph editing.	Application lineage and post-sign correction contract
Can one parent have multiple direct replacements?	No. Only one direct replacement from the same parent is allowed in v1.	Competing correction branches would create ambiguity about the intended replacement agreement.	Correct and resend must enforce uniqueness or direct the user to the existing replacement.	Application lineage and post-sign correction contract
Can one parent have multiple continuations?	Yes. Continuation does not carry the replacement uniqueness rule.	A merchant relationship may produce multiple future Applications.	Related Applications may show several continuation children without implying conflict.	Application lineage and post-sign correction contract
Is lineage permanent?	Yes. Ancestry remains permanent even when the lineage stops growing.	Historical relationships must not disappear as records progress.	No normal unlink or ancestry-delete action.	Application lineage and post-sign correction contract
When should Related Applications appear?	Only when explicit lineage exists.	Empty or inferred relationship UI would create noise and false signals.	Use contextual disclosure on the list and a Related Applications view on detail only when lineage exists.	Application lineage and post-sign correction contract

### 3. Application Continue

Question	Decision	Why	Design consequence	Canonical source
What is Application Continue?	An internal action that creates a new child Application with continued_from ancestry.	It represents a new submission that intentionally follows an earlier Application.	Continue creates a distinct Application and belongs on internal Application surfaces.	Application lineage and post-sign correction contract
What does continued_from mean?	The new Application intentionally follows an earlier Application without treating the earlier Application as incorrect.	Continuation and correction must remain distinct.	Parent and child remain independently valid and accessible.	Application lineage and post-sign correction contract
When is Continue available?	Continue is available from any durable Application state.	A future Application may be appropriate regardless of whether the parent was approved, declined, completed, or otherwise durable.	Availability should not depend only on a narrow subset of statuses.	Application lineage and post-sign correction contract
Does Continue invalidate the parent?	No.	Continuation is not correction or replacement.	The parent retains its status, history, documents, and artifacts.	Application lineage and post-sign correction contract
Does Continue require data reuse?	No. Data reuse is governed separately by Field Continuity.	Lineage and carry-forward answer different questions.	A child may begin blank, partially proposed, or later receive reviewed carry-forward without changing the ancestry meaning.	Application lineage and post-sign correction contract
Does copied or reused data create Continue ancestry?	No.	Data similarity is not proof of deliberate continuation.	Templates, copied values, and future Field Continuity must not create lineage automatically.	Application lineage and post-sign correction contract
Is Application Continue the same as merchant Resume?	No. Continue creates a new Application; Resume returns to the same Application and session.	The two actions have different identity and history consequences.	Internal documentation and product language must keep them distinct.	Application lineage and post-sign correction contract; public-link contracts

### 4. Public Resume

Question	Decision	Why	Design consequence	Canonical source
What is public Resume?	Merchant return to the same public session and the same Application.	Returning to finish existing work is not a new submission.	Resume preserves the same Application and creates no lineage.	Public-link contracts; Application lineage and post-sign correction contract
What does /forms/continue/[token] represent today?	It is the current public Resume route. It is not Application Continue and creates no lineage.	The route name predates the approved terminology and may mislead humans or AI systems.	Internal docs should call the behavior Resume. The route has not yet been renamed, and /forms/resume/[token] must not be claimed to exist.	Current runtime; public-link contracts
Can merchant-facing copy say “continue”?	Yes. Merchant copy may use natural phrases such as “continue your application,” while internal product terminology uses Resume.	Friendly copy does not need to mirror formal lineage vocabulary.	Merchant wording may remain conversational while internal documentation stays precise.	Public-link contracts
Is completed-copy retrieval a Resume flow?	No.	Continuing unfinished work and retrieving finalized artifacts have different security and lifecycle purposes.	The current same-browser protected download uses its own purpose-scoped boundary; future generalized return-later access must also remain separate from Resume.	Full Standard signed-packet contract; sensitive-data and public-link boundaries

### 5. Field Continuity

Question	Decision	Why	Design consequence	Canonical source
What is Field Continuity?	A future reviewed carry-forward model for proposing eligible information from an earlier source into a new Application.	Merchants should not re-enter stable information unnecessarily, but stale or protected data must not be reused silently.	Future UI should show provenance, proposal, review, and confirmation rather than invisible copying.	Application lineage and post-sign correction contract; Field Continuity project
Does Field Continuity create lineage?	No.	Data reuse and Application ancestry are separate concepts.	A reused value does not imply continued_from or replacement_for.	Application lineage and post-sign correction contract
Is silent reuse approved?	No.	Users must understand what is being carried forward and be able to confirm or replace it.	No invisible copying of prior Application data into a new merchant submission.	Application lineage and post-sign correction contract
Can protected raw values be carried forward through generic continuity behavior?	No. Existing sensitive-data boundaries continue to control.	Convenience must not weaken protection or redisplay raw values.	Continuity may show masked presence or require secure replacement, but must not expose protected raw values.	Sensitive-data boundaries
Do prior documents automatically satisfy a new request?	No.	Prior evidence may be stale, differently scoped, or insufficient.	Future Requirement Satisfaction must make an explicit determination; continuity alone must not auto-clear document requirements.	Application lineage and post-sign correction contract; document-collection contract
Is Field Continuity source authority and precedence settled?	No.	Different source types may have different trust, freshness, and confirmation requirements.	v0 and implementation work must not invent source precedence or conflict resolution.	Field Continuity project
Is Requirement Satisfaction settled?	No. The settled boundary is only that prior evidence does not automatically satisfy a new requirement.	The broader satisfaction model requires separate product work.	Do not create fulfilled states based solely on prior documents or answers.	Document-collection contract; Field Continuity project

### 6. Post-sign correction and replacement

Question	Decision	Why	Design consequence	Canonical source
When does signed-record immutability begin?	Signed-record immutability begins only when the server durably persists a required signature or initial against an immutable frozen packet or authoritative signing-execution identity.	Once execution is durably tied to the immutable signing input, material mutation can undermine agreement integrity.	Correct and resend becomes the normal material-correction path after execution begins.	Application lineage and post-sign correction contract
What is Correct and resend?	An internal action that creates a direct child Application with replacement_for ancestry.	Material correction needs a new agreement while preserving the original.	UI should explain that a new Application is being created and the original remains accessible.	Application lineage and post-sign correction contract
What does replacement_for mean?	The child Application was created to materially correct and replace an earlier executed or partially executed agreement.	Replacement must be distinguished from ordinary continuation and technical regeneration.	The original remains immutable and visible, while the child carries explicit correction context.	Application lineage and post-sign correction contract
Does replacement mutate the parent?	No.	The executed or partially executed record must remain historically intact.	Original status, Activity, signing evidence, documents, and artifacts remain accessible.	Application lineage and post-sign correction contract
Does replacement erase the original agreement?	No.	Historical and compliance records must remain durable.	UI may indicate that a replacement exists, but must not hide or overwrite the original.	Application lineage and post-sign correction contract
Is artifact supersession the same as Application replacement?	No. Artifact supersession is technical generation history; replacement is a business-level Application relationship.	Regenerating a file does not create a new merchant agreement.	Current artifact versioning must not be treated as implementation of Correct and resend.	Application lineage and post-sign correction contract; current finalization runtime
Can users directly edit an executed agreement and regenerate it?	Not for material correction.	That would erase the distinction between the original agreement and the corrected agreement.	Use a replacement Application rather than mutable post-sign editing.	Application lineage and post-sign correction contract
Is a general amendment model included in v1?	No.	Amendment, voiding, rescission, partial re-signing, and legal cancellation require separate product and compliance work.	Do not design a broad contract-amendment system during Full Standard v1.	Application lineage and post-sign correction contract

### 7. Submission

Question	Decision	Why	Design consequence	Canonical source
What does submitted mean?	The durable merchant-completion boundary.	It marks the point where the merchant has completed everything required of them for that Application.	Internal and merchant surfaces should treat submission as a meaningful one-way milestone.	Application status and signed-packet operational contract
What is required for submission when signatures are required?	All required fields, documents, signatures, and initials must be durably complete or accepted.	Form completion alone does not complete a signed Application.	The public flow must not mark the Application submitted before all required execution is accepted.	Application status and signed-packet operational contract
Does current runtime fully enforce signed submission?	Yes for the supported signed Full Standard cohort. The guarded flow freezes signing input, accepts execution, durably records submission, and finalizes from the authoritative frozen input and execution evidence.	The shipped cohort now enforces the accepted-execution boundary end to end.	Do not generalize the rule to unsupported packages or reusable paths, and never submit a signature-required Application before accepted execution.	Current runtime; Application status and signed-packet operational contract
Is submission reversible through the normal status selector?	No.	A durable merchant-completion boundary should not behave like an ordinary editable workflow label.	Earlier Application statuses should be removed, not merely disabled, from the normal selector after submission.	Application status and signed-packet operational contract
Why remove earlier statuses instead of disabling them?	Disabled options imply a permission or temporary-availability issue. The approved model says backward movement is not part of normal lifecycle behavior.	The interface should communicate invalidity rather than unavailable permission.	Show only valid forward transitions. Preserve historical states in Activity or lifecycle history.	Product decision following signed-packet operations
Can exceptional invalidation exist?	Potentially, but only as a separate elevated workflow.	Rare legal, fraud, or operational invalidation should not weaken the normal one-way lifecycle.	Any future invalidation must be explicit, reason-required, permissioned, audited, and outside the normal selector.	Application status and signed-packet operational contract
Does finalization failure undo submission?	No.	Finalization is operator-owned work after merchant completion.	Merchant success remains intact while retry and Attention handle downstream failure.	Application status and signed-packet operational contract
Does delivery failure undo submission?	No.	Failed email or protected access does not mean the merchant failed to complete the Application.	Use safe delivery and recovery states without rolling the Application backward.	Application status and signed-packet operational contract

### 8. Application status

Question	Decision	Why	Design consequence	Canonical source
Does Application status include signing stages?	No.	Operational review and signing progression are related but distinct lifecycles.	Do not add ready_to_sign, signing, finalizing, or packet-completion states to applications.status.	Application status and signed-packet operational contract
What remains the primary status system?	The current Application status model remains the primary operational lifecycle.	Existing operations, filters, notifications, and reporting depend on it.	Signed-packet context appears as subordinate information rather than a replacement status system.	Application status and signed-packet operational contract
Should pre-submission signing progress create new Application statuses?	No.	That would create pseudo-statuses and blur merchant completion with operational review.	Show signing context under the current Application state rather than creating new Application statuses.	Application status and signed-packet operational contract
What follows submission?	in_review remains a manual transition in v1.	Review may depend on actual operational ownership rather than automatic technical completion.	Do not automatically promote every submitted Application into in_review.	Application status and signed-packet operational contract
Should the normal Application status selector expose every enum value at all times?	No. It should expose only valid transitions for the current Application state and role.	A raw enum editor weakens the lifecycle contract.	After submission, invalid earlier Application statuses disappear from the selector.	Application status and signed-packet operational contract
Is current runtime fully aligned?	No. Current manual controls permit broader Application status changes than the approved target.	Runtime predates the one-way transition contract.	Treat broad transitions as a runtime gap, not alternative product direction.	Current runtime
Where should historical Application status changes appear?	In Activity or another durable lifecycle history.	Removing invalid transitions from the selector must not remove historical visibility.	Show meaningful status transitions with actor and occurrence time.	Application Activity and Attention contract

### 9. Signed-packet lifecycle

Question	Decision	Why	Design consequence	Canonical source
Is signed-packet lifecycle the same as Application status?	No. It is a subordinate lifecycle attached to a qualifying Application.	Combining them creates ambiguous states and difficult operations.	Show Application status and signing context separately.	Application status and signed-packet operational contract
What activates the signed-packet lifecycle?	A stable frozen packet or authoritative signing-execution identity.	A configuration flag does not prove a signable execution exists.	Do not present an active signed-packet lifecycle based only on signatureRequired = true.	Application status and signed-packet operational contract
Does signatureRequired = true activate the lifecycle?	No. It expresses setup intent only.	Draft, legacy, or incomplete records may require signatures without having an immutable execution input.	v0 may explore presentation, but runtime must wait for the activation boundary.	Application status and signed-packet operational contract
Can pre-submission signing progress be shown?	Yes, as subordinate context.	Internal users need visibility without polluting Application status.	The detail experience may show meaningful signing facts without creating another primary status.	Application status and signed-packet operational contract
Is a formal signed-packet stage component required?	No. The need and presentation remain a design question.	The product decision is separation from Application status, not a mandate for a second stage tracker.	v0 should recommend the clearest presentation, which may be compact context, meaningful facts, progress, or something simpler.	Master Decision Register; Full Standard design discussion
Should signing-stage language be processor-specific?	No, unless behavior is genuinely processor-specific.	Full Standard should remain a Two of Swords product concept.	Do not elevate Fiserv-specific mechanics into universal lifecycle or UX language.	Full Standard signed-packet contract
Are final stage labels settled?	No. Conceptual boundaries are approved, but exact labels may be refined through design.	Clearer operator and merchant language may emerge.	v0 may propose labels without redefining Application status or lifecycle boundaries.	Full Standard signed-packet contract

### 10. Finalization and artifacts

Question	Decision	Why	Design consequence	Canonical source
What should finalization use as input?	Immutable frozen packet inputs and authoritative execution evidence.	Final artifacts must reflect what the merchant actually reviewed and accepted.	Finalization must not silently regenerate from later mutable Application data.	Full Standard signed-packet contract
Is the full frozen-input boundary implemented today?	Yes for the supported signed Full Standard cohort. Review freezes the authoritative signing input; accepted execution and finalization consume that immutable input and produce the authoritative signed PDF/certificate pair.	The completed merchant flow now preserves one frozen input and execution set through finalization.	Keep later mutable Application values out of finalization and preserve existing retry and artifact immutability rules.	Current runtime; Full Standard signed-packet contract
How many authoritative signed artifact sets does one Application have?	One.	Users need one clear completed agreement for one submission.	Do not present competing user-facing signed versions.	Application status and signed-packet operational contract
Can technical attempts and versions exist internally?	Yes.	Retry, storage, and generation mechanics may require internal records.	Keep attempts and supersession internal unless narrowly needed by operations.	Application status and signed-packet operational contract
Does a retry create a new agreement?	No.	A technical retry does not represent new merchant intent.	Do not expose each attempt as a separate agreement or lineage child.	Application status and signed-packet operational contract
Can technical artifact supersession implement material correction?	No.	Material correction requires a new Application and agreement context.	Do not use artifact versioning to avoid replacement lineage.	Application lineage and post-sign correction contract
What belongs to the authoritative artifact set?	The completed signed PDF and associated approved execution evidence, including a certificate concept where applicable.	Merchant and operations need a durable completed record.	Present one protected artifact destination with clear availability states.	Full Standard signed-packet contract
How does the finalized artifact set affect Sensitive Data Reveal?	Reveal may read current protected records only while the Application remains eligible and no authoritative finalized signed PDF/certificate pair exists. Once the pair exists, reveal is unavailable and the signed PDF is the processor-entry artifact.	A pre-finalization operational exception must not compete with the authoritative completed agreement.	Do not use signing snapshots as reveal authority, source, or fallback; defer detailed reveal gates to the sensitive-data and auth contracts.	Sensitive-data boundaries; Full Standard signed-packet contract
Is certificate content fully approved?	No. Certificate as an artifact concept is approved; exact contents, merchant exposure, shareability, processor treatment, and compliance language remain gated.	Certificates may carry legal, evidentiary, and sensitive metadata.	Design may explore protected placement and availability without inventing final legal copy.	Full Standard signed-packet contract; Fiserv signing ceremony
Should standard users see raw artifact-generation diagnostics?	No.	Technical traces and payloads are not ordinary workflow information.	Show safe states and actions rather than attempt browsers or raw errors.	Application Activity and Attention contract
Can operations have recovery tools?	Potentially, but only when proven necessary.	Automatic retry should precede a broad manual recovery platform.	Do not design a large Admin recovery console in v1 without demonstrated need.	Application Activity and Attention contract

### 11. Merchant-facing completion and delivery

Question	Decision	Why	Design consequence	Canonical source
What is the Full Standard merchant journey?	Complete unresolved Application information and documents, review pricing and legal terms, sign or initial where required, submit, allow Two of Swords to finalize, and receive protected access to completed artifacts.	The experience must represent the complete agreement process rather than only form intake.	Preserve the current supported completion, review, execution, submission, finalization, and same-browser completed-copy path; generalize later without weakening its boundaries.	Full Standard signed-packet contract
Should Submit and Signature be treated as the same visible action?	Not necessarily. Signing is part of completion when required, but review, acceptance, signature, and final submission may remain distinct interaction moments.	Collapsing them may obscure what was accepted and when.	v0 may recommend the clearest sequence without creating new Application statuses.	Application status and signed-packet operational contract
What should the merchant see after successful submission?	Clear confirmation that the Application was successfully submitted, even if Two of Swords is still finalizing artifacts.	operator-owned processing must not make merchant completion appear to fail.	Present finalization and delivery as post-submission processing rather than merchant error.	Application status and signed-packet operational contract
What if artifact generation or delivery fails after submission?	The merchant remains submitted, and Two of Swords handles recovery.	Downstream failure is not merchant failure.	Use safe processing, unavailable, or retry messaging without exposing technical detail.	Application Activity and Attention contract
Should merchants receive protected completed-copy access?	Yes.	Merchants need access to the agreement they completed.	Preserve the current protected same-browser signed-PDF download and design generalized return-later retrieval separately.	Full Standard signed-packet contract
Is merchant completed-copy access implemented today?	Partly.	Current runtime provides a protected same-browser signed-PDF download and internal artifact access, but not completed-copy email or generalized return-later recovery.	Do not describe the shipped download as absent or overstate it as a complete delivery platform.	Current runtime
Is completed-copy access the same as Resume?	No.	Resume continues unfinished work; completed-copy access retrieves finalized records.	Use separate purpose-specific access and copy.	Public-link contracts; Full Standard signed-packet contract
Should the merchant be able to return later for completed artifacts?	Yes, through a protected completed-copy access model.	Email delivery alone is insufficient as the only durable path.	Design return-later retrieval without assuming the current Resume token is suitable.	Full Standard signed-packet contract
Should certificate availability be shown?	It may be shown as part of protected artifact availability, subject to final policy.	The relationship can be designed before exact certificate wording is approved.	Use neutral availability treatment and avoid legal or compliance claims.	Full Standard signed-packet contract
Should processor-specific constraints drive universal merchant UX?	No.	Processor PDFs and field limits may be implementation-specific.	Keep the Two of Swords merchant journey processor-neutral except where a processor genuinely requires a distinct step.	Full Standard signed-packet contract

### 12. /applications presentation

Question	Decision	Why	Design consequence	Canonical source
What should remain the primary row state?	Application status.	The list is an operational Application workspace.	Keep one primary Application status treatment rather than another competing status system.	Application status and signed-packet operational contract
How should the word “status” be used?	Use Application status when referring to the Application lifecycle. Document statuses, signing progress, artifact states, and Attention remain distinct.	Two of Swords has several state systems, including unusual document behavior.	UI and design discussion must avoid collapsing all state into generic “status.”	Master Decision Register; document-collection contract
How should signature requirement appear?	As compact package or source context unless design evidence supports another treatment.	Signature requirement is a package capability, not the primary operational state.	Avoid a dedicated signing-status column by default.	Application status and signed-packet operational contract
How should signing progression appear?	Only as concise subordinate context where it is useful.	Internal users may need awareness without a second primary status.	v0 should recommend whether it belongs as supporting text, iconography, filtering, detail-only context, or not at all.	Application status and signed-packet operational contract
Should Documents remain visible?	Yes.	Document collection remains operationally distinct from signed final artifacts.	Do not collapse current document state into signing or artifact presentation.	Document-collection contract
When should Related Applications appear?	Only when explicit lineage exists.	Avoid empty or misleading lineage UI.	Use compact contextual disclosure only for records with lineage.	Application lineage and post-sign correction contract
Should Last Activity remain available?	Yes, as a broader recency signal.	Operators need sorting and recent-change awareness.	Do not imply every Last Activity timestamp maps to a visible Activity fact.	Application Activity and Attention contract
How should Attention appear?	As a concise exceptional signal rather than a normal stage.	Attention should identify unresolved issues, not ordinary progression.	Do not turn Attention into a general workflow or next-step column.	Application Activity and Attention contract
Should Assignment be redesigned under this work?	No. Assignment is separately owned.	application activity intentionally excluded Assigned User, Waiting On, and queue ownership.	Preserve or reference the separate Assignment project rather than inventing a model here.	Application Activity and Attention contract; separate Assignment project

### 13. /applications/[id] presentation

Question	Decision	Why	Design consequence	Canonical source
What should anchor the detail page?	The Application and its Application status.	Internal users should understand the primary operational record immediately.	Keep signing, documents, artifacts, Activity, and lineage subordinate to the Application.	Application status and signed-packet operational contract
Must signing context appear near the top?	Not necessarily. Its hierarchy remains a design question.	Signing may be important without deserving a permanent hero or stage container.	v0 should evaluate whether signing context belongs near the top, elsewhere on detail, or only when active.	Full Standard design discussion
Is a generalized Next Action model required?	No.	A platform-wide Next Action could depend on Application status, documents, signing, Attention, Assignment, Waiting On, role, and permissions.	Screens may offer clear contextual actions, but v0 must not invent a generalized derived Next Action system.	Master Decision Register; separate Assignment project
Should Activity appear on the detail page?	Yes.	Operators need meaningful chronological business history.	Use a human-readable timeline combining approved explicit facts and durable projections.	Application Activity and Attention contract
Should Notes remain separate?	Yes as durable domain records, while projecting compactly into Activity.	Users need full note content and chronological awareness without duplicating the body.	Preserve a Notes workspace and add compact note_added Activity facts.	Application Activity and Attention contract
Should Related Applications appear?	Yes, when explicit lineage exists.	Detail is the natural place to understand ancestry and correction.	Show relationship, Application identity, Application status, package, and relevant date or Last Activity.	Application lineage and post-sign correction contract
How should replacement appear?	Clearly show when the current Application replaces another or has been replaced.	Operators need correction context without losing the original record.	Include access to the original or replacement where applicable.	Application lineage and post-sign correction contract
Should Continue and Correct and resend be separate actions?	Yes.	They create different relationships and have different eligibility and meaning.	Use distinct labels, explanation, and confirmation.	Application lineage and post-sign correction contract
How should completed signed artifacts appear?	As one authoritative artifact destination with clear availability states.	Users need one trusted destination for completed records.	Avoid exposing multiple competing versions or raw generation attempts.	Full Standard signed-packet contract
Should standard users see raw failure diagnostics?	No.	Technical internals create security, support, and usability risks.	Show safe failure copy, retry state, or escalation guidance.	Application Activity and Attention contract
Should detail use a lineage graph?	No in v1.	Graph UI adds complexity without enough value for simple ancestry.	Use compact related-record lists and relationship labels.	Application lineage and post-sign correction contract
Should every approved concept receive a dedicated card or container?	No.	A product distinction does not automatically require permanent visual chrome.	v0 should recommend the simplest hierarchy that preserves meaning.	Full Standard design discussion

### 14. Activity

Question	Decision	Why	Design consequence	Canonical source
What is an Activity item?	A human-readable Application-owned representation of a durably grounded meaningful occurrence, with actor attribution where applicable. The rendered row may be derived rather than separately persisted.	Operators need understandable business history rather than raw technical history.	Timeline copy should state what happened, when, and who or what caused it without implying one generic persistence source.	Application Activity and Attention contract
Is Activity a complete audit log?	No.	Field-level edits and technical events would overwhelm the operational timeline.	Keep Activity selective and meaningful. Separate technical or compliance audit systems may exist.	Application Activity and Attention contract
Is Sensitive Data Reveal access recorded in Activity?	No. It is recorded in the dedicated sensitive-access security audit, which must commit before raw release.	Sensitive access evidence has stricter metadata and release semantics than collaboration history.	Keep raw values and access-audit details out of Activity text; use `docs/sensitive-data-boundaries.md` for the owning contract.	Sensitive-data boundaries; Application Activity and Attention contract
Is Activity the same as current Application status?	No.	Application status describes the current operational state; Activity explains meaningful history.	Present them separately.	Application Activity and Attention contract
Must Activity use one universal generic event table?	No.	The approved model allows explicit events plus durable domain projections.	Do not infer schema approval for a single generic events table.	Application Activity and Attention contract
Can Activity combine multiple sources?	Yes.	Some durable facts already belong to domain records and should not be duplicated unnecessarily.	Build a coherent read model across explicit events, Notes, documents, signing, status history, and finalization facts.	Application Activity and Attention contract
Does current Application Detail implement that combined history?	No. Its Activity card is a fixed state/checklist projection, while Notes, Documents, signing, finalization, artifacts, notifications, and responsibility history remain in separate domain surfaces and records.	Current UI should not be mistaken for the approved normalized history.	Treat the combined Application Activity read model as a runtime gap, not as a reusable generic persistence system.	Current-state reconciliation
What actor classes exist in v1?	Internal user, merchant participant, Two of Swords system, and unknown when attribution cannot be proven. Product-facing copy may render internal users as agents or Two of Swords operations where the source fact supports that context.	Canonical actor classes must remain stable while display language may reflect context.	Do not expose infrastructure identities or infer attribution that cannot be proven.	Application Activity and Attention contract
How should the company or system actor be named?	Use Two of Swords in product-facing copy.	Two of Swords is the public-facing company and app name.	Do not expose the repository name two-of-swords as an Activity actor.	Product naming decision
Are Notes Activity items?	Yes, through a compact note_added fact referencing the durable note.	Notes are meaningful history, but the full body should not be duplicated.	Show author, occurrence time, and compact context with access to the note.	Application Activity and Attention contract
Are field edits included in Activity v1?	No.	Field edits would create noise and require a larger audit model.	Do not add generic “field updated” events in this phase.	Application Activity and Attention contract
What if Activity recording fails after a business action succeeds?	The business action remains successful. Activity failure must not roll it back.	Activity is an observational history layer, not the authoritative transaction boundary.	Retry or reconcile Activity independently and create Attention only when operationally necessary.	Application Activity and Attention contract
How should late-arriving facts be ordered?	Use authoritative business occurrence time when known, not merely repair or write time.	A repaired projection should not distort chronological history.	Timeline implementation must support insertion of reliable historical facts.	Application Activity and Attention contract
What example facts belong in v1?	Application status changed when durable transition history exists, note added, document request created or activated, document round submitted, merchant submitted, signature execution accepted, and material finalization success or failure.	These are meaningful operator-visible milestones with current or explicitly required source facts.	Use specific human-readable language rather than generic event codes. Do not call request creation `sent`, artifact availability `delivered`, or deferred lineage design an Activity fact without separate durable evidence and approval.	Application Activity and Attention contract; Current-state reconciliation

### 15. Last Activity

Question	Decision	Why	Design consequence	Canonical source
What is Last Activity?	A broader recency and sorting signal derived from meaningful Application and linked-session timestamps.	Operators need to know which Applications changed recently even when no visible Activity fact exists.	Use it for list ordering, recency context, and sorting.	Application Activity and Attention contract
Is Last Activity the same as the most recent visible Activity event?	No.	Recency may include updates not represented in the selective timeline.	Do not invent a visible event merely to explain the timestamp.	Application Activity and Attention contract
What calculation is approved for v1?	Preserve the current broad calculation using the greatest relevant Application and linked public-session timestamps unless separately revised.	Avoid unnecessary scope expansion during Activity implementation.	Do not redefine Last Activity only to match the visible timeline.	Application Activity and Attention contract
Is the current calculation consistent across surfaces?	No. Application list and Assistant read models are not fully aligned.	Different queries use related but non-identical recency logic.	Treat consistent calculation as a runtime gap.	Current runtime
Can Assistant responses treat Last Activity as an event source?	No.	A timestamp alone does not prove a specific business fact.	Assistant summaries must use actual Activity or domain evidence for event claims.	Application Activity and Attention contract

### 16. Attention and failure handling

Question	Decision	Why	Design consequence	Canonical source
What is Attention?	An unresolved exceptional condition requiring awareness or intervention.	Normal workflow should not be modeled as failure.	Reserve Attention presentation for meaningful exceptions.	Application Activity and Attention contract
Is ordinary merchant work Attention?	No.	Waiting for normal merchant completion is part of the lifecycle.	Do not label every incomplete Application as needing Attention.	Application Activity and Attention contract
Is ordinary operational review Attention?	No by default.	Review is normal Application workflow.	Do not use Attention as a substitute for Application status, Assignment, or queue state.	Application Activity and Attention contract
What should happen after a downstream failure?	Automatic retry first where safe. Create or retain Attention when recovery is exhausted or human intervention is required.	Transient failures should not burden operations unnecessarily.	Design safe retrying and pending states before manual recovery controls.	Application Activity and Attention contract
Does downstream failure change submitted?	No.	Merchant submission remains valid.	Use Attention and artifact states without Application status rollback.	Application status and signed-packet operational contract
Who is the actor for system failures and automated recovery?	Two of Swords system.	Automation is the operational actor for system-generated facts.	Use stable Two of Swords system attribution rather than infrastructure-specific names.	Application Activity and Attention contract
Is a broad Admin recovery console approved?	No.	Recovery requirements are not proven enough for a large platform.	Add narrowly scoped recovery only when implementation evidence requires it.	Application Activity and Attention contract
Should raw technical errors be shown to standard users or merchants?	No.	Raw errors may expose sensitive implementation detail and are usually not actionable.	Use safe error categories, support guidance, and authorized diagnostics only.	Sensitive-data boundaries; Application Activity and Attention contract

### 17. Assignment boundary

Question	Decision	Why	Design consequence	Canonical source
Is Assignment part of the finalized application activity contract?	No.	Assignment, Assigned User, Waiting On, and related queue ownership were intentionally moved into a separate project.	Do not interpret Activity or Attention work as approval to redesign Assignment.	Application Activity and Attention contract; separate Assignment project
Can Full Standard design show existing Assignment information?	Yes, where already approved or required by the separate project.	Internal users may still need ownership context.	Treat Assignment as an external dependency with its own product decisions.	Separate Assignment project
Is Owner the same as Assignee?	No. Owner may represent creator or originating metadata; Assignee represents current work ownership.	Combining them would lose provenance and workflow meaning.	Do not casually substitute Owner for Assignee.	Separate Assignment project
Should Waiting On be invented during Full Standard design?	No.	Waiting On belongs to the separate ownership and queue model.	Surface the dependency rather than settling it indirectly.	Separate Assignment project
Is a generalized Next Action model part of this work?	No.	Next Action could depend on Application status, documents, signing, Attention, Assignment, Waiting On, roles, and permissions.	Allow contextual calls to action, but do not design a platform-wide derived Next Action system.	Master Decision Register; separate Assignment project

### 18. v0 ownership and design guardrails

Question	Decision	Why	Design consequence	Canonical source
What is the current design sequence?	internal workspace design Internal Full Standard v0, then merchant form design Merchant Full Standard v0, then Mapping Workbench Fiserv Mapping Workbench.	Internal configuration and operational presentation should precede the complete merchant experience and processor mapping workbench.	Preserve the sequence internal workspace design → merchant form design → Mapping Workbench.	Current planning sequence
What is the role of the Master Decision Register?	It records durable product decisions and boundaries.	Design should not rediscover settled concepts.	Use it as product truth, not as a screen specification.	This register
Should v0 be treated as a passive screen generator?	No. v0 should review current evidence, challenge presentation assumptions, and propose an approach before designing.	Better design emerges from dialogue rather than a long list of prescribed components.	Begin with review, assessment, and design-direction discussion before final screens.	Product design workflow decision
Can v0 propose information hierarchy and exact wording?	Yes, within approved product boundaries.	Design needs room to solve presentation, usability, responsive behavior, and copy.	Exact hierarchy, component composition, and some labels remain design questions.	v0 implementation rules
Can v0 create new Application statuses or lifecycle concepts?	No.	Visual design must not redefine the product model.	v0 may express Application status, documents, signing context, Activity, and Attention separately but must not merge or expand them.	This register; v0 implementation rules
Is a formal signed-packet stage required?	No.	The settled decision is separation from Application status, not a mandate for a stage tracker.	v0 should recommend whether signing context needs a stage, compact facts, progress, or another treatment.	Master Decision Register
Can v0 invent Field Continuity or Requirement Satisfaction?	No.	Those areas remain future product work.	Do not design source precedence, automatic reuse, evidence satisfaction, or conflict resolution.	Field Continuity project
Can v0 redesign Assignment or Waiting On?	No.	Those concepts are separately owned.	Preserve the boundary and surface questions rather than inventing answers.	Separate Assignment project
Can v0 invent a broad recovery console?	No.	Operational need has not been demonstrated.	Show safe failure states and narrow actions only where approved.	Application Activity and Attention contract
Can v0 weaken sensitive-data or public-link boundaries?	No.	Visual convenience cannot override security posture.	Protected values and artifacts must retain approved masking, replacement, token, and access rules.	Sensitive-data boundaries; public-link contracts
Can v0 elevate a Fiserv-specific constraint into a universal product rule?	No.	Processor implementation details are not automatically product-wide product constraints.	Keep universal Two of Swords design processor-neutral unless a processor genuinely requires distinct treatment.	Full Standard signed-packet contract
Does every approved product concept require a dedicated visual component?	No.	Conceptual separation can be preserved without adding permanent cards, columns, or stage trackers.	v0 should recommend the simplest coherent presentation.	Product design workflow decision

## Current runtime gaps

The following approved decisions are not yet fully reflected in runtime.

These are implementation gaps, not competing product decisions.

* One-way submitted enforcement.
* Removal of invalid backward Application statuses after submission.
* Activity explicit-event support where history would otherwise be lost, plus durable projection/read-model support for approved domain facts.
* Combined Activity read-model presentation.
* Durable Application status-change history.
* Note projection into Activity.
* Reliable occurrence-time ordering for late or reconciled Activity facts.
* Consistent Last Activity calculation across Application list and Assistant surfaces.
* Attention creation and exhausted-recovery behavior.
* Automatic-retry-to-Attention transition rules.
* Standard-user-safe finalization failure copy.
* Return-later protected completed-copy access.
* Generalized completed-copy reissue, recovery, and return-later access.
* Certificate content, merchant exposure, shareability, processor treatment, and compliance approval.

The preserved lineage persistence, Continue, replacement, Related Applications,
Correct-and-resend, and replacement-comparison concepts are deferred prior
design under the current-state reconciliation qualification above. They are not current approved
implementation gaps for Operational Intelligence.

* Current /forms/continue/[token] terminology debt.

These bullets should be removed or narrowed as implementation closes each gap.

Current public document-only upload remains separate from public Resume and
from the current protected completed-copy download or any future generalized
return-later completed-copy flow.

Completed gaps should not remain as permanent strikethrough clutter. Git history preserves the prior state.

## Remaining open questions

### Design

* Exact information hierarchy among Application status, documents, signing context, Activity, Last Activity, and Attention.
* Whether a formal signed-packet stage presentation is useful.
* Exact user-facing signing and finalization labels.
* How much signing context belongs on /applications.
* How much signing context belongs on /applications/[id].
* Exact merchant submission-success wording while Two of Swords is finalizing.
* Exact artifact availability states and copy.
* Responsive and mobile behavior.
* Related Applications presentation on list and detail.
* Correct-and-resend confirmation experience.
* Primary versus secondary Application actions.
* Certificate availability treatment before final legal and compliance approval.

### Runtime and operations

* Automatic retry thresholds.
* Backoff and exhausted-recovery rules.
* Which failures create Attention immediately versus after retries.
* Whether a narrow Admin recovery surface is required.
* Recovery permissions and audit requirements.
* Exceptional invalidation semantics.
* Reason codes for future invalidation.
* Full multi-signer routing and sequencing.
* Multi-signer reminders, reassignment, expiration, and cancellation.
* Generalized return-later completed-copy token model.
* Generalized return-later completed-copy expiration and reissuance.

### Field Continuity and requirements

* Field Continuity source authority and precedence.
* Eligible fields.
* Freshness rules.
* Merchant confirmation requirements.
* Internal-user confirmation requirements.
* Conflict presentation.
* Provenance presentation.
* Protected-value continuity beyond existing masked boundaries.
* Requirement Satisfaction rules.
* Document evidence reuse.
* Expiration, relevance, and supersession of prior documents.

### Assignment and workflow ownership

* Assigned User model.
* Waiting On model.
* Default assignment rules.
* Queue presentation.
* Reassignment history.
* Relationship between Assignment and Attention.
* Relationship between Assignment and Application status.

### Broader legal lifecycle

* Amendment behavior.
* Voiding.
* Rescission.
* Cancellation after signature begins.
* Re-signing without full replacement.
* Partial signer replacement.
* Processor-specific legal requirements.

### Implementation architecture

* Exact source-specific Activity history and combined projection architecture.
* Exact frozen-packet representation.
* Exact authoritative artifact-set representation.
* Exact Attention schema.
* Exact completed-copy email, generalized return-later, and recovery
  architecture beyond the current same-browser protected download.

## Canonical source hierarchy

When documents appear to conflict, use the following hierarchy.

### 1. Cross-cutting security and access boundaries

Sensitive-data, authentication, token, protected-link, raw-value, document-access, and private-storage constraints always control.

These boundaries override broader product or design language whenever broader language could weaken protection.

### 2. Detailed owning product contract

Use the contract that directly owns the concept.

Examples include:

* Application lineage and post-sign correction contract.
* Application status and signed-packet operational contract.
* Application Activity and Attention contract.
* Document-collection contract.
* Full Standard signed-packet contract.
* Fiserv signing ceremony contract.

### 3. Current runtime source-of-truth material

Use current runtime documentation and code inspection to determine what exists today.

Examples include:

* First usable packet data lifecycle.
* Current public-link contract, verified against current routes when public route existence matters.
* Current sensitive-data boundaries.
* Current package and online-form implementation documentation.

If a runtime-source document is stale, current route or code inspection controls what exists today, while the owning contract continues to control approved product direction.

Runtime truth identifies current implementation. It does not silently redefine approved future direction.

### 4. Master Decision Register

Use this register for cross-contract orientation, settled principles, conceptual separation, and consistency.

It does not replace edge-case language in the owning contract.

### 5. Assistant Brain summary

Use Assistant Brain for concise operational recall and AI guidance.

Assistant Brain must link to, not silently supersede, the canonical contracts and this register.

### 6. Linear issue or implementation brief

Use the issue or brief for scoped work and acceptance criteria.

A Linear issue must not silently redefine a canonical product decision.

### 7. Older conceptual, exploratory, or future-looking documents

Use these as historical context only when they have not been superseded.

They are not current runtime or approved product truth without confirmation.

## Documentation maintenance rule

Future changes should follow this order:

1. Update the detailed owning contract first.
2. Update the corresponding row in this register.
3. Add, narrow, or remove the relevant runtime-gap bullet.
4. Update the concise Assistant Brain summary.
5. Update any approved design or implementation handoff affected by the change.
6. Make these documentation changes in the same docs pass whenever practical.

Do not update only the Assistant Brain or only the register when the owning contract has materially changed.

## Current planning sequence

1. internal workspace design — Internal Full Standard v0
   * Internal setup.
   * Readiness.
   * Application lifecycle presentation.
   * Signing and finalization context.
   * Internal artifacts.
   * Delivery and failure states.
2. merchant form design — Merchant Full Standard v0
   * Application completion.
   * Documents.
   * Pricing and legal review.
   * Signature and initials.
   * Submission.
   * Post-submission processing.
   * Protected completed-copy access.
3. Mapping Workbench — Fiserv Mapping Workbench
   * Mapping.
   * Field placement.
   * Processor-specific constraints.
   * Validation and review.
