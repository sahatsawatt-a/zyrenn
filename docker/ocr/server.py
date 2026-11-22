#!/usr/bin/env python3
"""
Zyrenn's text reader (docker/ocr): Tesseract and poppler behind a small HTTP server, on the CPU. It reads
the words in a picture, and in a PDF both the text it holds (pdftotext) and what is read off its pages
(Tesseract) -- so a scanned PDF, which holds none, still gives its words. The app asks it through
App\\Support\\Ocr\\Ocr.

The Thai clean-up is AcadeSK's tools/pdf_extractor (extractor.py), as it is: a PDF's text often comes out
with Thai vowels and tone marks split off by spaces, sara am doubled, vowels displaced, or a space between
every glyph of a line placed glyph by glyph.

POST /read    multipart 'file' (a picture or a PDF), optional 'lang' (tha+eng), 'pages' (the most read)
              -> {kind, page_count, pages: [{width, height, text, confidence, words: [{text, conf, box}],
                  picture (a PDF's page, as a JPEG data URI), embedded, embedded_quality}], ms}
POST /extract -> a digital PDF taken apart: each page's own text, and the pictures it holds (#77; no OCR -- see
              the section at the end)
GET  /health  -> {ok, tesseract, languages}
"""
import base64
import io
import os
import re
import shutil
import subprocess
import tempfile
import time
import uuid

from flask import Flask, jsonify, request, send_file
from PIL import Image, ImageOps

PORT = int(os.environ.get("OCR_PORT", "3000"))
DEFAULT_LANG = os.environ.get("OCR_LANG", "tha+eng")
MOST_PAGES = int(os.environ.get("OCR_MOST_PAGES", "20"))
# A PDF page is read at 300 DPI: thin Thai marks survive it; 400 is better still and much slower
DPI = int(os.environ.get("OCR_DPI", "300"))
# The longest side a picture is read at; bigger is made smaller first
LONGEST_SIDE = 4000
# A PDF's page as shown beside its words, not as read
SHOWN_SIDE = 1400

LANG_RE = re.compile(r"^[a-z_]{3,8}(\+[a-z_]{3,8}){0,4}$")

# --- Thai clean-up, from AcadeSK's extractor.py ------------------------------------------------------
# U+FFFD (replacement) and U+E000-U+F8FF (private use) mean a font's text map is broken
_BAD_CHARS = re.compile("[�-]")
# Only the space is taken; Thai digits keep a space before them ("รัชกาลที่ ๙")
_THAI_SPACE = re.compile("(?<=[฀-๿]) (?=[฀-๏๚-๿])")
_THAI_COMBINING = re.compile("(?<=[฀-๿]) (?=[ัิ-ฺ็-๎])")
_THAI_COMBINING_POST = re.compile("(?<=[ัิ-ฺ็-๎]) (?=[฀-๿])")
# [C1 not ห][ง ญ][above vowel] -> [C1][vowel][C2]: a vowel the PDF's font put after the wrong consonant
_THAI_REORDER_FINAL = re.compile("([ก-สฬ-ฮ])([งญ])([ัิ-ื])")
_THAI_COMBINING_NEWLINE = re.compile("(?<=[฀-๿])\n[ \t]*(?=[ัิ-ฺ็-๎])")
_THAI = re.compile("[฀-๿]")


def quality(text: str) -> float:
    """How much of a PDF's text is readable: 1 when none of it is a broken glyph."""
    return 1.0 if not text else round(1.0 - len(_BAD_CHARS.findall(text)) / len(text), 4)


def _fix_char_spacing(line: str) -> str:
    """Take out the spaces pdftotext puts between glyphs placed one by one."""
    thai_words = [w for w in line.split() if _THAI.search(w)]

    if not thai_words:
        return line

    singles = sum(1 for w in thai_words if len(_THAI.findall(w)) == 1)

    return _THAI_SPACE.sub("", line) if singles / len(thai_words) > 0.3 else line


# Thai PDFs made with old Windows fonts (AngsanaUPC, CordiaUPC ...) keep their tone marks and upper vowels as
# the font's positioned glyphs in the Private Use Area, U+F700-U+F71A, which show as nothing: "ผู้" comes out
# "ผู" + U+F70B. Each is a known Thai character (Microsoft's Thai PUA). Put back (Zyrenn's, #86), only in text
# holding Thai: other fonts (Apple's) use the same points for other things. On a 2006 Royal Gazette PDF it took
# the text from 5.4% wrong to 0.5%.
THAI_PUA = {
    0xF700: "ฐ", 0xF701: "ิ", 0xF702: "ี", 0xF703: "ึ", 0xF704: "ื", 0xF705: "่", 0xF706: "้", 0xF707: "๊",
    0xF708: "๋", 0xF709: "์", 0xF70A: "่", 0xF70B: "้", 0xF70C: "๊", 0xF70D: "๋", 0xF70E: "์", 0xF70F: "ญ",
    0xF710: "ั", 0xF711: "ํ", 0xF712: "็", 0xF713: "่", 0xF714: "้", 0xF715: "๊", 0xF716: "๋", 0xF717: "์",
    0xF718: "ุ", 0xF719: "ู", 0xF71A: "ฺ",
}


def thai_pua(text: str) -> str:
    return text.translate(THAI_PUA) if _THAI.search(text) else text


def clean(raw: str) -> str:
    text = raw.replace("�", "").replace("ำ ำ", "ำ").replace("ำำ", "ำ").replace("้้", "้")
    text = _THAI_COMBINING_NEWLINE.sub("", text)
    text = _THAI_COMBINING.sub("", text)
    text = _THAI_COMBINING_POST.sub("", text)
    text = _THAI_REORDER_FINAL.sub(r"\1\3\2", text)
    text = "\n".join(_fix_char_spacing(line) for line in text.splitlines())
    text = re.sub(r"\n{3,}", "\n\n", text)

    return "\n".join(line.rstrip() for line in text.splitlines()).strip()


# --- Tesseract ---------------------------------------------------------------------------------------

def tesseract(path: str, lang: str) -> dict:
    """The words of the picture at `path`: its text, and each word with how sure it is and where."""
    with Image.open(path) as img:
        width, height = img.size

    with tempfile.TemporaryDirectory() as tmp:
        out = os.path.join(tmp, "out")
        # --oem 1: the LSTM engine alone, better on Thai than with the legacy one; txt and tsv in one pass
        run = subprocess.run(["tesseract", path, out, "-l", lang, "--oem", "1", "txt", "tsv"], capture_output=True, text=True)

        if run.returncode != 0:
            raise RuntimeError((run.stderr or "tesseract failed").strip()[-500:])

        with open(out + ".txt", encoding="utf-8") as fh:
            text = fh.read()

        words = []

        with open(out + ".tsv", encoding="utf-8") as fh:
            for row in fh.read().splitlines()[1:]:
                cols = row.split("\t")

                if len(cols) < 12 or cols[0] != "5" or not cols[11].strip():
                    continue

                conf = float(cols[10])

                if conf < 0:
                    continue

                words.append({"text": cols[11], "conf": round(conf, 1), "box": [int(cols[6]), int(cols[7]), int(cols[8]), int(cols[9])]})

    sure = [w["conf"] for w in words]

    return {
        "width": width,
        "height": height,
        "text": clean(text),
        "confidence": round(sum(sure) / len(sure), 1) if sure else None,
        "words": words,
    }


def picture(src: str, tmp: str) -> str:
    """The picture at `src` upright, small enough to read, as PNG; ValueError when it is none."""
    try:
        with Image.open(src) as img:
            img.seek(0)
            img = ImageOps.exif_transpose(img).convert("RGB")
            img.thumbnail((LONGEST_SIDE, LONGEST_SIDE))
            path = os.path.join(tmp, "picture.png")
            img.save(path)

            return path
    except (OSError, Image.DecompressionBombError) as problem:
        raise ValueError(f"Not a picture this can read: {problem}") from problem


def shown(path: str) -> str:
    """A PDF page as a JPEG data URI, to show its words over."""
    with Image.open(path) as img:
        img = img.convert("RGB")
        img.thumbnail((SHOWN_SIDE, SHOWN_SIDE))
        out = io.BytesIO()
        img.save(out, "JPEG", quality=72)

    return "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode()


def pdf_pages(path: str) -> int:
    info = subprocess.run(["pdfinfo", path], capture_output=True, text=True)
    found = re.search(r"^Pages:\s+(\d+)", info.stdout, re.M)

    if info.returncode != 0 or not found:
        raise ValueError("Not a PDF this can read")

    return int(found.group(1))


def pdf_text(path: str, page: int) -> str:
    run = subprocess.run(["pdftotext", "-enc", "UTF-8", "-layout", "-f", str(page), "-l", str(page), path, "-"], capture_output=True)

    return run.stdout.decode("utf-8", errors="replace")


# --- HTTP --------------------------------------------------------------------------------------------

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 100 * 1024 * 1024


@app.get("/health")
def health():
    langs = subprocess.run(["tesseract", "--list-langs"], capture_output=True, text=True).stdout.splitlines()[1:]
    version = subprocess.run(["tesseract", "--version"], capture_output=True, text=True).stdout.splitlines()

    return jsonify(ok=True, tesseract=version[0] if version else None, languages=langs)


@app.post("/read")
def read():
    if "file" not in request.files:
        return jsonify(error="No file"), 400

    lang = (request.form.get("lang") or DEFAULT_LANG).strip()

    if not LANG_RE.match(lang):
        return jsonify(error="Languages are Tesseract's codes joined by +, like tha+eng"), 422

    most = max(1, min(MOST_PAGES, int(request.form.get("pages") or MOST_PAGES)))
    started = time.monotonic()

    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "in")
        request.files["file"].save(src)

        with open(src, "rb") as fh:
            is_pdf = fh.read(5) == b"%PDF-"

        try:
            if not is_pdf:
                pages = [tesseract(picture(src, tmp), lang)]
                count = 1
            else:
                count = pdf_pages(src)
                pages = []

                for page in range(1, min(count, most) + 1):
                    prefix = os.path.join(tmp, f"page-{page}")
                    subprocess.run(["pdftoppm", "-png", "-r", str(DPI), "-f", str(page), "-l", str(page), "-singlefile", src, prefix], capture_output=True)
                    held = pdf_text(src, page)
                    read_off = tesseract(prefix + ".png", lang)
                    read_off.update(picture=shown(prefix + ".png"), embedded=clean(thai_pua(held)), embedded_quality=quality(thai_pua(held).strip()))
                    pages.append(read_off)
        except ValueError as problem:
            return jsonify(error=str(problem)), 422
        except RuntimeError as problem:
            return jsonify(error=str(problem)), 500

    return jsonify(kind="pdf" if is_pdf else "image", lang=lang, page_count=count, pages=pages, ms=round((time.monotonic() - started) * 1000))


# --- A digital PDF taken apart (#77): its own text and the pictures it holds --------------------------------
#
# POST   /extract                    multipart 'file' (a PDF)
#                                    -> {id, page_count, kind (digital|scanned|mixed|empty),
#                                        pages: [{kind: text|empty|scan|ocr-layer, text}],
#                                        pictures: [{page, width, height, ext}], ms}
# GET    /extracts/<id>/pictures/<n> the n-th picture held in the PDF (from 0), as it was put in
# DELETE /extracts/<id>              its work let go of, once the app has taken the pictures
#
# Only what was made digitally: no page is read by OCR here (that is left to the Lab). Each way was measured
# against checked answers on 59 PDFs from Chrome and LibreOffice in five Thai fonts, English, and a real 2006
# Gazette (~/zyrenn-lab-work/pdf-extract, note "PDF extraction: what was measured"):
# - Text: PyMuPDF in the order the PDF holds it, with Thai a font kept as private glyphs put back -- 0.16% of
#   characters wrong, where pdftotext with AcadeSK's clean-up got 7.0%, sorting by position 6.7%, pypdfium2 2.6%
#   and pdfplumber 14%. The clean-up made nothing better, and spacing a little worse, so it is not used.
# - Each page judged alone (42 of 42 right; a whole-document guess, AcadeSK's, 16): words of its own; empty; a
#   scan (a picture, or words turned into shapes, with no text); or a scan with an earlier OCR's words hidden
#   in it, which are not taken as the page's own.
# - Pictures: each one's own bytes when a browser shows them as they are (JPEG, PNG in RGB or grey) -- exact,
#   and smallest; otherwise (CMYK, other colours, a soft mask) decoded once to PNG with its transparency kept.
#   Re-saving all as JPEG (AcadeSK) lost transparency and quality; pdfimages lost transparency too.

EXTRACTS = os.environ.get("OCR_EXTRACTS", "/tmp/extracts")
# Pictures held in a PDF: smaller than this on a side are rules and dots, not pictures
PICTURE_SMALLEST = 60
PICTURES_MOST = 300
_EXTRACT_ID = re.compile(r"[0-9a-f]{32}")


def page_kind(page, text: str) -> str:
    """What a page is, from what it holds: its own words, nothing, a scan, or a scan with an OCR layer."""
    import pymupdf

    letters = len(re.sub(r"\s", "", text))
    covered = min(1.0, sum(abs(pymupdf.Rect(i["bbox"]) & page.rect) for i in page.get_image_info()) / abs(page.rect))

    if letters == 0:
        # Nothing at all; or a picture, or words drawn as shapes, with no text to take
        return "empty" if covered < 0.05 and len(page.get_drawings()) < 50 else "scan"

    spans = page.get_texttrace()
    hidden = sum(len(s["chars"]) for s in spans if s.get("type") == 3)

    if hidden >= 0.5 * max(1, sum(len(s["chars"]) for s in spans)):
        return "ocr-layer"

    if covered >= 0.9:
        # One picture over the whole page: a scan, with an OCR layer drawn behind it when it has many words
        return "ocr-layer" if letters >= 50 else "scan"

    return "text" if quality(text.strip()) >= 0.85 else "scan"


def held_pictures(doc, folder: str) -> list[dict]:
    import pymupdf

    os.makedirs(folder, exist_ok=True)
    masks = {info[1] for page in doc for info in page.get_images(full=True) if info[1]}
    seen, found = set(), []

    for page in doc:
        for info in page.get_images(full=True):
            xref, smask = info[0], info[1]

            if xref in seen or xref in masks or len(found) >= PICTURES_MOST:
                continue

            seen.add(xref)

            try:
                got = doc.extract_image(xref)

                if not got or min(got["width"], got["height"]) < PICTURE_SMALLEST:
                    continue

                ext = got["ext"].replace("jpeg", "jpg")

                if ext in ("jpg", "png") and got.get("colorspace", 3) in (1, 3) and not smask:
                    with open(os.path.join(folder, f"{len(found)}.{ext}"), "wb") as fh:
                        fh.write(got["image"])
                else:
                    pix = pymupdf.Pixmap(doc, xref)

                    if pix.n - pix.alpha > 3:
                        pix = pymupdf.Pixmap(pymupdf.csRGB, pix)

                    if smask:
                        pix = pymupdf.Pixmap(pix, pymupdf.Pixmap(doc, smask))

                    ext = "png"
                    pix.save(os.path.join(folder, f"{len(found)}.png"))

                found.append({"page": page.number + 1, "width": got["width"], "height": got["height"], "ext": ext})
            except Exception:  # noqa: BLE001 -- a picture MuPDF can't decode is left out
                continue

    return found


def extract_dir(extract_id: str) -> str:
    if not _EXTRACT_ID.fullmatch(extract_id):
        raise ValueError("No such extract")

    return os.path.join(EXTRACTS, extract_id)


def sweep_extracts() -> None:
    """Extracts the app never came back for, let go of after an hour."""
    if not os.path.isdir(EXTRACTS):
        return

    for name in os.listdir(EXTRACTS):
        path = os.path.join(EXTRACTS, name)

        if time.time() - os.path.getmtime(path) > 3600:
            shutil.rmtree(path, ignore_errors=True)


@app.post("/extract")
def extract():
    import pymupdf

    if "file" not in request.files:
        return jsonify(error="No file"), 400

    sweep_extracts()
    started = time.monotonic()
    extract_id = uuid.uuid4().hex
    work = extract_dir(extract_id)
    os.makedirs(work)
    src = os.path.join(work, "in.pdf")
    request.files["file"].save(src)

    try:
        with open(src, "rb") as fh:
            if fh.read(5) != b"%PDF-":
                raise ValueError("Not a PDF")

        try:
            doc = pymupdf.open(src)
        except Exception as problem:  # noqa: BLE001
            raise ValueError(f"Not a PDF this can read: {problem}") from problem

        if doc.needs_pass:
            raise ValueError("The PDF is locked with a password")

        with doc:
            pages = []

            for page in doc:
                text = thai_pua(page.get_text())
                kind = page_kind(page, text)
                pages.append({"kind": kind, "text": text.strip() if kind == "text" else ""})

            pictures = held_pictures(doc, os.path.join(work, "pictures"))
            count = len(doc)

        os.remove(src)
    except ValueError as problem:
        shutil.rmtree(work, ignore_errors=True)
        return jsonify(error=str(problem)), 422
    except Exception as problem:  # noqa: BLE001 -- said back, the work let go of
        shutil.rmtree(work, ignore_errors=True)
        return jsonify(error=str(problem)[-500:]), 500

    kinds = {p["kind"] for p in pages} - {"empty"}
    kind = "empty" if not kinds else "digital" if kinds == {"text"} else "mixed" if "text" in kinds else "scanned"

    return jsonify(id=extract_id, page_count=count, kind=kind, pages=pages, pictures=pictures,
                   ms=round((time.monotonic() - started) * 1000))


@app.get("/extracts/<extract_id>/pictures/<int:n>")
def extract_picture(extract_id: str, n: int):
    try:
        folder = os.path.join(extract_dir(extract_id), "pictures")
    except ValueError:
        return jsonify(error="No such extract"), 404

    for ext, mime in (("jpg", "image/jpeg"), ("png", "image/png")):
        path = os.path.join(folder, f"{n}.{ext}")

        if os.path.isfile(path):
            return send_file(path, mimetype=mime)

    return jsonify(error="No such picture"), 404


@app.delete("/extracts/<extract_id>")
def extract_forget(extract_id: str):
    try:
        shutil.rmtree(extract_dir(extract_id), ignore_errors=True)
    except ValueError:
        return jsonify(error="No such extract"), 404

    return "", 204


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=PORT, threaded=True)
