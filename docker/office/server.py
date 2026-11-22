#!/usr/bin/env python3
"""
Zyrenn's office converter (docker/office): LibreOffice Calc run headless, one file at a time, behind a small
HTTP server. The app sends a spreadsheet's bytes and gets the made file back in the answer
(App\\Support\\Spreadsheet\\Office); it never fetches anything.

POST /convert  multipart 'file' (its name says what it is: .numbers, .xlsb, .ods, .xlsx ...), 'to' (xlsx | ods)
               -> the file made, or {error} with 422
GET  /health   -> {ok}
"""
import os
import shutil
import subprocess
import tempfile
import threading

from flask import Flask, jsonify, request, send_file

PORT = int(os.environ.get("OFFICE_PORT", "3000"))
# A big book takes LibreOffice a while; past this it is stopped
TIMEOUT = int(os.environ.get("OFFICE_TIMEOUT", "100"))
# What it may be made into, and LibreOffice's filter for each
TARGETS = {"xlsx": "xlsx:Calc MS Excel 2007 XML", "ods": "ods:calc8"}
# What it may be made from: spreadsheets only, by their names' endings
SOURCES = {"numbers", "xlsb", "xlsx", "xlsm", "xls", "ods", "fods", "sxc", "stc", "wk1", "wks", "123", "wb2", "sdc",
           "dif", "et", "uos", "csv"}

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 200 * 1024 * 1024
# One LibreOffice at a time: it is big, and the machine runs much else
one_at_a_time = threading.Lock()


@app.get("/health")
def health():
    return jsonify(ok=shutil.which("soffice") is not None)


@app.post("/convert")
def convert():
    upload = request.files.get("file")
    to = request.form.get("to", "xlsx")

    if upload is None or to not in TARGETS:
        return jsonify(error="Send a file, and 'to' as xlsx or ods."), 422

    name = os.path.basename(upload.filename or "")
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""

    if ext not in SOURCES:
        return jsonify(error=f"“.{ext}” isn’t a spreadsheet this makes over."), 422

    work = tempfile.mkdtemp(prefix="office-")

    try:
        source = os.path.join(work, f"book.{ext}")
        upload.save(source)
        out = os.path.join(work, "out")
        os.mkdir(out)

        with one_at_a_time:
            done = subprocess.run(
                ["soffice", "--headless", "--norestore", "--nolockcheck",
                 f"-env:UserInstallation=file://{work}/profile",
                 "--convert-to", TARGETS[to], "--outdir", out, source],
                capture_output=True, timeout=TIMEOUT,
            )

        made = os.path.join(out, f"book.{to}")

        if done.returncode != 0 or not os.path.exists(made):
            said = (done.stderr or done.stdout).decode("utf-8", "replace").strip()[-300:]

            return jsonify(error="LibreOffice couldn’t read it" + (f": {said}" if said else ".")), 422

        with open(made, "rb") as file:
            body = file.read()

        response = app.response_class(body, mimetype="application/octet-stream")
        response.headers["Content-Disposition"] = f'attachment; filename="book.{to}"'

        return response
    except subprocess.TimeoutExpired:
        return jsonify(error="It took LibreOffice too long."), 422
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=PORT, threaded=True)
