#!/usr/bin/env python3
"""Focused regression coverage for the shared Fiserv certificate renderer."""

from __future__ import annotations

import base64
import json
import subprocess
import sys
import unittest
from io import BytesIO
from pathlib import Path

from pypdf import PdfReader

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fiserv_pdf_worker.certificate import render_signature_certificate
from fiserv_pdf_worker.signature_appearance import FONT_IDENTITY

CERTIFICATE = {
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


class CertificateRendererTest(unittest.TestCase):
    def test_shared_renderer_and_local_wrapper_are_identical(self) -> None:
        direct = render_signature_certificate(CERTIFICATE)
        process = subprocess.run(
            [sys.executable, str(ROOT / "scripts/fiserv-pdf/render-certificate.py")],
            input=json.dumps(
                {
                    "schemaVersion": "fiserv-render-signature-certificate:v1",
                    "certificate": CERTIFICATE,
                }
            ),
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(process.returncode, 0, process.stderr)
        wrapped = base64.b64decode(process.stdout, validate=True)
        self.assertEqual(wrapped, direct)
        self.assertLessEqual(len(direct), 128_000)

        reader = PdfReader(BytesIO(direct))
        text = "\n".join(page.extract_text() or "" for page in reader.pages)
        self.assertIn("eSignature Certificate", text)
        self.assertIn("QA Signer", text)
        self.assertIn("synthetic fixture", text)
        self.assertIn(
            "intentionally excludes raw bank, DOB, SSN, token, and storage values", text
        )
        self.assertNotIn("raw-bank-value", text)
        self.assertNotIn("public-token-value", text)

    def test_sensitive_fields_do_not_change_certificate_output(self) -> None:
        sensitive_fields = {
            "bankAccountNumber": "raw-bank-value",
            "dateOfBirth": "raw-dob-value",
            "ssn": "raw-ssn-value",
            "publicToken": "public-token-value",
            "storageKey": "private-storage-value",
        }
        # Retain the legacy no-font shape and the permitted current font metadata.
        for font_identity in (None, FONT_IDENTITY):
            with self.subTest(font_identity=font_identity):
                clean = dict(CERTIFICATE)
                if font_identity is not None:
                    clean.update(
                        signatureFontIdentity=font_identity,
                        certificateFormatVersion="fiserv-esignature-certificate:v5",
                    )
                sentinel_payload = {**clean, **sensitive_fields}
                clean_pdf = render_signature_certificate(clean)
                direct = render_signature_certificate(sentinel_payload)
                process = subprocess.run(
                    [sys.executable, str(ROOT / "scripts/fiserv-pdf/render-certificate.py")],
                    input=json.dumps(
                        {
                            "schemaVersion": "fiserv-render-signature-certificate:v1",
                            "certificate": sentinel_payload,
                        }
                    ),
                    text=True,
                    capture_output=True,
                    check=False,
                )
                self.assertEqual(process.returncode, 0, process.stderr)
                wrapped = base64.b64decode(process.stdout, validate=True)
                for route, output in (("shared", direct), ("wrapper", wrapped)):
                    with self.subTest(route=route):
                        reader = PdfReader(BytesIO(output))
                        text = "\n".join(page.extract_text() or "" for page in reader.pages)
                        metadata = str(reader.metadata)
                        for marker in sensitive_fields.values():
                            self.assertNotIn(marker, text)
                            self.assertNotIn(marker, metadata)
                        for field in ("signerName", "signerEmail", "signerTitle", "completedAt", "finalPdfChecksumSha256", "evidenceSource"):
                            self.assertIn(clean[field], text)
                        if font_identity is not None:
                            self.assertEqual(reader.metadata.subject, font_identity)
                        self.assertLessEqual(len(output), 128_000)
                        # Covers changes outside extractable text/Info metadata too.
                        self.assertEqual(output, clean_pdf)
                self.assertEqual(wrapped, direct)


if __name__ == "__main__":
    unittest.main()
