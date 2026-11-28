#!/usr/bin/env python3
"""Local wrapper for the same authenticated worker pre-acceptance operation."""
import base64
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from api.fiserv_pdf_writer import _dispatch

try:
    body = sys.stdin.read()
    status, _, response = _dispatch(json.loads(body), len(body.encode()))
    if status != 200:
        raise ValueError("Signature appearance verification failed.")
    sys.stdout.write(base64.b64encode(response).decode("ascii"))
except Exception:
    print(json.dumps({"error": "Signature appearance verification failed."}), file=sys.stderr)
    sys.exit(1)
