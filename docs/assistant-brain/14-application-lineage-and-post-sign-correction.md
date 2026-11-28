# Application Lineage And Post-Sign Correction

Current Operational Intelligence status after 10N-620:

- This summary preserves prior design material. Application-to-Application
  lineage persistence and a Related Applications read model do not ship today.
- `continued_from` and `replacement_for` are deferred and unsettled for current
  Operational Intelligence work. They do not control Activity architecture and
  are not dependencies for 10N-621 or 10N-622.
- Future lineage work must deliberately reconsider and approve the preserved
  semantics before implementation. 10N-620 does not implement or redesign
  lineage.

Use `docs/application-lineage-and-post-sign-correction-contract.md` as the
historical source for the preserved Application lineage, related Applications,
Application Continue, Correct and resend, replacement presentation, and public
Continue/Resume design material.

Core model:

- Applications preserve work. Merchants preserve identity. Groups may coordinate
  related businesses or Applications. Lineage preserves explicit ancestry.
- Lineage is explicit and never inferred from matching data, Merchant linkage,
  Group/Franchise association, package, processor, recipient, signer, email,
  address, EIN, bank account, source, session, or copied fields.
- V1 direct lineage relationships are `continued_from` and `replacement_for`.
  They are child-to-parent relationships.
- Each child has at most one direct parent and exactly one direct relationship
  type.
- Continue may branch. Replacement forms a single chain.
- There is no universal current, root, original, active, canonical, or
  generation Application for a lineage.
- Application Continue creates a new draft child Application with
  `continued_from`. The parent stays unchanged.
- Public Resume returns to the same public submission session and same
  Application. Public Resume never creates or implies lineage.
- The current `/forms/continue/[token]` route is public resume terminology debt;
  it is not Application Continue.
- Correct and resend is used for material correction only after permanent
  signature immutability.
- Replacement creates `replacement_for`; if an unfinished replacement already
  exists, open that replacement instead of creating a sibling.
- Creating lineage does not change parent Application status or signed-packet
  stage.
- A replaced parent gets a derived signal and Open replacement action, not a new
  Application status.
- There is no generic Duplicate Application action.
- Field Continuity owns field reuse. Lineage does not define copying or
  synchronization.
- Group/Franchise owns future multi-location and coordinated reuse work. Group
  is not lineage.
- Finalization retry must use the same immutable frozen packet and accepted
  signature execution. It must not regenerate from changed live Application
  state.
- Current runtime may not yet enforce all target rules. Do not claim lineage,
  frozen execution, related-record read models, or append-only events already
  exist unless the current page/tool proves them.

Relationship wording:

- Direct parent: `Continued from this Application` or
  `Replacement for this Application`.
- Direct child: `Continued into this Application` or
  `Replaced by this Application`.
- Indirect lineage member: `Related Application`.

Related ownership:

- `docs/full-standard-signed-packet-contract.md`: signed-packet lifecycle,
  freeze, finalization, artifacts, delivery, and rollback.
- `docs/application-status.md`: Application operational status.
- `docs/application-status-and-signed-packet-operational-contract.md`:
  Application status, signed-packet lifecycle, submission, artifact ownership,
  and follow-up relationship.
- `docs/public-link-contracts.md`: public route/token behavior.
- 10N-509: status/stage separation, submission boundary, action/visibility
  boundaries, artifact ownership, follow-up rules, and replacement signals
  where status/stage context matters.
- 10N-510: persisted Activity/events, lineage events, consent/signature events,
  finalization retry history, delivery history, and attention conditions.
- `docs/assistant-brain/16-application-activity-and-attention-contract.md`:
  current Application Activity, failure history, non-blocking reliability, and
  Attention boundary.
