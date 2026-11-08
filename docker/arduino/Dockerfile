# Zyrenn's Arduino compiler (server.py): arduino-cli with the AVR core (Uno, Nano, Mega) and the Servo
# library, and the ESP32 core (#169: a thing's program, for the classic ESP32 only) with the libraries a
# thing's program uses, behind a small Flask server. CPU only. Built by docker/arduino/compose.yml.
FROM debian:bookworm-slim

ARG ARDUINO_CLI=1.5.1
# The ESP32 core as the owner's bench runs it (2026-11-07)
ARG ESP32_CORE=3.3.12
ARG ESP32_INDEX=https://espressif.github.io/arduino-esp32/package_esp32_index.json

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

# The ESP32 core, kept to the classic ESP32's own: its Xtensa compiler, its libraries, esptool. The
# other chips' (C3, C6, S3, P4 ... and the RISC-V compiler, 2 GB of it) and the debuggers go in the same
# layer, so they never take room in the image
RUN arduino-cli core update-index --additional-urls "$ESP32_INDEX" \
    && arduino-cli core install "esp32:esp32@${ESP32_CORE}" --additional-urls "$ESP32_INDEX" \
    && arduino-cli lib install "DHT sensor library@1.4.7" "Adafruit Unified Sensor@1.1.15" \
        "ESP32Servo@3.2.1" "PubSubClient@2.8.0" "ArduinoJson@7.4.3" \
    && cd /opt/arduino/data/packages/esp32/tools \
    && for tool in *; do \
        case "$tool" in esp-x32|esp32-libs|esptool_py|mkspiffs|mklittlefs) ;; *) rm -rf "$tool" ;; esac; \
    done \
    && rm -rf /opt/arduino/downloads && mkdir -p /opt/arduino/downloads

COPY server.py /srv/server.py
USER nobody
WORKDIR /tmp
EXPOSE 3000
CMD ["python3", "/srv/server.py"]
