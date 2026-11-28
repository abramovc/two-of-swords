# Operator-supplied processor documents

The distributable source snapshot omits both processor PDFs, including their Git
objects/history.
Application labels, help text, field inventories, mappings, workflows, resource
versions and checksum pins are unchanged. A clone can install dependencies and
build without these PDFs; that is not full signing/PDF readiness.

Obtain authorized copies for your own installation from the applicable processor
or contractual source, then place these **exact bytes** at the paths below:

| Path | Required identity | SHA-256 |
| --- | --- | --- |
| `assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf` | Fiserv Citizens MPA v2905-2026; 10 pages; 324,520 bytes | `aed1e0979e24d3857e3cb400aec956b68468bf7c4f5c574036d7f87932fc8884` |
| `assets/legal-resources/fiserv/fiserv-program-guide-gencp-kb-2907-pg-07.01.26.pdf` | GenCP-KB-2907_PG_07.01.26; 38 pages; 787,531 bytes | `57f0d95c1fc0520d4f2fbae1cfcb2d1741553936f3d3a03f3cb5233405ec0ce3` |

Run `npm run setup:processor-assets`. It checks the existing registered identities,
PDF signature and hashes without network access, downloading or replacing anything.
Missing or invalid files produce a nonzero exit with their required paths. The
runtime registry/mapping remains authoritative; do not change its pins to accept
a different version. A different processor/form version requires separate mapping
and acceptance work. Permission to obtain/use a document is not permission to
redistribute it with source; the project license grants neither.

Both exact paths are ignored by Git and explicitly excluded by the release
exporter. Keep supplied files outside distributable history and put them into
only your authorized runtime build/deployment context. The existing Vercel Python
packaging includes those runtime paths when supplied. No automated fetch, alternate
template, generated replacement agreement, new form copy or default asset is used.

Without an installed template, draft generation returns its existing blocking
report with a concise unavailable-template error instead of an unhandled file
exception. Missing/corrupt review resources are unavailable through the existing
protected resource response. New Review-to-Sign readiness and the new-execution
writer require both verified registered resources, so the Guide cannot be silently
skipped. Existing accepted execution remains immutable; retries use the same
accepted evidence, not a new signature. Restoring the exact files permits the
normal checks/workflows to proceed; it does not bypass any other readiness check.

After supplying assets, run `npm run test:processor-assets`,
`npm run test:fiserv-signed-review-resources` and the relevant PDF/signing checks
for your environment. The first test privately copies the operator's two files
into a temporary isolated directory, exercises missing/corrupt/restored resource
and writer boundaries with synthetic infrastructure, then removes that directory.
It does not certify live database/provider flows or legal/processor acceptance.
