# Zyrenn's text reader (server.py): Tesseract with its Thai and English models, and poppler for PDFs,
# behind a small Flask server, and PyMuPDF for a digital PDF's own text and pictures (#77). CPU only, and small.
# Built by docker/ocr/compose.yml.
FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
        tesseract-ocr tesseract-ocr-tha tesseract-ocr-eng \
        poppler-utils \
        python3 python3-flask python3-pil python3-pip \
        curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# PyMuPDF for a digital PDF's own text and the pictures it holds (#77): the newest, as measured -- Debian's is 1.21
RUN pip3 install --no-cache-dir --break-system-packages pymupdf

# One page at a time, and Tesseract kept to a thread: the machine runs much else
ENV OMP_THREAD_LIMIT=1 PYTHONUNBUFFERED=1

COPY server.py /srv/server.py
USER nobody
WORKDIR /tmp
EXPOSE 3000
CMD ["python3", "/srv/server.py"]
