#!/usr/bin/env python3
"""Real-template ink, embedding, dispatch and legacy-byte regression checks."""
import base64
import hashlib
import json
import sys
import unittest
import unicodedata
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from api import fiserv_pdf_writer as worker
from fiserv_pdf_worker import signature_appearance as allura
from fiserv_pdf_worker.final_composition import compose_final_signed_pdf
from pypdf import PdfReader
import pypdfium2 as pdfium
from PIL import ImageChops

RECT = [58.406, 421.288, 198.518, 435.190]
NAMES = ['Ava Li', 'Jordan Miller', 'Anne-Marie O’Neill', 'José Ángel Muñoz',
         'Chloë García-López', 'Alexandria Catherine Montgomery-Smith',
         'María-José Fernández de la Cruz']
SOURCE = (ROOT / worker.TEMPLATE_PATH).read_bytes()


def marks(name):
    return [{'fieldName': 'AgreementApproval.Section8.Signature',
             'pageNumber': 8, 'rect': RECT, 'text': name}]


def overlays(name):
    return [dict(fieldName=key, pageNumber=8, rect=rect, text=text, fontName='Helvetica')
            for key, rect, text in [
                ('Signature1.Name', [90.028, 404.836, 198.685, 418.504], name),
                ('Signature1.Title', [218.927, 421.523, 289.255, 435.19], 'Owner'),
                ('Signature1.Date', [218.927, 404.693, 289.255, 416.083], '10/13/2026')]]


def render(pdf_bytes):
    doc = pdfium.PdfDocument(pdf_bytes)
    return doc[7].render(scale=4).to_pil().convert('RGB')


class AlluraTest(unittest.TestCase):
    def test_canonical_accents_use_identical_positioned_glyphs(self):
        for composed, version, prior_version in [
            ('José Ángel Muñoz', allura.APPEARANCE_VERSION, allura.PRIOR_APPEARANCE_VERSION),
            ('Ḥasan Saʿīd', allura.FALLBACK_APPEARANCE_VERSION, allura.PRIOR_FALLBACK_APPEARANCE_VERSION),
        ]:
            decomposed = unicodedata.normalize('NFD', composed)
            self.assertNotEqual(decomposed, composed)
            self.assertEqual(allura.select_signature_appearance(decomposed)['signatureAppearanceVersion'], version)
            self.assertEqual(allura.signature_layout(decomposed, RECT, version),
                             allura.signature_layout(composed, RECT, version))
            signatures = marks(decomposed)
            frozen = json.dumps(signatures)
            # Identical overlays isolate signature ink. Entire PDF equality proves
            # the rendered accent positions match, not merely the fitting bounds.
            canonical = compose_final_signed_pdf(SOURCE, {}, overlays(composed), marks(composed), version)
            actual = compose_final_signed_pdf(SOURCE, {}, overlays(composed), signatures, version)
            self.assertEqual(actual, canonical)
            self.assertEqual(json.dumps(signatures), frozen)
            self.assertEqual(allura.rendering_text(decomposed, prior_version), decomposed)
            self.assertNotEqual(actual, compose_final_signed_pdf(SOURCE, {}, overlays(composed), signatures, prior_version))
        for unsupported in ['Alex\u0338 Name', '\u0301 Name', 'A\u034f Name']:
            self.assertEqual(allura.select_signature_appearance(unsupported), {'canRender': False})

    def test_real_template_bounds_embedding_neighbors_and_determinism(self):
        for name in NAMES:
            with self.subTest(name=name):
                size, x, baseline = allura.signature_layout(name, RECT)
                left, bottom, right, top = allura.ink_bounds(name)
                self.assertGreaterEqual(size, 8)
                self.assertLessEqual(size, (RECT[3] - RECT[1]) * .72)
                self.assertGreaterEqual(x + left * size, RECT[0] + 2 - 1e-9)
                self.assertLessEqual(x + right * size, RECT[2] - 2 + 1e-9)
                self.assertGreaterEqual(baseline + bottom * size, RECT[1] + .5 - 1e-9)
                self.assertLessEqual(baseline + top * size, RECT[3] - .5 + 1e-9)
                new = compose_final_signed_pdf(SOURCE, {}, overlays(name), marks(name), allura.APPEARANCE_VERSION)
                self.assertEqual(new, compose_final_signed_pdf(SOURCE, {}, overlays(name), marks(name), allura.APPEARANCE_VERSION))
                reader = PdfReader(BytesIO(new))
                fonts = [ref.get_object() for ref in reader.pages[7]['/Resources']['/Font'].values()]
                embedded = [f for f in fonts if 'Allura-Regular' in str(f.get('/BaseFont'))]
                self.assertEqual(len(embedded), 1)
                self.assertGreater(len(embedded[0]['/FontDescriptor']['/FontFile2'].get_data()), 1000)
                self.assertIn(name, reader.pages[7].extract_text())
                # Compare to the identical packet with no signature ink. Any changed
                # raster pixel must be inside the approved rectangle, not a label.
                blank = compose_final_signed_pdf(SOURCE, {}, overlays(name), [])
                diff = ImageChops.difference(render(new), render(blank))
                box = diff.getbbox()
                self.assertIsNotNone(box)
                height = float(reader.pages[7].mediabox.height)
                self.assertGreaterEqual(box[0], int(RECT[0] * 4))
                self.assertLessEqual(box[2], int(RECT[2] * 4) + 1)
                self.assertGreaterEqual(box[1], int((height - RECT[3]) * 4))
                self.assertLessEqual(box[3], int((height - RECT[1]) * 4) + 1)

    def test_fallback_and_preflight(self):
        cases = [('Alexandria Catherine Elizabeth Montgomery-Smith', allura.APPEARANCE_VERSION),
                 ('ALEXANDRIA CATHERINE MONTGOMERY-SMITH', allura.FALLBACK_APPEARANCE_VERSION),
                 ('Иван Петров', allura.FALLBACK_APPEARANCE_VERSION),
                 ('Ḥasan Saʿīd', allura.FALLBACK_APPEARANCE_VERSION)]
        for name, version in cases:
            decision = allura.select_signature_appearance(name)
            self.assertEqual(decision['signatureAppearanceVersion'], version)
            size, x, baseline = allura.signature_layout(name, RECT, version)
            self.assertGreaterEqual(size, 6)
            self.assertGreaterEqual(size * allura.load_font(version)['OS/2'].sxHeight / 1000, 2)
            new = compose_final_signed_pdf(SOURCE, {}, overlays(name), marks(name), version)
            self.assertEqual(new, compose_final_signed_pdf(SOURCE, {}, overlays(name), marks(name), version))
            reader = PdfReader(BytesIO(new))
            self.assertIn(name, reader.pages[7].extract_text())
            fonts = [f.get_object() for f in reader.pages[7]['/Resources']['/Font'].values()]
            family = 'NotoSans-Regular' if version == allura.FALLBACK_APPEARANCE_VERSION else 'Allura-Regular'
            font = next(f for f in fonts if family in str(f.get('/BaseFont')))
            self.assertGreater(len(font['/FontDescriptor']['/FontFile2'].get_data()), 1000)
            blank = compose_final_signed_pdf(SOURCE, {}, overlays(name), [])
            box = ImageChops.difference(render(new), render(blank)).getbbox()
            h = float(reader.pages[7].mediabox.height)
            self.assertGreaterEqual(box[0], int(RECT[0]*4))
            self.assertLessEqual(box[2], int(RECT[2]*4)+1)
            self.assertGreaterEqual(box[1], int((h-RECT[3])*4))
            self.assertLessEqual(box[3], int((h-RECT[1])*4)+1)
        for name in ['张伟', 'W'*200, 'Unsupported 😀']:
            self.assertEqual(allura.select_signature_appearance(name), {'canRender': False})
        self.assertEqual(worker._dispatch({'schemaVersion': 'fiserv-signature-preflight:v1', 'text': cases[2][0]}, 100)[0], 200)
        for malformed in [None, [], 3, 'invalid']:
            request = {'schemaVersion': worker.CERTIFICATE_SCHEMA_VERSION, 'certificate': malformed}
            self.assertEqual(worker._dispatch(request, 100)[0], 400)

    def test_prior_version_golden_bytes(self):
        # Captured from main 8c689ef's unmodified compositor with requirements.txt.
        golden = json.loads((Path(__file__).with_name('allura-legacy-golden.json')).read_text())
        for name in NAMES:
            pdf = compose_final_signed_pdf(SOURCE, {}, overlays(name), marks(name))
            self.assertEqual(hashlib.sha256(pdf).hexdigest(), golden[name])

    def test_worker_dispatch_and_no_silent_fallback(self):
        request = dict(schemaVersion=worker.FINAL_COMPOSITION_SCHEMA_VERSION,
                       templateId=worker.TEMPLATE_ID, templateVersion=worker.TEMPLATE_VERSION,
                       pdfBase64=base64.b64encode(SOURCE).decode(), textFields={},
                       textOverlays=overlays(NAMES[3]), signatures=marks(NAMES[3]))
        self.assertEqual(worker._dispatch(request, 100)[0], 200)
        request.update(schemaVersion=worker.ALLURA_COMPOSITION_SCHEMA_VERSION,
                       signatureAppearanceVersion=allura.APPEARANCE_VERSION,
                       fontIdentity=allura.FONT_IDENTITY)
        self.assertEqual(worker._dispatch(request, 100)[0], 200)
        request['fontIdentity'] = 'wrong'
        self.assertEqual(worker._dispatch(request, 100)[0], 400)
        request['fontIdentity'] = allura.FONT_IDENTITY
        request['signatureAppearanceVersion'] = 'unknown'
        self.assertEqual(worker._dispatch(request, 100)[0], 400)
        for malformed in [None, [], {}, 1]:
            request['signatureAppearanceVersion'] = malformed
            self.assertEqual(worker._dispatch(request, 100)[0], 400)
        request['signatureAppearanceVersion'] = allura.APPEARANCE_VERSION
        request['schemaVersion'] = worker.FINAL_COMPOSITION_SCHEMA_VERSION
        self.assertEqual(worker._dispatch(request, 100)[0], 400)
        allura.load_font.cache_clear()
        with patch.object(allura, 'ASSET_DIRECTORY', ROOT / 'does-not-exist'):
            with self.assertRaises(FileNotFoundError):
                allura.load_font()
        with self.assertRaises(ValueError):
            allura.signature_layout('W' * 200, RECT)
        with self.assertRaises(ValueError):
            allura.signature_layout('Unsupported 😀', RECT)


if __name__ == '__main__':
    unittest.main()
