#!/usr/bin/env python3
"""Local subprocess wrapper for Fiserv eSignature certificate rendering."""

from __future__ import annotations

import base64
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fiserv_pdf_worker.certificate import render_signature_certificate


def main() -> int:
    try:
        payload: dict[str, Any] = json.load(sys.stdin)
        if payload.get("schemaVersion") != "fiserv-render-signature-certificate:v1":
            raise ValueError("Certificate schema version is unsupported.")
        certificate = payload.get("certificate")
        if not isinstance(certificate, dict):
            raise ValueError("Certificate payload is invalid.")

        output = render_signature_certificate(certificate)
        sys.stdout.write(base64.b64encode(output).decode("ascii"))
        return 0
    except Exception as error:
        print(
            json.dumps(
                {"error": f"Certificate render failed: {error.__class__.__name__}"}
            ),
            file=sys.stderr,
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
