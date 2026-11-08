#!/usr/bin/env python3
"""
Zyrenn's Arduino compiler (docker/arduino): arduino-cli and the AVR core behind a small HTTP server. It
makes a sketch into the program an Arduino Uno runs, as Intel HEX, which the board simulator runs in the
browser (resources/js/features/boards/breadboard/arduino). It runs nothing it compiles. The app asks it
through App\\Support\\Arduino\\Arduino.

POST /compile  JSON {sketch: the .ino's text, board: "uno" (the default) | "esp32", files: bool,
                     warnings: bool, libraries: ["Name" | "Name@version", ...]}
               -> {hex, flash, ram, ms} when it compiled for an Uno
               -> {flash, ram, ms, files?: [{offset, name, data (base64)}]} for an ESP32: its bootloader,
                  partition table, boot switch and program at their flash offsets, when asked for
               -> {errors: [{line, message}], ms} when it didn't: line is the sketch's own, 0 when the
                  compiler said it of no line of it (a library, the linker)
               -> warnings: [{line, message}] too when asked for, the sketch's own (a library's aren't
                  the sketch writer's to mend)
               -> 503 {error} while another compile is under way past BUSY_SECONDS
               Libraries beyond those in the image (#169) come from the Arduino library list, installed
               the first time they are asked for into LIBS (the tmpfs: asked for again after a restart)
GET  /libraries?q=words  -> {libraries: [{name, version, sentence}]}: the list's, by those words
GET  /usb      -> {boards: [{port, id}]}: the boards on this machine's USB (#170), when compose lets it see them
POST /usb/flash   JSON {port, board, files: [{offset, data (base64)}] | hex} -> {ok, said}: written with esptool
                  (an ESP32) or avrdude (an Uno), then reset to run
POST /usb/serial  JSON {port, send?, seconds (at most 10), baud?} -> {lines}: a line sent, then what the board
                  prints for that long
GET  /health   -> {ok, cli, core}
"""
import base64
import select
import glob
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import termios
import threading
import time

from flask import Flask, jsonify, request

PORT = int(os.environ.get("ARDUINO_PORT", "3000"))
FQBN = os.environ.get("ARDUINO_FQBN", "arduino:avr:uno")
# The boards a sketch can be compiled for: an Uno, and the classic ESP32 (a DevKit) for things (#169)
BOARDS = {"uno": FQBN, "esp32": "esp32:esp32:esp32"}
# Where each of an ESP32's files goes in its flash, as esptool writes them
ESP32_FILES = [
    (0x1000, "sketch.ino.bootloader.bin"),
    (0x8000, "sketch.ino.partitions.bin"),
    (0xE000, "boot_app0.bin"),
    (0x10000, "sketch.ino.bin"),
]
# The most a sketch may be, in bytes of its text
MOST_BYTES = int(os.environ.get("ARDUINO_MOST_BYTES", str(64 * 1024)))
# The longest one compile may take; the first after a start builds the core too. An ESP32's longer
COMPILE_SECONDS = int(os.environ.get("ARDUINO_COMPILE_SECONDS", "90"))
ESP32_SECONDS = int(os.environ.get("ARDUINO_ESP32_SECONDS", "300"))
# How long a compile waits for the one before it before it is turned away
BUSY_SECONDS = int(os.environ.get("ARDUINO_BUSY_SECONDS", "30"))
# Libraries asked for beyond the image's: arduino-cli's library list and what it installs from it, apart
# from the image's own folders (read-only to this user); its cores reached through a link
LIBS = "/tmp/libs"
LIBS_ENV = {
    **os.environ,
    "ARDUINO_DIRECTORIES_DATA": f"{LIBS}/data",
    "ARDUINO_DIRECTORIES_USER": f"{LIBS}/user",
    "ARDUINO_DIRECTORIES_DOWNLOADS": f"{LIBS}/downloads",
}
# A library as asked for: its name in the list, and a version if it matters
LIBRARY = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 _.\-]{0,79}(@[0-9][0-9A-Za-z.\-]{0,19})?$")
MOST_LIBRARIES = 8
# gcc's warnings: "<path>:<line>:<col>: warning: <message>"
WARNED = re.compile(r"^(?P<file>[^:\n]+):(?P<line>\d+):(?:\d+:)?\s*warning:\s*(?P<message>.+)$")

# A board on this machine's USB (#170): its port as Linux names it, nothing else
USB_PORT = re.compile(r"^/dev/tty(USB|ACM)[0-9]{1,2}$")
# One board's port at a time: a flash and a monitor would garble each other
USB = threading.Lock()
# Where the machine's /dev is seen: compose shows it at /host-dev (so boards plugged in later appear
# too); ports keep the machine's own names, /dev/ttyUSB0
USB_DEV = os.environ.get("ARDUINO_USB_DEV", "/dev")
MOST_LISTEN = 10

# Where an ESP32's sketch is put and built, kept between compiles (in the tmpfs: gone on a restart)
KEPT_ESP32 = "/tmp/esp32"
# One kept pair for each set of libraries a sketch uses (its #include lines and the libraries asked
# for), so moving between things doesn't start the build again; the most kept, the newest
MOST_KEPT = 6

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


def libraries_ready(asked: list) -> str:
    """Each library asked for installed (with what it needs), once; "" when all are, else what went wrong."""
    for folder in ("data", "user/libraries", "downloads"):
        os.makedirs(os.path.join(LIBS, folder), exist_ok=True)

    if not os.path.lexists(f"{LIBS}/data/packages"):
        os.symlink("/opt/arduino/data/packages", f"{LIBS}/data/packages")

    index = f"{LIBS}/data/library_index.json"

    if not os.path.exists(index) or time.time() - os.path.getmtime(index) > 86400:
        done = subprocess.run(["arduino-cli", "lib", "update-index"], capture_output=True, text=True, env=LIBS_ENV, timeout=120)

        if done.returncode != 0 and not os.path.exists(index):
            return "The Arduino library list couldn't be fetched"

    for name in asked:
        if name in INSTALLED:
            continue

        done = subprocess.run(["arduino-cli", "lib", "install", name], capture_output=True, text=True, env=LIBS_ENV, timeout=180)

        if done.returncode != 0:
            said = (done.stderr or done.stdout).strip().splitlines()
            return f"The library \"{name}\" couldn't be installed: {said[-1] if said else 'no such library'}"

        INSTALLED.add(name)

    return ""


# The libraries installed since it started, as they were asked for
INSTALLED = set()


def warned(output: str, folder: str) -> list:
    """The sketch's own warnings, each said once, by its line."""
    found = []

    for raw in output.splitlines():
        said = WARNED.match(raw.strip())

        if said and (os.path.basename(said["file"]) == "sketch.ino" or said["file"].startswith(folder)):
            item = {"line": int(said["line"]), "message": said["message"].strip()}

            if item not in found:
                found.append(item)

    return found[:50]


def kept_for(sketch: str, libraries: list) -> str:
    """The kept folder for an ESP32 sketch using these libraries, the oldest beyond MOST_KEPT let go."""
    includes = sorted({line.strip() for line in sketch.splitlines() if line.strip().startswith("#include")})
    key = hashlib.sha1("\n".join(includes + sorted(libraries)).encode("utf-8")).hexdigest()[:16]
    folder = os.path.join(KEPT_ESP32, key)
    os.makedirs(folder, exist_ok=True)
    os.utime(folder)
    others = sorted(
        (os.path.join(KEPT_ESP32, name) for name in os.listdir(KEPT_ESP32) if name != key),
        key=os.path.getmtime,
        reverse=True,
    )

    for old in others[MOST_KEPT - 1:]:
        shutil.rmtree(old, ignore_errors=True)

    return folder


def compile_sketch(sketch: str, board: str = "uno", files: bool = False, warnings: bool = False, libraries: list = None) -> dict:
    started = time.monotonic()
    libraries = libraries or []

    if libraries:
        failed = libraries_ready(libraries)

        if failed:
            return {"errors": [{"line": 0, "message": failed}], "ms": ms(started)}

    fqbn = BOARDS[board]
    seconds = ESP32_SECONDS if board == "esp32" else COMPILE_SECONDS

    with tempfile.TemporaryDirectory(prefix="sketch-") as work:
        # An ESP32's sketch and build folders are kept from one compile to the next, one pair for
        # each set of libraries (arduino-cli starts the build again when the sketch's folder or its
        # libraries change): its core and libraries are compiled once, then only what changed, ~8-25 s
        # rather than ~75. One compile at a time (ONE), so none shares them; what it made last is
        # cleared first
        kept = kept_for(sketch, libraries) if board == "esp32" else None
        folder = os.path.join(kept, "sketch") if kept else os.path.join(work, "sketch")
        build = os.path.join(kept, "build") if kept else os.path.join(work, "build")
        os.makedirs(folder, exist_ok=True)

        for name in ("sketch.ino.bin", "sketch.ino.elf", "sketch.ino.merged.bin"):
            if os.path.exists(os.path.join(build, name)):
                os.remove(os.path.join(build, name))

        with open(os.path.join(folder, "sketch.ino"), "w", encoding="utf-8") as f:
            f.write(sketch)

        try:
            done = subprocess.run(
                [
                    "arduino-cli", "compile", "--fqbn", fqbn, "--build-path", build,
                    "--jobs", "2" if board == "esp32" else "1", "--no-color",
                    *(["--warnings", "more"] if warnings else []),
                    *(["--libraries", f"{LIBS}/user/libraries"] if libraries else []),
                    folder,
                ],
                capture_output=True,
                text=True,
                timeout=seconds,
            )
        except subprocess.TimeoutExpired:
            return {"errors": [{"line": 0, "message": f"Compiling took longer than {seconds} s"}], "ms": ms(started)}

        output = done.stdout + "\n" + done.stderr
        hex_path = os.path.join(build, "sketch.ino.bin" if board == "esp32" else "sketch.ino.hex")

        if done.returncode != 0 or not os.path.exists(hex_path):
            found = errors(output, folder)

            if not found:
                # Nothing it said reads as an error: its last words, as they are
                tail = [l for l in output.replace(folder + os.sep, "").splitlines() if l.strip()][-6:]
                found = [{"line": 0, "message": "\n".join(tail) or "It did not compile"}]

            return {"errors": found, **({"warnings": warned(output, folder)} if warnings else {}), "ms": ms(started)}

        flash, ram = FLASH.search(output), RAM.search(output)

        if board == "esp32":
            return {
                "flash": int(flash[1]) if flash else None,
                "ram": int(ram[1]) if ram else None,
                "ms": ms(started),
                **({"warnings": warned(output, folder)} if warnings else {}),
                **({"files": esp32_files(build)} if files else {}),
            }

        with open(hex_path, encoding="ascii") as f:
            program = f.read()

        return {
            "hex": program,
            "flash": int(flash[1]) if flash else None,
            "ram": int(ram[1]) if ram else None,
            **({"warnings": warned(output, folder)} if warnings else {}),
            "ms": ms(started),
        }


def esp32_files(build: str) -> list:
    """An ESP32's files at their flash offsets; boot_app0 comes with the core, not the build."""
    found = []

    for offset, name in ESP32_FILES:
        path = os.path.join(build, name)

        if not os.path.exists(path):
            matches = glob.glob(f"/opt/arduino/data/packages/esp32/hardware/esp32/*/tools/partitions/{name}")
            path = matches[0] if matches else ""

        if path:
            with open(path, "rb") as f:
                found.append({"offset": offset, "name": name, "data": base64.b64encode(f.read()).decode("ascii")})

    return found


def ms(started: float) -> int:
    return int((time.monotonic() - started) * 1000)


@app.post("/compile")
def compile_route():
    given = request.get_json(silent=True) or {}
    sketch = given.get("sketch")
    board = given.get("board", "uno")

    if board not in BOARDS:
        return jsonify(error=f"\"board\" is one of {', '.join(BOARDS)}"), 422

    if not isinstance(sketch, str) or not sketch.strip():
        return jsonify(error="Send the sketch as {\"sketch\": \"...\"}"), 422

    if len(sketch.encode("utf-8")) > MOST_BYTES:
        return jsonify(error=f"A sketch can be at most {MOST_BYTES // 1024} KB"), 413

    libraries = given.get("libraries") or []

    if not isinstance(libraries, list) or len(libraries) > MOST_LIBRARIES or not all(isinstance(each, str) and LIBRARY.match(each) for each in libraries):
        return jsonify(error=f"\"libraries\" is a list of up to {MOST_LIBRARIES} names from the Arduino library list, each with @version if it matters"), 422

    if not ONE.acquire(timeout=BUSY_SECONDS):
        return jsonify(error="Another sketch is being compiled; try again in a moment"), 503

    try:
        return jsonify(compile_sketch(sketch, board, given.get("files") is True, given.get("warnings") is True, libraries))
    finally:
        ONE.release()


@app.get("/libraries")
def libraries_route():
    words = (request.args.get("q") or "").strip()

    if not words or len(words) > 60:
        return jsonify(error="Ask with ?q=, a few words"), 422

    # Under the compile lock: it may fetch the list, and install shares its folders
    if not ONE.acquire(timeout=BUSY_SECONDS):
        return jsonify(error="Another sketch is being compiled; try again in a moment"), 503

    try:
        failed = libraries_ready([])

        if failed:
            return jsonify(error=failed), 503

        done = subprocess.run(
            ["arduino-cli", "lib", "search", words, "--format", "json", "--omit-releases-details"],
            capture_output=True, text=True, env=LIBS_ENV, timeout=60,
        )
    finally:
        ONE.release()

    try:
        found = json.loads(done.stdout).get("libraries") or []
    except ValueError:
        found = []

    return jsonify(libraries=[
        {"name": each.get("name"), "version": (each.get("latest") or {}).get("version"), "sentence": (each.get("latest") or {}).get("sentence")}
        for each in found[:20]
    ])


def usb_boards() -> list:
    """The boards on this machine's USB, each with its maker's id for it where Linux gives one."""
    ids = {}

    for link in glob.glob(f"{USB_DEV}/serial/by-id/*"):
        ids[os.path.basename(os.readlink(link))] = os.path.basename(link)

    names = sorted(os.path.basename(path) for path in glob.glob(f"{USB_DEV}/ttyUSB*") + glob.glob(f"{USB_DEV}/ttyACM*"))

    return [{"port": f"/dev/{name}", "id": ids.get(name, "")} for name in names if USB_PORT.match(f"/dev/{name}")]


def usb_path(port) -> str:
    """Where a port as the machine names it is seen here; "" when it's no board's."""
    if not isinstance(port, str) or not USB_PORT.match(port):
        return ""

    path = os.path.join(USB_DEV, os.path.basename(port))

    return path if os.path.exists(path) else ""


def last_words(output: str, most: int = 8) -> str:
    return "\n".join([line for line in output.splitlines() if line.strip()][-most:])


@app.get("/usb")
def usb_route():
    return jsonify(boards=usb_boards())


@app.post("/usb/flash")
def usb_flash_route():
    given = request.get_json(silent=True) or {}
    port, board = given.get("port"), given.get("board", "esp32")

    if not usb_path(port):
        return jsonify(error="No board on that port: GET /usb lists them"), 404

    path = usb_path(port)

    if not USB.acquire(timeout=5):
        return jsonify(error="That board is busy with another flash or a listen"), 503

    try:
        with tempfile.TemporaryDirectory(prefix="flash-") as work:
            if board == "esp32":
                tool = sorted(glob.glob("/opt/arduino/data/packages/esp32/tools/esptool_py/*/esptool"))
                parts = []

                for index, file in enumerate(given.get("files") or []):
                    written = os.path.join(work, f"{index}.bin")

                    with open(written, "wb") as f:
                        f.write(base64.b64decode(file.get("data", "")))

                    parts += [hex(int(file.get("offset", 0))), written]

                if not tool or not parts:
                    return jsonify(error="Nothing to write, or no esptool here"), 422

                command = [tool[-1], "--chip", "esp32", "--port", path, "--baud", "460800",
                           "--before", "default_reset", "--after", "hard_reset", "write_flash", "-z", *parts]
            else:
                tool = sorted(glob.glob("/opt/arduino/data/packages/arduino/tools/avrdude/*/bin/avrdude"))
                program = os.path.join(work, "program.hex")

                with open(program, "w", encoding="ascii") as f:
                    f.write(given.get("hex") or "")

                if not tool or not given.get("hex"):
                    return jsonify(error="Nothing to write, or no avrdude here"), 422

                command = [tool[-1], "-C", os.path.join(os.path.dirname(tool[-1]), "avrdude.conf"), "-p", "atmega328p",
                           "-c", "arduino", "-P", path, "-b", "115200", "-D", "-U", f"flash:w:{program}:i"]

            try:
                done = subprocess.run(command, capture_output=True, text=True, timeout=180)
            except subprocess.TimeoutExpired:
                return jsonify(ok=False, said="Writing took longer than 3 minutes")

            return jsonify(ok=done.returncode == 0, said=last_words(done.stdout + "\n" + done.stderr))
    finally:
        USB.release()


def listen(port: str, send, seconds: float, baud: int) -> list:
    """A line sent to the board, then what it prints for so many seconds, as lines."""
    fd = os.open(port, os.O_RDWR | os.O_NOCTTY | os.O_NONBLOCK)

    try:
        speed = getattr(termios, f"B{baud}", termios.B115200)
        attrs = termios.tcgetattr(fd)
        attrs[0] = 0
        attrs[1] = 0
        # 8 bits, no parity; HUPCL off, so letting go doesn't reset the board
        attrs[2] = termios.CS8 | termios.CREAD | termios.CLOCAL
        attrs[3] = 0
        attrs[4] = attrs[5] = speed
        termios.tcsetattr(fd, termios.TCSANOW, attrs)
        termios.tcflush(fd, termios.TCIFLUSH)

        if send:
            os.write(fd, (send + "\n").encode("utf-8"))

        heard = b""
        until = time.monotonic() + seconds

        while time.monotonic() < until and len(heard) < 64 * 1024:
            ready, _, _ = select.select([fd], [], [], max(0.0, until - time.monotonic()))

            if ready:
                heard += os.read(fd, 4096)
    finally:
        os.close(fd)

    return [line.rstrip("\r") for line in heard.decode("utf-8", "replace").split("\n") if line.strip()]


@app.post("/usb/serial")
def usb_serial_route():
    given = request.get_json(silent=True) or {}
    port, send = given.get("port"), given.get("send")

    if not usb_path(port):
        return jsonify(error="No board on that port: GET /usb lists them"), 404

    path = usb_path(port)

    if send is not None and (not isinstance(send, str) or len(send) > 512 or "\n" in send):
        return jsonify(error="\"send\" is one line"), 422

    seconds = min(max(float(given.get("seconds") or 2), 0.2), MOST_LISTEN)

    if not USB.acquire(timeout=5):
        return jsonify(error="That board is busy with another flash or a listen"), 503

    try:
        return jsonify(lines=listen(path, send, seconds, int(given.get("baud") or 115200)))
    except OSError as problem:
        return jsonify(error=f"The port couldn't be opened: {problem.strerror}"), 503
    finally:
        USB.release()


@app.get("/health")
def health():
    return jsonify(ok=True, cli=VERSIONS.get("cli"), core=VERSIONS.get("core"), esp32=VERSIONS.get("esp32"))


VERSIONS = {}


def versions():
    try:
        cli = json.loads(subprocess.run(["arduino-cli", "version", "--json"], capture_output=True, text=True).stdout)
        VERSIONS["cli"] = cli.get("VersionString")
        cores = json.loads(subprocess.run(["arduino-cli", "core", "list", "--json"], capture_output=True, text=True).stdout)
        for core in cores.get("platforms", []):
            if core.get("id") == "arduino:avr":
                VERSIONS["core"] = core.get("installed_version")
            if core.get("id") == "esp32:esp32":
                VERSIONS["esp32"] = core.get("installed_version")
    except (OSError, ValueError):
        pass


def warm():
    """Compile an empty sketch once, so the core is built and kept before the first one asked for."""
    with ONE:
        compile_sketch("void setup() {}\nvoid loop() {}\n")

    # An ESP32's core takes a minute or more to build the first time: built now, not for the first
    # asked, with the libraries every thing's sketch uses (#169)
    if VERSIONS.get("esp32"):
        with ONE:
            compile_sketch(
                "#include <ArduinoJson.h>\n#include <ESPmDNS.h>\n#include <Preferences.h>\n#include <PubSubClient.h>\n"
                "#include <WiFi.h>\n#include <ESP32Servo.h>\n#include <DHT.h>\n#include <Wire.h>\n"
                "void setup() {}\nvoid loop() {}\n",
                "esp32",
            )


if __name__ == "__main__":
    versions()
    threading.Thread(target=warm, daemon=True).start()
    app.run(host="0.0.0.0", port=PORT, threaded=True)
