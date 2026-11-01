# Zyrenn's text reader (server.py): Tesseract with its Thai and English models, and poppler for PDFs,
# behind a small Flask server. CPU only, and small. Built by docker/ocr/compose.yml.
FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
        tesseract-ocr tesseract-ocr-tha tesseract-ocr-eng \
        poppler-utils \
        python3 python3-flask python3-pil \
        curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# One page at a time, and Tesseract kept to a thread: the machine runs much else
ENV OMP_THREAD_LIMIT=1 PYTHONUNBUFFERED=1

COPY server.py /srv/server.py
USER nobody
WORKDIR /tmp
EXPOSE 3000
CMD ["python3", "/srv/server.py"]
