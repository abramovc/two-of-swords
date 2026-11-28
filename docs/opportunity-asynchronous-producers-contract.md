# Opportunity Business lifecycle contract

## Authority and scope

Business-only enrichment replaces the combined
Opportunity process with one canonical lifecycle:

**Legal Business Name → Middesk Autocomplete → Business Enrichment → deterministic
publication → settled Opportunity.**

This contract supersedes older Opportunity Website Analysis, AI/Astra, producer
composition, inference revision, and research-settlement contracts. That combined
process is retired. An environment setting cannot restore it. Standalone URL
normalization and unrelated Application AI remain outside this lifecycle.

All pre-launch Opportunity data is disposable. There is no old-record read,
replay, lifecycle or UI compatibility requirement. Its separately authorized reset
belongs to Business-only reset; this story contains no reset or Production activation.

website guard correction corrects working identity,
evidence utilization and Website editability below; evidence presentation owns richer
presentation and retained-record repair owns existing Production-record repair. The historical
807 reset authority does not authorize a new reset or backfill.

## Acquisition and evidence

Intentional manual/API creation schedules only Business Enrichment. Autocomplete
is a selection receipt, never an account-scoped Business or Order identity. The
existing correlation, usable address, actor/machine authority, tenant, Middesk
account and Test/Live target checks remain mandatory.

Creation atomically seeds the selected legal name and associated legal address
as Working Values attributed to Middesk Autocomplete, without a fabricated human
edit. The original selection remains immutable provider correlation. Legal
Business Name is immutable from creation; authorized address and Website edits
change only Working Values. Create/recover retries never reseed an existing row.

A native claim and its Business acquisition reservation commit before the single
external creation attempt. A lost claim response cannot send a POST. An
ambiguous external response cannot authorize another POST. Acknowledged resource
IDs survive loss of caller authority; that narrow identity-retention capability
cannot publish evidence. Recovery validates the exact resource and external
reference using the existing Business recovery path.

The canonical acquisition retains bounded REST/GraphQL responses server-side,
including pagination progress and partial/error diagnostics. Evidence references
an immutable publication pin. Raw responses are not client DTOs, Working Values,
search inputs, Application answers, or public diagnostics. The finite projection
continues to exclude protected tax/identity data and preserve provenance,
registration associations, source qualifications and uncertainty.

Partial canonical acquisition can publish supported evidence once. Later
storage-only completion preserves that evidence pin and the settled Working
Values. It does not start a new lifecycle or claim that missing results meant no
records existed. No acquisition bypass permits unretained provider evidence.

## Publication and settlement

`research_settled_at` is the durable receipt that deterministic Business
publication completed. A terminal provider outcome alone is not settlement.

The server publisher evaluates immutable canonical Business evidence using the
deterministic resolver, reading the exact pinned responses and applying the
same privacy allowlist before any observation, per-kind, nested or byte display
limit. Useful facts and reasonable attributed assumptions become Working Values
with their actual provenance. Human-established values, explicit clears,
rejections, owner identity and address relationships retain their existing
precedence. Registry, mailing and agent-associated addresses can provide legal defaults;
physical business defaults require their own role basis. Address components
remain one coherent site, with human corrections and clears taking precedence.
Reported activities combine independently of MCC eligibility. Multiple correlated
members retain the existing additional-owner rule; peer members do not select a
primary owner by order. Under owner projection,
newly created Opportunities receive `ownerDefaultsVersion: 2` in their initial
Working State. Both manual and API inserts set it; recovery never upgrades an
existing row. Parsing and human saves preserve the marker. Unmarked records,
including pending/unsettled records, retain the original resolver. No migration,
backfill or general historical reprocessing is authorized. The narrowly named
retained-evidence recovery retained-evidence repair below is the sole exception for eligible marked
Opportunities; Applications remain frozen.

For marked records, Owner names and Title are editable defaults for review, not
an ownership determination. Under the owner's explicit November 18 retained-evidence recovery decision,
select the first eligible reported individual in provider order, including a
registered agent. This supersedes unique-person and ownership-ranking selection
for marked records. Skip company, submitted-only and unusable entries; other
people or filing roles do not veto the selected Person. Identity conflicts within
that person's evidence remain unusable. Never combine different people's fields.
Map supplied name components and Title independently;
missing/unparseable components cannot suppress other usable fields. Ordinary
full-name parsing keeps middle names with given names and suffixes with surnames;
explicit coherent parts prevail over guessed component boundaries. A first
title-only Person may supply Title; anonymous peers cannot be merged by title.
Combine distinct supplied titles deterministically in the existing free-text
Title. If that combination exceeds the existing 2000 UTF-16-unit working-value
limit, omit only Title and retain the complete evidence and usable names; do not
truncate a supplied position. Preserve actual field provenance, ownership-unconfirmed
attribution, human edits/clears and same-person guards. This mapping invents no
ownership percentage, signing authority, contacts or additional Owner records.
Existing one-time Application handoff and historical freeze remain unchanged.

retained-evidence recovery evaluates Owner sufficiency
separately from unrelated acquisition failures. A partial v2 publication can use
its retained reported People without proving that no other person exists.
Missing, malformed or unfinished information about other people/filings remains
accurately disclosed but does not suppress the first eligible Person's usable
fields. Only retained successful, identity-bound responses are projected; absent
or contradictory selected-person facts are not fabricated. Empty optional agent
objects are absence; company agents do not become individual Owners. Capitalization never establishes name order. Explicit
coherent components prevail; otherwise supported comma-delimited names and exact
matching Florida Sunbiz filing names use their published surname-first convention.
First Name retains middle names/initials, Last Name retains supported compound
surnames/suffixes. Unsupported components remain empty independently of Title.

The default-dry-run named-record repair uses only the original publication pin
and retained responses for a settled, marked v2 Opportunity. It adds supported
missing Owner fields only, preserving human decisions/clears, coherent identity,
provenance, original settlement/evidence and every unrelated field. Native Admin
and parent locks, exact-preview/revision compare-and-swap, and linked/archived
freeze apply. Repeat execution cannot add another revision. No navigation, cron,
webhook or deployment invokes repair. Production execution requires separate
named, expiring authorization; this story prepares it but does not execute it.
No API/query-version change or schema migration belongs to this correction.


Generic structures, registrations and people remain
retained evidence even when not representable as a specific Application answer.
Machine publication creates no
human decision or human edit history.

The publisher rechecks current actor/machine authority, tenant/target, archive and
Application freeze, execution identity, evidence pin and Working Value revision.
It commits the evaluated Working Values and settlement receipt in **one guarded
UPDATE**. The publisher cannot replace the creation-time legal name or selected
address, including with conflicting evidence. A changed Working State increments `working_revision`
once; a successful zero-change evaluation writes the receipt without fabricating
values, history or a Working Value revision. Failed Business execution without
evidence can settle after a successful empty evaluation. Pending/uncertain,
unavailable, revoked or frozen work does not become settled by inference.

A competing human write loses no authority: a failed CAS re-reads and recomputes
against the current state, with a bounded retry count. If evaluation or the write
fails, the receipt remains absent unless that exact update committed. A lost
commit acknowledgement is resolved from the durable receipt; an already settled
publication is idempotent. Stored-evidence recovery needs no provider credentials
or new provider work.

The database rejects pre-settled insertion, receipt removal/replacement, and
post-settlement changes to the complete legal-name Working Value subtree.
The application writers preserve that subtree on every human write, before or
after settlement, and reject all legal-name mutation requests. Business evidence and terminal outcome remain
frozen after settlement.
Authorized Website corrections, clears and No website remain editable after
settlement and do not schedule research. Other supported human fields remain
editable. Existing Working Value and
operational revision checks, one Application link and atomic foundation creation
continue to govern Application handoff. Late provider work cannot mutate a
materialized Opportunity or its linked Application.

## Passive reads and independent recovery

Navigation, reopen, Back/Forward and Level 2 return read current persisted
authority. They do not start, check, recover, reschedule, or publish research.
Readiness comes from the Business publication receipt; the legal-name lock
starts at creation.
The presentation read fences revisions and settlement around evidence reads;
client refreshes cannot roll a settled receipt backward at the same revision.

Signed Middesk Business notifications signal durable generations; they are not
evidence. Only Business Enrichment participates in mapping, wakeup and worker
execution. Website orders are ignored. Existing raw-body HMAC verification,
account/environment binding, claim leases, generation capture and duplicate
handling remain in force. Terminal notification acknowledgement follows confirmed
Business publication/settlement.

Bounded server reconciliation runs independently of navigation. It selects at
most two due Business retrievals and then at most two unfinished publications:

- Retrieval handles already-started, identified pending/uncertain executions,
  incomplete canonical acquisition or an unhandled Business signal. It never
  creates a provider Business/Order. Ownership and authority are rechecked at
  every native claim and publication boundary.
- Publication independently selects terminal Business evidence or failure where
  the receipt is absent. It requires neither an incomplete acquisition nor an
  unhandled webhook, and does not require provider credentials. Thus a crash
  between evidence persistence and publication remains discoverable even after
  acquisition completed.
- Idle, settled complete, archived, materialized, cross-tenant or revoked work
  causes no provider calls. Expired claims recover only through the existing
  exact-resource path. No generalized job/orchestration layer is introduced.

## Migration and independent approval

The successor to 0062 is Tier 3: obsolete Website/AI execution tables, parent
revisions/authority, acquisition coupling and lifecycle triggers/functions are
removed. `0063_opportunity_business_only.sql` requires an empty Opportunity
dataset under an exclusive parent lock and never performs cleanup. Old readers,
writers, workers and scheduled invocations must be drained before schema cutover;
the old binary is incompatible with the contracted schema. There is no dormant
combined mode or dual-schema rollout. Transaction rollback protects an uncommitted
migration; committed cutover needs the separately approved restore/fix-forward
posture. See [migration rules](database-migrations.md) and
the installation's separately approved exception registry.

Business-only enrichment requires full independent Profile 4 code/data/lifecycle proof, using
repository/local execution and approved Development with controlled provider
responses. Its exact checkpoint can be fully approved without hosted webhook
configuration/delivery or hosted recovery-environment preparation.
Development/Sandbox Business-only Opportunity E2E belongs to isolated Business-only verification; separately
authorized Production E2E belongs to Production Business-only verification. These boundaries do not waive
native route, signature, worker, notification, concurrency, failure, recovery,
migration, sensitive-data or UI-dependency proof. Record author substitutes and remaining independent proof in the verification
record for the exact candidate. No Production operation is authorized by
this contract.

### Website guard correction

`0064_opportunity_website_editing.sql` replaces only the existing guard function,
removing the post-settlement Website-subtree comparison. It leaves the legal-name,
settlement, eligibility and revision checks intact; no rows, trigger bindings,
tables or columns change. This Tier 2 behavioral constraint change is compatible
with the currently deployed 0063 code, which continues to impose its older Website
restriction. The new Website writer requires 0064 before deployment. Rollback to
old code leaves a stricter UI/writer, not a need to undo this migration.
Thread B owns exact-artifact Development/Preview Profile 4 verification and
Profile 3 journey proof. Production preflight/authorization and deployment remain
separate. No reset, repair, backfill or Production operation is authorized here.
