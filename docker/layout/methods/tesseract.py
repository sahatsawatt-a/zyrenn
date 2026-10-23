"""Tesseract alone (today's reader, its core): its own page layout decides the blocks, LSTM reads them.

Variants by page-segmentation mode -- 3 (find the layout, the default), 4 (one column of text), 6 (one block),
11 (sparse: as much as it can find, no order) -- and with or without the picture made upright and smaller first.
"""
import os
import tempfile

from methods import join_words, tesseract_tsv

NAME = "Tesseract"
ABOUT = "Tesseract 5 (LSTM, tha+eng) on the whole page; its own layout makes the blocks."
VARIANTS = {"psm3": 3, "psm4": 4, "psm6": 6, "psm11": 11}


def prepare(image, tmp):
    """As docker/ocr does: upright by its EXIF, at most 4000 px on the long side."""
    from PIL import Image, ImageOps
    with Image.open(image) as img:
        img = ImageOps.exif_transpose(img).convert("RGB")
        img.thumbnail((4000, 4000))
        path = os.path.join(tmp, "page.png")
        img.save(path)
    return path


def read(image, pdf=None, lang="tha+eng", variant="psm3"):
    """variant: psm3, psm4, psm6 or psm11; with "-asis" the picture is read as given, not prepared."""
    mode, _, asis = variant.partition("-")
    prep = asis != "asis"
    with tempfile.TemporaryDirectory() as tmp:
        path = prepare(image, tmp) if prep else image
        words = tesseract_tsv(path, lang, psm=VARIANTS[mode])
    blocks = {}
    for w in words:
        blocks.setdefault(w["block"], []).append(w)
    regions = []
    for i, (b, ws) in enumerate(sorted(blocks.items())):
        xs0, ys0, xs1, ys1 = zip(*(w["box"] for w in ws))
        regions.append({"kind": "text", "box": [min(xs0), min(ys0), max(xs1), max(ys1)], "text": join_words(ws), "order": i})
    text = join_words(words)
    return {"regions": regions, "text": text, "markdown": "", "tables": [],
            "notes": f"psm {VARIANTS[mode]}, {'prepared' if prep else 'as given'}, {len(words)} words"}
