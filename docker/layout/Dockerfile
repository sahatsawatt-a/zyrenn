# Zyrenn's document reader (server.py, #86): each way of reading a page's layout on its own, for the Lab.
# Tesseract (Thai and English) and poppler, PaddleOCR 3 (PP-DocLayout_plus-L, PP-StructureV3 with its Thai
# model) on the GPU, and Typhoon OCR through the Ollama container. Built by docker-compose.layout.yml, with
# ./docker as its context so AcadeSK's Thai clean-up comes from docker/ocr/server.py, not a copy.
#
# Docling, DocLayout-YOLO and MinerU were measured too (docker/layout/methods), but each wants a PyTorch of
# its own (about 6 GB apiece): the Lab shows them on the test pages only.
FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
        tesseract-ocr tesseract-ocr-tha tesseract-ocr-eng poppler-utils \
        libgl1 libglib2.0-0 libgomp1 libxcb1 libsm6 libxext6 libxrender1 curl \
    && rm -rf /var/lib/apt/lists/*

ENV PIP_NO_CACHE_DIR=1 PIP_DEFAULT_TIMEOUT=180 PYTHONUNBUFFERED=1 PYTHONUTF8=1 \
    PADDLE_PDX_CACHE_HOME=/models/paddlex HF_HOME=/models/hf
RUN pip install paddlepaddle-gpu==3.0.0 -i https://www.paddlepaddle.org.cn/packages/stable/cu118/ \
    && pip install "paddleocr[doc-parser]" flask pillow
# Typhoon OCR 2B on the GPU (typhoon_hf) and DocLayout-YOLO (yolo_layout): the versions #86 measured them with
RUN pip install torch==2.6.0 torchvision==0.21.0 --index-url https://download.pytorch.org/whl/cu118 \
    && pip install transformers==5.20.1 accelerate==1.15.0 qwen-vl-utils==0.0.14 doclayout-yolo==0.0.4
# PyTorch brings cuDNN 9 in place of Paddle's cuDNN 8 (one pip package, nvidia-cudnn-cu11). Their libraries are named
# apart (libcudnn.so.8 / .so.9), so Paddle's goes back in a folder of its own on the library path; PyTorch loads its own
RUN pip install --no-deps --target /opt/cudnn8 nvidia-cudnn-cu11==8.9.6.50
ENV LD_LIBRARY_PATH=/opt/cudnn8/nvidia/cudnn/lib

COPY ocr/server.py /srv/ocr_server.py
COPY runlog.py /srv/runlog.py
COPY layout/methods /srv/layout/methods
COPY layout/server.py /srv/layout/server.py
ENV OCR_SERVER=/srv/ocr_server.py

RUN useradd -m -u 1000 reader && mkdir -p /models && chown reader /models
USER reader
WORKDIR /srv/layout
EXPOSE 3000
CMD ["python", "server.py"]
