# Package policy source CSVs

These CSVs are source/reference inputs for building static package-policy config.

They are used to seed field labels, field types, required flags, PDF mapping hints,
and placeholder/example values for package policy work.

Files:

- `standard-pre-application.csv`
- `cardconnect.csv`
- `fiserv.csv`
- `fiserv-v2-fields.csv`
- `fiserv-v2-pricing.csv`

`fiserv-v2-pricing.csv` is structured source/reference input. The canonical
human-readable pricing contract is `docs/fiserv-v2-pricing-contract.md`.

Important:

- Do not put real merchant, owner, applicant, bank, tax, or identity data in these files.
- Placeholder values must be synthetic/example data only.
- These files are not runtime application state.
- These files do not authorize PDF generation, e-sign, underwriting, processor submission, or admin package-builder UI.
