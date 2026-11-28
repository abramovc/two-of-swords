#!/usr/bin/env python3
"""Local subprocess wrapper for Fiserv final signed-PDF composition."""

from __future__ import annotations

import base64
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fiserv_pdf_worker.final_composition import compose_final_signed_pdf


def main() -> int:
    try:
        payload: dict[str, Any] = json.load(sys.stdin)
        pdf_bytes = base64.b64decode(str(payload["pdfBase64"]), validate=True)
        text_fields = payload.get("textFields", {})
        signatures = payload.get("signatures", [])
        text_overlays = payload.get("textOverlays", [])
        if not isinstance(text_fields, dict):
            raise ValueError("Text field payload is invalid.")
        if not isinstance(signatures, list):
            raise ValueError("Signature payload is invalid.")
        if not isinstance(text_overlays, list):
            raise ValueError("Text overlay payload is invalid.")

        if payload.get("schemaVersion") == "fiserv-finalize-signed-artifact:v2":
            from api.fiserv_pdf_writer import _validate_final_composition
            _validate_final_composition(payload)
        elif payload.get("schemaVersion") != "fiserv-finalize-signed-artifact:v1" or "signatureAppearanceVersion" in payload or "fontIdentity" in payload:
            raise ValueError("Unsupported signature appearance request.")

        output = compose_final_signed_pdf(
            pdf_bytes,
            text_fields,
            text_overlays,
            signatures,
            payload.get("signatureAppearanceVersion"),
        )
        sys.stdout.write(base64.b64encode(output).decode("ascii"))
        return 0
    except Exception as error:
        print(
            json.dumps(
                {"error": f"PDF finalization failed: {error.__class__.__name__}"}
            ),
            file=sys.stderr,
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
