#!/usr/bin/env python3
"""Inspect the approved Fiserv PDF template and write a deterministic inventory."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from pypdf import PdfReader


ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PDF_PATH = ROOT / "assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf"
DEFAULT_OUTPUT_PATH = ROOT / "docs/reference/fiserv/fiserv-citizens-mpa-v2905-2026.inventory.json"
DEFAULT_SUMMARY_PATH = ROOT / "docs/reference/fiserv/fiserv-citizens-mpa-v2905-2026.md"
DEFAULT_CONTRACT_PATH = ROOT / "modules/applications/fiserv-pdf-mapping/contract.ts"

TEMPLATE_ID = "fiserv-citizens-mpa"
TEMPLATE_VERSION = "v2905-2026"
SOURCE_FILENAME = "Fiserv_v2905_2026_Citizens_MPA.pdf"
CANONICAL_FILENAME = "fiserv-citizens-mpa-v2905-2026.pdf"
EXPECTED_SHA256 = "aed1e0979e24d3857e3cb400aec956b68468bf7c4f5c574036d7f87932fc8884"
PREVIOUS_REVIEW_DERIVED_FINGERPRINT = (
    "42d926a602b0a1da61782fe06d97688086ed12545c96282072b438fa4071f074"
)
SCHEMA_VERSION = "fiserv-pdf-inventory.v1"
ALGORITHM_VERSION = "algorithm:v1"


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def resolve(value: Any) -> Any:
    try:
        return value.get_object()
    except Exception:
        return value


def pdf_name(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value)
    return text[1:] if text.startswith("/") else text


def round3(value: Any) -> float:
    return round(float(value), 3)


def box_to_list(box: Any) -> list[float]:
    return [round3(box.left), round3(box.bottom), round3(box.right), round3(box.top)]


def normalize_rect(rect: Any) -> list[float] | None:
    if rect is None:
        return None
    values = [round3(item) for item in list(rect)]
    if len(values) != 4:
        return None
    x1, y1, x2, y2 = values
    return [min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2)]


def rect_width(rect: list[float] | None) -> float | None:
    return None if rect is None else round3(rect[2] - rect[0])


def rect_height(rect: list[float] | None) -> float | None:
    return None if rect is None else round3(rect[3] - rect[1])


def top_left_rect(rect: list[float] | None, page_height: float) -> list[float] | None:
    if rect is None:
        return None
    return [
        round3(rect[0]),
        round3(page_height - rect[3]),
        round3(rect[2]),
        round3(page_height - rect[1]),
    ]


def inherited_value(annotation: Any, key: str) -> Any:
    current = resolve(annotation)
    while current is not None:
        if key in current:
            return resolve(current[key])
        current = resolve(current.get("/Parent")) if hasattr(current, "get") else None
    return None


def field_name_from_annotation(annotation: Any) -> str | None:
    names: list[str] = []
    current = resolve(annotation)
    while current is not None:
        partial = current.get("/T") if hasattr(current, "get") else None
        if partial is not None:
            names.append(str(partial))
        current = resolve(current.get("/Parent")) if hasattr(current, "get") else None
    if not names:
        return None
    return ".".join(reversed(names))


def appearance_states(annotation: Any) -> list[str]:
    normal = resolve(resolve(annotation).get("/AP", {}).get("/N")) if hasattr(resolve(annotation), "get") else None
    if normal is None or not hasattr(normal, "keys"):
        return []
    return sorted(pdf_name(key) or str(key) for key in normal.keys())


def export_values(states: list[str]) -> list[str]:
    return sorted(state for state in states if state != "Off")


def is_radio(flags: int) -> bool:
    return bool(flags & (1 << 15))


def is_push_button(flags: int) -> bool:
    return bool(flags & (1 << 16))


def field_kind(field_type: str | None, flags: int, kid_count: int = 0) -> str:
    if field_type == "Tx":
        return "text"
    if field_type == "Btn":
        if is_push_button(flags):
            return "push_button"
        if is_radio(flags):
            return "radio"
        return "checkbox"
    if field_type == "Sig":
        return "signature"
    if field_type == "Ch":
        return "choice"
    if field_type is None and kid_count > 0:
        return "nonterminal"
    return "unknown"


def parse_contract_entries(contract_path: Path) -> list[dict[str, Any]]:
    if not contract_path.exists():
        return []
    text = contract_path.read_text()
    entries: list[dict[str, Any]] = []
    for match in re.finditer(r'canonicalKey:\s*"([^"]+)"', text):
        start = text.rfind("{", 0, match.start())
        if start < 0:
            continue
        depth = 0
        end = start
        for index in range(start, len(text)):
            char = text[index]
            if char == "{":
                depth += 1
            elif char == "}":
                depth -= 1
                if depth == 0:
                    end = index + 1
                    break
        block = text[start:end]
        pdf_targets = []
        for target_match in re.finditer(
            r'pdfField\(\s*"([^"]+)"(?:\s*,\s*"[^"]*")?(?:\s*,\s*"([^"]+)")?\s*\)',
            block,
            re.MULTILINE,
        ):
            pdf_targets.append(
                {
                    "fieldName": target_match.group(1),
                    "expectedFieldType": target_match.group(2) or "text",
                }
            )
        for target_match in re.finditer(
            r'pdfCheckboxField\(\s*"([^"]+)"(?:\s*,\s*"[^"]*")?\s*\)',
            block,
            re.MULTILINE,
        ):
            pdf_targets.append(
                {
                    "fieldName": target_match.group(1),
                    "expectedFieldType": "checkbox",
                }
            )
        entries.append(
            {
                "canonicalKey": match.group(1),
                "section": find_string_property(block, "section"),
                "status": find_string_property(block, "status"),
                "confidence": find_string_property(block, "confidence"),
                "targets": pdf_targets,
                "agreementTextTargets": len(re.findall(r"agreementTextTarget\(", block)),
                "hasMetadataOnlyTarget": 'behavior: "metadata_only"' in block,
                "hasGraphicalTarget": 'behavior: "graphical_or_coordinate_destination"' in block,
            }
        )
    return entries


def find_string_property(block: str, name: str) -> str | None:
    match = re.search(rf'{name}:\s*"([^"]+)"', block)
    return match.group(1) if match else None


def expected_type_compatible(expected: str | None, actual_kind: str | None) -> bool:
    if expected is None or actual_kind is None:
        return True
    if expected == "text":
        return actual_kind in {"text", "signature"}
    if expected == "checkbox":
        return actual_kind in {"checkbox", "radio"}
    if expected == "radio":
        return actual_kind in {"checkbox", "radio", "push_button"}
    if expected == "signature":
        return actual_kind in {"signature", "text"}
    return True


def build_contract_validation(
    contract_entries: list[dict[str, Any]],
    field_by_name: dict[str, dict[str, Any]],
    widgets_by_name: dict[str, list[dict[str, Any]]],
) -> dict[str, Any]:
    checked_targets: list[dict[str, Any]] = []
    missing_targets: list[dict[str, Any]] = []
    incompatible_targets: list[dict[str, Any]] = []
    low_confidence_targets: list[dict[str, Any]] = []
    unresolved_named_targets: list[dict[str, Any]] = []
    repeated_targets: list[dict[str, Any]] = []
    excluded = Counter()

    seen_target_names: set[str] = set()
    for entry in contract_entries:
        targets = entry["targets"]
        if entry["agreementTextTargets"]:
            excluded["agreement_text"] += entry["agreementTextTargets"]
        if entry["hasMetadataOnlyTarget"]:
            excluded["metadata_only"] += 1
        if entry["hasGraphicalTarget"]:
            excluded["graphical_or_coordinate_destination"] += 1
        if not targets:
            excluded["no_named_acroform_target"] += 1
            continue
        if entry["status"] == "target_missing":
            excluded["target_missing"] += len(targets)
            continue
        for target in targets:
            name = target["fieldName"]
            field = field_by_name.get(name)
            target_record = {
                "canonicalKey": entry["canonicalKey"],
                "status": entry["status"],
                "confidence": entry["confidence"],
                "fieldName": name,
                "expectedFieldType": target["expectedFieldType"],
                "actualFieldKind": field["fieldKind"] if field else None,
                "widgetCount": len(widgets_by_name.get(name, [])),
            }
            if name not in seen_target_names:
                checked_targets.append(target_record)
                seen_target_names.add(name)
            if field is None:
                missing_targets.append(target_record)
                continue
            if not expected_type_compatible(target["expectedFieldType"], field["fieldKind"]):
                incompatible_targets.append(target_record)
            if entry["status"] == "mapped_low_confidence" or entry["confidence"] in {"low", "medium"}:
                low_confidence_targets.append(target_record)
            if entry["status"] in {
                "source_missing",
                "product_decision_required",
                "future_implementation_required",
            }:
                unresolved_named_targets.append(target_record)
            if len(widgets_by_name.get(name, [])) > 1:
                repeated_targets.append(target_record)

    checked_targets = sorted(checked_targets, key=lambda item: item["fieldName"])
    return {
        "contractEntryCount": len(contract_entries),
        "eligibleNamedTargetsChecked": len(checked_targets),
        "eligibleNamedTargets": checked_targets,
        "missingNamedTargets": sorted(missing_targets, key=lambda item: item["fieldName"]),
        "incompatibleTargetTypes": sorted(incompatible_targets, key=lambda item: item["fieldName"]),
        "repeatedTargetFindings": sorted(repeated_targets, key=lambda item: item["fieldName"]),
        "lowConfidenceTargetsPresent": sorted(
            low_confidence_targets, key=lambda item: (item["fieldName"], item["canonicalKey"])
        ),
        "unresolvedNamedTargetsPresent": sorted(
            unresolved_named_targets, key=lambda item: (item["fieldName"], item["canonicalKey"])
        ),
        "excludedEntriesByReason": dict(sorted(excluded.items())),
    }


def build_inventory(pdf_path: Path, contract_path: Path, allow_sha_mismatch: bool) -> dict[str, Any]:
    pdf_sha = sha256_file(pdf_path)
    if pdf_path.resolve() == DEFAULT_PDF_PATH.resolve() and pdf_sha != EXPECTED_SHA256:
        raise SystemExit(f"Canonical PDF SHA-256 mismatch: {pdf_sha}")
    if not allow_sha_mismatch and pdf_path.resolve() == DEFAULT_PDF_PATH.resolve() and pdf_sha != EXPECTED_SHA256:
        raise SystemExit(f"Expected {EXPECTED_SHA256}, got {pdf_sha}")

    reader = PdfReader(str(pdf_path))
    if reader.is_encrypted:
        reader.decrypt("")

    pages = []
    for index, page in enumerate(reader.pages, start=1):
        crop = box_to_list(page.cropbox)
        media = box_to_list(page.mediabox)
        pages.append(
            {
                "pageNumber": index,
                "mediaBox": media,
                "cropBox": crop,
                "rotation": int(page.get("/Rotate", 0) or 0),
                "width": round3(crop[2] - crop[0]),
                "height": round3(crop[3] - crop[1]),
            }
        )

    raw_fields = reader.get_fields() or {}
    widget_records: list[dict[str, Any]] = []
    extraction_errors: list[dict[str, Any]] = []
    widgets_by_name: dict[str, list[dict[str, Any]]] = defaultdict(list)
    global_index = 0

    for page_number, page in enumerate(reader.pages, start=1):
        page_record = pages[page_number - 1]
        annotations = resolve(page.get("/Annots", [])) or []
        page_widget_index = 0
        for annotation_ref in annotations:
            annotation = resolve(annotation_ref)
            if annotation.get("/Subtype") != "/Widget":
                continue
            page_widget_index += 1
            global_index += 1
            name = field_name_from_annotation(annotation) or f"__unnamed_widget_{global_index}"
            field_type = pdf_name(inherited_value(annotation, "/FT"))
            flags = int(inherited_value(annotation, "/Ff") or 0)
            states = appearance_states(annotation)
            rect = normalize_rect(resolve(annotation.get("/Rect")))
            errors: list[str] = []
            if rect is None:
                errors.append("missing_or_malformed_rect")
            else:
                width = rect_width(rect)
                height = rect_height(rect)
                if width == 0 or height == 0:
                    errors.append("zero_size_rect")
                if (
                    rect[0] < page_record["cropBox"][0]
                    or rect[1] < page_record["cropBox"][1]
                    or rect[2] > page_record["cropBox"][2]
                    or rect[3] > page_record["cropBox"][3]
                ):
                    errors.append("off_page_rect")
            annotation_flags = int(annotation.get("/F", 0) or 0)
            if annotation_flags & 1:
                errors.append("invisible_annotation")
            if annotation_flags & 2:
                errors.append("hidden_annotation")
            if annotation_flags & 32:
                errors.append("no_view_annotation")
            record = {
                "fieldName": name,
                "partialName": name.split(".")[-1],
                "parentPath": ".".join(name.split(".")[:-1]) or None,
                "fieldType": field_type,
                "fieldKind": field_kind(field_type, flags),
                "pageNumber": page_number,
                "pageWidgetIndex": page_widget_index,
                "globalWidgetIndex": global_index,
                "rawRect": [round3(item) for item in list(resolve(annotation.get("/Rect", [])))],
                "normalizedRect": rect,
                "bottomLeftRect": rect,
                "topLeftRect": top_left_rect(rect, page_record["height"]),
                "width": rect_width(rect),
                "height": rect_height(rect),
                "annotationFlags": annotation_flags,
                "fieldFlags": flags,
                "appearanceStates": states,
                "exportValues": export_values(states),
                "errors": errors,
            }
            widget_records.append(record)
            widgets_by_name[name].append(record)
            for error in errors:
                extraction_errors.append(
                    {
                        "fieldName": name,
                        "pageNumber": page_number,
                        "globalWidgetIndex": global_index,
                        "error": error,
                    }
                )

    repeated_names = {
        name: sorted(records, key=lambda item: item["globalWidgetIndex"])
        for name, records in widgets_by_name.items()
        if len(records) > 1
    }
    for name, records in repeated_names.items():
        for index, record in enumerate(records):
            record["isRepeatedName"] = True
            record["repeatedIndex"] = index
    for record in widget_records:
        record.setdefault("isRepeatedName", False)
        record.setdefault("repeatedIndex", 0)

    field_records = []
    for full_name in sorted(raw_fields.keys()):
        field = resolve(raw_fields[full_name])
        field_type = pdf_name(field.get("/FT"))
        flags = int(field.get("/Ff", 0) or 0)
        kids = resolve(field.get("/Kids", [])) or []
        states = sorted(
            {
                state
                for widget in widgets_by_name.get(full_name, [])
                for state in widget["appearanceStates"]
            }
        )
        field_records.append(
            {
                "fullName": full_name,
                "partialName": full_name.split(".")[-1],
                "parentPath": ".".join(full_name.split(".")[:-1]) or None,
                "fieldType": field_type,
                "fieldKind": field_kind(field_type, flags, len(kids)),
                "fieldFlags": flags,
                "kidCount": len(kids),
                "widgetCount": len(widgets_by_name.get(full_name, [])),
                "isRepeatedName": full_name in repeated_names,
                "appearanceStates": states,
                "exportValues": export_values(states),
            }
        )

    field_by_name = {field["fullName"]: field for field in field_records}
    contract_validation = build_contract_validation(
        parse_contract_entries(contract_path),
        field_by_name,
        widgets_by_name,
    )

    summary = {
        "fieldKindCounts": dict(sorted(Counter(field["fieldKind"] for field in field_records).items())),
        "widgetKindCounts": dict(sorted(Counter(widget["fieldKind"] for widget in widget_records).items())),
        "fieldTypeCounts": dict(
            sorted(Counter(field["fieldType"] or "none" for field in field_records).items())
        ),
        "widgetTypeCounts": dict(
            sorted(Counter(widget["fieldType"] or "none" for widget in widget_records).items())
        ),
        "repeatedFieldNames": [
            {
                "fieldName": name,
                "widgetCount": len(records),
                "pages": sorted({record["pageNumber"] for record in records}),
            }
            for name, records in sorted(repeated_names.items())
        ],
        "malformedWidgetCount": len(extraction_errors),
        "radioGroupCount": sum(1 for field in field_records if field["fieldKind"] == "radio"),
    }

    inventory = {
        "schemaVersion": SCHEMA_VERSION,
        "templateIdentity": {
            "templateId": TEMPLATE_ID,
            "templateVersion": TEMPLATE_VERSION,
            "sourceFilename": SOURCE_FILENAME,
            "recommendedCanonicalFilename": CANONICAL_FILENAME,
            "pdfSha256": pdf_sha,
            "previousReviewDerivedFingerprint": PREVIOUS_REVIEW_DERIVED_FINGERPRINT,
            "previousFingerprintSuperseded": True,
        },
        "inventoryAlgorithmVersion": ALGORITHM_VERSION,
        "canonicalInventoryFingerprint": "",
        "pageCount": len(pages),
        "uniqueFieldCount": len(field_records),
        "widgetCount": len(widget_records),
        "pages": pages,
        "fields": field_records,
        "widgets": sorted(
            widget_records,
            key=lambda item: (item["pageNumber"], item["pageWidgetIndex"], item["fieldName"]),
        ),
        "summary": summary,
        "contractValidation": contract_validation,
        "extractionErrors": extraction_errors,
    }
    inventory["canonicalInventoryFingerprint"] = inventory_fingerprint(inventory)
    return inventory


def inventory_fingerprint(inventory: dict[str, Any]) -> str:
    canonical = {
        "algorithmVersion": inventory["inventoryAlgorithmVersion"],
        "templateId": inventory["templateIdentity"]["templateId"],
        "templateVersion": inventory["templateIdentity"]["templateVersion"],
        "pdfSha256": inventory["templateIdentity"]["pdfSha256"],
        "pages": [
            {
                "pageNumber": page["pageNumber"],
                "mediaBox": page["mediaBox"],
                "cropBox": page["cropBox"],
                "rotation": page["rotation"],
                "width": page["width"],
                "height": page["height"],
            }
            for page in inventory["pages"]
        ],
        "fields": [
            {
                "fullName": field["fullName"],
                "fieldType": field["fieldType"],
                "fieldKind": field["fieldKind"],
                "fieldFlags": field["fieldFlags"],
                "kidCount": field["kidCount"],
                "widgetCount": field["widgetCount"],
                "exportValues": field["exportValues"],
            }
            for field in sorted(inventory["fields"], key=lambda item: item["fullName"])
        ],
        "widgets": [
            {
                "fieldName": widget["fieldName"],
                "fieldType": widget["fieldType"],
                "fieldKind": widget["fieldKind"],
                "pageNumber": widget["pageNumber"],
                "pageWidgetIndex": widget["pageWidgetIndex"],
                "globalWidgetIndex": widget["globalWidgetIndex"],
                "normalizedRect": widget["normalizedRect"],
                "exportValues": widget["exportValues"],
                "appearanceStates": widget["appearanceStates"],
            }
            for widget in sorted(
                inventory["widgets"],
                key=lambda item: (item["pageNumber"], item["pageWidgetIndex"], item["fieldName"]),
            )
        ],
    }
    payload = json.dumps(canonical, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def write_json(path: Path, inventory: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as handle:
        json.dump(inventory, handle, sort_keys=True, indent=2)
        handle.write("\n")


def write_summary(path: Path, inventory: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    validation = inventory["contractValidation"]
    repeated = inventory["summary"]["repeatedFieldNames"]
    lines = [
        "# Fiserv Citizens MPA PDF Inventory",
        "",
        "## Template identity",
        "",
        f"- Template: `{TEMPLATE_ID}` `{TEMPLATE_VERSION}`",
        f"- Canonical PDF: `assets/pdf-templates/fiserv/{CANONICAL_FILENAME}`",
        f"- SHA-256: `{inventory['templateIdentity']['pdfSha256']}`",
        f"- Pages: `{inventory['pageCount']}`",
        f"- Unique fields: `{inventory['uniqueFieldCount']}`",
        f"- Widgets: `{inventory['widgetCount']}`",
        f"- Inventory algorithm: `{ALGORITHM_VERSION}`",
        f"- Canonical inventory fingerprint: `{inventory['canonicalInventoryFingerprint']}`",
        "",
        "The previous review-derived fingerprint "
        f"`{PREVIOUS_REVIEW_DERIVED_FINGERPRINT}` is superseded by this reproducible `algorithm:v1` fingerprint.",
        "",
        "## Mechanical summary",
        "",
        f"- Field kinds: `{json.dumps(inventory['summary']['fieldKindCounts'], sort_keys=True)}`",
        f"- Widget kinds: `{json.dumps(inventory['summary']['widgetKindCounts'], sort_keys=True)}`",
        f"- Radio groups found: `{inventory['summary']['radioGroupCount']}`",
        f"- Repeated field names: `{len(repeated)}`",
        f"- Malformed, zero-size, hidden, or off-page widget findings: `{inventory['summary']['malformedWidgetCount']}`",
        "",
        "## 10N-72 target validation",
        "",
        f"- Eligible named targets checked: `{validation['eligibleNamedTargetsChecked']}`",
        f"- Missing named targets: `{len(validation['missingNamedTargets'])}`",
        f"- Incompatible target types: `{len(validation['incompatibleTargetTypes'])}`",
        f"- Repeated target findings: `{len(validation['repeatedTargetFindings'])}`",
        f"- Low-confidence named targets present: `{len(validation['lowConfidenceTargetsPresent'])}`",
        f"- Excluded entries by reason: `{json.dumps(validation['excludedEntriesByReason'], sort_keys=True)}`",
        "",
        "## Repeated field names",
        "",
    ]
    lines.extend(
        f"- `{item['fieldName']}`: `{item['widgetCount']}` widgets on pages `{item['pages']}`"
        for item in repeated
    )
    lines.extend(
        [
            "",
            "## Commands",
            "",
            "```bash",
            "python scripts/fiserv-pdf/inspect-template.py",
            "python scripts/fiserv-pdf/render-overlays.py --mode contract-targets",
            "python scripts/fiserv-pdf/render-overlays.py --mode buttons",
            "python scripts/fiserv-pdf/compare-inventories.py docs/reference/fiserv/fiserv-citizens-mpa-v2905-2026.inventory.json docs/reference/fiserv/fiserv-citizens-mpa-v2905-2026.inventory.json",
            "```",
            "",
            "Overlay outputs are generated under ignored `tmp/fiserv-pdf-overlays/`. Drift comparison exits `0` for no meaningful drift, `1` for review-required drift, and `2` for blocking drift or unreadable input.",
            "",
            "Local prerequisites are Python with `pypdf` and Pillow plus Poppler `pdftoppm` for rendering overlays. These are available in the Codex bundled workspace runtime used for this story.",
            "",
            "This inventory is template-mechanical only. It does not fill PDFs, retrieve protected values, implement signing, or resolve 10N-478 product decisions.",
            "",
        ]
    )
    path.write_text("\n".join(lines), encoding="utf-8")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pdf-path", type=Path, default=DEFAULT_PDF_PATH)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_PATH)
    parser.add_argument("--summary-output", type=Path, default=DEFAULT_SUMMARY_PATH)
    parser.add_argument("--contract-path", type=Path, default=DEFAULT_CONTRACT_PATH)
    parser.add_argument("--no-summary", action="store_true")
    parser.add_argument("--allow-sha-mismatch", action="store_true")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    inventory = build_inventory(args.pdf_path, args.contract_path, args.allow_sha_mismatch)
    write_json(args.output, inventory)
    if not args.no_summary:
        write_summary(args.summary_output, inventory)
    validation = inventory["contractValidation"]
    print(f"PDF SHA-256: {inventory['templateIdentity']['pdfSha256']}")
    print(f"Pages: {inventory['pageCount']}")
    print(f"Unique fields: {inventory['uniqueFieldCount']}")
    print(f"Widgets: {inventory['widgetCount']}")
    print(f"Fingerprint: {inventory['canonicalInventoryFingerprint']}")
    print(f"Eligible 10N-72 targets checked: {validation['eligibleNamedTargetsChecked']}")
    print(f"Missing targets: {len(validation['missingNamedTargets'])}")
    print(f"Incompatible target types: {len(validation['incompatibleTargetTypes'])}")
    if validation["missingNamedTargets"] or validation["incompatibleTargetTypes"]:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
