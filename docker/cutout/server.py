#!/usr/bin/env python3
"""
The cut-out model (docker/cutout): BiRefNet general, which says of each pixel of
a photo how much it belongs to what the photo is of -- the person, the thing --
and not to what is behind. The photo editor hides the rest by a mask
(App\\Support\\Cutout\\Cutout asks it).

POST /cutout   a picture's bytes -> a grey PNG of the same size: white kept, black not
GET  /healthz  the model, and whether it is on the card now

It needs 5.2 GB of the card, more than is ever free beside another model at
work. So it runs in a process of its own, begun when asked and ended after
CUTOUT_IDLE_SECONDS unasked, which gives everything back; and when there is no
room, or a picture is being done, it says it is busy at once (503, "busy") for
the page to ask again, rather than hold the asker or fall back to the CPU.
"""

import io
import json
import multiprocessing
import os
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MODEL = os.environ.get("CUTOUT_MODEL", "/opt/models/birefnet-general.onnx")
IDLE = float(os.environ.get("CUTOUT_IDLE_SECONDS", "30"))
# What has to be free on the card to begin, in MB: 5201 was the most it took (2026-12-03)
NEEDS = int(os.environ.get("CUTOUT_NEEDS_MB", "5300"))
# The longest one picture may take, the model read in first
LONGEST = 90
MOST_BYTES = 12 * 1024 * 1024
MOST_PIXELS = 24_000_000


class Busy(Exception):
    """Not now: the card is taken, or a picture is being done."""


class Unreadable(Exception):
    """What was sent is no picture."""


# ---- the model, in a process of its own


def work(pipe):
    """Reads the model in, then does each picture it is handed until it is ended."""
    import numpy as np
    import onnxruntime as ort
    from PIL import Image

    Image.MAX_IMAGE_PIXELS = MOST_PIXELS
    ort.set_default_logger_severity(3)  # its warnings that saving memory is slower, a line a step
    options = ort.SessionOptions()
    options.log_severity_level = 4
    options.intra_op_num_threads = 2
    # All of these to fit 6 GB: without them the last step is 500 MB short
    options.enable_mem_pattern = False
    card = (
        "CUDAExecutionProvider",
        {"arena_extend_strategy": "kSameAsRequested", "cudnn_conv_algo_search": "DEFAULT", "cudnn_conv_use_max_workspace": "0"},
    )

    try:
        net = ort.InferenceSession(MODEL, options, providers=[card, "CPUExecutionProvider"])
    except Exception as problem:  # noqa: BLE001 -- said to the asker, whatever it is
        pipe.send(("busy" if "allocate" in str(problem) else "failed", str(problem)[:300]))
        return

    if net.get_providers()[0] != "CUDAExecutionProvider":
        pipe.send(("failed", "The graphics card can't be used"))
        return

    side = net.get_inputs()[0].shape[2]
    mean = np.array([0.485, 0.456, 0.406], np.float32)
    spread = np.array([0.229, 0.224, 0.225], np.float32)
    pipe.send(("ready", ""))

    while True:
        try:
            sent = pipe.recv()
        except EOFError:
            return

        try:
            picture = Image.open(io.BytesIO(sent))
            picture = picture.convert("RGB")
        except Exception:  # noqa: BLE001 -- Pillow has many ways to say it is none
            pipe.send(("unreadable", ""))
            continue

        try:
            seen = np.asarray(picture.resize((side, side), Image.BILINEAR), np.float32) / 255
            seen = ((seen - mean) / spread).transpose(2, 0, 1)[None]
            said = net.run([net.get_outputs()[-1].name], {net.get_inputs()[0].name: seen})[0][0, 0].astype(np.float32)
        except Exception as problem:  # noqa: BLE001
            pipe.send(("busy" if "allocate" in str(problem) else "failed", str(problem)[:300]))
            return

        # It says how sure it is, from far below 0 to far above: that as 0 to 1
        kept = 1 / (1 + np.exp(-np.clip(said, -30, 30)))
        grey = Image.fromarray((kept * 255).round().astype(np.uint8)).resize(picture.size, Image.BILINEAR)
        out = io.BytesIO()
        grey.save(out, "PNG")
        pipe.send(("done", out.getvalue()))


def free_on_card() -> int:
    """MB free on the card; RuntimeError when it can't be asked."""
    try:
        said = subprocess.run(
            ["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=10, check=True
        )

        return int(said.stdout.split()[0])
    except (OSError, subprocess.SubprocessError, ValueError, IndexError) as problem:
        raise RuntimeError("The graphics card can't be used") from problem


class Model:
    """The process the model is in: begun when it is needed, ended when it has not been for a while."""

    def __init__(self):
        self.turn = threading.Lock()
        self.process = None
        self.pipe = None
        self.used = 0.0

    @property
    def loaded(self) -> bool:
        return self.process is not None and self.process.is_alive()

    def end(self):
        if self.process is not None:
            self.process.kill()
            self.process.join(10)
            self.pipe.close()
            self.process = self.pipe = None

    def answer(self, until: float):
        """What the process says next; it is ended when it says nothing in time, or is gone."""
        try:
            if self.pipe.poll(max(0.0, until - time.monotonic())):
                return self.pipe.recv()
        except (EOFError, OSError):
            self.end()
            raise RuntimeError("The model stopped while it worked") from None

        self.end()
        raise RuntimeError("The model took too long")

    def begin(self, until: float):
        if self.loaded:
            return

        self.end()

        if free_on_card() < NEEDS:
            raise Busy("The graphics card is busy with something else")

        # Begun afresh, not copied from this process: CUDA can't be copied
        context = multiprocessing.get_context("spawn")
        self.pipe, theirs = context.Pipe()
        self.process = context.Process(target=work, args=(theirs,), daemon=True)
        self.process.start()
        theirs.close()
        self.heed(self.answer(until))

    def heed(self, said):
        how, what = said

        if how == "unreadable":
            raise Unreadable

        if how in ("busy", "failed"):
            self.end()
            print(f"[cutout] {how}: {what}", flush=True)

            if how == "busy":
                raise Busy("The graphics card is busy with something else")

            raise RuntimeError(what)

        return what

    def cut(self, picture: bytes) -> bytes:
        if not self.turn.acquire(timeout=0.2):
            raise Busy("Another photo is being cut out")

        try:
            until = time.monotonic() + LONGEST
            self.begin(until)

            try:
                self.pipe.send(picture)
            except OSError:
                self.end()
                raise RuntimeError("The model stopped while it worked") from None

            return self.heed(self.answer(until))
        finally:
            self.used = time.monotonic()
            self.turn.release()

    def tidy(self):
        """Ends the process once it has not been asked for IDLE seconds."""
        while True:
            time.sleep(1)

            if self.process is not None and time.monotonic() - self.used > IDLE and self.turn.acquire(blocking=False):
                try:
                    if time.monotonic() - self.used > IDLE:
                        self.end()
                finally:
                    self.turn.release()


# ---- asked over HTTP


class Asked(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 30
    model: Model

    def say(self, status: int, body: bytes, kind: str):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def tell(self, status: int, **said):
        self.say(status, json.dumps(said).encode(), "application/json")

    def do_GET(self):
        if self.path != "/healthz":
            return self.tell(404, detail="No such thing")

        self.tell(200, ok=True, model=os.path.basename(MODEL), loaded=self.model.loaded)

    def do_POST(self):
        length = self.headers.get("Content-Length", "")

        # What is not read of a request would be taken for the next one
        if self.path != "/cutout" or not length.isdigit() or not 0 < int(length) <= MOST_BYTES:
            self.close_connection = True

            return self.tell(404 if self.path != "/cutout" else 413, detail="A picture of at most 12 MB, to /cutout")

        picture = self.rfile.read(int(length))

        try:
            self.say(200, self.model.cut(picture), "image/png")
        except Unreadable:
            self.tell(422, detail="Not a picture this can read")
        except Busy as problem:
            self.tell(503, busy=True, detail=str(problem))
        except RuntimeError as problem:
            self.tell(500, detail=str(problem))

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    Asked.model = Model()
    threading.Thread(target=Asked.model.tidy, daemon=True).start()
    print(f"[cutout] Ready; {os.path.basename(MODEL)} is read in when asked", flush=True)
    ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("PORT", 3000))), Asked).serve_forever()
