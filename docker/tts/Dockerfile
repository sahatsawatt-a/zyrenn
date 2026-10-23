# Zyrenn's text-to-speech (server.py, #83): F5-TTS Thai (copies a voice; Thai, English, both), Kokoro (English,
# its own voices) and MMS-TTS Thai (one Thai voice), on the GPU. Built by docker-compose.tts.yml. Weights are
# fetched on first use into the `tts-models` volume; F5-TTS Thai's (VIZINTZOR) by the entrypoint below. Built with
# ./docker as its context, so runlog.py (the log of long runs) comes from there, one copy for all.
FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg espeak-ng curl libsndfile1 \
    && rm -rf /var/lib/apt/lists/*

ENV PIP_NO_CACHE_DIR=1 PIP_DEFAULT_TIMEOUT=180 PYTHONUNBUFFERED=1 PYTHONUTF8=1 HF_HOME=/models/hf
RUN pip install torch==2.6.0 torchaudio==2.6.0 --index-url https://download.pytorch.org/whl/cu118 \
    && pip install f5-tts kokoro soundfile flask
# Kokoro's English pronunciation (misaki) needs spaCy's small English model; it would fetch it on first use, which
# a container that can't write its packages can't do
RUN python -m spacy download en_core_web_sm
# bench.py hear: scores what Whisper heard against what was said
RUN pip install rapidfuzz requests

COPY tts/engines /srv/tts/engines
COPY tts/server.py tts/train.py tts/bench.py tts/narrate.py tts/try_learning.py /srv/tts/
COPY tts/entrypoint.sh /srv/tts/entrypoint.sh
COPY runlog.py /srv/runlog.py

# F5's trainer finds a prepared set by name in a data folder beside its package (train.py links each voice's
# there), so that folder is the speaker's to write
RUN useradd -m -u 1000 speaker && mkdir -p /models /voices /usr/local/lib/python3.12/data \
    && chown speaker /models /voices /usr/local/lib/python3.12/data
USER speaker
WORKDIR /srv/tts
EXPOSE 3000
ENTRYPOINT ["sh", "/srv/tts/entrypoint.sh"]
