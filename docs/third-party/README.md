# Third-party materials and distribution obligations

This is an evidence inventory, not a project license or a declaration that all
retained material may be published. Review date: 2026-11-27. No existing asset bytes or runtime checksum pins were changed. The distributable
candidate omits the two exact processor PDFs before its first commit; the private
audit installation retains them.

## Project ownership, processor material and references

| Material / dependency closure | Evidence established | Evidence still needed / practical alternative |
| --- | --- | --- |
| Inherited application/UI (`app/`, `components/`, `modules/`), developer docs (`docs/developer/`, including `favicon.svg` and `images/docs-assets/*.svg`) and `public/email/two-of-swords@2x.png` | Derived source provenance is recorded in `../extraction.md`; the neutral logo replaces historical branding | Owner attestation confirms the code was built for Under, Inc. and is owned by Under. Generic source-code ownership is settled; the custom LICENSE applies to project-authored material, not separately licensed third-party assets |
| `assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf` | Exact version/hash in `../../modules/applications/fiserv-pdf-mapping`; blank form, required by generation/signing | Excluded from distributable history. Operators obtain their own license/processor agreement for the exact template and its operational filling/end-user copies; no source-repository redistribution grant is asserted |
| `assets/legal-resources/fiserv/fiserv-program-guide-gencp-kb-2907-pg-07.01.26.pdf` | Exact version/hash/page count in `../../modules/online-forms/fiserv-signed-review-resources.ts`; required review resource | Excluded from distributable history. Operators obtain authorized exact bytes and applicable review/merchant-delivery rights; no source-repository redistribution grant is asserted |
| `docs/reference/fiserv/*`, `modules/applications/fiserv-{application-fields,pdf-mapping}*`, `modules/package-policy/*`, `data/package-policy/source-csv/*`, associated tests | Technical field/widget names, types, geometry and mapping metadata derived from the identified v2905 MPA; CSVs contain factual field labels/types/requirements and Under implementation notes | Retained per owner scope. No reproduced agreement narrative or concrete third-party expressive passage was identified. Missing acquisition records are a provenance limitation, not a demonstrated source-distribution clearance blocker or a reopened claim over Under-authored labels/logic |
| `data/reference/mcc-codes.csv` and generated `modules/applications/fiserv-mcc-options.ts` | Exact 981-row byte match to greggles/mcc-codes commit `df792275c567946119a8903d36dbd33e44a248bf`, licensed under Unlicense; notice retained | Provenance/license question closed by [exact source evidence](../../data/reference/PROVENANCE.md); no claim of current regulatory correctness |
| `modules/opportunities/naics-mcc.ts` | Bounded project-authored crosswalk; header cites 2022 Census NAICS and Visa definitions, explicitly not universal/network-issued | Code ownership covered by Under attestation; retain reference attribution and do not market the mapping as processor-issued |
| `modules/residuals/{standard-upload,report-adapters,source-payout,statement-columns}.ts` and synthetic fixtures | Project-authored parsers and compatibility column names, no original processor workbook/customer rows retained | Under code ownership applies; no vendor agreement or data permission is inferred. No specific copied vendor narrative/license was identified in these parser files |


[Fiserv's site terms](https://www.fiserv.com/en/about-fiserv/terms-of-use.html)
restrict distribution of its site materials outside an organization without
permission. This does not establish where the retained PDFs were obtained or
which separate agreement applies; it supplies no public redistribution grant.
[Vercel's AI product terms](https://vercel.com/legal/ai-product-terms) allocate
output rights between Vercel and its customer, subject to third-party/input
rights. The owner has separately settled title to the project-authored code; those terms
still do not grant rights to supplied third-party assets.

The selected packaging omits both PDFs from the candidate and its entire reachable
history. [Operator asset setup](../operator-processor-assets.md) lists exact paths,
versions and hashes; no workflow, field mapping, label or help text was removed.
The exporter and ignore rules prevent accidental ordinary addition of restored
files. Different templates still need separate mapping/acceptance work.

Technical reference provenance: `data/package-policy/source-csv/README.md` records
the CSVs as development inputs for labels/types/requirements/PDF hints;
`fiserv-v2-pricing.csv` is explicitly tied to the project pricing contract.
`docs/reference/fiserv/*.inventory.json` and its companion Markdown contain
technical field/widget metadata and geometry derived from the identified v2905
MPA; mapping entries identify the project field contracts. Inspection of the five
CSVs (259 rows, maximum cell length 174 characters) and inventory found factual
labels, technical metadata and Under implementation notes, not reproduced agreement
narrative. No specific third-party expressive passage requiring separate permission
was identified. These materials remain unchanged; Under-authored labels and logic
are covered by the ownership attestation. The original delivery/acquisition record
for supplied form specifications is not retained, so the historical acquisition
chain cannot be independently reconstructed. That limited evidence gap is not
presented as a generic clearance blocker. Processor agreements still govern the
operator's use of its separately supplied PDF documents; no PDF rights are inferred.

## Fonts: established OFL grant, notice obligations

Allura and Noto Sans have exact pinned upstream commits, font hashes and OFL hashes
in their adjacent `assets/fonts/*/manifest.json` and `SHA256SUMS`. Retain those
unaltered licenses, including copyright and Reserved Font Name statements.
Allura's OFL uses CRLF bytes; normalization breaks its deliberate runtime pin.
Sources: [Allura](https://github.com/googlefonts/allura/tree/38a78b41510a10b1129c50fa5177b642bd2b4a19),
[Noto](https://github.com/notofonts/noto-fonts/tree/ffebf8c1ee449e544955a7e813c54f9b73848eac).

`docs/developer/fonts/fraunces-latin.woff2` identifies Fraunces version
`1.000;[b76b70a41]` and the Fraunces Project Authors in its name table. Its adjacent
`OFL-Fraunces.txt` identifies the same project; the binary says copyright 2020,
the text header 2018. The [upstream Fraunces project](https://github.com/undercasetype/Fraunces)
uses OFL. The exact WOFF2 download/subsetting provenance is not recorded; preserve
both existing attribution sources and confirm the original webfont build/version
before claiming exact upstream byte provenance. Do not rewrite either attribution
or checksum-pinned assets to make a discrepancy disappear. The included attribution
and established OFL grant support retaining this font in the source release;
the missing exact build provenance is an evidence gap, not a request to negotiate
a separate font permission.

`app/layout.tsx` also uses Next/font Fraunces, and sign-in/merchant-detail use
Next/font Inter. These fetch build-time webfonts that are self-hosted in the
compiled application, outside the source asset inventory. [Inter upstream](https://github.com/rsms/inter/blob/master/LICENSE.txt)
uses OFL; collect the exact font copyright/license notices alongside those generated
artifacts. [Next/font documentation](https://nextjs.org/docs/app/api-reference/components/font)
explains this build-time download/self-hosting behavior. A clean build may need
network access to the font service; npm lock alone does not pin those remote bytes.

The [official OFL](https://openfontlicense.org/open-font-license-official-text/)
permits embedding/bundling/redistribution subject to its conditions: preserve
copyright/license, do not sell fonts alone, honor reserved names for modifications,
and keep font derivatives under OFL. Generated documents do not become OFL merely
because they embed fonts. No separate permission request is needed for uses the
license already grants.

## npm and Python

`npm-inventory.json` covers every package location/version in `package-lock.json`,
with resolved archive URLs/integrities, declared licenses, installed-platform notice
coverage and exact notice hashes. `python-inventory.json` records the observed
isolated Python 3.12 installation; `requirements.txt` pins only three direct
packages, so it is **not** a portable transitive lock. Neither inventory is an
assertion that package metadata alone establishes all bundled-component rights.

`notices/` contains byte-preserved, content-addressed license/copyright/notice files
from the locally installed packages. Regenerate with
`python3 scripts/release/collect-notices.py --python-site <isolated-site-packages>`
after a clean install. Empty notice lists explicitly identify collection gaps
(including optional platform binaries not installed here); obtain the exact
upstream/package notices for the actual distributed artifact rather than copying
an unrelated version's license. No `node_modules`, virtual environment, native
binary or compiled application bundle is included in the source candidate.

| Component | Established terms / conditional distribution work |
| --- | --- |
| SheetJS CE `xlsx` 0.20.3, direct official CDN tarball | Apache-2.0; exact installed LICENSE is collected. Preserve notices and identify modifications; no Pro rights are implied. Required attribution: **SheetJS Community Edition — https://sheetjs.com/**. See [official CE license](https://docs.sheetjs.com/docs/miscellany/license/) and [official CDN](https://cdn.sheetjs.com/) |
| Most JS packages | MIT/ISC/BSD/Apache and other declared terms are itemized, not collapsed to one project license. Preserve copyright/license notices; Apache NOTICE and modification obligations apply where present. Browser bundles must carry applicable notices even when the source repository contains only imports |
| Sentry CLI 2.58.6 and platform packages | FSL-1.1-MIT, not current unconditional MIT. [Versioned license](https://github.com/getsentry/sentry-cli/blob/2.58.6/LICENSE) permits non-competing purposes and imposes its redistribution terms; eventual MIT grant depends on that version's publication date. Ordinary application build use is distinct from distributing a competing Sentry service; assess actual use/artifact, do not assert the future grant has already occurred |
| `sharp` 0.35.5 / `@img/sharp-libvips-*` 1.3.4 | sharp's top-level Apache license is not the whole native bundle. Installed bundle README and version manifest identify LGPLv3 plus other libraries; [libvips upstream](https://www.libvips.org/) independently describes its LGPL-2.1-or-later core. Before distributing native executables/containers, satisfy the selected LGPL terms, corresponding-source/relinkability requirements where applicable, and every bundled library notice; a web app source import does not itself redistribute those native bytes |
| MPL, CC-BY and dual-license packages | Inventory retains expressions (including axe-core MPL, caniuse-lite CC-BY, DOMPurify dual choice). Apply file-level source/attribution or selected-license requirements to the actual bundle; no blanket compatibility conclusion against the custom project license |
| pypdf 6.21.4, reportlab 4.4.9, fonttools 4.67.0 | Exact installed distribution licenses collected; inspect wheel contents too. ReportLab includes Bitstream Vera and DarkGarden font notices (including GPL notice), despite its package-level BSD terms. Fonttools has an external-license file; Pillow/native wheel dependencies have additional components. Source-only requirements do not ship those wheels/fonts; distributing a worker image/wheel set needs its platform-specific notices and obligations |

Compatibility work uses the settled custom source-available policy and the actual
distribution form. Its commercial restrictions
cannot be imposed on separately licensed third-party components or override their
granted rights; copyleft-covered derivative files/bundles need a separate compatibility
assessment under their actual license. Merely listing a dependency does not settle that. Completing ordinary notice/source obligations
is engineering work, not a request for discretionary permission where the upstream
license already grants the intended use. Dependency upgrades and replacement
providers are outside this preparation scope.
