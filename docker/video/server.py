#!/usr/bin/env python3
"""
Zyrenn's downloader (docker/video, #185, #199): yt-dlp and ffmpeg behind a small HTTP server, brought over
from AcadeSK's tools/vdo_downloader. Given a link to a video's page -- YouTube, Facebook, TikTok, Vimeo, X and
the many other sites yt-dlp reads, or a plain video file -- it says what the video is, then downloads it at the
quality asked into its own work folder, where the app takes it from into the Drive. A link to a post of photos
(an Instagram post, a carousel with videos among them) is a "post": each of its pieces is downloaded, photos at
their full size. Lemon8 posts, X posts with photos and TikTok photo posts, which yt-dlp can't read the photos
of, are read from their public pages here (read()). The app asks it through App\\Support\\Video\\VideoDownloader, from the DownloadVideo job.

POST   /look           {url} -> {kind: video, title, uploader, duration, picture, site, url, heights: [1080, ...],
                       sizes: {"1080": bytes|null, ..., "audio": bytes|null}}
                       or {kind: post, title, uploader, picture, site, url, items: [{kind: photo|video, picture}],
                       heights: [], sizes: {}}
POST   /jobs           {url, quality: best|audio|a resolution (720)|post, cover, most_bytes} -> {id}
                       (cover: the video's cover picture as well)
GET    /jobs/<id>      -> {status: waiting|downloading|merging|done|failed|stopped, percent, stage, speed, eta,
                       name, size, title, error, files: [{name, size, role: video|cover|photo}]}
GET    /jobs/<id>/file -> the (first) file, once done
GET    /jobs/<id>/files/<n> -> its n-th file (from 0), once done
POST   /jobs/<id>/stop -> {status}
DELETE /jobs/<id>      -> the job and its files gone (stopped first)
GET    /health         -> {ok, yt_dlp, deno, running}

Only links to the public internet are followed: the app checks that too, and this checks again.
"""
import html
import ipaddress
import json
import os
import re
import shutil
import socket
import threading
import time
import uuid
from urllib.parse import unquote, urlparse

import yt_dlp
from flask import Flask, jsonify, request, send_file
from yt_dlp.utils import sanitize_filename

PORT = int(os.environ.get("VIDEO_PORT", "3000"))
WORK = os.environ.get("VIDEO_WORK", "/work")
# How many download at once; the rest wait their turn
AT_ONCE = int(os.environ.get("VIDEO_AT_ONCE", "2"))
# A job's files are kept this long after it ends, for the app to take
KEEP_SECONDS = int(os.environ.get("VIDEO_KEEP_SECONDS", str(3 * 3600)))
HEIGHTS = [2160, 1440, 1080, 720, 480, 360, 240, 144]
# best, audio, or a resolution: the short side, as yt-dlp's "res" takes it (a phone's upright 1080x1920 is 1080);
# post: every piece of a post of photos
QUALITY = re.compile(r"best|audio|post|[1-9][0-9]{1,3}")
# Sites whose list of pieces is one post (a carousel, a tweet's videos), not a list of videos to pick from
POSTS = {"Instagram", "Twitter", "TikTok", "Threads", "Facebook", "Bluesky", "Reddit", "Lemon8"}
# A picture's kind, by what it is said to be, when its link doesn't end in one
PICTURE_KINDS = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif",
                 "image/heic": ".heic", "image/avif": ".avif"}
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


def videos_of(info: dict) -> list[dict]:
    return [f for f in info.get("formats") or [] if f.get("vcodec") not in (None, "none") or f.get("acodec") not in (None, "none")]


def pieces(info: dict) -> list[dict] | None:
    """A post's pieces, in order -- each {kind: photo|video, info} -- or None when the link is not a post: a
    list from a site that keeps one post's pieces in a list, or a page with no video but a picture."""
    if info.get("_type") == "playlist":
        if info.get("extractor_key") not in POSTS:
            return None

        entries = [e for e in info.get("entries") or [] if e]
    elif not videos_of(info) and (info.get("thumbnail") or info.get("thumbnails")):
        entries = [info]
    else:
        return None

    return [{"kind": "video" if videos_of(e) else "photo", "info": e} for e in entries
            if videos_of(e) or e.get("thumbnail") or e.get("thumbnails")] or None


def biggest_picture(info: dict) -> str | None:
    """Its picture at its fullest: yt-dlp lists the best last, and says it as "thumbnail"."""
    return info.get("thumbnail") or ((info.get("thumbnails") or [{}])[-1].get("url"))


def small_picture(info: dict) -> str | None:
    """A picture to show it by: the smallest at least 320 wide where widths are said, else the full one."""
    sized = sorted((t for t in info.get("thumbnails") or [] if t.get("url") and (t.get("width") or 0) >= 320),
                   key=lambda t: t["width"])

    return sized[0]["url"] if sized else biggest_picture(info)


# --- Posts of photos yt-dlp can't read --------------------------------------------------------------------------
# yt-dlp reads a Lemon8 post not at all, an X post's photos not at all (only its videos), and a TikTok photo post
# as its music alone. Each of their public pages says what the post holds, signed out: read here into the shape
# yt-dlp gives an Instagram carousel -- a list whose entries are photos (a "thumbnail", no formats) or videos (with
# formats) -- so looking, downloading and the app's side are the same for all of them.

LEMON8 = re.compile(r"(?:^|\.)lemon8-app\.com$")
X_POST = re.compile(r"/status(?:es)?/(\d+)")
X_HOSTS = {"x.com", "twitter.com", "mobile.twitter.com", "mobile.x.com", "www.x.com", "www.twitter.com"}
TIKTOK = re.compile(r"(?:^|\.)tiktok\.com$")


def page_of(ydl: yt_dlp.YoutubeDL, url: str) -> str:
    """A page's HTML, through yt-dlp, so with a browser's headers."""
    with ydl.urlopen(url) as response:
        return response.read(8 << 20).decode("utf-8", "replace")


def photo_entry(url: str, title: str | None, width: int | None = None, height: int | None = None) -> dict:
    return {"title": title, "thumbnail": url, "thumbnails": [{"url": url, "width": width, "height": height}]}


def post_info(site: str, url: str, title: str | None, uploader: str | None, entries: list[dict]) -> dict:
    return {"_type": "playlist", "extractor_key": site, "title": title, "uploader": uploader,
            "webpage_url": url, "entries": entries}


def lemon8_post(ydl: yt_dlp.YoutubeDL, url: str) -> dict:
    """A Lemon8 post: its photos, as its page carries them (1080 wide, with Lemon8's mark in a corner)."""
    page = page_of(ydl, url)
    found = re.search(r"<script[^>]*>\s*(%7B.*?)</script>", page, re.S)
    article = None

    def find(o):
        nonlocal article
        if article is not None:
            return
        if isinstance(o, dict):
            if o.get("imageList") is not None and o.get("groupId"):
                article = o
                return
            for v in o.values():
                find(v)
        elif isinstance(o, list):
            for v in o:
                find(v)

    if found:
        try:
            find(json.loads(unquote(found.group(1))))
        except ValueError:
            pass

    if article is None:
        raise Refused("That Lemon8 page doesn't show a post. Copy the link of the post itself.")

    title = html.unescape(article.get("title") or "") or "Lemon8 post"
    author = article.get("author") or {}
    entries = [photo_entry(i["url"], title, i.get("width"), i.get("height")) for i in article["imageList"] if i.get("url")]

    if not entries:
        raise Refused("That Lemon8 post has no photos to download.")

    return post_info("Lemon8", url, title, author.get("nickName") or author.get("nickname") or author.get("linkName"), entries)


def x_post(ydl: yt_dlp.YoutubeDL, url: str, number: str) -> dict | None:
    """An X post with photos, from the data X gives its embedded posts (no account needed): every photo at its
    full size, and any video beside them. None when it has no photo, for yt-dlp to read its video."""

    try:
        with ydl.urlopen(f"https://cdn.syndication.twimg.com/tweet-result?id={number}&token=a") as response:
            post = json.loads(response.read(4 << 20))
    except Exception:  # noqa: BLE001 -- then yt-dlp tries it, and says what's wrong
        return None

    media = post.get("mediaDetails") or []

    if not any(m.get("type") == "photo" for m in media):
        return None

    user = post.get("user") or {}
    words = html.unescape(re.sub(r"\s*https://t\.co/\S+$", "", post.get("text") or "")).strip()
    title = f"{user.get('name') or 'X'} - {words[:80]}" if words else (user.get("name") or "X post")
    entries = []

    for m in media:
        if m.get("type") == "photo":
            base = m.get("media_url_https") or ""
            stem, ending = os.path.splitext(base)
            size = (m.get("original_info") or {})
            entries.append(photo_entry(f"{stem}?format={ending.lstrip('.') or 'jpg'}&name=orig", title,
                                       size.get("width"), size.get("height")))
        elif m.get("type") in ("video", "animated_gif"):
            variants = [v for v in (m.get("video_info") or {}).get("variants") or [] if v.get("content_type") == "video/mp4"]
            if not variants:
                continue
            formats = [{"format_id": f"mp4-{v.get('bitrate') or 0}", "url": v["url"], "ext": "mp4", "tbr": (v.get("bitrate") or 0) / 1000,
                        "vcodec": "h264", "acodec": "none" if m["type"] == "animated_gif" else "aac", "protocol": "https"}
                       for v in variants]
            entries.append({"id": f"{number}-{len(entries) + 1}", "title": title, "formats": formats,
                            "thumbnail": m.get("media_url_https"), "extractor": "twitter", "extractor_key": "Twitter",
                            "webpage_url": url})

    return post_info("Twitter", url, title, user.get("name"), entries)


def tiktok_post(ydl: yt_dlp.YoutubeDL, url: str) -> dict | None:
    """A TikTok photo post: its photos, from the data its page carries. None when it's a video, for yt-dlp."""

    try:
        page = page_of(ydl, url)
    except Exception:  # noqa: BLE001 -- then yt-dlp tries it, and says what's wrong
        return None

    found = re.search(r'<script[^>]*id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>(.*?)</script>', page, re.S)

    try:
        item = json.loads(found.group(1))["__DEFAULT_SCOPE__"]["webapp.video-detail"]["itemInfo"]["itemStruct"] if found else {}
    except (ValueError, KeyError, TypeError):
        return None

    images = (item.get("imagePost") or {}).get("images") or []

    if not images:
        return None

    title = (item.get("desc") or "").strip()[:100] or "TikTok photos"
    entries = []

    for image in images:
        links = (image.get("imageURL") or {}).get("urlList") or []
        if links:
            entries.append(photo_entry(links[0], title, image.get("imageWidth"), image.get("imageHeight")))

    return post_info("TikTok", url, title, (item.get("author") or {}).get("nickname"), entries) if entries else None


def read(ydl: yt_dlp.YoutubeDL, url: str) -> dict:
    """What a link holds: a post of photos read here when yt-dlp can't (Lemon8, X photos, TikTok photos), else
    as yt-dlp reads it."""
    host = (urlparse(url).hostname or "").lower()

    if LEMON8.search(host):
        return lemon8_post(ydl, url)

    if host in X_HOSTS and (number := X_POST.search(urlparse(url).path)):
        if (post := x_post(ydl, url, number.group(1))) is not None:
            return post

    if TIKTOK.search(host):
        if (post := tiktok_post(ydl, url)) is not None:
            return post

    return ydl.extract_info(url, download=False)


def post_looked(info: dict, items: list[dict]) -> dict:
    first = items[0]["info"]

    return {
        "kind": "post",
        "title": info.get("title") or first.get("title") or "Post",
        "uploader": info.get("uploader") or first.get("uploader") or first.get("channel"),
        "duration": None,
        "picture": small_picture(first),
        "site": info.get("extractor_key") or first.get("extractor_key"),
        "url": info.get("webpage_url") or first.get("webpage_url") or info.get("original_url"),
        "items": [{"kind": item["kind"], "picture": small_picture(item["info"])} for item in items],
        "heights": [],
        "sizes": {},
    }


def looked(info: dict) -> dict:
    items = pieces(info)

    if items is not None:
        return post_looked(info, items)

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

    # A page with neither (an X post of words alone, a link yt-dlp half reads): nothing to offer, said now rather
    # than as a download that fails
    if not heights and not best_audio and not any(f.get("url") for f in formats):
        raise Refused("There's no video or photo in it to download.")

    sizes: dict[str, int | None] = {}

    for h in heights:
        # The one most like what is downloaded: h264 where there is one, a size known, at its fullest
        best = max(named[h], key=lambda f: (f.get("vcodec", "").startswith("avc"), bool(f.get("filesize") or f.get("filesize_approx")), f.get("tbr") or 0))
        both = best.get("acodec") not in (None, "none")
        sizes[str(h)] = size_of([best] if both or not best_audio else [best, best_audio], info.get("duration"))

    sizes["audio"] = size_of([best_audio], info.get("duration")) if best_audio else None

    return {
        "kind": "video",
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
    return {**{k: job.get(k) for k in ("status", "percent", "stage", "speed", "eta", "name", "size", "title", "error")},
            "files": [{k: f[k] for k in ("name", "size", "role")} for f in job.get("files") or []]}


TOO_BIG = "It's bigger than the Drive takes. Pick a lower quality, or sound only."


def named(title: str | None, fallback: str) -> str:
    """A file name from a title: what a file may be called anywhere, not too long."""
    name = sanitize_filename(title or fallback, restricted=False).strip(" .") or fallback

    return name.encode()[:120].decode(errors="ignore").strip(" .") or fallback


def fetch_picture(ydl: yt_dlp.YoutubeDL, url: str, path: str, most_bytes: int, job: dict) -> str:
    """A picture from its link to path (its kind's ending added): through yt-dlp, so with the site's headers."""
    public_only(url)
    ending = os.path.splitext(urlparse(url).path)[1].lower()

    with ydl.urlopen(url) as response:
        if ending not in PICTURE_KINDS.values():
            ending = PICTURE_KINDS.get((response.headers.get("Content-Type") or "").split(";")[0].strip(), ".jpg")

        path += ending
        got = 0

        with open(path, "wb") as out:
            while chunk := response.read(1 << 16):
                if job["stop"]:
                    raise Stopped()

                got += len(chunk)

                if most_bytes and got > most_bytes:
                    raise Refused(TOO_BIG)

                out.write(chunk)

    return path


def kept(path: str, role: str) -> dict:
    return {"path": path, "name": os.path.basename(path), "size": os.path.getsize(path), "role": role}


def finished(folder: str) -> list[str]:
    return [os.path.join(folder, n) for n in os.listdir(folder) if not n.endswith((".part", ".ytdl", ".temp"))]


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

            if d["status"] == "downloading" and job["quality"] == "post":
                job["speed"] = int(d["speed"]) if d.get("speed") else None
                job["eta"] = None
            elif d["status"] == "downloading":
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
            if job["quality"] == "post":
                files = run_post(job, folder, heard, after)
            else:
                files = run_video(job, folder, heard, after, parts)

            job.update(status="done", percent=100, stage=None, speed=None, eta=None, files=files,
                       path=files[0]["path"], name=files[0]["name"], size=files[0]["size"])
        except Exception as e:  # noqa: BLE001 -- any way it ends is said on the job
            if job["stop"]:
                job.update(status="stopped", speed=None, eta=None)
            else:
                job.update(status="failed", speed=None, eta=None,
                           error=str(e) if isinstance(e, Refused) else plainly(e))
            shutil.rmtree(folder, ignore_errors=True)
        finally:
            job["ended"] = time.time()


def run_video(job: dict, folder: str, heard, after, parts: dict) -> list[dict]:
    """The video at the quality asked, and its cover picture when asked."""
    with yt_dlp.YoutubeDL(options(
                **selected(job["quality"]),
                outtmpl=os.path.join(folder, "%(title).120B.%(ext)s"),
                windowsfilenames=True,
                max_filesize=job["most_bytes"] or None,
                progress_hooks=[heard],
                postprocessor_hooks=[after],
    )) as ydl:
        info = read(ydl, job["url"])

        if looked(info)["kind"] == "post":
            raise Refused("That's a post of photos. Look at it again, then download its photos.")

        job["title"] = info.get("title")
        parts["of"] = len(info.get("requested_formats") or []) or 1
        ydl.process_ie_result(info, download=True)
        made = finished(folder)

        if not made:
            raise Refused(TOO_BIG)

        path = max(made, key=os.path.getsize)

        if job["most_bytes"] and os.path.getsize(path) > job["most_bytes"]:
            raise Refused(TOO_BIG)

        files = [kept(path, "video" if job["quality"] != "audio" else "sound")]
        picture = biggest_picture(info) if job.get("cover") else None

        if picture:
            job["stage"] = "cover"
            stem = os.path.splitext(path)[0] + " - cover"
            files.append(kept(fetch_picture(ydl, picture, stem, job["most_bytes"], job), "cover"))

    return files


def run_post(job: dict, folder: str, heard, after) -> list[dict]:
    """Every piece of a post, in its order: a photo at its full size, a video at its best."""
    with yt_dlp.YoutubeDL(options(ignore_no_formats_error=True)) as ydl:
        info = read(ydl, job["url"])
        items = pieces(info)

        if items is None:
            raise Refused("That's a video, not a post of photos. Look at it again.")

        title = info.get("title") or items[0]["info"].get("title")
        job["title"] = title
        name = named(title, "Post")
        files = []

        for n, item in enumerate(items, start=1):
            if job["stop"]:
                raise Stopped()

            job["percent"] = min(99, int((n - 1) / len(items) * 100))
            job["stage"] = f"{item['kind']} {n} of {len(items)}"
            stem = os.path.join(folder, f"{name} {n:02d}")

            if item["kind"] == "photo":
                files.append(kept(fetch_picture(ydl, biggest_picture(item["info"]), stem, job["most_bytes"], job), "photo"))
                continue

            before = set(finished(folder))

            with yt_dlp.YoutubeDL(options(**selected("best"), outtmpl=stem + ".%(ext)s", windowsfilenames=True,
                                          max_filesize=job["most_bytes"] or None,
                                          progress_hooks=[heard], postprocessor_hooks=[after])) as one:
                one.process_ie_result(item["info"], download=True)

            job["status"] = "downloading"
            made = [p for p in finished(folder) if p not in before]

            if not made or (job["most_bytes"] and max(os.path.getsize(p) for p in made) > job["most_bytes"]):
                raise Refused(TOO_BIG)

            files.append(kept(max(made, key=os.path.getsize), "video"))

    return files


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
        with yt_dlp.YoutubeDL(options(ignore_no_formats_error=True)) as ydl:
            info = read(ydl, url)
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
           "cover": bool(body.get("cover")) and quality not in ("audio", "post"), "files": [],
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


@app.get("/jobs/<job_id>/files/<int:n>")
def nth_file(job_id: str, n: int):
    job = job_or_404(job_id)
    files = job.get("files") or []

    if job["status"] != "done" or n >= len(files) or not os.path.exists(files[n]["path"]):
        raise Refused("It isn't downloaded yet.")

    return send_file(files[n]["path"], as_attachment=True, download_name=files[n]["name"], conditional=False)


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
