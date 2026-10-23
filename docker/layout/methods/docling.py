"""Docling (IBM): a whole pipeline -- its layout model, reading order, TableFormer for tables, OCR by Tesseract
(tha+eng) over the whole page -- into Markdown."""
import re

from methods import kind, text_of

NAME = "Docling"
ABOUT = "IBM's Docling: layout, order, TableFormer tables, Tesseract text, to Markdown."
_conv = None


def converter():
    global _conv
    if _conv is None:
        from docling.datamodel.base_models import InputFormat
        from docling.datamodel.pipeline_options import PdfPipelineOptions, TesseractCliOcrOptions
        from docling.document_converter import DocumentConverter, ImageFormatOption, PdfFormatOption
        opts = PdfPipelineOptions(do_ocr=True, do_table_structure=True,
                                  ocr_options=TesseractCliOcrOptions(lang=["tha", "eng"], force_full_page_ocr=True))
        _conv = DocumentConverter(format_options={InputFormat.IMAGE: ImageFormatOption(pipeline_options=opts),
                                                  InputFormat.PDF: PdfFormatOption(pipeline_options=opts)})
    return _conv


def read(image, pdf=None, lang="tha+eng"):
    from PIL import Image
    doc = converter().convert(image).document
    md = doc.export_to_markdown()
    w, h = Image.open(image).size
    page = doc.pages[min(doc.pages)]
    sx, sy = w / page.size.width, h / page.size.height
    regions = []
    for i, (item, _) in enumerate(doc.iterate_items()):
        if not getattr(item, "prov", None):
            continue
        b = item.prov[0].bbox.to_top_left_origin(page.size.height)
        r = {"kind": kind(getattr(item.label, "value", item.label)), "label": str(getattr(item.label, "value", item.label)),
             "box": [b.l * sx, b.t * sy, b.r * sx, b.b * sy], "text": getattr(item, "text", "") or "", "order": i}
        if r["kind"] == "table":
            r["html"] = item.export_to_html(doc=doc)
            r["text"] = re.sub(r"<[^>]+>", " ", r["html"])
        regions.append(r)
    return {"regions": regions, "text": text_of(regions), "markdown": md, "tables": [r["html"] for r in regions if r.get("html")],
            "notes": "Tesseract tha+eng, TableFormer"}
