"""PaddleOCR's PP-DocLayout_plus-L finds the page's regions (20-odd kinds); Tesseract reads each one.
A layout model alone: what it adds is where things are and what they are, not the reading."""
from methods import kind, markdown_of, ocr_regions, reading_order, text_of

NAME = "PP-DocLayout + Tesseract"
ABOUT = "Baidu's PP-DocLayout_plus-L layout detector; each region it finds read by Tesseract."
_model = None


def read(image, pdf=None, lang="tha+eng"):
    global _model
    if _model is None:
        from paddleocr import LayoutDetection
        _model = LayoutDetection(model_name="PP-DocLayout_plus-L")
    res = list(_model.predict(image, batch_size=1, layout_nms=True))[0]
    boxes = (res.json.get("res") or res.json)["boxes"]
    regions = [{"kind": kind(b["label"]), "label": b["label"], "box": [float(v) for v in b["coordinate"]], "score": round(float(b["score"]), 3)}
               for b in boxes if b["score"] >= 0.4]
    regions = reading_order(ocr_regions(image, regions, lang))
    return {"regions": regions, "text": text_of(regions), "markdown": markdown_of(regions), "tables": [], "notes": f"{len(regions)} regions"}
