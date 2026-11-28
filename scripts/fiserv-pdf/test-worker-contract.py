#!/usr/bin/env python3
"""Focused contract checks for the three Fiserv Python Function operations."""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import sys
import time
import unittest
from io import BytesIO
from pathlib import Path

from pypdf import PdfReader
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from api import fiserv_pdf_writer as worker
from fiserv_pdf_worker.final_composition import inherited_field_name


def make_source_pdf() -> bytes:
    packet = BytesIO()
    document = canvas.Canvas(packet, pagesize=(612, 792), invariant=1)
    document.drawString(72, 720, "Worker source")
    document.save()
    return packet.getvalue()


def certificate_payload() -> dict[str, str]:
    return {
        "ceremonyReference": "0123456789abcdef",
        "signerName": "QA Signer",
        "signerEmail": "qa@example.test",
        "signerTitle": "Owner",
        "signerAuthority": "owner",
        "signingMode": "typed",
        "consentAccepted": "yes",
        "authorityAffirmed": "yes",
        "disclosureVersion": "test-disclosure-v1",
        "ceremonyVersion": "test-ceremony-v1",
        "completedAt": "2026-08-26T12:00:00.000Z",
        "visibleSignedDate": "08/26/2026",
        "timezoneDisplayRule": "America/Phoenix",
        "templateIdentity": "fiserv-citizens-mpa v2905-2026 test-sha",
        "mappingIdentity": "test-mapping",
        "signatureRendererVersion": "test-signature-renderer",
        "finalCompositionVersion": "test-composition",
        "finalPdfChecksumSha256": "a" * 64,
        "certificateFormatVersion": "test-certificate-v1",
        "evidenceSource": "synthetic fixture",
    }


class WorkerContractTest(unittest.TestCase):
    def test_operation_limits_are_fixed(self) -> None:
        self.assertEqual(worker.FIELD_WRITER_MAX_REQUEST_BYTES, 512_000)
        self.assertEqual(worker.FINAL_COMPOSITION_MAX_REQUEST_BYTES, 1_500_000)
        self.assertEqual(worker.FINAL_COMPOSITION_MAX_SOURCE_BYTES, 1024 * 1024)
        self.assertEqual(worker.CERTIFICATE_MAX_REQUEST_BYTES, 32_000)
        self.assertEqual(worker.FIELD_WRITER_MAX_RESPONSE_BYTES, 4_000_000)
        self.assertEqual(worker.FINAL_COMPOSITION_MAX_RESPONSE_BYTES, 4_000_000)
        self.assertEqual(worker.CERTIFICATE_MAX_RESPONSE_BYTES, 128_000)

    def test_hmac_covers_exact_timestamp_and_body_and_rejects_stale_time(self) -> None:
        previous = os.environ.get("FISERV_PDF_WORKER_SIGNING_SECRET")
        os.environ["FISERV_PDF_WORKER_SIGNING_SECRET"] = "test-secret"
        try:
            body = b'{"schemaVersion":"fiserv-pdf-writer:v2"}'
            timestamp = str(int(time.time()))
            signature = hmac.new(
                b"test-secret",
                timestamp.encode("utf-8") + b"." + body,
                hashlib.sha256,
            ).hexdigest()
            self.assertEqual(
                worker._verify_signature(
                    {
                        "X-Fiserv-Pdf-Timestamp": timestamp,
                        "X-Fiserv-Pdf-Signature": signature,
                    },
                    body,
                ),
                (True, None),
            )
            stale = str(int(time.time()) - worker.SIGNATURE_WINDOW_SECONDS - 1)
            stale_signature = hmac.new(
                b"test-secret",
                stale.encode("utf-8") + b"." + body,
                hashlib.sha256,
            ).hexdigest()
            self.assertEqual(
                worker._verify_signature(
                    {
                        "X-Fiserv-Pdf-Timestamp": stale,
                        "X-Fiserv-Pdf-Signature": stale_signature,
                    },
                    body,
                ),
                (False, "PDF writer request timestamp is stale."),
            )
        finally:
            if previous is None:
                del os.environ["FISERV_PDF_WORKER_SIGNING_SECRET"]
            else:
                os.environ["FISERV_PDF_WORKER_SIGNING_SECRET"] = previous

    def test_field_writer_contract_applies_only_the_page_one_email_overlay(self) -> None:
        status, content_type, output = worker._dispatch(
            {
                "schemaVersion": worker.FIELD_WRITER_SCHEMA_VERSION,
                "templateId": worker.TEMPLATE_ID,
                "templateVersion": worker.TEMPLATE_VERSION,
                "fields": {},
                "page1BusinessEmail": "qa-business@example.test",
            },
            128,
        )
        self.assertEqual(status, 200)
        self.assertEqual(content_type, "application/pdf")
        self.assertTrue(output.startswith(b"%PDF-"))
        self.assertLessEqual(len(output), worker.FIELD_WRITER_MAX_RESPONSE_BYTES)
        reader = PdfReader(BytesIO(output))
        self.assertIn("qa-business@example.test", reader.pages[0].extract_text() or "")
        self.assertNotIn("qa-business@example.test", reader.pages[9].extract_text() or "")
        self.assertEqual(
            worker._dispatch(
                {
                    "schemaVersion": worker.FIELD_WRITER_SCHEMA_VERSION,
                    "templateId": worker.TEMPLATE_ID,
                    "templateVersion": worker.TEMPLATE_VERSION,
                    "fields": {},
                    "page1BusinessEmail": "qa-business@example.test",
                },
                512_001,
            )[0],
            413,
        )

    def test_field_writer_uses_renderable_fulfillment_appearances(self) -> None:
        fields = {
            "Addendum.Info.3.0": {"kind": "text", "value": "100"},
            "Addendum.Info.3.8": {"kind": "text", "value": "0"},
            "Addendum.Info.3.30": {"kind": "text", "value": "0"},
            "Addendum.Info.3.90": {"kind": "text", "value": "0"},
        }
        status, _, output = worker._dispatch(
            {
                "schemaVersion": worker.FIELD_WRITER_SCHEMA_VERSION,
                "templateId": worker.TEMPLATE_ID,
                "templateVersion": worker.TEMPLATE_VERSION,
                "fields": fields,
                "page1BusinessEmail": "qa-business@example.test",
            },
            512,
        )
        self.assertEqual(status, 200)

        reader = PdfReader(BytesIO(output))
        rendered = reader.get_fields() or {}
        self.assertEqual(rendered["Addendum.Info.3.0"].get("/V"), "100")

        fulfillment_appearances = []
        for annotation_ref in reader.pages[9].get("/Annots", []):
            annotation = annotation_ref.get_object()
            if inherited_field_name(annotation) not in fields:
                continue
            appearance = annotation["/AP"]["/N"].get_object().get_data()
            fulfillment_appearances.append(appearance)
        self.assertEqual(len(fulfillment_appearances), 4)
        self.assertTrue(all(b"/HeBo 9.0 Tf" in value for value in fulfillment_appearances))

    def test_final_composition_contract_validates_and_renders(self) -> None:
        source = make_source_pdf()
        payload = {
            "schemaVersion": worker.FINAL_COMPOSITION_SCHEMA_VERSION,
            "templateId": worker.TEMPLATE_ID,
            "templateVersion": worker.TEMPLATE_VERSION,
            "pdfBase64": base64.b64encode(source).decode("ascii"),
            "textFields": {},
            "textOverlays": [
                {
                    "fieldName": "Signature1.Name",
                    "pageNumber": 1,
                    "rect": [72, 650, 260, 672],
                    "text": "QA Signer",
                    "fontName": "Helvetica",
                }
            ],
            "signatures": [
                {
                    "fieldName": "AgreementApproval.Section8.Signature",
                    "pageNumber": 1,
                    "rect": [72, 600, 260, 632],
                    "text": "QA SIGNATURE",
                }
            ],
        }
        status, content_type, output = worker._dispatch(payload, 1_000)
        self.assertEqual(status, 200)
        self.assertEqual(content_type, "application/pdf")
        text = "\n".join(
            page.extract_text() or "" for page in PdfReader(BytesIO(output)).pages
        )
        self.assertIn("QA Signer", text)
        self.assertIn("QA SIGNATURE", text)

        invalid = dict(payload)
        invalid["unexpected"] = "key"
        self.assertEqual(worker._dispatch(invalid, 1_000)[0], 400)
        invalid = dict(payload, pdfBase64="not strict base64")
        self.assertEqual(worker._dispatch(invalid, 1_000)[0], 400)
        invalid = dict(
            payload, textOverlays=[dict(payload["textOverlays"][0], pageNumber=2)]
        )
        self.assertEqual(worker._dispatch(invalid, 1_000)[0], 400)
        invalid = dict(
            payload,
            pdfBase64=base64.b64encode(
                b"%PDF-" + b"x" * worker.FINAL_COMPOSITION_MAX_SOURCE_BYTES
            ).decode("ascii"),
        )
        self.assertEqual(worker._dispatch(invalid, 1_400_000)[0], 400)
        invalid = dict(payload, textOverlays=payload["textOverlays"] * 17)
        self.assertEqual(worker._dispatch(invalid, 1_000)[0], 400)
        invalid = dict(payload, signatures=payload["signatures"] * 5)
        self.assertEqual(worker._dispatch(invalid, 1_000)[0], 400)

    def test_certificate_contract_validates_and_renders(self) -> None:
        payload = {
            "schemaVersion": worker.CERTIFICATE_SCHEMA_VERSION,
            "certificate": certificate_payload(),
        }
        status, content_type, output = worker._dispatch(payload, 1_000)
        self.assertEqual(status, 200)
        self.assertEqual(content_type, "application/pdf")
        self.assertLessEqual(len(output), worker.CERTIFICATE_MAX_RESPONSE_BYTES)

        invalid = {
            **payload,
            "certificate": {**certificate_payload(), "unexpected": "key"},
        }
        self.assertEqual(worker._dispatch(invalid, 1_000)[0], 400)
        self.assertEqual(worker._dispatch(payload, 32_001)[0], 413)


if __name__ == "__main__":
    unittest.main()
