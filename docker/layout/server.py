#!/usr/bin/env python3
"""
Zyrenn's document reader (docker/layout, #86): each way of reading a page's layout, on its own, behind a small
HTTP server -- the same modules (methods/) the test run measured. The app asks it through
App\\Support\\Layout\\Layout, for the Lab's Documents tab.

  GET  /health   -> {ok, methods: [{key, name, about, variants}]}
  POST /read     multipart 'file' (a picture, or a PDF: its first page), 'method' (a key from /health),
                 optional 'variant', 'lang' (tha+eng)
                 -> {regions: [{kind, box, text, order}], text, markdown, tables, notes, ms, width, height,
                     picture (a PDF's page as drawn, a JPEG data URI; null for a picture)}

One reading at a time: the GPU holds one model. A model let go of after IDLE seconds unused, so the card is
free for Whisper and DINO the rest of the time.
"""
import gc
import importlib
import os
import subprocess
import sys
import tempfile
import threading
import time

from flask import Flask, jsonify, request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import methods  # noqa: E402

PORT = int(os.environ.get("LAYOUT_PORT", "3000"))
IDLE = int(os.environ.get("LAYOUT_IDLE_SECONDS", "120"))
MAX_MB = int(os.environ.get("LAYOUT_MAX_MB", "50"))
# Which methods this image holds (each heavy one needs its own Python packages)
OFFERED = [m.strip() for m in os.environ.get("LAYOUT_METHODS", "tesseract,pdftext,pp_layout,ppstructure,typhoon").split(",") if m.strip()]

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_MB * 1024 * 1024
lock = threading.Lock()
last_used = {"at": time.monotonic()}


def offered():
    out = []
    for key in OFFERED:
        try:
            mod = importlib.import_module(f"methods.{key}")
        except Exception as e:  # a method this image cannot hold
            print(f"[layout] {key} not offered: {e}", flush=True)
            continue
        out.append({"key": key, "name": mod.NAME, "about": mod.ABOUT, "variants": list(getattr(mod, "VARIANTS", []))})
    return out


def let_go():
    """Every loaded model dropped, and the GPU's memory handed back."""
    for key in OFFERED:
        mod = sys.modules.get(f"methods.{key}")
        if mod is None:
            continue
        for name in ("_model", "_pipes", "_conv"):
            if hasattr(mod, name):
                setattr(mod, name, {} if name == "_pipes" else None)
    gc.collect()
    try:
        import paddle
        paddle.device.cuda.empty_cache()
    except Exception:
        pass
    try:
        import torch
        torch.cuda.empty_cache()
    except Exception:
        pass


def watch():
    while True:
        time.sleep(15)
        if time.monotonic() - last_used["at"] > IDLE and lock.acquire(blocking=False):
            try:
                let_go()
            finally:
                lock.release()


@app.get("/health")
def health():
    return jsonify(ok=True, methods=offered())


@app.post("/read")
def read():
    key = request.form.get("method", "")
    if key not in OFFERED or "file" not in request.files:
        return jsonify(error="a file and one of the offered methods, please"), 400
    variant = request.form.get("variant") or None
    lang = request.form.get("lang") or "tha+eng"
    if lang not in ("tha+eng", "eng+tha", "tha", "eng"):
        return jsonify(error="lang is tha+eng, eng+tha, tha or eng"), 400

    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "in")
        request.files["file"].save(src)
        with open(src, "rb") as fh:
            is_pdf = fh.read(5) == b"%PDF-"
        if not is_pdf:
            # PaddleX and YOLO tell a picture by its name's ending, so the upload gets the one its content says
            from PIL import Image
            try:
                with Image.open(src) as probe:
                    ending = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp", "TIFF": ".tif", "BMP": ".bmp"}.get(probe.format, ".png")
            except Exception:
                return jsonify(error="that file is neither a PDF nor a picture"), 422
            os.rename(src, src + ending)
            src += ending
        pdf = src if is_pdf else None
        image = src
        if is_pdf:  # the first page, drawn at 200 DPI, for the methods that read a picture
            subprocess.run(["pdftoppm", "-png", "-r", "200", "-f", "1", "-l", "1", "-singlefile", src, os.path.join(tmp, "page")], capture_output=True)
            image = os.path.join(tmp, "page.png")
            if not os.path.exists(image):
                return jsonify(error="that PDF could not be drawn"), 422
        from PIL import Image
        with Image.open(image) as img:
            width, height = img.size
            # A PDF's page as drawn, for the boxes to be shown over it (a picture the asker has already)
            shown = None
            if is_pdf:
                import base64
                import io
                small = img.convert("RGB")
                small.thumbnail((1400, 1400))
                buf = io.BytesIO()
                small.save(buf, "JPEG", quality=80)
                shown = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()

        with lock:
            last_used["at"] = time.monotonic()
            # Another method's model is let go of first: the 6 GB card holds Typhoon (5 GB) or PP-Structure, not both
            if last_used.get("key") not in (None, key):
                let_go()
            last_used["key"] = key
            try:
                mod = methods.load(key)
                started = time.monotonic()
                got = mod.read(image, pdf, lang, **({"variant": variant} if variant else {}))
                got["ms"] = round((time.monotonic() - started) * 1000)
            except Exception as e:
                return jsonify(error=f"{type(e).__name__}: {e}"[-500:]), 500
            finally:
                last_used["at"] = time.monotonic()
    if "skip" in got:
        return jsonify(error=got["skip"]), 422
    return jsonify({**got, "width": width, "height": height, "picture": shown})


if __name__ == "__main__":
    threading.Thread(target=watch, daemon=True).start()
    print(f"[layout] methods={','.join(m['key'] for m in offered())}", flush=True)
    app.run(host="0.0.0.0", port=PORT, threaded=True)
