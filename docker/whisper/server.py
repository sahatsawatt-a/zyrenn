#!/usr/bin/env python3
"""
Zyrenn's speech-to-text (docker/whisper): a thin, streaming HTTP wrapper around whisper.cpp, brought over
as it is from Prism's docker/whisper. The app asks it through App\\Support\\Whisper\\Whisper.

What it does that whisper.cpp's own server doesn't:
  1. ffmpeg -- whisper only reads 16 kHz mono WAV, but the Drive holds mp3/m4a/mp4/webm/whatever, so every
     request is made that first.
  2. the GPU/CPU choice -- two whisper-cli binaries are built into the image (CUDA and CPU); this picks per
     boot by whether a GPU is visible, and starts again on the CPU if the GPU runs out of memory mid-run.
  3. progress -- transcription takes minutes, so /transcribe streams newline-delimited JSON: progress
     ({"type":"progress","pct":N}) and each segment as it is decoded, then one {"type":"result",...} (or
     {"type":"error"}). The app's TranscribeDriveFile reads it as it comes, to show how far it has got.

Endpoints:
  GET  /health      -> {ok, gpu, backend, model, thai_model, vad}
  POST /transcribe  -> multipart 'file' (required), optional 'language' ('auto' = detect)
                    -> NDJSON stream (application/x-ndjson)
"""
import ctypes.util
import json
import os
import re
import subprocess
import tempfile

from flask import Flask, Response, jsonify, request, stream_with_context

MODEL_DIR  = os.environ.get("STT_MODEL_DIR", "/models")
MODEL      = os.environ.get("STT_MODEL", "ggml-large-v3-q5_0")
MODEL_PATH = os.path.join(MODEL_DIR, f"{MODEL}.bin")
# Thai to a Thai model (Zyrenn's change, #84): a recording asked for in Thai, or heard as Thai in its first
# 30 s, goes to this model in pieces (PIECE_S) -- NECTEC's Pathumma made a third fewer Thai errors than turbo
# (#81) -- and everything else stays with MODEL on the whole file, which is faster and keeps English sentences
# whole. Unset, or not on disk, and MODEL takes everything.
THAI_MODEL = os.environ.get("STT_THAI_MODEL", "")
THAI_PATH  = os.path.join(MODEL_DIR, f"{THAI_MODEL}.bin") if THAI_MODEL else ""
PORT       = int(os.environ.get("STT_PORT", "3000"))
THREADS    = os.environ.get("STT_THREADS", "8")
DEFAULT_LANG = os.environ.get("STT_LANGUAGE", "auto")
FORCE_CPU  = os.environ.get("STT_FORCE_CPU", "").lower() in ("1", "true", "yes")
MAX_MB     = int(os.environ.get("STT_MAX_MB", "1024"))

# Voice-activity detection: whisper runs the silero VAD model first and transcribes ONLY the speech regions,
# so silence is skipped (faster) and doesn't get hallucinated into text — while segment timestamps still map
# back to the original audio. On unless STT_VAD=0, and only if the VAD model is actually on disk.
VAD_MODEL  = os.environ.get("STT_VAD_MODEL", "ggml-silero-v5.1.2")
VAD_PATH   = os.path.join(MODEL_DIR, f"{VAD_MODEL}.bin")
USE_VAD    = os.environ.get("STT_VAD", "1").lower() in ("1", "true", "yes") and os.path.isfile(VAD_PATH)
VAD_ARGS   = ["--vad", "-vm", VAD_PATH] if USE_VAD else []

# Pieces (Zyrenn's change, #84), for the Thai model: a recording longer than this is cut at its pauses into
# pieces no longer than it, all given to one whisper-cli run. Whisper writes at most 224 tokens for a 30 s window; a model that writes
# no timestamps (Thai fine-tunes such as Pathumma) then loses the rest of each window -- a third of a long Thai
# recording, with a fallback re-decode each time. On 21 minutes of Thai, Pathumma made 34.8% errors whole, 14.5%
# in 25 s pieces, 11.2% in 15 s and 10.8% in 10 s (turbo: 22.8% whole, 16.9% in 15 s). 0 turns it off.
PIECE_S    = float(os.environ.get("STT_PIECE_SECONDS", "10"))

CUDA_BIN = "/opt/whisper/whisper-cli-cuda"
CPU_BIN  = "/opt/whisper/whisper-cli-cpu"
PROG_RE  = re.compile(r"progress\s*=\s*(\d+)")
# A decoded segment line: "[00:00:00.000 --> 00:00:29.980]   the words…" — we stream the START time + the text.
SEG_RE   = re.compile(r"^\s*\[([\d:.]+)\s*-->\s*[\d:.]+\]\s?(.*)$")


def _looks_like_oom(text: str) -> bool:
    t = (text or "").lower()
    return any(s in t for s in ("out of memory", "cudamalloc", "cuda error", "cublas", "failed to allocate"))


def gpu_available() -> bool:
    """A CUDA GPU is usable when the WSL/NVIDIA device is present AND the driver lib can load. The CUDA binary
    won't even start without libcuda, so this is also what keeps us off it when there's no GPU."""
    if FORCE_CPU:
        return False
    if not (os.path.exists("/dev/dxg") or os.path.exists("/dev/nvidia0")):
        return False
    lib = ctypes.util.find_library("cuda") or "libcuda.so.1"
    try:
        ctypes.CDLL(lib)
        return True
    except OSError:
        return False


USE_GPU = gpu_available()
WHISPER_BIN = CUDA_BIN if USE_GPU else CPU_BIN
BACKEND = "cuda" if USE_GPU else "cpu"

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_MB * 1024 * 1024


def _ndjson(obj) -> str:
    return json.dumps(obj) + "\n"


def _clock(seconds: float) -> str:
    whole = int(seconds)
    return f"{whole // 3600:02d}:{whole % 3600 // 60:02d}:{whole % 60:02d}"


def _seconds(clock: str) -> float:
    h, m, s = clock.split(":")
    return int(h) * 3600 + int(m) * 60 + float(s)


def _heard_language(binary, wav, tmp):
    """The language MODEL hears in the recording's first 30 s of speech, or None."""
    head = os.path.join(tmp, "head.wav")
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", wav, "-t", "30", head], capture_output=True)
    run = subprocess.run([binary, "-m", MODEL_PATH, "-f", head, "-t", str(THREADS), "-dl", "-l", "auto"] + VAD_ARGS,
                         capture_output=True, text=True, errors="replace")
    found = re.search(r"auto-detected language: (\w+)", run.stdout + run.stderr)
    return found.group(1) if found else None


def _pieces(wav, tmp, piece_s):
    """The recording as [(path, starts at, in seconds)]: itself when short, else cut at the middle of its
    pauses (ffmpeg's silencedetect) into pieces no longer than piece_s -- hard at piece_s where none falls."""
    total = (os.path.getsize(wav) - 44) / 32000   # 16 kHz mono 16-bit
    if piece_s <= 0 or total <= piece_s:
        return [(wav, 0.0)]

    heard = subprocess.run(
        ["ffmpeg", "-nostdin", "-i", wav, "-af", "silencedetect=n=-35dB:d=0.3", "-f", "null", "-"],
        capture_output=True, text=True,
    ).stderr
    starts = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", heard)]
    ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", heard)]
    quiet = [(a + b) / 2 for a, b in zip(starts, ends)]

    cuts, at = [], 0.0
    while total - at > piece_s:
        fit = [q for q in quiet if at + 1.0 < q <= at + piece_s]
        at = fit[-1] if fit else at + piece_s
        cuts.append(at)

    subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", wav, "-f", "segment", "-segment_times", ",".join(f"{c:.3f}" for c in cuts),
         "-c", "copy", os.path.join(tmp, "piece%04d.wav")],
        check=True,
    )
    return [(os.path.join(tmp, f"piece{i:04d}.wav"), start) for i, start in enumerate([0.0] + cuts)]


def _run(binary, model_path, pieces, lang_args):
    """Run one whisper-cli pass over the pieces, yielding ('progress', pct) and ('segment', text, start) as they
    print -- both for the whole recording, not the piece -- finally ('done', rc, log). Each piece's words go to
    <piece>.json. stderr is merged into stdout so progress (stderr) and the decoded segments (stdout) arrive
    interleaved, in the order whisper emits them."""
    files = []
    for path, _ in pieces:
        files += ["-f", path]
    # stdbuf: whisper-cli writes to a pipe here, which C buffers until it ends -- line by line instead, so
    # progress and each piece of words come as they are made, not all at once at the end (Zyrenn's change)
    proc = subprocess.Popen(
        ["stdbuf", "-oL", "-eL", binary, "-m", model_path, *files, "-t", str(THREADS), "-oj", "-pp"] + VAD_ARGS + lang_args,
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
    )
    which = {os.path.basename(path): i for i, (path, _) in enumerate(pieces)}
    err, at, said = [], 0, 0
    try:
        for line in proc.stdout:
            err.append(line)
            started = re.search(r"processing '([^']+)'", line)
            if started:
                at = which.get(os.path.basename(started.group(1)), at)
                continue
            pm = PROG_RE.search(line)
            if pm:
                # whisper's own count runs past 100 with VAD on, and starts again with each piece: only ever up
                pct = min(100, int((at + min(100, int(pm.group(1))) / 100) / len(pieces) * 100))
                if pct > said:
                    said = pct
                    yield ("progress", pct)
                continue
            sm = SEG_RE.match(line)
            if sm:
                text = sm.group(2).strip()
                if text:
                    yield ("segment", text, _clock(pieces[at][1] + _seconds(sm.group(1))))
        proc.wait()
        yield ("done", proc.returncode, "".join(err))
    finally:
        # The asker went away (a page closed, a job stopped): the stream is closed at a yield above, and
        # whisper-cli would otherwise go on holding the GPU to the end of the recording (Zyrenn's change)
        if proc.poll() is None:
            proc.kill()
            proc.wait()


@app.get("/health")
def health():
    thai = THAI_MODEL if THAI_PATH and os.path.isfile(THAI_PATH) else None
    return jsonify(ok=os.path.isfile(MODEL_PATH), gpu=USE_GPU, backend=BACKEND, model=MODEL, thai_model=thai, vad=USE_VAD)


@app.post("/transcribe")
def transcribe():
    if "file" not in request.files:
        return jsonify(error="no file"), 400
    if not os.path.isfile(MODEL_PATH):
        return jsonify(error=f"model {MODEL} not present"), 503

    language = (request.form.get("language") or DEFAULT_LANG or "auto").strip()
    lang_args = ["-l", language if (language and language != "auto") else "auto"]

    # Save the upload OUTSIDE the streaming generator — request.files isn't available once streaming starts.
    holder = tempfile.mkdtemp()
    src = os.path.join(holder, "in")
    request.files["file"].save(src)

    def generate():
        try:
            with tempfile.TemporaryDirectory() as tmp:
                wav = os.path.join(tmp, "audio.wav")

                ff = subprocess.run(
                    ["ffmpeg", "-nostdin", "-y", "-i", src, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wav],
                    capture_output=True, text=True,
                )
                if ff.returncode != 0 or not os.path.isfile(wav):
                    yield _ndjson({"type": "error", "detail": ("ffmpeg: " + ff.stderr)[-2000:]})
                    return

                # Thai to the Thai model, in pieces; anything else to MODEL, whole
                model, model_path, piece_s, args = MODEL, MODEL_PATH, 0, lang_args
                if THAI_PATH and os.path.isfile(THAI_PATH):
                    heard = language if language not in ("", "auto") else _heard_language(WHISPER_BIN, wav, tmp)
                    if heard == "th":
                        model, model_path, piece_s, args = THAI_MODEL, THAI_PATH, PIECE_S, ["-l", "th"]

                try:
                    pieces = _pieces(wav, tmp, piece_s)
                except subprocess.CalledProcessError as e:
                    yield _ndjson({"type": "error", "detail": f"ffmpeg could not cut it into pieces: {e}"})
                    return

                used, rc, err = BACKEND, None, ""
                for ev in _run(WHISPER_BIN, model_path, pieces, args):
                    if ev[0] == "progress":
                        yield _ndjson({"type": "progress", "pct": ev[1], "backend": used})
                    elif ev[0] == "segment":
                        yield _ndjson({"type": "segment", "text": ev[1], "t": ev[2]})
                    else:
                        rc, err = ev[1], ev[2]

                # Out of VRAM on a tight card? Don't fail — restart the run on CPU (system RAM, can't OOM).
                if rc != 0 and USE_GPU and _looks_like_oom(err):
                    used = "cpu-fallback"
                    yield _ndjson({"type": "progress", "pct": 0, "backend": used, "note": "gpu oom → cpu"})
                    for ev in _run(CPU_BIN, model_path, pieces, args):
                        if ev[0] == "progress":
                            yield _ndjson({"type": "progress", "pct": ev[1], "backend": used})
                        elif ev[0] == "segment":
                            yield _ndjson({"type": "segment", "text": ev[1], "t": ev[2]})
                        else:
                            rc, err = ev[1], ev[2]

                if rc != 0 or not all(os.path.isfile(path + ".json") for path, _ in pieces):
                    yield _ndjson({"type": "error", "detail": (err or "whisper failed")[-2000:]})
                    return

                segments, texts, langs = [], [], []
                for path, start in pieces:
                    # errors="replace": a model can split a Thai character across word pieces, and whisper.cpp then writes
                    # bytes that aren't UTF-8 (typhoon-whisper-large-v3 did, 2026-10-18) -- one bad character, not a failure
                    with open(path + ".json", encoding="utf-8", errors="replace") as fh:
                        data = json.load(fh)
                    shift = round(start * 1000)
                    for seg in data.get("transcription", []):
                        off = seg.get("offsets", {})
                        segments.append({
                            "from": None if off.get("from") is None else off["from"] + shift,
                            "to": None if off.get("to") is None else off["to"] + shift,
                            "text": seg.get("text", "").strip(),
                        })
                    texts.append("".join(seg.get("text", "") for seg in data.get("transcription", [])).strip())
                    langs.append((data.get("result", {}) or {}).get("language"))
                text = " ".join(t for t in texts if t)
                said = [lang for lang in langs if lang]
                lang = max(set(said), key=said.count) if said else language
                duration_ms = segments[-1]["to"] if segments and segments[-1].get("to") is not None else None

                yield _ndjson({
                    "type": "result", "text": text, "language": lang,
                    "duration_ms": duration_ms, "segments": segments, "backend": used, "model": model,
                })
        finally:
            try:
                os.remove(src)
                os.rmdir(holder)
            except OSError:
                pass

    return Response(stream_with_context(generate()), mimetype="application/x-ndjson")


if __name__ == "__main__":
    print(f"[whisper] backend={BACKEND} model={MODEL} thai_model={THAI_MODEL or '-'} bin={WHISPER_BIN} gpu={USE_GPU} vad={USE_VAD}", flush=True)
    app.run(host="0.0.0.0", port=PORT, threaded=True)
