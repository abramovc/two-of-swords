#!/usr/bin/env python3
"""Render Fiserv PDF widget overlays into an ignored temporary directory."""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[2]
DEFAULT_PDF_PATH = ROOT / "assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf"
DEFAULT_INVENTORY_PATH = ROOT / "docs/reference/fiserv/fiserv-citizens-mpa-v2905-2026.inventory.json"
DEFAULT_OUTPUT_DIR = ROOT / "tmp/fiserv-pdf-overlays"
BUNDLED_PDFTOPPM = (
    Path.home()
    / ".cache/codex-runtimes/codex-primary-runtime/dependencies/bin/override/pdftoppm"
)
MODES = [
    "all",
    "contract-targets",
    "buttons",
    "repeated",
    "signatures",
    "unresolved-low-confidence",
]


def load_inventory(path: Path) -> dict[str, Any]:
    with path.open(encoding="utf-8") as handle:
        return json.load(handle)


def find_pdftoppm() -> str:
    if BUNDLED_PDFTOPPM.exists():
        return str(BUNDLED_PDFTOPPM)
    found = shutil.which("pdftoppm")
    if found:
        return found
    raise SystemExit("pdftoppm was not found. Install Poppler or use the Codex bundled runtime.")


def target_names(inventory: dict[str, Any]) -> set[str]:
    return {
        target["fieldName"]
        for target in inventory.get("contractValidation", {}).get("eligibleNamedTargets", [])
    }


def low_confidence_names(inventory: dict[str, Any]) -> set[str]:
    validation = inventory.get("contractValidation", {})
    records = validation.get("lowConfidenceTargetsPresent", []) + validation.get(
        "unresolvedNamedTargetsPresent", []
    )
    return {record["fieldName"] for record in records}


def signature_candidate(name: str) -> bool:
    lowered = name.lower()
    return any(token in lowered for token in ["signature", "initial", "signer", "signed", "date"])


def widgets_for_mode(inventory: dict[str, Any], mode: str) -> list[dict[str, Any]]:
    widgets = inventory.get("widgets", [])
    if mode == "all":
        return widgets
    if mode == "contract-targets":
        names = target_names(inventory)
        return [widget for widget in widgets if widget["fieldName"] in names]
    if mode == "buttons":
        return [
            widget
            for widget in widgets
            if widget.get("fieldKind") in {"checkbox", "radio", "push_button"}
        ]
    if mode == "repeated":
        return [widget for widget in widgets if widget.get("isRepeatedName")]
    if mode == "signatures":
        return [widget for widget in widgets if signature_candidate(widget["fieldName"])]
    if mode == "unresolved-low-confidence":
        names = low_confidence_names(inventory)
        return [widget for widget in widgets if widget["fieldName"] in names]
    raise SystemExit(f"Unknown overlay mode: {mode}")


def render_pages(pdf_path: Path, output_dir: Path, dpi: int) -> dict[int, Path]:
    render_dir = output_dir / "_rendered-pages"
    render_dir.mkdir(parents=True, exist_ok=True)
    prefix = render_dir / "page"
    subprocess.run(
        [find_pdftoppm(), "-r", str(dpi), "-png", str(pdf_path), str(prefix)],
        check=True,
    )
    pages = {}
    for path in sorted(render_dir.glob("page-*.png")):
        page_number = int(path.stem.split("-")[-1])
        pages[page_number] = path
    return pages


def color_for_mode(mode: str) -> tuple[int, int, int]:
    return {
        "all": (37, 99, 235),
        "contract-targets": (22, 163, 74),
        "buttons": (217, 119, 6),
        "repeated": (147, 51, 234),
        "signatures": (220, 38, 38),
        "unresolved-low-confidence": (202, 138, 4),
    }[mode]


def label_for(widget: dict[str, Any]) -> str:
    name = widget["fieldName"]
    if len(name) > 54:
        name = f"...{name[-51:]}"
    return f"{widget['pageWidgetIndex']} {widget['fieldKind']} {name}"


def draw_overlay(
    page_image_path: Path,
    widgets: list[dict[str, Any]],
    output_path: Path,
    dpi: int,
    mode: str,
) -> None:
    scale = dpi / 72
    image = Image.open(page_image_path).convert("RGB")
    draw = ImageDraw.Draw(image, "RGBA")
    font = ImageFont.load_default()
    color = color_for_mode(mode)
    for widget in widgets:
        rect = widget.get("topLeftRect")
        if rect is None:
            continue
        xy = [round(value * scale) for value in rect]
        draw.rectangle(xy, outline=(*color, 230), width=2)
        label = label_for(widget)
        text_bbox = draw.textbbox((xy[0], xy[1]), label, font=font)
        text_width = text_bbox[2] - text_bbox[0]
        text_height = text_bbox[3] - text_bbox[1]
        label_y = max(0, xy[1] - text_height - 3)
        draw.rectangle(
            [xy[0], label_y, xy[0] + text_width + 4, label_y + text_height + 3],
            fill=(*color, 210),
        )
        draw.text((xy[0] + 2, label_y + 1), label, fill=(255, 255, 255, 255), font=font)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    image.save(output_path)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pdf-path", type=Path, default=DEFAULT_PDF_PATH)
    parser.add_argument("--inventory", type=Path, default=DEFAULT_INVENTORY_PATH)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    parser.add_argument("--dpi", type=int, default=150)
    parser.add_argument("--mode", choices=MODES, action="append", default=[])
    parser.add_argument("--list-modes", action="store_true")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if args.list_modes:
        print("\n".join(MODES))
        return 0
    modes = args.mode or ["contract-targets"]
    inventory = load_inventory(args.inventory)
    rendered_pages = render_pages(args.pdf_path, args.output_dir, args.dpi)
    for mode in modes:
        mode_widgets = widgets_for_mode(inventory, mode)
        by_page: dict[int, list[dict[str, Any]]] = {}
        for widget in mode_widgets:
            by_page.setdefault(widget["pageNumber"], []).append(widget)
        for page_number, image_path in rendered_pages.items():
            widgets = sorted(
                by_page.get(page_number, []),
                key=lambda item: (item["pageWidgetIndex"], item["fieldName"]),
            )
            if not widgets:
                continue
            output_path = args.output_dir / mode / f"page-{page_number:02d}-{mode}.png"
            draw_overlay(image_path, widgets, output_path, args.dpi, mode)
            print(output_path.relative_to(ROOT))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
