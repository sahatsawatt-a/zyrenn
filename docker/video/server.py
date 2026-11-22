#!/usr/bin/env python3
"""
Zyrenn's video downloader (docker/video, #185): yt-dlp and ffmpeg behind a small HTTP server, brought over
from AcadeSK's tools/vdo_downloader. Given a link to a video's page -- YouTube, Facebook, TikTok, Vimeo, X and
the many other sites yt-dlp reads, or a plain video file -- it says what the video is, then downloads it at the
quality asked into its own work folder, where the app takes it from into the Drive. The app asks it through
App\\Support\\Video\\VideoDownloader, from the DownloadVideo job.

POST   /look           {url} -> {title, uploader, duration, picture, site, url, heights: [1080, 720, ...],
                       sizes: {"1080": bytes|null, ..., "audio": bytes|null}}
POST   /jobs           {url, quality: best|audio|a resolution (720), most_bytes} -> {id}
GET    /jobs/<id>      -> {status: waiting|downloading|merging|done|failed|stopped, percent, stage, speed, eta,
                       name, size, title, error}
GET    /jobs/<id>/file -> the file, once done
POST   /jobs/<id>/stop -> {status}
DELETE /jobs/<id>      -> the job and its files gone (stopped first)
GET    /health         -> {ok, yt_dlp, deno, running}

Only links to the public internet are followed: the app checks that too, and this checks again.
"""
import ipaddress
import os
import re
import shutil
import socket
import threading
import time
import uuid
from urllib.parse import urlparse

import yt_dlp
from flask import Flask, jsonify, request, send_file

PORT = int(os.environ.get("VIDEO_PORT", "3000"))
WORK = os.environ.get("VIDEO_WORK", "/work")
# How many download at once; the rest wait their turn
AT_ONCE = int(os.environ.get("VIDEO_AT_ONCE", "2"))
# A job's files are kept this long after it ends, for the app to take
KEEP_SECONDS = int(os.environ.get("VIDEO_KEEP_SECONDS", str(3 * 3600)))
HEIGHTS = [2160, 1440, 1080, 720, 480, 360, 240, 144]
# best, audio, or a resolution: the short side, as yt-dlp's "res" takes it (a phone's upright 1080x1920 is 1080)
QUALITY = re.compile(r"best|audio|[1-9][0-9]{1,3}")
ID = re.compile(r"[0-9a-f]{32}")

app = Flask(__name__)
jobs: dict[str, dict] = {}
lock = threading.Lock()
turns = threading.Semaphore(AT_ONCE)


class Refused(Exception):
    """Said back to whoever asked, as it is."""


class Stopped(Exception):
    pass


def public_only(url: str) -> None:
    parts = urlparse(url)

    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise Refused("Only an http:// or https:// link can be downloaded.")

    try:
        addresses = {info[4][0] for info in socket.getaddrinfo(parts.hostname, None)}
    except socket.gaierror:
        raise Refused(f"Could not find {parts.hostname}.")

    for address in addresses:
        if not ipaddress.ip_address(address.split("%")[0]).is_global:
            raise Refused(f"{parts.hostname} is not on the public internet, so it can't be downloaded from here.")


def plainly(error: Exception) -> str:
    """yt-dlp's message without its prefixes: "ERROR: [youtube] abc: Video unavailable" -> "Video unavailable"."""
    text = str(error).replace("ERROR: ", "").strip()

    if text.startswith("[") and "] " in text:
        text = text.split("] ", 1)[1]
        head, _, rest = text.partition(": ")
        text = rest if rest and " " not in head else text

    return text.splitlines()[0][:500] if text else "It couldn't be downloaded."


def options(**more) -> dict:
    return {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": 30,
        "retries": 3,
        "fragment_retries": 3,
        "cachedir": False,
        **more,
    }


def selected(quality: str) -> dict:
    """yt-dlp's format choice for a quality: the best up to a height, the h264 one among equals (fewer to convert)."""
    # Stereo AAC sound, not a surround track (AC-3, E-AC-3 or 5.1 AAC): browsers play it, and it is a third the size
    if quality == "audio":
        return {
            "format": "bestaudio/best",
            "format_sort": ["acodec:aac", "channels:2"],
            "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "m4a"}],
        }

    sort = ["res", "acodec:aac", "channels:2"] if quality == "best" else [f"res:{quality}", "vcodec:h264", "acodec:aac", "channels:2"]

    return {"format": "bv*+ba/b", "format_sort": sort, "merge_output_format": "mp4"}


def res_of(f: dict) -> int:
    return min(f["height"], f.get("width") or f["height"])


def size_of(formats: list[dict], duration: float | None) -> int | None:
    """Roughly how big, as the site says, or from its bitrate (kbit/s) and length; None when neither is known."""
    sizes = [f.get("filesize") or f.get("filesize_approx")
             or (f["tbr"] * 125 * duration if f.get("tbr") and duration else None) for f in formats]

    return int(sum(sizes)) if sizes and all(sizes) else None


def looked(info: dict) -> dict:
    if info.get("_type") == "playlist":
        raise Refused("That's a list of videos. Open one video from it and copy that link.")

    if info.get("is_live"):
        raise Refused("It's live now. Download it once it has ended.")

    formats = info.get("formats") or []
    videos = [f for f in formats if f.get("vcodec") not in (None, "none") and f.get("height")]
    audios = [f for f in formats if f.get("vcodec") == "none" and f.get("acodec") not in (None, "none")]
    # The sound taken beside a picture (as selected() asks): stereo AAC before surround or other kinds, not
    # the loudness-evened "drc" copies
    best_audio = max(audios, key=lambda f: ((f.get("acodec") or "").startswith("mp4a"), (f.get("audio_channels") or 2) <= 2,
                                            "drc" not in str(f.get("format_id")), f.get("abr") or f.get("tbr") or 0), default=None)
    # Each resolution there is, under the name it is known by (a 1072 is 1080p), the odd one under its own
    named = {}

    for f in videos:
        res = res_of(f)
        name = next((h for h in HEIGHTS if abs(res - h) <= h * 0.1), res)
        named.setdefault(name, []).append(f)

    heights = sorted(named, reverse=True)
    sizes: dict[str, int | None] = {}

    for h in heights:
        # The one most like what is downloaded: h264 where there is one, a size known, at its fullest
        best = max(named[h], key=lambda f: (f.get("vcodec", "").startswith("avc"), bool(f.get("filesize") or f.get("filesize_approx")), f.get("tbr") or 0))
        both = best.get("acodec") not in (None, "none")
        sizes[str(h)] = size_of([best] if both or not best_audio else [best, best_audio], info.get("duration"))

    sizes["audio"] = size_of([best_audio], info.get("duration")) if best_audio else None

    return {
        "title": info.get("title") or "Video",
        "uploader": info.get("uploader") or info.get("channel"),
        "duration": int(info["duration"]) if info.get("duration") else None,
        "picture": info.get("thumbnail"),
        "site": info.get("extractor_key"),
        "url": info.get("webpage_url") or info.get("original_url"),
        "heights": heights,
        "sizes": sizes,
    }


def shown(job: dict) -> dict:
    return {k: job.get(k) for k in ("status", "percent", "stage", "speed", "eta", "name", "size", "title", "error")}


def run(job: dict) -> None:
    folder = os.path.join(WORK, job["id"])
    os.makedirs(folder, exist_ok=True)

    with turns:
        if job["stop"]:
            job.update(status="stopped", ended=time.time())
            return

        job["status"] = "downloading"
        parts = {"done": 0, "of": 1}

        def heard(d: dict) -> None:
            if job["stop"]:
                raise Stopped()

            if d["status"] == "downloading":
                total = d.get("total_bytes") or d.get("total_bytes_estimate")
                part = (d.get("downloaded_bytes") or 0) / total if total else 0
                job["percent"] = min(99, int((parts["done"] + part) / parts["of"] * 100))
                job["speed"] = int(d["speed"]) if d.get("speed") else None
                job["eta"] = int(d["eta"]) if d.get("eta") is not None else None
                info = d.get("info_dict") or {}
                job["stage"] = "sound" if info.get("vcodec") == "none" and parts["of"] > 1 else "video"
            elif d["status"] == "finished":
                parts["done"] = min(parts["of"], parts["done"] + 1)

        def after(d: dict) -> None:
            if job["stop"]:
                raise Stopped()

            if d["status"] == "started" and d.get("postprocessor") in ("Merger", "ExtractAudio", "FFmpegExtractAudio"):
                job["status"] = "merging"
                job["stage"] = "sound" if job["quality"] == "audio" else "merging"
                job["percent"] = 99

        try:
            with yt_dlp.YoutubeDL(options(
                **selected(job["quality"]),
                outtmpl=os.path.join(folder, "%(title).120B.%(ext)s"),
                windowsfilenames=True,
                max_filesize=job["most_bytes"] or None,
                progress_hooks=[heard],
                postprocessor_hooks=[after],
            )) as ydl:
                info = ydl.extract_info(job["url"], download=False)
                looked(info)
                job["title"] = info.get("title")
                parts["of"] = len(info.get("requested_formats") or []) or 1
                ydl.process_ie_result(info, download=True)

            files = [os.path.join(folder, n) for n in os.listdir(folder) if not n.endswith((".part", ".ytdl", ".temp"))]

            if not files:
                raise Refused("It's bigger than the Drive takes. Pick a lower quality, or sound only.")

            path = max(files, key=os.path.getsize)

            if job["most_bytes"] and os.path.getsize(path) > job["most_bytes"]:
                raise Refused("It's bigger than the Drive takes. Pick a lower quality, or sound only.")

            job.update(status="done", percent=100, stage=None, speed=None, eta=None, path=path,
                       name=os.path.basename(path), size=os.path.getsize(path))
        except Exception as e:  # noqa: BLE001 -- any way it ends is said on the job
            if job["stop"]:
                job.update(status="stopped", speed=None, eta=None)
            else:
                job.update(status="failed", speed=None, eta=None,
                           error=str(e) if isinstance(e, Refused) else plainly(e))
            shutil.rmtree(folder, ignore_errors=True)
        finally:
            job["ended"] = time.time()


def sweep() -> None:
    """Jobs ended long ago, and their files, let go of: the app takes what it wants at once."""
    while True:
        time.sleep(600)
        now = time.time()

        with lock:
            old = [i for i, j in jobs.items() if j.get("ended") and now - j["ended"] > KEEP_SECONDS]

            for i in old:
                jobs.pop(i, None)
                shutil.rmtree(os.path.join(WORK, i), ignore_errors=True)


def job_or_404(job_id: str) -> dict:
    job = jobs.get(job_id) if ID.fullmatch(job_id) else None

    if job is None:
        raise Refused("No such download.")

    return job


@app.errorhandler(Refused)
def refused(e: Refused):
    return jsonify(error=str(e)), 404 if str(e) == "No such download." else 422


@app.get("/health")
def health():
    return jsonify(ok=True, yt_dlp=yt_dlp.version.__version__, deno=shutil.which("deno") is not None,
                   running=sum(1 for j in jobs.values() if j["status"] in ("waiting", "downloading", "merging")))


@app.post("/look")
def look():
    url = str((request.get_json(silent=True) or {}).get("url") or "").strip()
    public_only(url)

    try:
        with yt_dlp.YoutubeDL(options()) as ydl:
            info = ydl.extract_info(url, download=False)
    except yt_dlp.utils.DownloadError as e:
        raise Refused(plainly(e))

    return jsonify(looked(info))


@app.post("/jobs")
def start():
    body = request.get_json(silent=True) or {}
    url = str(body.get("url") or "").strip()
    quality = str(body.get("quality") or "best")

    if not QUALITY.fullmatch(quality):
        raise Refused("That quality isn't best, audio or a resolution such as 720.")

    public_only(url)
    job = {"id": uuid.uuid4().hex, "url": url, "quality": quality, "most_bytes": int(body.get("most_bytes") or 0),
           "status": "waiting", "percent": 0, "stage": None, "speed": None, "eta": None, "name": None, "size": None,
           "title": None, "error": None, "stop": False, "path": None, "ended": None}

    with lock:
        jobs[job["id"]] = job

    threading.Thread(target=run, args=(job,), daemon=True).start()

    return jsonify(id=job["id"]), 201


@app.get("/jobs/<job_id>")
def status(job_id: str):
    return jsonify(shown(job_or_404(job_id)))


@app.get("/jobs/<job_id>/file")
def file(job_id: str):
    job = job_or_404(job_id)

    if job["status"] != "done" or not job["path"] or not os.path.exists(job["path"]):
        raise Refused("It isn't downloaded yet.")

    return send_file(job["path"], as_attachment=True, download_name=job["name"], conditional=False)


@app.post("/jobs/<job_id>/stop")
def stop(job_id: str):
    job = job_or_404(job_id)
    job["stop"] = True

    return jsonify(status=job["status"])


@app.delete("/jobs/<job_id>")
def forget(job_id: str):
    # Only ever a folder of the work folder's own
    if not ID.fullmatch(job_id):
        raise Refused("No such download.")

    with lock:
        job = jobs.pop(job_id, None)

    if job is not None:
        job["stop"] = True

    shutil.rmtree(os.path.join(WORK, job_id), ignore_errors=True)

    return "", 204


if __name__ == "__main__":
    # What a restart left behind belongs to no job now
    for name in os.listdir(WORK):
        shutil.rmtree(os.path.join(WORK, name), ignore_errors=True)

    threading.Thread(target=sweep, daemon=True).start()
    app.run(host="0.0.0.0", port=PORT, threaded=True)
