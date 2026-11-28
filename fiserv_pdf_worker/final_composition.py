#!/usr/bin/env python3
"""Compose a Fiserv final signed PDF from validated bytes and signing marks.

TypeScript owns authorization, data loading, evidence validation, and
persistence. This helper only applies final visible PDF appearances.
"""

from __future__ import annotations

from io import BytesIO
from typing import Any

from pypdf import PdfReader, PdfWriter
from pypdf.generic import (
    ArrayObject,
    DecodedStreamObject,
    DictionaryObject,
    NameObject,
    TextStringObject,
)
from reportlab.lib.colors import HexColor
from reportlab.pdfgen import canvas

WIDGET_SUBTYPE = NameObject("/Widget")
ANNOTATION_FLAG_INVISIBLE = 1
ANNOTATION_FLAG_HIDDEN = 2
ANNOTATION_FLAG_NO_VIEW = 32
PAGE1_BUSINESS_EMAIL_RECT = [18.022, 597.813, 301.953, 611.281]
STANDARD_TEXT_APPEARANCE_OVERRIDES = {
    "Addendum.Info.3.0": "/HeBo 9 Tf 0 g",
    "Addendum.Info.3.8": "/HeBo 9 Tf 0 g",
    "Addendum.Info.3.30": "/HeBo 9 Tf 0 g",
    "Addendum.Info.3.90": "/HeBo 9 Tf 0 g",
}


def resolve_pdf_object(value: Any) -> Any:
    if hasattr(value, "get_object"):
        return value.get_object()
    return value


def page_size(page: Any) -> tuple[float, float]:
    box = page.mediabox
    return float(box.width), float(box.height)


def fit_font_size(
    text: str,
    width: float,
    max_size: float,
    min_size: float = 8,
    font_name: str = "Times-Italic",
) -> float:
    try:
        from reportlab.pdfbase.pdfmetrics import stringWidth
    except Exception:
        return min_size

    size = max_size
    while size > min_size and stringWidth(text, font_name, size) > width:
        size -= 0.5
    return max(size, min_size)


def draw_signature(c: canvas.Canvas, signature: dict[str, Any]) -> None:
    text = str(signature.get("text", "")).strip()
    rect = signature.get("rect")
    if not text or not isinstance(rect, list) or len(rect) != 4:
        return

    x1, y1, x2, y2 = [float(value) for value in rect]
    width = max(x2 - x1, 1)
    height = max(y2 - y1, 1)
    font_size = fit_font_size(
        text,
        width - 4,
        min(18, max(height * 0.72, 10)),
        font_name="Times-Italic",
    )
    baseline = y1 + max((height - font_size) / 2, 1)

    c.setFillColor(HexColor("#1F2937"))
    c.setFont("Times-Italic", font_size)
    c.drawString(x1 + 2, baseline, text)


def draw_text_overlay(c: canvas.Canvas, overlay: dict[str, Any]) -> None:
    text = str(overlay.get("text", "")).strip()
    rect = overlay.get("rect")
    if not text or not isinstance(rect, list) or len(rect) != 4:
        return

    x1, y1, x2, y2 = [float(value) for value in rect]
    width = max(x2 - x1, 1)
    height = max(y2 - y1, 1)
    font_name = str(overlay.get("fontName", "Helvetica"))
    font_size = fit_font_size(
        text,
        width - 3,
        min(10, max(height * 0.64, 5)),
        min_size=4,
        font_name=font_name,
    )
    baseline = y1 + max((height - font_size) / 2, 1)

    c.setFillColorRGB(1, 1, 1)
    c.rect(x1, y1, width, height, stroke=0, fill=1)
    c.setFillColor(HexColor("#111827"))
    c.setFont(font_name, font_size)
    c.drawString(x1 + 1.5, baseline, text)


def make_final_overlay(
    reader: PdfReader,
    signatures: list[dict[str, Any]],
    text_overlays: list[dict[str, Any]],
    signature_appearance_version: str | None = None,
) -> PdfReader:
    first_width, first_height = page_size(reader.pages[0])
    packet = BytesIO()
    c = canvas.Canvas(
        packet,
        pagesize=(first_width, first_height),
        invariant=1,
    )
    signatures_by_page: dict[int, list[dict[str, Any]]] = {}
    text_by_page: dict[int, list[dict[str, Any]]] = {}

    for signature in signatures:
        page_number = int(signature.get("pageNumber", 0))
        signatures_by_page.setdefault(page_number, []).append(signature)

    for overlay in text_overlays:
        page_number = int(overlay.get("pageNumber", 0))
        text_by_page.setdefault(page_number, []).append(overlay)

    for index, page in enumerate(reader.pages, start=1):
        width, height = page_size(page)
        c.setPageSize((width, height))
        for overlay in text_by_page.get(index, []):
            draw_text_overlay(c, overlay)
        for signature in signatures_by_page.get(index, []):
            if signature_appearance_version is None:
                draw_signature(c, signature)
            else:
                from fiserv_pdf_worker.signature_appearance import (
                    font_identity, draw_allura_signature,
                )
                font_identity(signature_appearance_version)
                draw_allura_signature(c, signature, signature_appearance_version)
        c.showPage()

    c.save()
    packet.seek(0)
    return PdfReader(packet)


def apply_page1_business_email_overlay(pdf_bytes: bytes, email: str) -> bytes:
    """Apply the one approved unsigned overlay without touching page 10."""

    normalized_email = str(email).strip()
    if not normalized_email:
        return pdf_bytes

    reader = PdfReader(BytesIO(pdf_bytes))
    overlay_reader = make_final_overlay(
        reader,
        [],
        [
            {
                "fieldName": "Business.Email.Page1Overlay",
                "pageNumber": 1,
                "rect": PAGE1_BUSINESS_EMAIL_RECT,
                "text": normalized_email,
                "fontName": "Helvetica",
            }
        ],
    )
    writer = PdfWriter(clone_from=reader)
    writer.pages[0].merge_page(overlay_reader.pages[0])
    output = BytesIO()
    writer.write(output)
    return output.getvalue()


def normalize_field_values(raw_fields: dict[str, Any]) -> dict[str, str]:
    values: dict[str, str] = {}
    for name, value in raw_fields.items():
        if not isinstance(name, str) or not name.strip():
            continue
        values[name] = "" if value is None else str(value)
    return values


def to_float_list(raw_values: Any, expected_length: int) -> list[float]:
    values = resolve_pdf_object(raw_values)
    if not isinstance(values, (list, tuple)) or len(values) != expected_length:
        raise ValueError("Invalid PDF geometry.")
    return [float(resolve_pdf_object(value)) for value in values]


def normalized_rect(raw_rect: Any) -> list[float]:
    x1, y1, x2, y2 = to_float_list(raw_rect, 4)
    left = min(x1, x2)
    right = max(x1, x2)
    bottom = min(y1, y2)
    top = max(y1, y2)
    if right - left <= 0 or top - bottom <= 0:
        raise ValueError("Invalid widget rectangle.")
    return [left, bottom, right, top]


def inherited_field_value(annotation: Any, key: str) -> Any:
    current = annotation
    seen: set[int] = set()
    while current is not None:
        resolved = resolve_pdf_object(current)
        if id(resolved) in seen:
            return None
        seen.add(id(resolved))
        if hasattr(resolved, "get") and key in resolved:
            return resolved.get(key)
        current = resolved.get("/Parent") if hasattr(resolved, "get") else None
    return None


def inherited_field_name(annotation: Any) -> str | None:
    names: list[str] = []
    current = annotation
    seen: set[int] = set()
    while current is not None:
        resolved = resolve_pdf_object(current)
        if id(resolved) in seen:
            break
        seen.add(id(resolved))
        raw_name = resolved.get("/T") if hasattr(resolved, "get") else None
        if raw_name is not None:
            names.append(str(resolve_pdf_object(raw_name)))
        current = resolved.get("/Parent") if hasattr(resolved, "get") else None
    if not names:
        return None
    return ".".join(reversed([name for name in names if name]))


def apply_standard_text_appearance_overrides(writer: PdfWriter) -> None:
    """Use a renderer-safe standard font for the four mapped fulfillment fields.

    The source template declares ArialMT-Bold for these widgets without
    embedding the font. Headless Poppler rendering can therefore omit their
    values even though the AcroForm value and appearance stream are present.
    Keep the fix bounded to the approved fulfillment destinations.
    """

    for page in writer.pages:
        annotations = resolve_pdf_object(page.get("/Annots", [])) or []
        for annotation_ref in annotations:
            annotation = resolve_pdf_object(annotation_ref)
            field_name = inherited_field_name(annotation)
            appearance = STANDARD_TEXT_APPEARANCE_OVERRIDES.get(field_name or "")
            if appearance is None:
                continue
            field_type = normalized_pdf_name(inherited_field_value(annotation, "/FT"))
            if field_type != "/Tx":
                raise ValueError("Fulfillment appearance target is not a text field.")

            current = annotation
            seen: set[int] = set()
            while current is not None:
                resolved = resolve_pdf_object(current)
                if id(resolved) in seen:
                    break
                seen.add(id(resolved))
                resolved[NameObject("/DA")] = TextStringObject(appearance)
                current = resolved.get("/Parent")


def normalized_pdf_name(value: Any) -> str | None:
    if value is None:
        return None
    resolved = resolve_pdf_object(value)
    name = str(resolved)
    if not name:
        return None
    return name if name.startswith("/") else f"/{name}"


def has_visible_field_value(annotation: Any) -> bool:
    field_type = normalized_pdf_name(inherited_field_value(annotation, "/FT"))
    value_name = normalized_pdf_name(inherited_field_value(annotation, "/V"))
    appearance_state = normalized_pdf_name(annotation.get("/AS"))

    if field_type == "/Btn":
        return bool(
            (appearance_state and appearance_state != "/Off")
            or (value_name and value_name != "/Off")
        )

    value = inherited_field_value(annotation, "/V")
    if value is None:
        return False
    return str(resolve_pdf_object(value)).strip() != ""


def is_visible_widget_annotation(annotation: Any) -> bool:
    if normalized_pdf_name(annotation.get("/Subtype")) != str(WIDGET_SUBTYPE):
        return False
    flags = int(resolve_pdf_object(annotation.get("/F", 0)) or 0)
    hidden_flags = ANNOTATION_FLAG_INVISIBLE | ANNOTATION_FLAG_HIDDEN | ANNOTATION_FLAG_NO_VIEW
    return (flags & hidden_flags) == 0


def select_normal_appearance(annotation: Any) -> Any | None:
    appearance = resolve_pdf_object(annotation.get("/AP", DictionaryObject()))
    normal_ref = appearance.get("/N") if hasattr(appearance, "get") else None
    normal = resolve_pdf_object(normal_ref)
    if normal_ref is None or normal is None:
        return None

    if hasattr(normal, "get_data") and "/BBox" in normal:
        return normal_ref

    if isinstance(normal, DictionaryObject):
        state_candidates = [
            normalized_pdf_name(annotation.get("/AS")),
            normalized_pdf_name(inherited_field_value(annotation, "/V")),
        ]
        for state in state_candidates:
            if not state or state == "/Off":
                continue
            state_name = NameObject(state)
            if state_name in normal:
                return normal[state_name]

        for key, candidate in normal.items():
            if str(key) != "/Off":
                return candidate
        return None

    return normal_ref


def transformed_bbox(
    bbox: list[float],
    matrix: list[float],
) -> tuple[float, float, float, float]:
    left, bottom, right, top = bbox
    a, b, c, d, e, f = matrix
    points = [
        (a * left + c * bottom + e, b * left + d * bottom + f),
        (a * right + c * bottom + e, b * right + d * bottom + f),
        (a * right + c * top + e, b * right + d * top + f),
        (a * left + c * top + e, b * left + d * top + f),
    ]
    xs = [point[0] for point in points]
    ys = [point[1] for point in points]
    return min(xs), min(ys), max(xs), max(ys)


def appearance_ctm(annotation: Any, appearance_stream: Any) -> list[float]:
    rect_left, rect_bottom, rect_right, rect_top = normalized_rect(annotation.get("/Rect"))
    bbox = to_float_list(appearance_stream.get("/BBox"), 4)
    matrix = (
        to_float_list(appearance_stream.get("/Matrix"), 6)
        if "/Matrix" in appearance_stream
        else [1, 0, 0, 1, 0, 0]
    )
    bbox_left, bbox_bottom, bbox_right, bbox_top = transformed_bbox(bbox, matrix)
    bbox_width = bbox_right - bbox_left
    bbox_height = bbox_top - bbox_bottom
    if bbox_width <= 0 or bbox_height <= 0:
        raise ValueError("Invalid appearance bounds.")

    scale_x = (rect_right - rect_left) / bbox_width
    scale_y = (rect_top - rect_bottom) / bbox_height
    return [
        scale_x,
        0,
        0,
        scale_y,
        rect_left - scale_x * bbox_left,
        rect_bottom - scale_y * bbox_bottom,
    ]


def pdf_number(value: float) -> str:
    return f"{value:.6f}".rstrip("0").rstrip(".") or "0"


def ensure_xobject_resources(page: Any) -> DictionaryObject:
    resources = resolve_pdf_object(page.get("/Resources"))
    if resources is None:
        resources = DictionaryObject()
        page[NameObject("/Resources")] = resources
    if not isinstance(resources, DictionaryObject):
        raise ValueError("Invalid page resources.")

    xobjects = resolve_pdf_object(resources.get("/XObject"))
    if xobjects is None:
        xobjects = DictionaryObject()
        resources[NameObject("/XObject")] = xobjects
    if not isinstance(xobjects, DictionaryObject):
        raise ValueError("Invalid page XObject resources.")
    return xobjects


def append_page_content_stream(writer: PdfWriter, page: Any, content: bytes) -> None:
    stream = DecodedStreamObject()
    stream.set_data(content)
    stream_ref = writer._add_object(stream)

    contents = page.get("/Contents")
    if contents is None:
        page[NameObject("/Contents")] = stream_ref
        return

    resolved_contents = resolve_pdf_object(contents)
    if isinstance(resolved_contents, ArrayObject):
        resolved_contents.append(stream_ref)
        return

    page[NameObject("/Contents")] = ArrayObject([contents, stream_ref])


def materialize_appearance_stream(
    writer: PdfWriter,
    page: Any,
    annotation: Any,
    appearance_ref: Any,
    xobject_index: int,
) -> None:
    appearance_stream = resolve_pdf_object(appearance_ref)
    if appearance_stream is None or "/BBox" not in appearance_stream:
        raise ValueError("Missing widget appearance.")

    xobjects = ensure_xobject_resources(page)
    xobject_name = NameObject(f"/FiservDraftWidget{xobject_index}")
    while xobject_name in xobjects:
        xobject_index += 1
        xobject_name = NameObject(f"/FiservDraftWidget{xobject_index}")
    xobjects[xobject_name] = appearance_ref

    ctm = appearance_ctm(annotation, appearance_stream)
    content = (
        "\nq\n"
        f"{' '.join(pdf_number(value) for value in ctm)} cm\n"
        f"{xobject_name} Do\n"
        "Q\n"
    ).encode("ascii")
    append_page_content_stream(writer, page, content)


def materialize_draft_widget_appearances(writer: PdfWriter) -> None:
    fallback_values_by_page: list[tuple[Any, dict[str, str]]] = []
    xobject_index = 1

    for page in writer.pages:
        annotations = resolve_pdf_object(page.get("/Annots", [])) or []
        fallback_values: dict[str, str] = {}
        for annotation_ref in annotations:
            annotation = resolve_pdf_object(annotation_ref)
            if not is_visible_widget_annotation(annotation) or not has_visible_field_value(annotation):
                continue

            appearance_ref = select_normal_appearance(annotation)
            if appearance_ref is not None:
                materialize_appearance_stream(
                    writer,
                    page,
                    annotation,
                    appearance_ref,
                    xobject_index,
                )
                xobject_index += 1
                continue

            field_name = inherited_field_name(annotation)
            value = inherited_field_value(annotation, "/V")
            if not field_name or value is None:
                raise ValueError("Filled widget is missing a usable appearance.")
            fallback_values[field_name] = str(resolve_pdf_object(value))

        fallback_values_by_page.append((page, fallback_values))

    for page, fallback_values in fallback_values_by_page:
        if fallback_values:
            writer.update_page_form_field_values(
                page,
                fallback_values,
                auto_regenerate=False,
                flatten=True,
            )


def remove_widget_annotations(page: Any) -> None:
    annotations = resolve_pdf_object(page.get("/Annots", [])) or []
    retained_annotations = ArrayObject()
    for annotation_ref in annotations:
        annotation = resolve_pdf_object(annotation_ref)
        if normalized_pdf_name(annotation.get("/Subtype")) == str(WIDGET_SUBTYPE):
            continue
        retained_annotations.append(annotation_ref)

    if retained_annotations:
        page[NameObject("/Annots")] = retained_annotations
    elif "/Annots" in page:
        del page["/Annots"]


def compose_final_signed_pdf(
    pdf_bytes: bytes,
    text_fields: dict[str, Any],
    text_overlays: list[dict[str, Any]],
    signatures: list[dict[str, Any]],
    signature_appearance_version: str | None = None,
) -> bytes:
    """Apply the existing deterministic final-composition semantics."""

    reader = PdfReader(BytesIO(pdf_bytes))
    writer = PdfWriter(clone_from=reader)

    try:
        writer.set_need_appearances_writer(False)
    except Exception:
        pass

    materialize_draft_widget_appearances(writer)

    normalized_text_fields = normalize_field_values(text_fields)
    if normalized_text_fields:
        for page in writer.pages:
            writer.update_page_form_field_values(
                page,
                normalized_text_fields,
                auto_regenerate=False,
                flatten=True,
            )

    flattened = BytesIO()
    writer.write(flattened)
    flattened.seek(0)
    flattened_reader = PdfReader(flattened)
    overlay_reader = make_final_overlay(
        flattened_reader,
        signatures,
        text_overlays,
        signature_appearance_version,
    )

    final_writer = PdfWriter()
    for page_index, page in enumerate(flattened_reader.pages):
        page.merge_page(overlay_reader.pages[page_index])
        remove_widget_annotations(page)
        final_writer.add_page(page)

    final_writer.add_metadata(
        {
            "/Title": "Fiserv Final Signed Application",
            "/Creator": "Tennickels deterministic Fiserv finalizer",
            "/Producer": "Tennickels deterministic Fiserv finalizer",
            "/CreationDate": "D:20000101000000+00'00'",
            "/ModDate": "D:20000101000000+00'00'",
        }
    )

    if "/AcroForm" in final_writer._root_object:
        del final_writer._root_object["/AcroForm"]

    output = BytesIO()
    final_writer.write(output)
    return output.getvalue()
