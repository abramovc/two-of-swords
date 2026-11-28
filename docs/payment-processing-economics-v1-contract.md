# Payment Processing Economics v1 Contract

## Purpose and authority

This document is the source of truth for completed-period realized economics and
Payment Processing estimated Monthly Recurring Revenue. It defines the product
facts, ownership, calculation, validation, and version boundary that
implementation stories must preserve.

Current version: `Payment Processing Economics v1`.

This contract does not select a schema, table, migration, import mechanism,
editing UI, rounding policy, or read-model implementation. It does not authorize
runtime code, schema, migrations, backfills, data changes, infrastructure, or
Production changes by itself.

## Product ownership

One Merchant has one Payment Processing product.

The Payment Processing product is the durable owner of its economics profile.
The Application is the capture point when an eligible Application is promoted
to a Merchant.

Future MIDs and processors may live beneath the one Payment Processing product.
That future child model must not create multiple competing Payment Processing
products for one Merchant.

Existing Merchants without economics profiles are grandfathered. Their absence
does not invalidate the Merchant, require speculative values, or authorize a
backfill.

## Completed-period realized economics

For the next one to two months, completed-period realized economics are supplied
manually through a durable completed-month snapshot.

Each initial snapshot must provide these authoritative completed-period facts:

- Monthly Recurring Revenue.
- MID count.

Average revenue per MID is derived from Monthly Recurring Revenue divided by MID
count. It is unavailable when MID count is zero and is not a separately supplied
fact.

Gross Processing Volume may be unavailable until a coherent authoritative
source exists. Missing GPV must remain distinct from numeric zero.

The snapshot represents a completed month, not a live partial-month estimate.
Dashboard and other read surfaces must preserve that completed-period framing.

Future `/residuals` processor ingestion will replace the manual source. Replacing
the source must not silently change the meaning of the completed-month facts.

Agent realized MRR is unavailable until an authoritative Agent-attributable
source exists. It must not be inferred from Merchant ownership, Application
assignment, a fixture, an estimated profile, or a general workspace total.

## Standard Monthly Earnings

Standard Chapter 01 displays manually supplied USD compensation earned for the
completed calendar month, independently of organization MRR and Payment
Processing eMRR. The local organization/user/month snapshot records integer
`total_earnings_cents` and an independent `mid_count` together. the owner supplies
both; residual earnings, monthly W2 bonus, or both may be included. The app does
not calculate or decompose compensation, infer composition, or derive earnings
per MID. Positive earnings with zero MIDs (and the reverse) are valid.

`completed_month` is the first day identifying the earnings month, not payment,
settlement, entry, or approval date. Missing months are not zero. No snapshot
means no Monthly Earnings chapter. Earnings never establish Merchant ownership,
Application milestones, eMRR, incentive achievement, or payment status.

The narrow operator uses active-Admin authority, a separate local subject user
in the same organization, dry-run by default, explicit create/correct, expected
revision, and persisted-state reconciliation after ambiguous writes. Source and
revision are operator metadata, not Dashboard props. Future Compensation &
Publication may publish/reconcile these same totals; calculation, component
breakdowns, ingestion, payroll, payouts, and automated publication remain deferred.

Operator entry point: `npm run ops:monthly-earnings-snapshot -- --help`.
Use local subject and actor UUIDs, the three independently verified database
selectors, and integer cents/counts. Review the dry-run's exact subject/month and
before-state before adding `--apply`. Corrections require the current revision
and replace both supplied facts together; unchanged corrections preserve revision
and timestamps. Do not automatically retry ambiguous writes. Migration and
Production population follow [database migration rules](database-migrations.md)
and separate authorization. Record implementation scope and parity evidence
in the installation's maintenance ledger.

## Promotion capture

Promotion captures:

- Processor.
- Risk Type.
- Approved Monthly Processing Volume.
- whole-number Basis Points.

Supported named processors are:

- Nexio.
- Maverick.
- Nuvei.
- EMS.
- CardConnect.
- Fiserv.

An `Other` processor selection requires the processor name. Its calculation uses
the fallback for the selected Risk Type defined below.

Risk Type is one of:

- Low.
- Moderate.
- High.

Approved Monthly Processing Volume must be greater than zero. Basis Points must
be a positive whole number. For High Risk, entered Basis Points must be greater
than the applicable High-Risk BIN fee so Net BPs remains positive.

## Calculation

```text
Expected Volume = Approved Monthly Processing Volume × 70%

Net BPs = entered Basis Points - applicable High-Risk BIN fee

Estimated MRR = Expected Volume × (Net BPs / 10,000) × Processor Split
```

The BIN fee is zero for Low and Moderate Risk. The High-Risk BIN fee applies
only when Risk Type is High.

Processor Split means Two of Swords's share.

## Processor splits

| Processor | Low | Moderate | High |
| --- | ---: | ---: | ---: |
| Nexio | 90% | 70% | 70% |
| Maverick | 90% | 80% | 70% |
| Nuvei | 70% | 70% | 50% |
| EMS | 80% | 70% | 50% |
| CardConnect | 85% | 85% | 85% |
| Fiserv | 100% | 100% | 100% |

## High-Risk BIN fees

| Processor | High-Risk BIN fee |
| --- | ---: |
| Nexio | 6 bps |
| Maverick | 30 bps |
| Nuvei | 30 bps |
| EMS | 20 bps |
| CardConnect | 2 bps |
| Fiserv | 2 bps |

## Other-processor fallback

An `Other` processor uses the Nuvei rule for the same Risk Type:

- Low uses Nuvei Low: 70% split and no BIN fee.
- Moderate uses Nuvei Moderate: 70% split and no BIN fee.
- High uses Nuvei High: 50% split and a 30 bps BIN fee.

The entered processor name remains the business identity. The Nuvei mapping is
only the approved economics fallback.

## Version boundary

Every economics profile created under this contract is interpreted as
`Payment Processing Economics v1`.

A future v2 may define new rules, but it must not silently reinterpret a v1
profile. Migration, opt-in conversion, or another explicit version transition
requires a separate product and implementation contract.

Changing a display, read model, or calculation helper must not alter the stored
business meaning of existing v1 profiles.

## Boundaries and deferred work

- The Application captures promotion-time inputs; the Merchant Payment
  Processing product owns the resulting economics profile durably.
- Realized MRR and Estimated MRR are distinct facts and must not be substituted
  for one another.
- Agent realized MRR is unavailable without authoritative attribution.
- Post-promotion economics editing is deferred.
- Agent or payee split is deferred.
- `/residuals` ingestion and the full residual-payments architecture are
  deferred.
- Concrete modeling of future MIDs and processors beneath the product is
  deferred.
- Existing-Merchant economics backfill is not approved.
