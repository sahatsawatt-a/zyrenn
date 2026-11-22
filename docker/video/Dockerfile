# Zyrenn's video downloader (server.py): yt-dlp and ffmpeg behind a small Flask server, brought over from
# AcadeSK's tools/vdo_downloader. CPU only. Built by docker/video/compose.yml.
#
# yt-dlp changes every few weeks as the sites do: `docker compose build --no-cache video` takes the newest.
# YouTube needs a JavaScript runtime for yt-dlp to read its pages (yt-dlp-ejs, in yt-dlp[default]): Deno.
FROM python:3.12-slim-bookworm

RUN apt-get update && apt-get install -y --no-install-recommends \
        ffmpeg curl ca-certificates unzip \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://github.com/denoland/deno/releases/latest/download/deno-x86_64-unknown-linux-gnu.zip -o /tmp/deno.zip \
    && unzip -q /tmp/deno.zip -d /usr/local/bin && rm /tmp/deno.zip && chmod 755 /usr/local/bin/deno

RUN pip install --no-cache-dir flask==3.1.* "yt-dlp[default]"

ENV PYTHONUNBUFFERED=1 HOME=/tmp DENO_DIR=/tmp/deno

COPY server.py /srv/server.py
RUN mkdir -p /work && chown nobody /work
USER nobody
WORKDIR /tmp
EXPOSE 3000
CMD ["python3", "/srv/server.py"]
