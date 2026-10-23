#!/bin/sh
# Zyrenn's text-to-speech: F5-TTS Thai's weights on disk once (1.3 GB, VIZINTZOR/F5-TTS-THAI on Hugging Face),
# then the server. Downloaded to a temp name and moved into place, so a killed download never looks complete.
set -eu
DIR=/models/f5-thai
mkdir -p "$DIR"
for f in model_1000000.pt vocab.txt; do
  if [ ! -f "$DIR/$f" ]; then
    echo "[tts] fetching $f"
    curl -fL --retry 3 -o "$DIR/$f.part" "https://huggingface.co/VIZINTZOR/F5-TTS-THAI/resolve/main/$f"
    mv "$DIR/$f.part" "$DIR/$f"
  fi
done
exec python server.py
