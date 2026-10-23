"""MinerU 4 (OpenDataLab): a whole pipeline -- layout, reading order, text, tables, formulas -- into Markdown.
Variants are its tiers that run here: flash (small ONNX models; tables as aligned text), basic (a medium hybrid).

Its answer: pages[0].blocks, in reading order, each {type, bbox: fractions of the page, content: a string or
more blocks}.
"""
import re

from methods import kind, text_of

NAME = "MinerU"
ABOUT = "OpenDataLab's MinerU 4: layout, order, text, tables and formulas, to Markdown."
VARIANTS = ("flash", "basic")


def _text(content):
    if isinstance(content, str):
        return content
    if isinstance(content, dict):
        return _text(content.get("content", ""))
    if isinstance(content, list):
        return "\n".join(t for t in (_text(c) for c in content) if t)
    return ""


def _html(content):
    """A table's HTML, where the tier writes one."""
    if isinstance(content, str):
        return content if "<table" in content else None
    if isinstance(content, dict):
        return _html(content.get("content")) or (content.get("html") if isinstance(content.get("html"), str) else None)
    if isinstance(content, list):
        for c in content:
            h = _html(c)
            if h:
                return h
    return None


def read(image, pdf=None, lang="tha+eng", variant="flash"):
    from mineru import parse
    from PIL import Image
    result = parse(image, tier=variant, ocr_mode="ocr")  # the picture, as every method but pdftotext gets
    md = result.markdown()
    md = md if isinstance(md, str) else str(md)
    w, h = Image.open(image).size
    pages = result.to_dict().get("pages") or [{}]
    regions = []
    for i, b in enumerate(pages[0].get("blocks", [])):
        x0, y0, x1, y1 = b.get("bbox", [0, 0, 0, 0])
        r = {"kind": kind(b.get("type", "text")), "label": b.get("type"), "box": [x0 * w, y0 * h, x1 * w, y1 * h],
             "text": re.sub(r"<[^>]+>", " ", _text(b.get("content"))).strip(), "order": i}
        html = _html(b.get("content")) if r["kind"] == "table" else None
        if html:
            r["html"] = html
        regions.append(r)
    return {"regions": regions, "text": text_of(regions), "markdown": md, "tables": [r["html"] for r in regions if r.get("html")],
            "notes": f"tier {variant}"}
