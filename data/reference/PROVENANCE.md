# MCC reference provenance

`mcc-codes.csv` is byte-identical (981 rows) to
[greggles/mcc-codes at `df792275c567946119a8903d36dbd33e44a248bf`](https://github.com/greggles/mcc-codes/tree/df792275c567946119a8903d36dbd33e44a248bf)
`mcc_codes.csv`, SHA-256 `1870af6f01a7b5fa4f89d597f70b3f2481e063e9470549e3a16405f748cb1f9d`.
The pinned upstream README identifies edited descriptions and USDA/IRS source
columns. Its exact [Unlicense notice](../../docs/third-party/notices/7e12e5df4bae12cb21581ba157ced20e1986a0508dd10d0e8a4ab9a4cf94e85c.txt)
is retained unchanged (SHA-256 `7e12e5df4bae12cb21581ba157ced20e1986a0508dd10d0e8a4ab9a4cf94e85c`). This establishes a specific licensed
upstream source; it does not claim the catalog is current processor or tax advice.

`modules/applications/fiserv-mcc-options.ts` identifies this CSV as its generated
source. `modules/opportunities/naics-mcc.ts` is a bounded project-authored crosswalk,
not a network-issued universal mapping; its header records the 2022 Census NAICS
manual and Visa merchant-data manual used to review definitions. Code mappings
and tests remain unchanged. The Under ownership attestation covers project-authored
code, not unrelated vendor material or regulatory correctness.
