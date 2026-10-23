"""The text a PDF holds (poppler's pdftotext), not read off the page at all -- today's reader's other core.

Variants: as it comes, or with -layout (lines kept where they sit); either with AcadeSK's Thai clean-up after
(docker/ocr/server.py clean(), from AcadeSK's tools/pdf_extractor) or without; and with the Thai an old font kept
as private glyphs put back first (+pua, the text reader's thai_pua()). A picture has no text to take.
"""
import importlib.util
import os
import subprocess

NAME = "pdftotext"
ABOUT = "The text stored in the PDF, taken by poppler's pdftotext; no reading of the page."

_clean = None


def acadesk_clean(text):
    """AcadeSK's Thai clean-up, from the text reader's own server, so both use one copy."""
    return _server().clean(text)


def thai_pua(text):
    """The Thai held as a font's private glyphs, put back -- the text reader's own (docker/ocr/server.py)."""
    return _server().thai_pua(text)


def _server():
    global _clean
    if _clean is None:
        import sys
        import types
        # The reader's server wants Flask only to serve; its clean-up needs none of it
        if "flask" not in sys.modules:
            app = types.SimpleNamespace(get=lambda *a, **k: (lambda f: f), post=lambda *a, **k: (lambda f: f), config={})
            sys.modules["flask"] = types.SimpleNamespace(Flask=lambda *a, **k: app, jsonify=None, request=None)
        here = os.path.dirname(os.path.abspath(__file__))
        for path in (os.environ.get("OCR_SERVER", ""), os.path.join(here, "..", "..", "ocr", "server.py"), "/srv/ocr_server.py"):
            if path and os.path.exists(path):
                spec = importlib.util.spec_from_file_location("ocr_server", path)
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
                _clean = mod
                break
        else:
            raise RuntimeError("AcadeSK's clean-up (docker/ocr/server.py) is not here")
    return _clean


VARIANTS = ("raw", "layout", "raw+clean", "layout+clean", "raw+pua+clean", "layout+pua+clean")


def read(image, pdf=None, lang="tha+eng", variant="layout+pua+clean"):  # the best of them in #86
    if not pdf:
        return {"skip": "not a PDF: nothing held to take"}
    args = ["pdftotext", "-enc", "UTF-8", *(["-layout"] if variant.startswith("layout") else []), pdf, "-"]
    text = subprocess.run(args, capture_output=True).stdout.decode("utf-8", errors="replace")
    if "+pua" in variant:
        text = thai_pua(text)
    if variant.endswith("+clean"):
        text = acadesk_clean(text)
    return {"regions": [], "text": text.strip(), "markdown": "", "tables": [], "notes": variant}
