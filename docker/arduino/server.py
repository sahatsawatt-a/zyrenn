#!/usr/bin/env python3
"""
Zyrenn's Arduino compiler (docker/arduino): arduino-cli and the AVR core behind a small HTTP server. It
makes a sketch into the program an Arduino Uno runs, as Intel HEX, which the board simulator runs in the
browser (resources/js/features/boards/breadboard/arduino). It runs nothing it compiles. The app asks it
through App\\Support\\Arduino\\Arduino.

POST /compile  JSON {sketch: the .ino's text}
               -> {hex, flash, ram, ms} when it compiled
               -> {errors: [{line, message}], ms} when it didn't: line is the sketch's own, 0 when the
                  compiler said it of no line of it (a library, the linker)
               -> 503 {error} while another compile is under way past BUSY_SECONDS
GET  /health   -> {ok, cli, core}
"""
import json
import os
import re
import subprocess
import tempfile
import threading
import time

from flask import Flask, jsonify, request

PORT = int(os.environ.get("ARDUINO_PORT", "3000"))
FQBN = os.environ.get("ARDUINO_FQBN", "arduino:avr:uno")
# The most a sketch may be, in bytes of its text
MOST_BYTES = int(os.environ.get("ARDUINO_MOST_BYTES", str(64 * 1024)))
# The longest one compile may take; the first after a start builds the core too
COMPILE_SECONDS = int(os.environ.get("ARDUINO_COMPILE_SECONDS", "90"))
# How long a compile waits for the one before it before it is turned away
BUSY_SECONDS = int(os.environ.get("ARDUINO_BUSY_SECONDS", "30"))

app = Flask(__name__)
# One compile at a time: avr-gcc on a small machine that runs much else
ONE = threading.Lock()

# gcc's own words: "<path>:<line>:<col>: error: <message>", "fatal error" too
SAID = re.compile(r"^(?P<file>[^:\n]+):(?P<line>\d+):(?:\d+:)?\s*(?:fatal )?error:\s*(?P<message>.+)$")
# The linker's, which name no line: "...: undefined reference to `foo()'"
LINKER = re.compile(r"(undefined reference to .+|multiple definition of .+)$")
# Sizes as arduino-cli reports them
FLASH = re.compile(r"Sketch uses (\d+) bytes")
RAM = re.compile(r"Global variables use (\d+) bytes")


def errors(output: str, sketch_dir: str) -> list:
    """What went wrong, each said once, by the sketch's own line where it has one."""
    found = []
    seen = set()

    for raw in output.splitlines():
        line = raw.strip()
        said = SAID.match(line)

        if said:
            mine = os.path.basename(said["file"]) == "sketch.ino" or said["file"].startswith(sketch_dir)
            number = int(said["line"]) if mine else 0
            message = said["message"].strip()

            if not mine:
                message = f"{os.path.basename(said['file'])}:{said['line']}: {message}"
        else:
            linked = LINKER.search(line)

            if not linked:
                continue

            number, message = 0, linked[1].replace("`", "'")

        if (number, message) not in seen:
            seen.add((number, message))
            found.append({"line": number, "message": message})

    return found


def compile_sketch(sketch: str) -> dict:
    started = time.monotonic()

    with tempfile.TemporaryDirectory(prefix="sketch-") as work:
        folder = os.path.join(work, "sketch")
        build = os.path.join(work, "build")
        os.makedirs(folder)

        with open(os.path.join(folder, "sketch.ino"), "w", encoding="utf-8") as f:
            f.write(sketch)

        try:
            done = subprocess.run(
                ["arduino-cli", "compile", "--fqbn", FQBN, "--build-path", build, "--jobs", "1", "--no-color", folder],
                capture_output=True,
                text=True,
                timeout=COMPILE_SECONDS,
            )
        except subprocess.TimeoutExpired:
            return {"errors": [{"line": 0, "message": f"Compiling took longer than {COMPILE_SECONDS} s"}], "ms": ms(started)}

        output = done.stdout + "\n" + done.stderr
        hex_path = os.path.join(build, "sketch.ino.hex")

        if done.returncode != 0 or not os.path.exists(hex_path):
            found = errors(output, folder)

            if not found:
                # Nothing it said reads as an error: its last words, as they are
                tail = [l for l in output.replace(folder + os.sep, "").splitlines() if l.strip()][-6:]
                found = [{"line": 0, "message": "\n".join(tail) or "It did not compile"}]

            return {"errors": found, "ms": ms(started)}

        with open(hex_path, encoding="ascii") as f:
            program = f.read()

        flash, ram = FLASH.search(output), RAM.search(output)

        return {
            "hex": program,
            "flash": int(flash[1]) if flash else None,
            "ram": int(ram[1]) if ram else None,
            "ms": ms(started),
        }


def ms(started: float) -> int:
    return int((time.monotonic() - started) * 1000)


@app.post("/compile")
def compile_route():
    given = request.get_json(silent=True) or {}
    sketch = given.get("sketch")

    if not isinstance(sketch, str) or not sketch.strip():
        return jsonify(error="Send the sketch as {\"sketch\": \"...\"}"), 422

    if len(sketch.encode("utf-8")) > MOST_BYTES:
        return jsonify(error=f"A sketch can be at most {MOST_BYTES // 1024} KB"), 413

    if not ONE.acquire(timeout=BUSY_SECONDS):
        return jsonify(error="Another sketch is being compiled; try again in a moment"), 503

    try:
        return jsonify(compile_sketch(sketch))
    finally:
        ONE.release()


@app.get("/health")
def health():
    return jsonify(ok=True, cli=VERSIONS.get("cli"), core=VERSIONS.get("core"))


VERSIONS = {}


def versions():
    try:
        cli = json.loads(subprocess.run(["arduino-cli", "version", "--json"], capture_output=True, text=True).stdout)
        VERSIONS["cli"] = cli.get("VersionString")
        cores = json.loads(subprocess.run(["arduino-cli", "core", "list", "--json"], capture_output=True, text=True).stdout)
        for core in cores.get("platforms", []):
            if core.get("id") == "arduino:avr":
                VERSIONS["core"] = core.get("installed_version")
    except (OSError, ValueError):
        pass


def warm():
    """Compile an empty sketch once, so the core is built and kept before the first one asked for."""
    with ONE:
        compile_sketch("void setup() {}\nvoid loop() {}\n")


if __name__ == "__main__":
    versions()
    threading.Thread(target=warm, daemon=True).start()
    app.run(host="0.0.0.0", port=PORT, threaded=True)
