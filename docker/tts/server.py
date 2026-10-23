#!/usr/bin/env python3
"""
Zyrenn's text-to-speech (docker/tts, #83): each engine (engines/) behind a small HTTP server, speaking Thai,
English or both in one sentence, and keeping the voices it copies -- a few seconds of someone and the words
said in them. The app asks it through App\\Support\\Tts\\Tts.

  GET  /health          -> {ok, engines: [{key, name, about, langs, voices}], voices: [{id, name, text}]}
  POST /speak           form: text, engine, voice (a built-in voice, or a kept voice's id), lang (th, en, mixed),
                        speed -> audio/wav, with X-Took-Ms and X-Seconds
  POST /voices          multipart: audio (2-12 s of one person), text (what is said in it), name -> {id, name}
  DELETE /voices/<id>   -> {ok}
  PUT  /voices/<id>/takes/<n>     multipart: audio, text -> {ok, takes}: a recording to learn the voice from (#87)
  DELETE /voices/<id>/takes/<n>   -> {ok, takes}
  POST /voices/<id>/train         form: until (unix seconds) -> {state}: learn it, until then (train.py)
  POST /voices/<id>/train/stop    -> {state}: stop now, keeping where it got to
  GET  /voices/<id>/train         -> {state, update, saved: [updates], until, running, takes, error}
  POST /measure                   multipart: audio -> {seconds, mean_db, peak_db, clipped, quiet_start, quiet_end}
  A voice learnt so far is spoken by /speak with voice "<id>@<update>", one of its saved updates.

One at a time: the GPU holds one model, let go of after IDLE seconds unused.
"""
import gc
import io
import json
import os
import re
import signal
import subprocess
import sys
import tempfile
import threading
import time
import uuid

from flask import Flask, Response, jsonify, request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from engines import NAMES, load  # noqa: E402

PORT = int(os.environ.get("TTS_PORT", "3000"))
VOICES = os.environ.get("TTS_VOICES", "/voices")
IDLE = int(os.environ.get("TTS_IDLE_SECONDS", "120"))
# Above this, a server starting a voice learning starts itself again first (afresh)
FRESH_MB = int(os.environ.get("TTS_FRESH_MB", "600"))
OFFERED = [e.strip() for e in os.environ.get("TTS_ENGINES", ",".join(NAMES)).split(",") if e.strip()]
MAX_CHARS = int(os.environ.get("TTS_MAX_CHARS", "2000"))

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 20 * 1024 * 1024
lock = threading.Lock()
training = {"pid": None, "voice": None}
# Which voice is learning, and in which process: kept on disk too, so this server, started afresh while a voice
# learns, still knows it
TRAINING = os.path.join(VOICES, ".training.json")
last_used = {"at": time.monotonic()}
os.makedirs(VOICES, exist_ok=True)


def kept():
    out = []
    for vid in sorted(os.listdir(VOICES)):
        meta = os.path.join(VOICES, vid, "voice.json")
        if os.path.exists(meta):
            out.append({"id": vid, **json.load(open(meta, encoding="utf-8"))})
    return out


def engines():
    out = []
    for key in OFFERED:
        try:
            mod = load(key)
        except Exception as e:
            print(f"[tts] {key} not offered: {e}", flush=True)
            continue
        out.append({"key": key, "name": mod.NAME, "about": mod.ABOUT, "langs": list(mod.LANGS),
                    "voices": list(getattr(mod, "VOICES", [])), "copies": not hasattr(mod, "VOICES")})
    return out


def let_go():
    for key in OFFERED:
        mod = sys.modules.get(f"engines.{key}")
        if mod is None:
            continue
        for name in ("_model", "_pipes", "_models"):
            if hasattr(mod, name):
                setattr(mod, name, None if name == "_model" else {})
    gc.collect()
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
    return jsonify(ok=True, engines=engines(), voices=kept())


@app.post("/voices")
def add_voice():
    text = (request.form.get("text") or "").strip()
    name = (request.form.get("name") or "A voice").strip()[:80]
    if "audio" not in request.files or not text:
        return jsonify(error="a recording and the words said in it, please"), 400
    vid = uuid.uuid4().hex[:12]
    folder = os.path.join(VOICES, vid)
    os.makedirs(folder)
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "in")
        request.files["audio"].save(src)
        # Mono, 24 kHz, at most 12 s: what F5 copies from
        run = subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", src, "-ac", "1", "-ar", "24000", "-t", "12", os.path.join(folder, "ref.wav")],
                             capture_output=True, text=True)
    if run.returncode != 0:
        os.rmdir(folder)
        return jsonify(error="ffmpeg could not read that recording"), 422
    json.dump({"name": name, "text": text, "made": time.strftime("%Y-%m-%d %H:%M")}, open(os.path.join(folder, "voice.json"), "w", encoding="utf-8"),
              ensure_ascii=False)
    return jsonify(id=vid, name=name)


@app.delete("/voices/<vid>")
def drop_voice(vid):
    if not re.fullmatch(r"[0-9a-f]{12}", vid):
        return jsonify(error="no such voice"), 404
    if running() and training["voice"] == vid:
        return jsonify(error="it is learning now: stop its learning first"), 409
    folder = os.path.join(VOICES, vid)
    # The whole voice: its clip, its recordings (takes/) and all it learnt (train/, gigabytes of checkpoints) --
    # removing only the clip left the folder behind and failed (#87)
    if os.path.isdir(folder):
        import shutil
        shutil.rmtree(folder)
    return jsonify(ok=True)


@app.post("/measure")
def measure():
    """How a recording sounds, to check it before a voice learns from it (#87): how long, how loud on average and
    at its peak (dB below full scale), how much of it is clipped, and the quiet before and after the speech."""
    if "audio" not in request.files:
        return jsonify(error="a recording, please"), 400
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "in")
        request.files["audio"].save(src)
        wav = os.path.join(tmp, "a.wav")
        if subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", src, "-ac", "1", "-ar", "16000", wav], capture_output=True).returncode != 0:
            return jsonify(error="ffmpeg could not read that recording"), 422
        import numpy as np
        import soundfile as sf
        x, sr = sf.read(wav, dtype="float32")
    if len(x) == 0:
        return jsonify(seconds=0, mean_db=None, peak_db=None, clipped=0, quiet_start=0, quiet_end=0)
    db = lambda v: round(20 * float(np.log10(max(v, 1e-9))), 1)
    frame = max(1, sr // 50)  # 20 ms
    rms = np.sqrt(np.convolve(x * x, np.ones(frame) / frame, mode="same"))
    loud = np.where(rms > 10 ** (-40 / 20))[0]
    return jsonify(seconds=round(len(x) / sr, 2), mean_db=db(float(np.sqrt(np.mean(x * x)))), peak_db=db(float(np.max(np.abs(x)))),
                   clipped=round(float(np.mean(np.abs(x) > 0.985)), 4),
                   quiet_start=round(loud[0] / sr, 2) if len(loud) else round(len(x) / sr, 2),
                   quiet_end=round((len(x) - loud[-1]) / sr, 2) if len(loud) else 0)


def voice_dir(vid):
    return os.path.join(VOICES, vid) if re.fullmatch(r"[0-9a-f]{12}", vid or "") and os.path.isdir(os.path.join(VOICES, vid)) else None


def takes_of(folder):
    path = os.path.join(folder, "takes.json")
    return json.load(open(path, encoding="utf-8")) if os.path.exists(path) else {}


def write_takes(folder, takes):
    json.dump(takes, open(os.path.join(folder, "takes.json"), "w", encoding="utf-8"), ensure_ascii=False)
    with open(os.path.join(folder, "takes.csv"), "w", encoding="utf-8") as fh:
        fh.write("audio_file|text\n")
        for n, t in sorted(takes.items(), key=lambda kv: int(kv[0])):
            fh.write(f"{os.path.join(folder, 'takes', n + '.wav')}|{t}\n")


def running():
    pid = training["pid"]
    if not pid:
        return False
    try:
        # Our child, even across a fresh start (exec keeps the process): reaped here once it has ended
        ended, status = os.waitpid(pid, os.WNOHANG)
    except ChildProcessError:
        ended, status = (pid if not os.path.exists(f"/proc/{pid}") else 0), None
    if ended == pid:
        how = "" if status is None else (f"signal {os.WTERMSIG(status)}" if os.WIFSIGNALED(status) else f"exit {os.WEXITSTATUS(status)}")
        print(f"[tts] learning {training['voice']} ended ({how or 'not ours to ask'})", flush=True)
        training.update(pid=None, voice=None)
        if os.path.exists(TRAINING):
            os.remove(TRAINING)
        return False
    return True


def taken_up():
    """A learning left running by this server before it started afresh."""
    try:
        was = json.load(open(TRAINING))
        if "train.py" in open(f"/proc/{int(was['pid'])}/cmdline").read():
            training.update(pid=int(was["pid"]), voice=was["voice"])
            return
    except (OSError, ValueError, KeyError):
        pass
    if os.path.exists(TRAINING):
        os.remove(TRAINING)


def language_of(text):
    """th, en or mixed, by the letters it is written in."""
    latin = re.search(r"[A-Za-z]", text) is not None
    thai = re.search(r"[\u0e00-\u0e7f]", text) is not None
    return "mixed" if latin and thai else "en" if latin else "th"


def clip_for(folder, text, first, chosen_for=None):
    """The recording a copied voice copies for this text: one of its own kept recordings in the text's language --
    F5 takes the clip's accent with its voice, so English copied from a Thai clip came out Thai (#87). Of those, one
    sharing the most English words with the text, then the one nearest five and a half seconds. The first recording
    when it is already of that language, or none other is. One chosen for the language goes first (chosen_for:
    {"mixed": 10}): the ear is a better judge than these rules -- the choice they made sounded worse (#87)."""
    want = language_of(text)
    n = (chosen_for or {}).get(want)
    if n is not None and os.path.exists(os.path.join(folder, "takes", f"{n}.wav")) and str(n) in takes_of(folder):
        return {"audio": os.path.join(folder, "takes", f"{n}.wav"), "text": takes_of(folder)[str(n)]}
    if language_of(first["text"]) == want:
        return first
    words = {w.lower() for w in re.findall(r"[A-Za-z]+", text)}
    best = None
    for n, said in takes_of(folder).items():
        path = os.path.join(folder, "takes", f"{n}.wav")
        if language_of(said) != want or not os.path.exists(path):
            continue
        import soundfile as sf
        seconds = sf.info(path).duration
        if not 3.0 <= seconds <= 9.0:
            continue
        score = (len(words & {w.lower() for w in re.findall(r"[A-Za-z]+", said)}), -abs(seconds - 5.5))
        if best is None or score > best[0]:
            best = (score, {"audio": path, "text": said})
    return best[1] if best else first


def held_mb():
    """What this process holds, in memory and swapped out, in MB."""
    held = 0
    for line in open("/proc/self/status"):
        if line.startswith(("VmRSS:", "VmSwap:")):
            held += int(line.split()[1])
    return held // 1024


def afresh():
    """This server started again in the same process: what speaking loaded -- torch's CUDA alone keeps 1.5 GB
    once used, and nothing gives it back -- is let go, so a voice learning has the container's memory. Twice it
    did not, and the container ran out (#87)."""
    sys.stdout.flush()
    # Its listening socket among them: left open, the new start found port 3000 taken, ended, and the container
    # was started again -- the voice learning with it
    os.closerange(3, os.sysconf("SC_OPEN_MAX"))
    os.execv(sys.executable, [sys.executable, os.path.abspath(__file__)])


@app.put("/voices/<vid>/takes/<int:n>")
def put_take(vid, n):
    folder = voice_dir(vid)
    text = (request.form.get("text") or "").strip()
    if not folder or "audio" not in request.files or not text:
        return jsonify(error="a kept voice, a recording and its words, please"), 400
    os.makedirs(os.path.join(folder, "takes"), exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        src = os.path.join(tmp, "in")
        request.files["audio"].save(src)
        run = subprocess.run(["ffmpeg", "-nostdin", "-y", "-i", src, "-ac", "1", "-ar", "24000", os.path.join(folder, "takes", f"{n}.wav")],
                             capture_output=True, text=True)
    if run.returncode != 0:
        return jsonify(error="ffmpeg could not read that recording"), 422
    takes = takes_of(folder)
    takes[str(n)] = text
    write_takes(folder, takes)
    return jsonify(ok=True, takes=len(takes))


@app.delete("/voices/<vid>/takes/<int:n>")
def drop_take(vid, n):
    folder = voice_dir(vid)
    if not folder:
        return jsonify(error="no such voice"), 404
    takes = takes_of(folder)
    takes.pop(str(n), None)
    wav = os.path.join(folder, "takes", f"{n}.wav")
    if os.path.exists(wav):
        os.remove(wav)
    write_takes(folder, takes)
    return jsonify(ok=True, takes=len(takes))


@app.post("/voices/<vid>/train")
def train(vid):
    folder = voice_dir(vid)
    if not folder:
        return jsonify(error="no such voice"), 404
    until = float(request.form.get("until") or 0)
    if until <= time.time():
        return jsonify(error="until is a time to come, in unix seconds"), 400
    if running():
        return jsonify(error="a voice is learning already: one at a time" if training["voice"] != vid else "it is learning already"), 409
    if len(takes_of(folder)) < 20:
        return jsonify(error="at least 20 kept recordings first"), 422
    with lock:  # nothing else on the GPU: let every engine go first
        let_go()
    # A stop asked of a run already ended would end this one at its first update
    if os.path.exists(os.path.join(folder, "stop")):
        os.remove(os.path.join(folder, "stop"))
    proc = subprocess.Popen([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "train.py"), folder, str(until)],
                            stdout=open(os.path.join(folder, "train.log"), "a"), stderr=subprocess.STDOUT)
    training.update(pid=proc.pid, voice=vid)
    json.dump({"pid": proc.pid, "voice": vid}, open(TRAINING, "w"))
    if held_mb() > FRESH_MB:
        # Once this answer is sent
        threading.Timer(1.0, afresh).start()
    return jsonify(state="starting")


@app.post("/voices/<vid>/train/stop")
def stop_training(vid):
    if not (running() and training["voice"] == vid):
        return jsonify(state="paused")
    progress = os.path.join(VOICES, vid, "progress.json")
    now = json.load(open(progress)) if os.path.exists(progress) else {}
    if now.get("state") == "stopping":
        # Asked again while it saves: nothing more happens, the save is let finish
        return jsonify(state="stopping")
    if now.get("state") != "training":
        # Still preparing or loading: nothing learnt yet this time, so nothing to save -- it is let go at once
        os.kill(training["pid"], signal.SIGTERM)
        for _ in range(60):
            if not running():
                break
            time.sleep(0.5)
        said(progress, state="paused")
        return jsonify(state="paused")
    # Learning: it saves where it got to on its next update (half a minute, the save is 800 MB) and ends
    said(progress, state="stopping")
    open(os.path.join(VOICES, vid, "stop"), "w").close()
    return jsonify(state="stopping")


def said(progress, **fields):
    """Fields written onto a voice's progress, the file swapped whole so train.py never reads half of it."""
    now = json.load(open(progress)) if os.path.exists(progress) else {}
    now.update(fields, at=time.time())
    json.dump(now, open(progress + ".server", "w"))
    os.replace(progress + ".server", progress)


@app.get("/voices/<vid>/train")
def training_state(vid):
    folder = voice_dir(vid)
    if not folder:
        return jsonify(error="no such voice"), 404
    progress = os.path.join(folder, "progress.json")
    now = json.load(open(progress)) if os.path.exists(progress) else {"state": "not started"}
    going = running() and training["voice"] == vid
    # A run that ended without saying so (stopped by a restart, say) is paused, not learning still
    if not going and now.get("state") in ("preparing", "training", "stopping"):
        now["state"] = "paused"
    return jsonify({**now, "running": going, "takes": len(takes_of(folder))})


@app.post("/speak")
def speak():
    import numpy as np
    import soundfile as sf
    text = (request.form.get("text") or "").strip()
    key = request.form.get("engine", "")
    lang = request.form.get("lang", "th")
    voice = request.form.get("voice", "")
    speed = float(request.form.get("speed") or 1.0)
    if not text or key not in OFFERED or lang not in ("th", "en", "mixed") or not 0.5 <= speed <= 2.0:
        return jsonify(error="text, one of the engines, lang th/en/mixed and a speed of 0.5 to 2, please"), 400
    if len(text) > MAX_CHARS:
        return jsonify(error=f"at most {MAX_CHARS} characters at a time"), 400
    mod = load(key)
    if lang not in mod.LANGS:
        return jsonify(error=f"{mod.NAME} does not speak {lang}"), 422
    if hasattr(mod, "VOICES"):
        chosen = voice if voice in mod.VOICES else mod.VOICES[0]
    else:
        vid, _, update = (voice or "").partition("@")
        folder = voice_dir(vid)
        if not folder or not os.path.exists(os.path.join(folder, "voice.json")):
            return jsonify(error=f"{mod.NAME} copies a voice: keep one first (POST /voices)"), 422
        # A voice copied needs the graphics card and the memory a voice learning has
        if running():
            return jsonify(error="a voice is learning on the GPU now: listen when it pauses"), 409
        chosen = {"audio": os.path.join(folder, "ref.wav"), "text": json.load(open(os.path.join(folder, "voice.json"), encoding="utf-8"))["text"]}
        if request.form.get("clip", "match") == "match":
            try:
                chosen_for = {k: int(v) for k, v in json.loads(request.form.get("clips") or "{}").items()}
            except (ValueError, TypeError, AttributeError):
                chosen_for = {}
            chosen = clip_for(folder, text, chosen, chosen_for)
        if update:  # the voice as learnt so far, at one of its saved updates
            ckpt = os.path.join(folder, "train", f"listen_{int(update)}.pt") if update.isdigit() else ""
            if not os.path.exists(ckpt):
                return jsonify(error="no such saved point"), 404
            chosen["ckpt"] = ckpt
    with lock:
        last_used["at"] = time.monotonic()
        try:
            started = time.monotonic()
            wav, sr = mod.speak(text, chosen, lang, speed=speed) if "speed" in mod.speak.__code__.co_varnames else mod.speak(text, chosen, lang)
            took = round((time.monotonic() - started) * 1000)
        except Exception as e:
            return jsonify(error=f"{type(e).__name__}: {e}"[-500:]), 500
        finally:
            last_used["at"] = time.monotonic()
    buf = io.BytesIO()
    sf.write(buf, np.asarray(wav, dtype=np.float32), sr, format="WAV", subtype="PCM_16")
    return Response(buf.getvalue(), mimetype="audio/wav",
                    headers={"X-Took-Ms": str(took), "X-Seconds": f"{len(wav) / sr:.2f}"})


if __name__ == "__main__":
    taken_up()
    threading.Thread(target=watch, daemon=True).start()
    print(f"[tts] engines={','.join(e['key'] for e in engines())} voices={len(kept())}", flush=True)
    app.run(host="0.0.0.0", port=PORT, threaded=True)
