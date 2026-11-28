#!/usr/bin/env python3
"""Regression coverage for Fiserv final signed artifact composition."""

from __future__ import annotations

import base64
import importlib.util
import json
import shutil
import sys
import subprocess
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from typing import Any

from PIL import Image
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ArrayObject, FloatObject, NameObject
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[2]
FINALIZER_PATH = ROOT / "scripts/fiserv-pdf/finalize-signed-artifact.py"


def load_finalizer_module() -> Any:
    spec = importlib.util.spec_from_file_location("finalize_signed_artifact", FINALIZER_PATH)
    if spec is None or spec.loader is None:
        raise RuntimeError("Could not load finalizer module.")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def make_template_pdf() -> bytes:
    packet = BytesIO()
    c = canvas.Canvas(packet, pagesize=(612, 792))
    form = c.acroForm

    c.drawString(72, 735, "Draft page one")
    form.textfield(
        name="business_marker",
        x=72,
        y=650,
        width=210,
        height=24,
        borderWidth=1,
        forceBorder=True,
    )
    form.checkbox(
        name="approval_marker",
        x=72,
        y=604,
        buttonStyle="check",
        borderWidth=1,
        forceBorder=True,
    )
    c.showPage()

    c.drawString(72, 735, "Draft page two")
    form.textfield(
        name="matrix_marker",
        x=72,
        y=650,
        width=210,
        height=24,
        borderWidth=1,
        forceBorder=True,
    )
    c.save()
    return packet.getvalue()


def fill_template_pdf(template_pdf: bytes) -> bytes:
    reader = PdfReader(BytesIO(template_pdf))
    writer = PdfWriter(clone_from=reader)
    writer.set_need_appearances_writer(True)
    values = {
        "business_marker": "VISIBLE-DRAFT-42",
        "approval_marker": "/Yes",
        "matrix_marker": "MATRIX-DRAFT-99",
    }
    for page in writer.pages:
        writer.update_page_form_field_values(page, values, auto_regenerate=False)

    for page in writer.pages:
        for annotation_ref in page.get("/Annots", []):
            annotation = annotation_ref.get_object()
            if str(annotation.get("/T")) != "matrix_marker":
                continue
            normal = annotation["/AP"]["/N"].get_object()
            normal[NameObject("/BBox")] = ArrayObject(
                [FloatObject(10), FloatObject(20), FloatObject(220), FloatObject(44)],
            )
            normal[NameObject("/Matrix")] = ArrayObject(
                [FloatObject(1), FloatObject(0), FloatObject(0), FloatObject(1), FloatObject(-10), FloatObject(-20)],
            )

    output = BytesIO()
    writer.write(output)
    return output.getvalue()


def run_finalizer(draft_pdf: bytes) -> bytes:
    payload = {
        "schemaVersion": "fiserv-finalize-signed-artifact:v1",
        "templateId": "unit-test-template",
        "templateVersion": "unit-test-version",
        "pdfBase64": base64.b64encode(draft_pdf).decode("ascii"),
        "textFields": {},
        "textOverlays": [
            {
                "fieldName": "Signature1.Name",
                "pageNumber": 2,
                "rect": [72, 580, 260, 602],
                "text": "SIGNED-BY-QA",
                "fontName": "Helvetica",
            }
        ],
        "signatures": [
            {
                "fieldName": "AgreementApproval.Section8.Signature",
                "pageNumber": 1,
                "rect": [72, 540, 260, 572],
                "text": "QA SIGNATURE",
            }
        ],
    }
    process = subprocess.run(
        [sys.executable, str(FINALIZER_PATH)],
        input=json.dumps(payload),
        text=True,
        capture_output=True,
        check=False,
    )
    if process.returncode != 0:
        raise AssertionError(f"finalizer failed with sanitized stderr: {process.stderr.strip()}")
    return base64.b64decode(process.stdout)


def render_pdf(pdf_bytes: bytes, output_prefix: Path) -> list[Path]:
    pdftoppm = shutil.which("pdftoppm")
    if not pdftoppm:
        raise unittest.SkipTest("pdftoppm is unavailable")
    pdf_path = output_prefix.with_suffix(".pdf")
    pdf_path.write_bytes(pdf_bytes)
    subprocess.run(
        [pdftoppm, "-r", "144", "-png", str(pdf_path), str(output_prefix)],
        check=True,
        capture_output=True,
    )
    return sorted(output_prefix.parent.glob(f"{output_prefix.name}-*.png"))


def region_has_dark_pixels(image_path: Path, rect: tuple[float, float, float, float]) -> bool:
    image = Image.open(image_path).convert("L")
    width, height = image.size
    scale = width / 612
    x1, y1, x2, y2 = rect
    left = int(x1 * scale)
    right = int(x2 * scale)
    top = int((792 - y2) * scale)
    bottom = int((792 - y1) * scale)
    crop = image.crop((left, top, right, bottom))
    pixels = crop.get_flattened_data() if hasattr(crop, "get_flattened_data") else crop.getdata()
    dark_pixels = sum(1 for value in pixels if value < 180)
    return dark_pixels > 20


class FinalizeSignedArtifactRegressionTest(unittest.TestCase):
    def test_preserves_draft_widget_appearances_and_removes_editability(self) -> None:
        draft_pdf = fill_template_pdf(make_template_pdf())
        final_pdf = run_finalizer(draft_pdf)
        self.assertEqual(final_pdf, run_finalizer(draft_pdf))
        reader = PdfReader(BytesIO(final_pdf))

        self.assertEqual(len(reader.pages), 2)
        self.assertNotIn("/AcroForm", reader.trailer["/Root"])
        for page in reader.pages:
            annotations = page.get("/Annots", [])
            widget_annotations = [
                annotation_ref
                for annotation_ref in annotations
                if str(annotation_ref.get_object().get("/Subtype")) == "/Widget"
            ]
            self.assertEqual(widget_annotations, [])

        extracted_text = "\n".join(page.extract_text() or "" for page in reader.pages)
        self.assertEqual(extracted_text.count("VISIBLE-DRAFT-42"), 1)
        self.assertEqual(extracted_text.count("MATRIX-DRAFT-99"), 1)
        self.assertIn("SIGNED-BY-QA", extracted_text)
        self.assertIn("QA SIGNATURE", extracted_text)

        with tempfile.TemporaryDirectory() as temp_dir:
            images = render_pdf(final_pdf, Path(temp_dir) / "finalized")
            self.assertEqual(len(images), 2)
            self.assertTrue(region_has_dark_pixels(images[0], (72, 650, 282, 674)))
            self.assertTrue(region_has_dark_pixels(images[0], (72, 604, 86, 618)))
            self.assertTrue(region_has_dark_pixels(images[1], (72, 650, 282, 674)))
            self.assertTrue(region_has_dark_pixels(images[1], (72, 580, 260, 602)))

    def test_missing_filled_widget_appearance_uses_sanitized_worker_fallback(self) -> None:
        draft_pdf = fill_template_pdf(make_template_pdf())
        reader = PdfReader(BytesIO(draft_pdf))
        writer = PdfWriter(clone_from=reader)
        for page in writer.pages:
            for annotation_ref in page.get("/Annots", []):
                annotation = annotation_ref.get_object()
                if str(annotation.get("/T")) == "business_marker" and "/AP" in annotation:
                    del annotation["/AP"]
        output = BytesIO()
        writer.write(output)

        final_pdf = run_finalizer(output.getvalue())
        extracted_text = "\n".join(page.extract_text() or "" for page in PdfReader(BytesIO(final_pdf)).pages)
        self.assertIn("VISIBLE-DRAFT-42", extracted_text)


if __name__ == "__main__":
    load_finalizer_module()
    unittest.main()
