# The picture model (server.py): DINOv2 behind a small HTTP server, its weights
# baked in so it starts without reaching out. Built by docker-compose.dino.yml.
FROM python:3.12-slim

# PyTorch for the GPU (CUDA 12.1 runs on 12.x drivers); TORCH=cpu builds a far
# smaller image for a machine with none
ARG TORCH=cu121
RUN pip install --no-cache-dir torch==2.5.1 --index-url https://download.pytorch.org/whl/${TORCH}

COPY requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

ENV HF_HOME=/opt/models
ARG DINO_MODEL=facebook/dinov2-base
RUN python -c "from transformers import AutoImageProcessor, AutoModel; \
AutoImageProcessor.from_pretrained('${DINO_MODEL}'); AutoModel.from_pretrained('${DINO_MODEL}')" \
    && chmod -R a+rX /opt/models

# Never fetch at run time: what it needs is already here
ENV HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 DINO_MODEL=${DINO_MODEL} PYTHONUNBUFFERED=1

COPY server.py /srv/server.py
USER nobody
WORKDIR /srv
EXPOSE 3000
CMD ["python", "/srv/server.py"]
