# Zyrenn's Arduino compiler (server.py): arduino-cli with the AVR core (Uno, Nano, Mega) and the Servo
# library, behind a small Flask server. CPU only, and small. Built by docker/arduino/compose.yml.
FROM debian:bookworm-slim

ARG ARDUINO_CLI=1.5.1

RUN apt-get update && apt-get install -y --no-install-recommends \
        python3 python3-flask \
        curl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && curl -fsSL "https://downloads.arduino.cc/arduino-cli/arduino-cli_${ARDUINO_CLI}_Linux_64bit.tar.gz" \
        | tar -xz -C /usr/local/bin arduino-cli

# The cores and libraries baked in, read-only once built; what a compile makes goes to /tmp
ENV ARDUINO_DIRECTORIES_DATA=/opt/arduino/data \
    ARDUINO_DIRECTORIES_DOWNLOADS=/opt/arduino/downloads \
    ARDUINO_DIRECTORIES_USER=/opt/arduino/user \
    ARDUINO_BUILD_CACHE_PATH=/tmp/arduino-cache \
    ARDUINO_UPDATER_ENABLE_NOTIFICATION=false \
    ARDUINO_METRICS_ENABLED=false \
    HOME=/tmp \
    PYTHONUNBUFFERED=1

RUN arduino-cli core update-index \
    && arduino-cli core install arduino:avr \
    && arduino-cli lib install Servo \
    && rm -rf /opt/arduino/downloads && mkdir -p /opt/arduino/downloads

COPY server.py /srv/server.py
USER nobody
WORKDIR /tmp
EXPOSE 3000
CMD ["python3", "/srv/server.py"]
