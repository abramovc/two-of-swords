#!/usr/bin/env python3
"""Compare two Fiserv PDF inventory JSON files for mechanical drift."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any


def load_inventory(path: Path) -> dict[str, Any]:
    with path.open(encoding="utf-8") as handle:
        return json.load(handle)


def field_map(inventory: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {field["fullName"]: field for field in inventory.get("fields", [])}


def widget_map(inventory: dict[str, Any]) -> dict[str, dict[str, Any]]:
    result = {}
    for widget in inventory.get("widgets", []):
        key = f"{widget['fieldName']}#{widget.get('repeatedIndex', 0)}"
        result[key] = widget
    return result


def mapped_target_names(inventory: dict[str, Any]) -> set[str]:
    return {
        target["fieldName"]
        for target in inventory.get("contractValidation", {}).get("eligibleNamedTargets", [])
        if target.get("status") in {"mapped", "mapped_low_confidence"}
    }


def button_exports(field_name: str, inventory: dict[str, Any]) -> list[str]:
    exports: set[str] = set()
    for widget in inventory.get("widgets", []):
        if widget.get("fieldName") == field_name:
            exports.update(widget.get("exportValues", []))
    return sorted(exports)


def finding(severity: str, code: str, message: str, entity: str | None = None) -> dict[str, str]:
    item = {"severity": severity, "code": code, "message": message}
    if entity is not None:
        item["entity"] = entity
    return item


def compare(base: dict[str, Any], candidate: dict[str, Any]) -> list[dict[str, str]]:
    findings: list[dict[str, str]] = []
    base_fields = field_map(base)
    candidate_fields = field_map(candidate)
    base_widgets = widget_map(base)
    candidate_widgets = widget_map(candidate)
    targets = mapped_target_names(base)

    if base.get("pageCount") != candidate.get("pageCount"):
        findings.append(
            finding(
                "blocking",
                "page_count_changed",
                f"Page count changed from {base.get('pageCount')} to {candidate.get('pageCount')}.",
            )
        )

    if (
        base.get("templateIdentity", {}).get("pdfSha256")
        != candidate.get("templateIdentity", {}).get("pdfSha256")
    ):
        findings.append(
            finding(
                "review_required",
                "template_sha_changed",
                "Template SHA-256 changed.",
            )
        )

    base_page_dimensions = [
        (page.get("pageNumber"), page.get("cropBox"), page.get("mediaBox"), page.get("rotation"))
        for page in base.get("pages", [])
    ]
    candidate_page_dimensions = [
        (page.get("pageNumber"), page.get("cropBox"), page.get("mediaBox"), page.get("rotation"))
        for page in candidate.get("pages", [])
    ]
    if base_page_dimensions != candidate_page_dimensions:
        findings.append(
            finding(
                "review_required",
                "page_dimensions_changed",
                "Page dimensions, boxes, or rotation changed.",
            )
        )

    for name in sorted(base_fields.keys() - candidate_fields.keys()):
        severity = "blocking" if name in targets else "review_required"
        code = "mapped_contract_target_removed" if name in targets else "field_removed"
        findings.append(finding(severity, code, f"Field removed: {name}.", name))

    for name in sorted(candidate_fields.keys() - base_fields.keys()):
        findings.append(finding("review_required", "field_added", f"Field added: {name}.", name))

    for name in sorted(base_fields.keys() & candidate_fields.keys()):
        base_field = base_fields[name]
        candidate_field = candidate_fields[name]
        if base_field.get("fieldKind") != candidate_field.get("fieldKind"):
            severity = "blocking" if name in targets else "review_required"
            findings.append(
                finding(
                    severity,
                    "field_type_changed",
                    f"Field kind changed for {name}: {base_field.get('fieldKind')} -> {candidate_field.get('fieldKind')}.",
                    name,
                )
            )
        if base_field.get("parentPath") != candidate_field.get("parentPath"):
            findings.append(
                finding(
                    "review_required",
                    "field_hierarchy_changed",
                    f"Field hierarchy changed for {name}.",
                    name,
                )
            )
        if name in targets and base_field.get("fieldKind") in {"checkbox", "radio", "push_button"}:
            if button_exports(name, base) != button_exports(name, candidate):
                findings.append(
                    finding(
                        "blocking",
                        "mapped_button_exports_changed",
                        f"Mapped button export values changed for {name}.",
                        name,
                    )
                )

    for key in sorted(base_widgets.keys() - candidate_widgets.keys()):
        name = key.split("#", 1)[0]
        severity = "blocking" if name in targets else "review_required"
        findings.append(finding(severity, "widget_removed", f"Widget removed: {key}.", key))

    for key in sorted(candidate_widgets.keys() - base_widgets.keys()):
        findings.append(finding("review_required", "widget_added", f"Widget added: {key}.", key))

    for key in sorted(base_widgets.keys() & candidate_widgets.keys()):
        base_widget = base_widgets[key]
        candidate_widget = candidate_widgets[key]
        if base_widget.get("pageNumber") != candidate_widget.get("pageNumber"):
            findings.append(
                finding(
                    "review_required",
                    "widget_page_changed",
                    f"Widget page changed for {key}.",
                    key,
                )
            )
        if base_widget.get("normalizedRect") != candidate_widget.get("normalizedRect"):
            findings.append(
                finding(
                    "review_required",
                    "widget_rect_changed",
                    f"Widget rectangle changed for {key}.",
                    key,
                )
            )

    return findings


def summarize(findings: list[dict[str, str]]) -> dict[str, Any]:
    return {
        "blocking": sum(1 for item in findings if item["severity"] == "blocking"),
        "reviewRequired": sum(1 for item in findings if item["severity"] == "review_required"),
        "informational": sum(1 for item in findings if item["severity"] == "informational"),
        "total": len(findings),
    }


def write_markdown(path: Path, payload: dict[str, Any]) -> None:
    lines = [
        "# Fiserv PDF Inventory Drift",
        "",
        f"- Blocking: `{payload['summary']['blocking']}`",
        f"- Review required: `{payload['summary']['reviewRequired']}`",
        f"- Informational: `{payload['summary']['informational']}`",
        "",
    ]
    for item in payload["findings"]:
        lines.append(f"- `{item['severity']}` `{item['code']}`: {item['message']}")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("--json-output", type=Path)
    parser.add_argument("--markdown-output", type=Path)
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    try:
        base = load_inventory(args.base)
        candidate = load_inventory(args.candidate)
    except Exception as exc:
        payload = {
            "summary": {"blocking": 1, "reviewRequired": 0, "informational": 0, "total": 1},
            "findings": [
                finding("blocking", "unreadable_inventory", f"Could not read inventory: {exc}")
            ],
        }
        print(json.dumps(payload, sort_keys=True, indent=2))
        return 2

    findings = compare(base, candidate)
    payload = {
        "base": str(args.base),
        "candidate": str(args.candidate),
        "summary": summarize(findings),
        "findings": findings,
    }
    if args.json_output:
        args.json_output.parent.mkdir(parents=True, exist_ok=True)
        args.json_output.write_text(json.dumps(payload, sort_keys=True, indent=2) + "\n")
    if args.markdown_output:
        write_markdown(args.markdown_output, payload)

    print(json.dumps(payload["summary"], sort_keys=True))
    if payload["summary"]["blocking"]:
        return 2
    if payload["summary"]["reviewRequired"]:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
