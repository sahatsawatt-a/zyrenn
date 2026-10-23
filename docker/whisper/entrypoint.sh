#!/usr/bin/env bash
# Zyrenn's speech-to-text (from Prism's): make sure the models are on disk, then hand off to the HTTP wrapper.
set -euo pipefail

MODEL_DIR="${STT_MODEL_DIR:-/models}"
MODEL="${STT_MODEL:-ggml-large-v3-turbo-q8_0}"
VAD_MODEL="${STT_VAD_MODEL:-ggml-silero-v5.1.2}"

mkdir -p "${MODEL_DIR}"

# Fetch a model once — models live on a named volume, so this only runs on the very first boot (or after the
# volume is wiped). Downloaded to a temp name and moved into place so a killed download never leaves a
# half-file that looks complete.
fetch() {  # $1 = filename (no dir), $2 = url
  local path="${MODEL_DIR}/$1"
  if [ -f "${path}" ]; then
    echo "[whisper] ${1} present"
    return
  fi
  echo "[whisper] ${1} not present — downloading from ${2}"
  curl -fL --retry 3 -o "${path}.part" "${2}"
  mv "${path}.part" "${path}"
  echo "[whisper] ${1} ready"
}

fetch "${MODEL}.bin"     "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${MODEL}.bin"
# The silero VAD model (~2 MB): lets whisper skip silence instead of transcribing (and hallucinating in) it.
fetch "${VAD_MODEL}.bin" "https://huggingface.co/ggml-org/whisper-vad/resolve/main/${VAD_MODEL}.bin"

exec python3 /opt/whisper/server.py
