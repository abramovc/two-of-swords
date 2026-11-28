#!/usr/bin/env python3
"""Render a safe eSignature certificate PDF from supplied canonical evidence."""

from __future__ import annotations

from io import BytesIO
from typing import Any

from reportlab.lib.pagesizes import letter
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen import canvas


def safe_text(value: Any) -> str:
    return str(value if value is not None else "").replace("\n", " ").strip()


def wrap_text(value: Any, max_width: float) -> list[str]:
    remaining = safe_text(value)
    if not remaining:
        return [""]

    lines: list[str] = []
    while remaining:
        if stringWidth(remaining, "Helvetica", 9) <= max_width:
            lines.append(remaining)
            break

        end = 1
        while (
            end <= len(remaining)
            and stringWidth(remaining[:end], "Helvetica", 9) <= max_width
        ):
            end += 1
        end = max(1, end - 1)
        whitespace = remaining.rfind(" ", 0, end + 1)
        if whitespace > 0:
            end = whitespace
        lines.append(remaining[:end].rstrip())
        remaining = remaining[end:].lstrip()

    return lines


def write_row(c: canvas.Canvas, y: float, label: str, value: Any) -> float:
    c.setFont("Helvetica-Bold", 9)
    c.drawString(54, y, label)
    c.setFont("Helvetica", 9)
    lines = wrap_text(value, 348)
    for index, line in enumerate(lines):
        c.drawString(210, y - (index * 11), line)
    return y - max(17, len(lines) * 11 + 6)


def render_signature_certificate(payload: dict[str, Any]) -> bytes:
    """Render the existing deterministic certificate structure."""

    packet = BytesIO()
    c = canvas.Canvas(packet, pagesize=letter, invariant=1)

    c.setTitle("eSignature Certificate")
    if payload.get("signatureFontIdentity") is not None:
        c.setSubject(payload["signatureFontIdentity"])
    c.setFont("Helvetica-Bold", 18)
    c.drawString(54, 742, "eSignature Certificate")
    c.setFont("Helvetica", 10)
    c.drawString(
        54,
        720,
        "Safe ceremony summary for the generated Fiserv final artifact.",
    )

    y = 684
    rows = [
        ("Ceremony reference", payload.get("ceremonyReference")),
        ("Signer name", payload.get("signerName")),
        ("Signer email", payload.get("signerEmail")),
        ("Signer title", payload.get("signerTitle")),
        ("Signer authority", payload.get("signerAuthority")),
        ("Signing mode", payload.get("signingMode")),
        ("Consent accepted", payload.get("consentAccepted")),
        ("Authority affirmed", payload.get("authorityAffirmed")),
        ("Disclosure version", payload.get("disclosureVersion")),
        ("Ceremony version", payload.get("ceremonyVersion")),
        ("Completed timestamp", payload.get("completedAt")),
        ("Visible signed date", payload.get("visibleSignedDate")),
        ("Timezone/display rule", payload.get("timezoneDisplayRule")),
        ("Template", payload.get("templateIdentity")),
        ("Mapping", payload.get("mappingIdentity")),
        ("Signature renderer", payload.get("signatureRendererVersion")),
        ("Composition", payload.get("finalCompositionVersion")),
        ("Final PDF checksum", payload.get("finalPdfChecksumSha256")),
        ("Certificate format", payload.get("certificateFormatVersion")),
        ("Evidence source", payload.get("evidenceSource")),
    ]

    for label, value in rows:
        if y < 70:
            c.showPage()
            y = 742
        y = write_row(c, y, label, value)

    c.setFont("Helvetica", 8)
    c.drawString(
        54,
        42,
        "This certificate intentionally excludes raw bank, DOB, SSN, token, and storage values.",
    )
    c.save()
    return packet.getvalue()
