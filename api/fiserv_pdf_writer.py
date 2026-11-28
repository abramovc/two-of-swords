import base64
import binascii
import hashlib
import hmac
import json
import math
import os
import re
import time
from http.server import BaseHTTPRequestHandler
from io import BytesIO

FIELD_WRITER_SCHEMA_VERSION = "fiserv-pdf-writer:v2"
FINAL_COMPOSITION_SCHEMA_VERSION = "fiserv-finalize-signed-artifact:v1"
ALLURA_COMPOSITION_SCHEMA_VERSION = "fiserv-finalize-signed-artifact:v2"
CERTIFICATE_SCHEMA_VERSION = "fiserv-render-signature-certificate:v1"
TEMPLATE_ID = "fiserv-citizens-mpa"
TEMPLATE_VERSION = "v2905-2026"
TEMPLATE_PATH = "assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf"
TEMPLATE_SHA256 = "aed1e0979e24d3857e3cb400aec956b68468bf7c4f5c574036d7f87932fc8884"
SIGNATURE_WINDOW_SECONDS = 5 * 60
MAX_REQUEST_BYTES = 1_500_000
FIELD_WRITER_MAX_REQUEST_BYTES = 512_000
FINAL_COMPOSITION_MAX_REQUEST_BYTES = 1_500_000
CERTIFICATE_MAX_REQUEST_BYTES = 32_000
FINAL_COMPOSITION_MAX_SOURCE_BYTES = 1024 * 1024
FIELD_WRITER_MAX_RESPONSE_BYTES = 4_000_000
FINAL_COMPOSITION_MAX_RESPONSE_BYTES = 4_000_000
CERTIFICATE_MAX_RESPONSE_BYTES = 128_000
MAX_FIELDS = 300
MAX_TEXT_OVERLAYS = 16
MAX_SIGNATURES = 4

FIELD_WRITER_KEYS = {
    "schemaVersion",
    "templateId",
    "templateVersion",
    "fields",
    "page1BusinessEmail",
}

FINAL_COMPOSITION_KEYS = {
    "schemaVersion",
    "templateId",
    "templateVersion",
    "pdfBase64",
    "textFields",
    "textOverlays",
    "signatures",
}
TEXT_OVERLAY_KEYS = {
    "fieldName",
    "pageNumber",
    "rect",
    "text",
    "fontName",
}
SIGNATURE_KEYS = {"fieldName", "pageNumber", "rect", "text"}
CERTIFICATE_REQUEST_KEYS = {"schemaVersion", "certificate"}
CERTIFICATE_KEYS = {
    "ceremonyReference",
    "signerName",
    "signerEmail",
    "signerTitle",
    "signerAuthority",
    "signingMode",
    "consentAccepted",
    "authorityAffirmed",
    "disclosureVersion",
    "ceremonyVersion",
    "completedAt",
    "visibleSignedDate",
    "timezoneDisplayRule",
    "templateIdentity",
    "mappingIdentity",
    "signatureRendererVersion",
    "finalCompositionVersion",
    "finalPdfChecksumSha256",
    "certificateFormatVersion",
    "evidenceSource",
}


def _json_bytes(payload, status=400):
    return (
        status,
        "application/json",
        json.dumps(payload, separators=(",", ":")).encode("utf-8"),
    )


def _safe_error(message, status=400):
    return _json_bytes({"error": message}, status)


def _header(headers, name):
    value = headers.get(name)
    return value.strip() if isinstance(value, str) else ""


def _verify_signature(headers, body):
    secret = os.environ.get("FISERV_PDF_WORKER_SIGNING_SECRET", "").strip()
    if not secret:
        return False, "PDF writer signing secret is not configured."

    timestamp_header = _header(headers, "X-Fiserv-Pdf-Timestamp")
    signature_header = _header(headers, "X-Fiserv-Pdf-Signature")
    if not timestamp_header or not signature_header:
        return False, "PDF writer signature is missing."
    try:
        timestamp = int(timestamp_header)
    except ValueError:
        return False, "PDF writer timestamp is invalid."
    if abs(int(time.time()) - timestamp) > SIGNATURE_WINDOW_SECONDS:
        return False, "PDF writer request timestamp is stale."

    expected = hmac.new(
        secret.encode("utf-8"),
        timestamp_header.encode("utf-8") + b"." + body,
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(signature_header, expected):
        return False, "PDF writer signature is invalid."
    return True, None


def _validate_field_payload(fields):
    if not isinstance(fields, dict):
        raise ValueError("PDF writer fields payload is invalid.")
    if len(fields) > MAX_FIELDS:
        raise ValueError("PDF writer fields payload is too large.")

    values = {}
    for field_name, field in fields.items():
        if not isinstance(field_name, str) or not field_name.strip():
            raise ValueError("PDF writer field name is invalid.")
        if not isinstance(field, dict):
            raise ValueError("PDF writer field value is invalid.")
        kind = field.get("kind")
        if kind == "text":
            value = field.get("value", "")
            if not isinstance(value, str):
                raise ValueError("PDF writer text value is invalid.")
            values[field_name] = value
        elif kind == "checkbox":
            checked = field.get("checked")
            if not isinstance(checked, bool):
                raise ValueError("PDF writer checkbox value is invalid.")
            values[field_name] = "/Yes" if checked else "/Off"
        else:
            raise ValueError("PDF writer field kind is unsupported.")
    return values


def _write_pdf(payload):
    if payload.get("schemaVersion") != FIELD_WRITER_SCHEMA_VERSION:
        return _safe_error("PDF writer schema version is unsupported.", 400)
    if (
        payload.get("templateId") != TEMPLATE_ID
        or payload.get("templateVersion") != TEMPLATE_VERSION
    ):
        return _safe_error("PDF writer template identity is invalid.", 400)
    try:
        from pypdf import PdfReader, PdfWriter
    except ModuleNotFoundError as error:
        return _safe_error(f"Missing Python dependency: {error.name}", 500)

    try:
        _require_exact_keys(
            payload,
            FIELD_WRITER_KEYS,
            "PDF writer field payload is invalid.",
        )
        field_values = _validate_field_payload(payload.get("fields"))
        page1_business_email = _bounded_string(
            payload.get("page1BusinessEmail"),
            maximum=320,
            message="PDF writer Business Email overlay is invalid.",
        )
        with open(TEMPLATE_PATH, "rb") as template_file:
            template_bytes = template_file.read()
        if hashlib.sha256(template_bytes).hexdigest() != TEMPLATE_SHA256:
            return _safe_error("PDF writer template checksum is invalid.", 500)

        reader = PdfReader(BytesIO(template_bytes))
        writer = PdfWriter(clone_from=reader)
        writer.set_need_appearances_writer(True)
        from fiserv_pdf_worker.final_composition import (
            apply_standard_text_appearance_overrides,
        )

        apply_standard_text_appearance_overrides(writer)
        for page in writer.pages:
            writer.update_page_form_field_values(
                page,
                field_values,
                auto_regenerate=False,
            )

        output = BytesIO()
        writer.write(output)
        from fiserv_pdf_worker.final_composition import (
            apply_page1_business_email_overlay,
        )

        output_bytes = apply_page1_business_email_overlay(
            output.getvalue(),
            page1_business_email,
        )
        if len(output_bytes) > FIELD_WRITER_MAX_RESPONSE_BYTES:
            return _safe_error("PDF writer response is too large.", 500)
        return 200, "application/pdf", output_bytes
    except FileNotFoundError:
        return _safe_error("PDF writer template is unavailable.", 500)
    except ValueError as error:
        return _safe_error(str(error), 400)
    except Exception as error:
        return _safe_error(f"PDF fill failed: {error.__class__.__name__}", 500)


def _require_exact_keys(value, expected_keys, message):
    if not isinstance(value, dict) or set(value.keys()) != expected_keys:
        raise ValueError(message)


def _bounded_string(value, *, maximum, message):
    if not isinstance(value, str):
        raise ValueError(message)
    if not value.strip() or len(value) > maximum:
        raise ValueError(message)
    return value


def _finite_number(value):
    return (
        not isinstance(value, bool)
        and isinstance(value, (int, float))
        and math.isfinite(value)
    )


def _validate_rect(value):
    if not isinstance(value, list) or len(value) != 4:
        raise ValueError("PDF writer mark geometry is invalid.")
    if not all(_finite_number(coordinate) for coordinate in value):
        raise ValueError("PDF writer mark geometry is invalid.")
    x1, y1, x2, y2 = value
    if min(value) < 0 or max(value) > 2_000 or x2 <= x1 or y2 <= y1:
        raise ValueError("PDF writer mark geometry is invalid.")


def _validate_page_number(value, page_count):
    if (
        isinstance(value, bool)
        or not isinstance(value, int)
        or value < 1
        or value > page_count
    ):
        raise ValueError("PDF writer mark page number is invalid.")


def _validate_text_overlays(value, page_count):
    if not isinstance(value, list) or len(value) > MAX_TEXT_OVERLAYS:
        raise ValueError("PDF writer text overlay payload is invalid.")
    for overlay in value:
        _require_exact_keys(
            overlay, TEXT_OVERLAY_KEYS, "PDF writer text overlay payload is invalid."
        )
        _bounded_string(
            overlay["fieldName"],
            maximum=160,
            message="PDF writer text overlay field name is invalid.",
        )
        _bounded_string(
            overlay["text"],
            maximum=512,
            message="PDF writer text overlay value is invalid.",
        )
        if overlay["fontName"] != "Helvetica":
            raise ValueError("PDF writer text overlay font is invalid.")
        _validate_page_number(overlay["pageNumber"], page_count)
        _validate_rect(overlay["rect"])


def _validate_signatures(value, page_count):
    if not isinstance(value, list) or len(value) > MAX_SIGNATURES:
        raise ValueError("PDF writer signature payload is invalid.")
    for signature in value:
        _require_exact_keys(
            signature, SIGNATURE_KEYS, "PDF writer signature payload is invalid."
        )
        _bounded_string(
            signature["fieldName"],
            maximum=160,
            message="PDF writer signature field name is invalid.",
        )
        _bounded_string(
            signature["text"],
            maximum=512,
            message="PDF writer signature value is invalid.",
        )
        _validate_page_number(signature["pageNumber"], page_count)
        _validate_rect(signature["rect"])


def _decode_source_pdf(encoded):
    _bounded_string(
        encoded, maximum=1_400_000, message="PDF writer source PDF is invalid."
    )
    try:
        decoded = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError("PDF writer source PDF is invalid.") from None
    if not decoded.startswith(b"%PDF-"):
        raise ValueError("PDF writer source PDF is invalid.")
    if len(decoded) > FINAL_COMPOSITION_MAX_SOURCE_BYTES:
        raise ValueError("PDF writer source PDF is too large.")
    return decoded


def _validate_final_composition(payload):
    _require_exact_keys(
        payload,
        FINAL_COMPOSITION_KEYS | ({"signatureAppearanceVersion", "fontIdentity"}
            if payload.get("schemaVersion") == ALLURA_COMPOSITION_SCHEMA_VERSION else set()),
        "PDF writer final composition payload is invalid.",
    )
    if payload["schemaVersion"] not in {FINAL_COMPOSITION_SCHEMA_VERSION, ALLURA_COMPOSITION_SCHEMA_VERSION}:
        raise ValueError("PDF writer schema version is unsupported.")
    if payload["schemaVersion"] == ALLURA_COMPOSITION_SCHEMA_VERSION:
        from fiserv_pdf_worker.signature_appearance import font_identity
        if payload["fontIdentity"] != font_identity(payload["signatureAppearanceVersion"]):
            raise ValueError("PDF writer signature appearance is unsupported.")
    if (
        payload["templateId"] != TEMPLATE_ID
        or payload["templateVersion"] != TEMPLATE_VERSION
    ):
        raise ValueError("PDF writer template identity is invalid.")
    if not isinstance(payload["textFields"], dict) or payload["textFields"]:
        raise ValueError("PDF writer final text fields must be empty.")

    pdf_bytes = _decode_source_pdf(payload["pdfBase64"])
    from pypdf import PdfReader

    try:
        page_count = len(PdfReader(BytesIO(pdf_bytes)).pages)
    except Exception:
        raise ValueError("PDF writer source PDF is invalid.") from None
    if page_count <= 0:
        raise ValueError("PDF writer source PDF is invalid.")
    _validate_text_overlays(payload["textOverlays"], page_count)
    _validate_signatures(payload["signatures"], page_count)
    return pdf_bytes


def _finalize_signed_artifact(payload):
    try:
        pdf_bytes = _validate_final_composition(payload)
    except ModuleNotFoundError as error:
        return _safe_error(f"Missing Python dependency: {error.name}", 500)
    except ValueError as error:
        return _safe_error(str(error), 400)

    try:
        from fiserv_pdf_worker.final_composition import compose_final_signed_pdf

        output_bytes = compose_final_signed_pdf(
            pdf_bytes,
            payload["textFields"],
            payload["textOverlays"],
            payload["signatures"],
            payload.get("signatureAppearanceVersion"),
        )
    except Exception as error:
        return _safe_error(f"PDF finalization failed: {error.__class__.__name__}", 500)
    if not output_bytes.startswith(b"%PDF-"):
        return _safe_error("PDF finalization returned an invalid PDF.", 500)
    if len(output_bytes) > FINAL_COMPOSITION_MAX_RESPONSE_BYTES:
        return _safe_error("PDF finalization response is too large.", 500)
    return 200, "application/pdf", output_bytes


def _validate_certificate(certificate):
    if not isinstance(certificate, dict):
        raise ValueError("PDF writer certificate evidence is invalid.")
    _require_exact_keys(
        certificate, CERTIFICATE_KEYS | ({"signatureFontIdentity"}
            if certificate.get("certificateFormatVersion") == "fiserv-esignature-certificate:v5" else set()),
        "PDF writer certificate evidence is invalid."
    )
    if certificate.get("certificateFormatVersion") == "fiserv-esignature-certificate:v5":
        from fiserv_pdf_worker.signature_appearance import FONT_IDENTITY, FALLBACK_FONT_IDENTITY
        if not isinstance(certificate["signatureFontIdentity"], str) or certificate["signatureFontIdentity"] not in {FONT_IDENTITY, FALLBACK_FONT_IDENTITY}:
            raise ValueError("PDF writer certificate font is unsupported.")
    for value in certificate.values():
        _bounded_string(
            value, maximum=1_024, message="PDF writer certificate evidence is invalid."
        )
    if certificate["signingMode"] != "typed":
        raise ValueError("PDF writer certificate evidence is invalid.")
    if (
        certificate["consentAccepted"] != "yes"
        or certificate["authorityAffirmed"] != "yes"
    ):
        raise ValueError("PDF writer certificate evidence is invalid.")
    if certificate["evidenceSource"] not in {
        "production ceremony",
        "synthetic fixture",
    }:
        raise ValueError("PDF writer certificate evidence is invalid.")
    if not re.fullmatch(r"[0-9a-f]{64}", certificate["finalPdfChecksumSha256"]):
        raise ValueError("PDF writer certificate evidence is invalid.")


def _render_signature_certificate(payload):
    try:
        _require_exact_keys(
            payload,
            CERTIFICATE_REQUEST_KEYS,
            "PDF writer certificate request is invalid.",
        )
        if payload["schemaVersion"] != CERTIFICATE_SCHEMA_VERSION:
            raise ValueError("PDF writer schema version is unsupported.")
        certificate = payload["certificate"]
        _validate_certificate(certificate)
    except ValueError as error:
        return _safe_error(str(error), 400)

    try:
        from fiserv_pdf_worker.certificate import render_signature_certificate

        output_bytes = render_signature_certificate(certificate)
    except ModuleNotFoundError as error:
        return _safe_error(f"Missing Python dependency: {error.name}", 500)
    except Exception as error:
        return _safe_error(
            f"Certificate render failed: {error.__class__.__name__}", 500
        )
    if not output_bytes.startswith(b"%PDF-"):
        return _safe_error("Certificate renderer returned an invalid PDF.", 500)
    if len(output_bytes) > CERTIFICATE_MAX_RESPONSE_BYTES:
        return _safe_error("Certificate renderer response is too large.", 500)
    return 200, "application/pdf", output_bytes


def _signature_preflight(payload):
    try:
        _require_exact_keys(payload, {"schemaVersion", "text"}, "Signature preflight payload is invalid.")
        text = _bounded_string(payload["text"], maximum=512, message="Signature preflight name is invalid.")
        from fiserv_pdf_worker.signature_appearance import select_signature_appearance
        return _json_bytes(select_signature_appearance(text), 200)
    except (ValueError, KeyError):
        return _safe_error("Signature preflight payload is invalid.", 400)
    except Exception:
        return _safe_error("Signature appearance verification failed.", 500)


def _dispatch(payload, request_size):
    if not isinstance(payload, dict):
        return _safe_error("PDF writer request body is invalid.", 400)
    schema_version = payload.get("schemaVersion")
    if schema_version == "fiserv-signature-preflight:v1":
        if request_size > 4096:
            return _safe_error("Signature preflight request is too large.", 413)
        return _signature_preflight(payload)
    if schema_version == FIELD_WRITER_SCHEMA_VERSION:
        if request_size > FIELD_WRITER_MAX_REQUEST_BYTES:
            return _safe_error("PDF writer request size is invalid.", 413)
        return _write_pdf(payload)
    if schema_version in {FINAL_COMPOSITION_SCHEMA_VERSION, ALLURA_COMPOSITION_SCHEMA_VERSION}:
        if request_size > FINAL_COMPOSITION_MAX_REQUEST_BYTES:
            return _safe_error("PDF writer request size is invalid.", 413)
        return _finalize_signed_artifact(payload)
    if schema_version == CERTIFICATE_SCHEMA_VERSION:
        if request_size > CERTIFICATE_MAX_REQUEST_BYTES:
            return _safe_error("PDF writer request size is invalid.", 413)
        return _render_signature_certificate(payload)
    return _safe_error("PDF writer schema version is unsupported.", 400)


class handler(BaseHTTPRequestHandler):
    def _send(self, status, content_type, body):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Cache-Control", "private, no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        status, content_type, body = _safe_error("PDF writer only accepts POST.", 405)
        self._send(status, content_type, body)

    def do_POST(self):
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            status, content_type, body = _safe_error(
                "PDF writer content length is invalid.", 400
            )
            self._send(status, content_type, body)
            return
        if content_length <= 0 or content_length > MAX_REQUEST_BYTES:
            status, content_type, body = _safe_error(
                "PDF writer request size is invalid.", 413
            )
            self._send(status, content_type, body)
            return

        request_body = self.rfile.read(content_length)
        if len(request_body) != content_length:
            status, content_type, body = _safe_error(
                "PDF writer request body is invalid.", 400
            )
            self._send(status, content_type, body)
            return
        verified, error = _verify_signature(self.headers, request_body)
        if not verified:
            status, content_type, body = _safe_error(error, 401)
            self._send(status, content_type, body)
            return
        try:
            payload = json.loads(request_body.decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError):
            status, content_type, body = _safe_error(
                "PDF writer request body is invalid.", 400
            )
            self._send(status, content_type, body)
            return
        status, content_type, body = _dispatch(payload, len(request_body))
        self._send(status, content_type, body)
