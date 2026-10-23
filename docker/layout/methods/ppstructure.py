"""PaddleOCR's PP-StructureV3: a whole pipeline -- layout, reading order, PaddleOCR text in the page's language,
tables as HTML, formulas -- into Markdown.

Variants: full (every part it has: page orientation, seals, charts...) -- on a 6 GB card a third of the test's
pages ran out of GPU memory (#86); lean (tables and formulas kept; seals, charts and orientation left out), to fit.
"""
import re

from methods import kind, text_of

NAME = "PP-StructureV3"
ABOUT = "Baidu's PP-StructureV3: layout, order, PaddleOCR text, tables and formulas, to Markdown."
VARIANTS = ("full", "lean")
_pipes = {}


def pipeline(code, variant):
    key = (code, variant)
    if key not in _pipes:
        from paddleocr import PPStructureV3
        _pipes.clear()  # one at a time: the GPU holds one
        lean = variant == "lean"
        _pipes[key] = PPStructureV3(lang=code, use_doc_orientation_classify=not lean, use_doc_unwarping=False,
                                    use_textline_orientation=not lean, use_seal_recognition=not lean,
                                    use_chart_recognition=False if lean else None)
    return _pipes[key]


def read(image, pdf=None, lang="tha+eng", variant="lean"):
    code = "th" if lang.startswith("tha") else "en"
    try:
        res = list(pipeline(code, variant).predict(input=image))[0]
    finally:
        # Paddle keeps freed GPU memory cached, and over a run it adds up until a page that fits on its own runs
        # out (2026-10-19: one read fine in a fresh process after failing mid-run) -- hand it back after each page
        try:
            import paddle
            paddle.device.cuda.empty_cache()
        except Exception:
            pass
    md = res.markdown["markdown_texts"] if isinstance(res.markdown, dict) else str(res.markdown)
    j = res.json.get("res") or res.json
    regions = []
    for i, b in enumerate(j.get("parsing_res_list", [])):
        content = b.get("block_content", "") or ""
        r = {"kind": kind(b.get("block_label", "text")), "label": b.get("block_label"), "box": [float(v) for v in b.get("block_bbox", [0, 0, 0, 0])],
             "text": re.sub(r"<[^>]+>", " ", content).strip(), "order": i}
        if r["kind"] == "table" and "<table" in content:
            r["html"] = content
        regions.append(r)
    return {"regions": regions, "text": text_of(regions), "markdown": md, "tables": re.findall(r"<table.*?</table>", md, re.S),
            "notes": f"PaddleOCR {code}, {variant}"}
