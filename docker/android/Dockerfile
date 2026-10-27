# The Android devices' service (docker/android/server.mjs): adb for the
# phones and tablets on the machine's USB (or paired over Wi-Fi), ffmpeg to
# make a check's film, and fonts for its captions -- Thai ones too.
FROM node:22-alpine

RUN apk add --no-cache android-tools ffmpeg font-noto font-noto-thai

WORKDIR /srv
