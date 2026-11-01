# Zyrenn's speech-to-text (server.py): whisper.cpp, GPU (CUDA) with a CPU fallback, brought over from
# Prism's docker/whisper. Built by docker/whisper/compose.yml; the context is this folder.
#
# Nothing leaves the machine: a recording in the Drive is transcribed here. Two binaries are built -- a CUDA one
# and a CPU one -- and server.py picks between them by whether a GPU is visible. ffmpeg is here too, so any
# audio or video the Drive takes is made 16 kHz mono before whisper sees it.
#
# The builder stage is Prism's, line for line, so a machine that built Prism's image reuses its compiled layers.
# Pinned whisper.cpp so a rebuild is the same build. Bump WHISPER_REF to move it.

ARG CUDA_VERSION=12.4.1
# v1.9.x is the first line with built-in VAD (--vad + a silero model) — silence is skipped, not transcribed.
ARG WHISPER_REF=v1.9.1

# ── builder: compile both whisper-cli variants (CUDA + CPU) ─────────────────────────────────────────
FROM nvidia/cuda:${CUDA_VERSION}-devel-ubuntu22.04 AS builder
ARG WHISPER_REF
RUN apt-get update && apt-get install -y --no-install-recommends \
      git cmake build-essential ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /src
RUN git clone --depth 1 --branch ${WHISPER_REF} https://github.com/ggerganov/whisper.cpp .

# CUDA build. ONE arch -- 75, the GTX 1650 (Turing) this box actually has. Compiling for a range (75..90) built
# every flash-attention kernel five times over, which multiplied each nvcc's memory ~5x; four of those at once
# (-j4) exhausted the WSL VM's RAM and took the whole VM down mid-build. One arch + -j2 keeps the peak small.
# (Different GPU later => change the arch and rebuild.) Static ggml/whisper (BUILD_SHARED_LIBS=OFF) so the runtime
# stage copies a single file; only the CUDA runtime libs stay dynamic (they live in the runtime base image).
RUN cmake -B build-cuda -DGGML_CUDA=ON -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_EXAMPLES=ON \
      -DCMAKE_BUILD_TYPE=Release -DCMAKE_CUDA_ARCHITECTURES="75" \
    && cmake --build build-cuda -j2 --config Release --target whisper-cli

# CPU-only build -- the fallback binary, needs no CUDA driver to even start (a CUDA binary won't load without
# libcuda). This is what runs when no GPU is visible. Capped at -j4 too, so a rebuild never starves the VM.
RUN cmake -B build-cpu -DGGML_CUDA=OFF -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_EXAMPLES=ON \
      -DCMAKE_BUILD_TYPE=Release \
    && cmake --build build-cpu -j4 --config Release --target whisper-cli

# ── runtime: CUDA runtime libs + ffmpeg + a tiny Flask wrapper ──────────────────────────────────────
FROM nvidia/cuda:${CUDA_VERSION}-runtime-ubuntu22.04
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg python3 python3-pip curl ca-certificates libgomp1 \
    && pip3 install --no-cache-dir --break-system-packages flask==3.0.3 2>/dev/null \
       || pip3 install --no-cache-dir flask==3.0.3 \
    && rm -rf /var/lib/apt/lists/*

# The image's CUDA "forward compatibility" libraries work only on datacenter GPUs: on a GeForce (the RTX 2060
# here, driver 535) they make CUDA fail to start ("forward compatibility was attempted on non supported HW")
# and whisper quietly runs on the CPU. Without them the host driver's own libcuda is used, which runs this
# CUDA 12.4 build by minor-version compatibility -- the kernels are built for the card (arch 75), so nothing
# is compiled at run time.
RUN rm -rf /usr/local/cuda-*/compat && ldconfig

WORKDIR /opt/whisper
COPY --from=builder /src/build-cuda/bin/whisper-cli /opt/whisper/whisper-cli-cuda
COPY --from=builder /src/build-cpu/bin/whisper-cli  /opt/whisper/whisper-cli-cpu
COPY server.py     /opt/whisper/server.py
COPY entrypoint.sh /usr/local/bin/stt-entrypoint
RUN chmod +x /opt/whisper/whisper-cli-cuda /opt/whisper/whisper-cli-cpu /usr/local/bin/stt-entrypoint

# The model lives on a named volume (mounted at /models) so the download happens once, not per rebuild.
# Default is large-v3-TURBO (q8_0): its distilled decoder RECOVERS from whisper's long-form repetition-loop bug
# (whisper.cpp #3744) that hangs the full large-v3 forever on hard recordings. Fits the RTX 2060's 6 GB beside the picture model. Switch
# STT_MODEL to ggml-large-v3-q5_0 for max accuracy on short/clean clips.
ENV STT_MODEL=ggml-large-v3-turbo-q8_0 \
    STT_VAD_MODEL=ggml-silero-v5.1.2 \
    STT_MODEL_DIR=/models \
    STT_PORT=3000 \
    STT_THREADS=8
EXPOSE 3000

ENTRYPOINT ["/usr/local/bin/stt-entrypoint"]
