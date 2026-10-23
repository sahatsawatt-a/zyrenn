"""Narrates a browser-check film (#83): each step's note said by text-to-speech and laid in at the step's place in
the film -- its `at`, already in the finished film's time (docker/chrome/check.mjs) -- mixed into the film's own
sound, as one track (AAC), the picture copied untouched.

    python narrate.py <film.mp4> <steps.json> <out.mp4> <tts url> <engine> <voice> <lang> [speed]

steps.json: [{"at": ms, "note": "...", "hold": ms the caption stays}] -- the steps that have a note.

Where a note needs longer than there is before the next step, the picture holds that step's last frame for the
difference (NARRATE_HOLD, on unless 0), so each note is said over what it is about and none is cut at the end.
With NARRATE_HOLD=0, the old way: a note runs on, the next waits for it, and the picture is cut at its end.
"""
import json
import os
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # docker/, for runlog
from runlog import RunLog  # noqa: E402

film, steps_path, out, tts, engine, voice, lang = sys.argv[1:8]
speed = sys.argv[8] if len(sys.argv) > 8 else "1.0"
steps = json.load(open(steps_path, encoding="utf-8"))


def say(text, path):
    body = urllib.parse.urlencode({"text": text, "engine": engine, "voice": voice, "lang": lang, "speed": speed}).encode()
    with urllib.request.urlopen(urllib.request.Request(f"{tts}/speak", body), timeout=300) as r:
        open(path, "wb").write(r.read())
        return float(r.headers.get("X-Seconds", "0"))


def has_audio(path):
    probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", path],
                           capture_output=True, text=True).stdout.strip()
    return bool(probe)


HOLD = os.environ.get("NARRATE_HOLD", "1") != "0"


def length(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                         capture_output=True, text=True).stdout.strip()
    return float(out or 0)


log = RunLog("narrate", total=len(steps), film=os.path.basename(film), engine=engine, lang=lang)
with tempfile.TemporaryDirectory() as tmp:
    said = []
    for i, s in enumerate(steps):
        wav = os.path.join(tmp, f"{i}.wav")
        seconds = say(s["note"], wav)
        log.item(f"note {i + 1}", seconds=seconds, caption=s.get("hold", 0) / 1000)
        said.append((wav, s["at"] / 1000, seconds, s))
    film_len, audio = length(film), has_audio(film)
    inputs = ["-i", film] + sum((["-i", w] for w, _, _, _ in said), [])

    if HOLD:
        # The picture waits for the voice: where a note needs longer than there is before the next step, the
        # step's last frame is held for the difference (the film's own sound waits too), so every note is
        # said over what it is about and none runs past the end
        marks = [a for _, a, _, _ in said] + [film_len]
        extra = [max(0.0, said[i][2] + 0.4 - (marks[i + 1] - marks[i])) for i in range(len(said))]
        cuts = [0.0] + marks if marks[0] > 0 else marks  # where the parts start and end: each note's step, the film's end
        if marks[0] > 0:
            extra = [0.0] + extra
        parts, labels = [], []
        for k in range(len(cuts) - 1):
            a, b, hold = cuts[k], cuts[k + 1], extra[k]
            parts.append(f"[0:v]trim={a:.3f}:{b:.3f},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration={hold:.3f}[v{k}];")
            if audio:
                parts.append(f"[0:a]atrim={a:.3f}:{b:.3f},asetpts=PTS-STARTPTS,apad=pad_dur={hold:.3f}[fa{k}];")
            labels.append(f"[v{k}]" + (f"[fa{k}]" if audio else ""))
        concat = "".join(labels) + f"concat=n={len(labels)}:v=1:a={1 if audio else 0}[v]" + ("[fa];" if audio else ";")
        shift = [sum(extra[:k + 1]) - extra[k] for k in range(len(extra))]  # time added before each part starts
        first = 1 if marks[0] > 0 else 0
        starts = [a + shift[first + i] for i, (_, a, _, _) in enumerate(said)]
        graph = "".join(parts) + concat
        video_map, video_codec = "[v]", ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-threads", "4"]
        film_audio = "[fa]" if audio else ""
    else:
        # The old way: each note as soon as the one before has finished; the picture as it was, cut at its end
        starts, free_at = [], 0.0
        for _, a, seconds, _ in said:
            starts.append(max(a, free_at))
            free_at = starts[-1] + seconds + 0.3
        graph, video_map, video_codec = "", "0:v", ["-c:v", "copy"]
        film_audio = "[0:a]" if audio else ""

    fitted = 0
    for (wav, a, seconds, s), t in zip(said, starts):
        fitted += abs(t - a) < 0.05 if not HOLD else 1
        print(f"{t:6.1f}s  {seconds:4.1f}s said  ({s.get('hold', 0) / 1000:.1f}s caption)  {s['note'][:60]}", flush=True)
    delays = "".join(f"[{i + 1}:a]adelay={int(t * 1000)}|{int(t * 1000)},aformat=channel_layouts=stereo[n{i}];" for i, t in enumerate(starts))
    mix_inputs = film_audio + "".join(f"[n{i}]" for i in range(len(said)))
    count = len(said) + (1 if film_audio else 0)
    # normalize=0: each narration at its own loudness, not shrunk by how many there are
    graph += f"{delays}{mix_inputs}amix=inputs={count}:duration=longest:normalize=0[a]"
    run = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", *inputs, "-filter_complex", graph, "-map", video_map, "-map", "[a]",
                          *video_codec, "-c:a", "aac", "-b:a", "128k", *([] if HOLD else ["-shortest"]), out],
                         capture_output=True, text=True)
    if run.returncode != 0:
        sys.exit("ffmpeg: " + run.stderr[-600:])
    log.end(fitted=fitted, length=round(length(out), 1))
    print(json.dumps({"narrations": len(said), "fitted": fitted, "film": round(film_len, 1), "out_length": round(length(out), 1), "held": HOLD, "out": out}))
