"""Ways of reading a document page (#86), each on its own, all answering the same shape:

    {"regions": [{"kind", "box": [x0, y0, x1, y1] in the picture's pixels, "text", "order"}],
     "text": the page's words in reading order, "markdown": the same with headings and tables, or "",
     "tables": [HTML of each table], "notes": what it did, in a few words}

A method is a module here with NAME, ABOUT and read(image, pdf=None, lang="tha+eng"). Which ones run depends
on the Python environment it runs in (each heavy one has its own, see docker/layout/Dockerfile); the test run
(docker/layout/run.py) and the service (docker/layout/server.py) call them the same way.

Kinds are one list for all: title, text, list, table, figure, formula, caption, header, footer, form.
"""
import importlib
import re
import subprocess
import tempfile
import os

KINDS = ("title", "text", "list", "table", "figure", "formula", "caption", "header", "footer", "form")

# Every method's own words for a region, to the one list
KIND_OF = {
    "doc_title": "title", "paragraph_title": "title", "title": "title", "section-header": "title", "section_header": "title",
    "page-header": "header", "page_header": "header", "header": "header", "header_image": "header",
    "page-footer": "footer", "page_footer": "footer", "footer": "footer", "footer_image": "footer", "number": "footer",
    "page_number": "footer", "footnote": "footer", "aside_text": "text",
    "text": "text", "plain text": "text", "plain_text": "text", "abstract": "text", "content": "text", "reference": "text",
    "reference_content": "text", "algorithm": "text", "code": "text", "vertical_text": "text", "seal": "figure",
    "list": "list", "list-item": "list", "list_item": "list",
    "table": "table", "figure": "figure", "image": "figure", "picture": "figure", "chart": "figure",
    "formula": "formula", "isolate_formula": "formula", "display_formula": "formula", "inline_formula": "formula", "equation": "formula",
    "caption": "caption", "figure_title": "caption", "table_title": "caption", "chart_title": "caption",
    "figure_caption": "caption", "table_caption": "caption", "table_footnote": "caption", "formula_caption": "caption",
    "image_caption": "caption", "image_footnote": "caption", "table_body": "table", "image_body": "figure",
    "form": "form", "key_value_region": "form", "checkbox-selected": "form", "checkbox-unselected": "form",
    "document_index": "text", "abandon": "footer",
}

NAMES = ("tesseract", "pdftext", "pp_layout", "yolo_layout", "docling_layout", "docling", "ppstructure", "mineru", "typhoon")


def kind(word: str) -> str:
    return KIND_OF.get(str(word).strip().lower().replace(" ", "_"), KIND_OF.get(str(word).strip().lower(), "text"))


def load(name: str):
    return importlib.import_module(f"methods.{name}")


# --- Tesseract, shared: the page on its own, or each region a layout model found -------------------------

def tesseract_tsv(image, lang="tha+eng", psm=3, extra=()):
    """Tesseract's words with where they are: [{block, par, line, word, box, conf, text}]."""
    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "out")
        run = subprocess.run(["tesseract", image, out, "-l", lang, "--oem", "1", "--psm", str(psm), *extra, "tsv"],
                             capture_output=True, text=True)
        if run.returncode != 0:
            raise RuntimeError(run.stderr.strip()[-300:])
        lines = open(out + ".tsv", encoding="utf-8", errors="replace").read().splitlines()[1:]
    words = []
    for line in lines:
        f = line.split("\t")
        if len(f) < 12 or f[0] != "5" or not f[11].strip():
            continue
        x, y, w, h = map(int, f[6:10])
        words.append({"block": int(f[2]), "par": int(f[3]), "line": int(f[4]), "word": int(f[5]),
                      "box": [x, y, x + w, y + h], "conf": float(f[10]), "text": f[11]})
    return words


def join_words(words) -> str:
    """Words back into lines: Thai has no spaces between words, so a space only where Tesseract left one
    between two words that are not both Thai."""
    out, last = [], None
    for w in words:
        key = (w["block"], w["par"], w["line"])
        if last is not None and key != last:
            out.append("\n")
        elif last is not None:
            a, b = out[-1][-1:] if out else "", w["text"][:1]
            out.append("" if (THAI.match(a) and THAI.match(b)) else " ")
        out.append(w["text"])
        last = key
    return "".join(out).strip()


THAI = re.compile("[฀-๿]")


def ocr_regions(image_path, regions, lang="tha+eng"):
    """Fill each region's text from one Tesseract pass over the whole page: each word goes to the smallest
    region its middle falls in. Reading each region cut out of the page brought back junk -- the edges of the
    line above (or of Thai marks above and below the box) read as a line of their own -- and took a pass each."""
    words = tesseract_tsv(image_path, lang, psm=3)
    area = lambda b: (b[2] - b[0]) * (b[3] - b[1])
    held = {i: [] for i in range(len(regions))}
    for w in words:
        cx, cy = (w["box"][0] + w["box"][2]) / 2, (w["box"][1] + w["box"][3]) / 2
        inside = [i for i, r in enumerate(regions) if r["box"][0] <= cx <= r["box"][2] and r["box"][1] <= cy <= r["box"][3]]
        if inside:
            held[min(inside, key=lambda i: area(regions[i]["box"]))].append(w)
    for i, r in enumerate(regions):
        r["text"] = join_words(held[i])
    return regions


def reading_order(regions):
    """Regions top to bottom, and in columns: a region is read before another when it ends above it, or sits
    left of it and they share rows. A simple order for detectors that give none."""
    rs = sorted(regions, key=lambda r: (r["box"][1], r["box"][0]))
    if not rs:
        return rs
    width = max(r["box"][2] for r in rs) or 1
    # Two columns when most text regions are narrower than half the page and sit on either side of the middle
    narrow = [r for r in rs if r["kind"] in ("text", "title", "list") and (r["box"][2] - r["box"][0]) < width * 0.55]
    if len(narrow) >= 4:
        mid = width / 2
        full = [r for r in rs if r not in narrow]
        left = [r for r in narrow if (r["box"][0] + r["box"][2]) / 2 < mid]
        right = [r for r in narrow if r not in left]
        top = min([r["box"][1] for r in narrow] or [0])
        above = [r for r in full if r["box"][3] <= top]
        below = [r for r in full if r not in above]
        rs = above + left + right + sorted(below, key=lambda r: r["box"][1])
    for i, r in enumerate(rs):
        r["order"] = i
    return rs


def text_of(regions) -> str:
    return "\n".join(r.get("text", "") for r in regions if r["kind"] not in ("figure", "header", "footer") and r.get("text"))


def markdown_of(regions) -> str:
    out = []
    for r in regions:
        t = r.get("text", "")
        if r["kind"] == "title" and t:
            out.append("## " + t.replace("\n", " "))
        elif r["kind"] == "table" and r.get("html"):
            out.append(r["html"])
        elif r["kind"] == "figure":
            out.append("<figure></figure>")
        elif r["kind"] not in ("header", "footer") and t:
            out.append(t)
    return "\n\n".join(out)
