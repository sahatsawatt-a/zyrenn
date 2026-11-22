# Zyrenn's office converter (server.py): LibreOffice Calc, headless, behind a small Flask server. Makes the
# spreadsheets PhpSpreadsheet can't read -- Apple Numbers, Excel's xlsb, StarOffice, Lotus -- into xlsx, and
# OpenDocument ones both ways (App\Support\Spreadsheet\Office). CPU only. Built by docker/office/compose.yml.
FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
        libreoffice-calc-nogui \
        fonts-thai-tlwg fonts-noto-core \
        python3 python3-flask \
        curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ENV PYTHONUNBUFFERED=1 HOME=/tmp

COPY server.py /srv/server.py
USER nobody
WORKDIR /tmp
EXPOSE 3000
CMD ["python3", "/srv/server.py"]
