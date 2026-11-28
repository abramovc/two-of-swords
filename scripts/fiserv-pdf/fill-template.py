#!/usr/bin/env python3
"""Fill the approved Fiserv AcroForm template from stdin JSON.

This worker is intentionally small: TypeScript owns mapping, validation,
transforms, and reporting; pypdf only writes values into the PDF.
"""

from __future__ import annotations

import base64
import json
import sys
from io import BytesIO
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fiserv_pdf_worker.final_composition import (
    apply_page1_business_email_overlay,
    apply_standard_text_appearance_overrides,
)

SCHEMA_VERSION = "fiserv-pdf-writer:v2"
TEMPLATE_ID = "fiserv-citizens-mpa"
TEMPLATE_VERSION = "v2905-2026"
TEMPLATE_PATH = ROOT / "assets/pdf-templates/fiserv/fiserv-citizens-mpa-v2905-2026.pdf"
PAYLOAD_KEYS = {
    "schemaVersion",
    "templateId",
    "templateVersion",
    "fields",
    "page1BusinessEmail",
}


def safe_error(message: str) -> None:
    print(json.dumps({"error": message}), file=sys.stderr)


def main() -> int:
    try:
        from pypdf import PdfReader, PdfWriter

        payload: dict[str, Any] = json.load(sys.stdin)
        if set(payload) != PAYLOAD_KEYS:
            raise ValueError("Invalid payload keys.")
        if payload["schemaVersion"] != SCHEMA_VERSION:
            raise ValueError("Unsupported schema version.")
        if payload["templateId"] != TEMPLATE_ID or payload["templateVersion"] != TEMPLATE_VERSION:
            raise ValueError("Invalid template identity.")
        fields = payload.get("fields", {})
        page1_business_email = str(payload.get("page1BusinessEmail", "")).strip()
        if not page1_business_email or len(page1_business_email) > 320:
            raise ValueError("Invalid Business Email overlay.")

        reader = PdfReader(str(TEMPLATE_PATH))
        writer = PdfWriter()
        writer.clone_document_from_reader(reader)

        values: dict[str, str] = {}
        for field_name, field_payload in fields.items():
            if not isinstance(field_payload, dict):
                continue
            field_kind = field_payload.get("kind")
            if field_kind == "checkbox":
                # Current mapped button targets use the template's Yes/Off states.
                # Full radio export-value selection remains downstream-owned.
                values[field_name] = "/Yes" if field_payload.get("checked") else "/Off"
            else:
                values[field_name] = str(field_payload.get("value", ""))

        try:
            writer.set_need_appearances_writer(True)
        except Exception:
            # Some pypdf versions may not expose this helper. Field values are
            # still written; downstream QA verifies rendered appearance.
            pass

        apply_standard_text_appearance_overrides(writer)

        for page in writer.pages:
            writer.update_page_form_field_values(
                page,
                values,
                auto_regenerate=False,
            )

        output = BytesIO()
        writer.write(output)
        output_bytes = apply_page1_business_email_overlay(
            output.getvalue(),
            page1_business_email,
        )
        sys.stdout.write(base64.b64encode(output_bytes).decode("ascii"))
        return 0
    except ModuleNotFoundError as error:
        safe_error(f"Missing Python dependency: {error.name}")
        return 2
    except Exception as error:
        safe_error(f"PDF fill failed: {error.__class__.__name__}")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
