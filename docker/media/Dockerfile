# The video service (docker/media/server.mjs): ffmpeg and ffprobe to read a
# video, draw its frames and make an edit of it, and fonts for the words laid
# on one -- Thai ones too.
FROM node:22-alpine

RUN apk add --no-cache ffmpeg font-noto font-noto-thai

WORKDIR /srv
