# Package Policy

Package policy is static and config-driven for now. It is the source of truth
for what each package collects, requires, requests, prices, and shows for
review.

This module does not create an admin rules engine. It does not generate PDFs.
It does not implement e-sign. It does not perform underwriting, risk scoring,
KYC/KYB, processor submission, or boarding automation.

The source CSVs in `data/package-policy/source-csv` are reference inputs only.
They seed field labels, field types, required flags, PDF mapping hints, and
placeholder thinking. They are not runtime application state.

Fiserv v2 merchant-facing runtime policy is normalized from
`data/package-policy/source-csv/fiserv-v2-fields.csv`. Pricing, admin defaults,
and equipment remain separate reference/setup inputs governed by
`docs/fiserv-v2-pricing-contract.md`. See
`docs/fiserv-v2-coverage-matrix.md` for the source/reference map.

Placeholder values must remain synthetic or example-only. Do not treat CSV
sample values as real defaults.

Requested merchant documents are separate from review/legal links. Requested
documents are merchant-upload expectations. Review/legal links are package-owned
resources such as terms, agreements, guides, privacy policy, or package
addendums.

Sensitive fields must be marked in package policy, but this module does not
change sensitive-data storage. Consumers must not persist protected values into
generic autosave JSON, generic application JSON, logs, analytics, debug panels,
or broad app state. Protected values require the separate sensitive-data
boundary described in the public-form sensitive-data posture.
