# Fiserv PDF Runtime Contract

## Execution Model

PDF worker and PDF worker use one dedicated Vercel Python Function for three narrow
Fiserv PDF transformations while preserving TypeScript ownership of generation,
signing, finalization, and persistence contracts.

- Ordinary local development and testing: TypeScript invokes the applicable
  subprocess wrapper. `FISERV_PDF_PYTHON` may select that local executable.
- Any Vercel execution (`VERCEL` or `VERCEL_ENV`): TypeScript calls the
  authenticated `/api/fiserv_pdf_writer` Python Function. Ambient Python inside
  a deployed Node Function is not a supported fallback.
- The local final-PDF and certificate wrappers and the deployed Function import
  the same modules in `fiserv_pdf_worker`; there is one semantic renderer per
  operation.
- Python remains a stateless bytes-in/bytes-out transformer. It does not own
  canonical mappings, ceremony or snapshot selection, evidence construction,
  authorization, finalization attempts, leases, retry/recovery, checksums, Blob
  writes, artifact persistence or activation, completed-copy credentials, or
  product decisions.

The Node-to-ambient-Python subprocess model was not selected as the deployed
contract because Vercel documents reproducible Python dependency installation
for Python Functions, not for Python packages imported by a process spawned
from a Next.js Node Function.

## Deployed Operation Contracts

The TypeScript generation layer:

- authenticates and authorizes the caller before invoking the writer;
- verifies the approved template identity, SHA-256, inventory fingerprint, and
  target compatibility;
- applies transforms and generation rules;
- prepares only final PDF target values;
- signs the exact JSON request body and timestamp with HMAC-SHA256;
- sends Vercel's protection-bypass header when the deployment exposes
  `VERCEL_AUTOMATION_BYPASS_SECRET`;
- owns the mapping report, redaction, filenames, and download response.

All three Python Function operations:

- accepts only `POST`;
- verifies `X-Fiserv-Pdf-Timestamp` and `X-Fiserv-Pdf-Signature`;
- rejects requests older than five minutes;
- uses constant-time HMAC comparison;
- returns `application/pdf` bytes on success;
- returns bounded JSON errors on failure; and
- returns `Cache-Control: private, no-store` for both success and failure.

The operation discriminants and limits are:

| Operation | Accepted input | Request limit | Response limit | TypeScript timeout |
| --- | --- | ---: | ---: | ---: |
| `fiserv-pdf-writer:v2` | Exact approved template identity, at most 300 transformed text/checkbox targets, and the bounded page-1 Business Email overlay value | 512,000 bytes | 4,000,000 bytes | 15 seconds |
| `fiserv-finalize-signed-artifact:v1` | Exact approved template identity, strict-Base64 source PDF, empty `textFields`, at most 16 bounded text overlays, and at most 4 bounded typed signatures | 1,500,000 bytes | 4,000,000 bytes | 20 seconds |
| `fiserv-render-signature-certificate:v1` | The exact certificate evidence object already selected and constructed by TypeScript | 32,000 bytes | 128,000 bytes | 20 seconds |

The v2 field-writer contract loads the approved bundled template, verifies its
SHA-256, uses `pypdf` to write supplied text and checkbox values, and applies
exactly one Business Email overlay at page 1
`[18.022, 597.813, 301.953, 611.281]`. `Site.Email` is never assigned, so the
unrelated page-10 provider-email appearance remains blank.

Final composition accepts a strict Base64 PDF beginning with `%PDF-` and capped
at 1 MiB before encoding. Geometry must be finite, page numbers must exist in
the source, strings and keys are bounded, and unexpected keys are rejected. The
shared renderer preserves populated draft appearances, materializes and removes
widgets, removes `/AcroForm`, applies the supplied signer name, title, visible
date, initials, and typed signatures, and writes deterministic metadata.

Certificate rendering uses only the evidence supplied in the request. It does
not select ceremony data and continues to exclude raw bank, DOB, SSN, token,
credential, and storage values.

The field-writer request body contains transformed PDF field targets and the
single bounded page-1 Business Email value only. It must not contain the full mapping contract, mapping report, Application
records, user records, database IDs, or untransformed source objects.

## Dependency And Asset Packaging

- Python dependency declaration: `requirements.txt`.
- Pinned dependencies: `pypdf==6.14.2` and `reportlab==4.4.9`.
- Python Function source: `api/fiserv_pdf_writer.py`.
- Shared final-composition source: `fiserv_pdf_worker/final_composition.py`.
- Shared certificate source: `fiserv_pdf_worker/certificate.py`.
- Python Function template asset inclusion: `vercel.json`.
- Next.js route asset tracing: `next.config.ts`.

The canonical template remains:

`assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf`

The canonical inventory remains:

`docs/reference/fiserv/fiserv-citizens-mpa-v2905-2026.inventory.json`

## Environment Variables

Required in Vercel Preview and Production:

`FISERV_PDF_WORKER_SIGNING_SECRET`

Generate a value with:

```bash
openssl rand -hex 32
```

Do not commit the value, paste it into logs, include it in screenshots, or expose
it with a `NEXT_PUBLIC_` prefix.

Vercel environment variable changes require a redeploy before they take effect.
Configure Preview first. Production configuration and smoke testing require
the owner's explicit approval.

Protected Preview deployments may also require Vercel Protection Bypass for
Automation so the TypeScript Function can reach the Python Function through the
same protected deployment. Vercel exposes the selected bypass secret as the
server-only system variable:

`VERCEL_AUTOMATION_BYPASS_SECRET`

When present, the TypeScript caller sends it as `x-vercel-protection-bypass`.
This bypass only clears Vercel Deployment Protection. It does not replace the
HMAC signature, timestamp check, or Python-side request validation. Do not log
the value, expose it to browser code, or add it to local development setup.
Redeploy Preview after creating or rotating the bypass. Production normally does
not need this bypass unless Production Deployment Protection is enabled.

No external fonts are required. Final PDF and certificate rendering use the
standard ReportLab Helvetica, Helvetica-Bold, and Times-Italic fonts.

## Runtime Limits

- TypeScript field-writer timeout: 15 seconds.
- TypeScript final-composition and certificate timeout: 20 seconds.
- Python Function `maxDuration`: 30 seconds.
- HMAC timestamp window: five minutes.
- Python request body ceiling: 1,500,000 bytes, with the smaller per-operation
  limits in the table above.
- Final-composition decoded source limit: 1 MiB.
- Python field-count limit: 300 fields.
- TypeScript enforces the operation-specific response caps before returning
  bytes to finalization.
- Generated PDF bytes remain in memory and are not persisted.

## Safe Failure Contract

Expected runtime failures return a structured generation report with no PDF
bytes and no filename. The fixture tool must show a blocking failure rather than
a normal success state.

Safe failure cases include:

- missing signing secret;
- missing deployed worker route configuration;
- missing or malformed signature;
- stale timestamp;
- malformed payload;
- missing Python dependency;
- missing or mismatched template;
- writer timeout;
- non-2xx writer response;
- invalid content type;
- oversized or empty response;
- network failure.

Final-composition and certificate failures are returned to the existing
TypeScript finalization failure path. A lost response may cause the pure render
to run again, but the Python Function creates no durable state. TypeScript keeps
the existing attempt, ownership, lease, Blob correlation, activation, and
idempotent recovery contracts for selecting one authoritative artifact pair.

Worker errors must not expose raw field values, request bodies, arbitrary Python
tracebacks, protected values, infrastructure secrets, or filesystem contents.

## application PDF generation Handoff

application PDF generation should reuse:

- `generateFiservPdfFromCanonicalValues`;
- the template checksum and inventory-fingerprint gates;
- contract target validation;
- transform and checkbox coercion behavior;
- the writer transport boundary;
- the structured report/failure model.

application PDF generation must add its own real Application loading, Application-specific
authorization, canonical-value adaptation, approved protected-value accessors,
and real draft-generation orchestration. It should prefer direct binary
responses for real protected PDF generation rather than the current admin
fixture tool's Base64 browser preview path.

application PDF generation must not reuse fixture scenario builders as a real data adapter.

## Preview And Production Checklist

Before PDF worker is merge-ready:

1. Configure `FISERV_PDF_WORKER_SIGNING_SECRET` in Vercel Preview.
2. Configure Protection Bypass for Automation in Vercel Preview when Deployment
   Protection is enabled.
3. Redeploy the PDF worker branch to Vercel Preview.
4. Verify `/dashboard/dev-tools/fiserv-pdf` as an authenticated admin.
5. Generate `llc-dba-one-owner-ic-plus`.
6. Generate `mapping-label-diagnostic`.
7. Confirm preview and download work with `Content-Type: application/pdf` and
   `Cache-Control: private, no-store`.
8. Confirm invalid fixtures produce blocking failures and no PDF.
9. Confirm direct unsigned calls to `/api/fiserv_pdf_writer` are rejected.
10. Review Vercel logs for absence of raw fixture/protected values.
11. Confirm no database, Blob, analytics, Application, session, Bank, Owner
    Identity, or artifact writes.

Production requires explicit approval before configuring the secret or running a
synthetic smoke test. If approved, use synthetic fixtures only, verify one valid
generation and one safe failure, then review logs and side effects.

Rollback is narrow: revert the PDF worker PR and remove or disable the deployed
writer secret/configuration. No data cleanup should be required because the
runtime does not persist generated PDFs or fixture values.
