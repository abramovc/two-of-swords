"""Pinned Allura ink geometry. The legacy renderer never enters this module."""

from functools import lru_cache
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import unicodedata

LEGACY_APPEARANCE_VERSION = "allura-regular-section8:v1"
PRIOR_APPEARANCE_VERSION = "allura-regular-section8:v2"
PRIOR_FALLBACK_APPEARANCE_VERSION = "noto-sans-section8:v1"
APPEARANCE_VERSION = "allura-regular-section8:v3"
FALLBACK_APPEARANCE_VERSION = "noto-sans-section8:v2"
SIGNATURE_RECT = [58.406, 421.288, 198.518, 435.190]
FALLBACK_SHA256 = "b85c38ecea8a7cfb39c24e395a4007474fa5a4fc864f6ee33309eb4948d232d5"
FALLBACK_FONT_IDENTITY = f"noto-sans-regular-ttf-sha256:{FALLBACK_SHA256}"
FALLBACK_FONT_NAME = "TennickelsNotoSansRegularV1"
FONT_SHA256 = "9c142b2e515832c0dfc4ff8b8ea18f40314943bf937b72e2b23c4661bac14cc6"
FONT_IDENTITY = f"allura-regular-ttf-sha256:{FONT_SHA256}"
FONT_NAME = "TennickelsAlluraRegularV1"
ASSET_DIRECTORY = Path(__file__).resolve().parents[1] / "assets/fonts/allura"


class UnrenderableSignature(ValueError):
    pass


def font_identity(version):
    if not isinstance(version, str) or version not in {LEGACY_APPEARANCE_VERSION, PRIOR_APPEARANCE_VERSION,
                       PRIOR_FALLBACK_APPEARANCE_VERSION, APPEARANCE_VERSION,
                       FALLBACK_APPEARANCE_VERSION}:
        raise ValueError("Unsupported signature appearance.")
    return FALLBACK_FONT_IDENTITY if version in {
        PRIOR_FALLBACK_APPEARANCE_VERSION, FALLBACK_APPEARANCE_VERSION} else FONT_IDENTITY


def font_name(version):
    return FALLBACK_FONT_NAME if font_identity(version) == FALLBACK_FONT_IDENTITY else FONT_NAME


@lru_cache(maxsize=5)
def load_font(version=APPEARANCE_VERSION):
    from fontTools.ttLib import TTFont as OutlineFont
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    fallback = font_identity(version) == FALLBACK_FONT_IDENTITY
    directory = ASSET_DIRECTORY.parent / "noto-sans" if fallback else ASSET_DIRECTORY
    expected_sha = FALLBACK_SHA256 if fallback else FONT_SHA256
    manifest = json.loads((directory / "manifest.json").read_text())
    font_bytes = (directory / ("NotoSans-Regular.ttf" if fallback else "Allura-Regular.ttf")).read_bytes()
    license_bytes = (directory / "OFL.txt").read_bytes()
    if (
        manifest["fontSha256"] != expected_sha
        or sha256(font_bytes).hexdigest() != expected_sha
        or sha256(license_bytes).hexdigest() != manifest["licenseSha256"]
    ):
        raise ValueError("Signature font assets failed verification.")
    pdfmetrics.registerFont(TTFont(font_name(version), BytesIO(font_bytes), shapable=False))
    return OutlineFont(BytesIO(font_bytes))


def rendering_text(text, version):
    # NFC composes canonically equivalent accents; it does not transliterate or
    # change the accepted evidence. Use the same glyph sequence for fit and ink.
    # Keep every previously recorded renderer's behavior unchanged.
    if version in {APPEARANCE_VERSION, FALLBACK_APPEARANCE_VERSION}:
        text = unicodedata.normalize("NFC", text)
        if any(unicodedata.category(character).startswith("M") for character in text):
            raise UnrenderableSignature("Signature requires unsupported mark positioning.")
    return text


def ink_bounds(text: str, version=APPEARANCE_VERSION) -> tuple[float, float, float, float]:
    """Union actual outlines at ReportLab's unshaped advances, at 1 pt size."""
    from fontTools.pens.boundsPen import BoundsPen
    from reportlab.pdfbase.pdfmetrics import stringWidth

    text = rendering_text(text, version)
    font = load_font(version)
    glyphs = font.getGlyphSet()
    cmap = font.getBestCmap()
    units = font["head"].unitsPerEm
    advance = 0.0
    bounds = None
    for character in text:
        glyph_name = cmap.get(ord(character))
        if glyph_name is None:
            raise UnrenderableSignature("Signature contains an unsupported glyph.")
        pen = BoundsPen(glyphs)
        glyphs[glyph_name].draw(pen)
        if pen.bounds is not None:
            x0, y0, x1, y1 = pen.bounds
            box = (advance + x0 / units, y0 / units,
                   advance + x1 / units, y1 / units)
            bounds = box if bounds is None else (
                min(bounds[0], box[0]), min(bounds[1], box[1]),
                max(bounds[2], box[2]), max(bounds[3], box[3]),
            )
        elif character != " ":
            raise UnrenderableSignature("Signature contains a non-rendering glyph.")
        advance += stringWidth(character, font_name(version), 1)
    if bounds is None:
        raise UnrenderableSignature("Signature has no visible glyphs.")
    return bounds


def signature_layout(text, rect, version=APPEARANCE_VERSION):
    x1, y1, x2, y2 = map(float, rect)
    width, height = x2 - x1, y2 - y1
    left, bottom, right, top = ink_bounds(text, version)
    # Preserve the old nominal cap (10.00944 pt for the approved rectangle).
    # Leave 2 pt horizontally and 0.5 pt vertically for rasterization tolerance.
    size = min(18, max(height * 0.72, 10),
               (width - 4) / (right - left),
               (height - 1) / (top - bottom))
    if version == LEGACY_APPEARANCE_VERSION:
        legible = size >= 8
    else:
        # Physical legibility policy v2: at least 6 pt em and 2 pt x-height.
        # Allura has a small x-height; Noto can remain legible at a smaller em.
        font = load_font(version)
        legible = size >= 6 and size * font["OS/2"].sxHeight / font["head"].unitsPerEm >= 2
    if not legible:
        raise UnrenderableSignature("Signature cannot fit legibly in its destination.")
    x = x1 + 2 - left * size
    baseline = y1 + (height - (top - bottom) * size) / 2 - bottom * size
    return size, x, baseline


def draw_allura_signature(c, signature, version=APPEARANCE_VERSION):
    from reportlab.lib.colors import HexColor

    text = rendering_text(str(signature.get("text", "")).strip(), version)
    size, x, baseline = signature_layout(text, signature["rect"], version)
    c.setFillColor(HexColor("#1F2937"))
    c.setFont(font_name(version), size)
    c.drawString(x, baseline, text)


def select_signature_appearance(text):
    for version in (APPEARANCE_VERSION, FALLBACK_APPEARANCE_VERSION):
        try:
            signature_layout(text, SIGNATURE_RECT, version)
            return {"canRender": True, "signatureAppearanceVersion": version,
                    "fontIdentity": font_identity(version)}
        except UnrenderableSignature:
            continue
    return {"canRender": False}
