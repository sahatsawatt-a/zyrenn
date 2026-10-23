# The browser that browser checks, page shots and PDFs run in: Playwright's
# own image, with a sound server added so a filmed check can hear what its
# page plays (sound.mjs). PulseAudio has no speakers here: each film plays
# into a sound card of its own that is only ever recorded.
FROM mcr.microsoft.com/playwright:v1.61.0-noble

RUN apt-get update \
    && apt-get install -y --no-install-recommends pulseaudio pulseaudio-utils \
    && rm -rf /var/lib/apt/lists/*
