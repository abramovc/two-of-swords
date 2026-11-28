# Fiserv Citizens MPA PDF Inventory

## Template identity

- Template: `fiserv-citizens-mpa` `v2905-2026`
- Canonical PDF: `assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf`
- SHA-256: `aed1e0979e24d3857e3cb400aec956b68468bf7c4f5c574036d7f87932fc8884`
- Pages: `10`
- Unique fields: `1188`
- Widgets: `1006`
- Inventory algorithm: `algorithm:v1`
- Canonical inventory fingerprint: `69b825f465354b6721406e54b6596a11c3b822241640d145e8b0e73f8c6dc52e`

The previous review-derived fingerprint `42d926a602b0a1da61782fe06d97688086ed12545c96282072b438fa4071f074` is superseded by this reproducible `algorithm:v1` fingerprint.

## Mechanical summary

- Field kinds: `{"checkbox": 230, "nonterminal": 215, "text": 743}`
- Widget kinds: `{"checkbox": 230, "text": 776}`
- Radio groups found: `0`
- Repeated field names: `9`
- Malformed, zero-size, hidden, or off-page widget findings: `0`

## v3 PDF validation v3 target validation

- Mapping entries: `112`
- Eligible named targets checked: `103`
- Missing named targets: `0`
- Incompatible target types: `0`
- Duplicate destination owners: `0`
- Repeated target findings: `4`
- Low-confidence named targets present: `0`
- Excluded entries by reason: `{"graphical_or_coordinate_destination": 2, "metadata_only": 2, "no_named_acroform_target": 24}`

## Repeated field names

- `App.Location.From`: `8` widgets on pages `[1, 2, 3, 4, 5, 6, 7, 8]`
- `App.Location.To`: `8` widgets on pages `[1, 2, 3, 4, 5, 6, 7, 8]`
- `App.Merchant#`: `6` widgets on pages `[1, 2, 3, 7, 8, 10]`
- `Info.PricingType`: `3` widgets on pages `[4, 5, 6]`
- `MerchantRep.Initials4`: `2` widgets on pages `[4, 5]`
- `MerchantRep.Initials5`: `2` widgets on pages `[6, 7]`
- `OtherFees.EarlyTermination`: `2` widgets on pages `[4, 6]`
- `Site.Company_Name`: `9` widgets on pages `[1, 2, 3, 4, 5, 6, 7, 8, 10]`
- `Site.Email`: `2` widgets on pages `[1, 10]`

## Commands

```bash
python scripts/fiserv-pdf/inspect-template.py
npm run refresh:fiserv-pdf-contract-validation
python scripts/fiserv-pdf/render-overlays.py --mode contract-targets
python scripts/fiserv-pdf/render-overlays.py --mode buttons
python scripts/fiserv-pdf/compare-inventories.py docs/reference/fiserv/fiserv-citizens-mpa-v2905-2026.inventory.json docs/reference/fiserv/fiserv-citizens-mpa-v2905-2026.inventory.json
```

Overlay outputs are generated under ignored `tmp/fiserv-pdf-overlays/`. Drift comparison exits `0` for no meaningful drift, `1` for review-required drift, and `2` for blocking drift or unreadable input.

Local inspection prerequisites are Python with `pypdf` and Pillow plus Poppler `pdftoppm` for rendering overlays. The deployed PDF field-writing runtime is documented in `docs/reference/fiserv/fiserv-pdf-runtime.md`.

This inventory is template-mechanical plus current v3 register validation. It does not retrieve protected values or authorize signing.

## Signing ceremony pointer

The current launch signing placement is the accepted signing placement contract: one
graphical Section 8 signature, named Title/Print Name/Date fields, and all seven
initials appearances. Sections 9 and 10 remain blank. Final composition
materializes ordinary values and removes Widgets and `/AcroForm`.

For the broader ceremony and evidence behavior, use
[`docs/fiserv-self-managed-signing-ceremony.md`](../../fiserv-self-managed-signing-ceremony.md).
