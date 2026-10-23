#!/bin/sh
# The sound server a filmed check plays into (sound.mjs): no speakers, one
# quiet card for the shared browser, and a socket at PULSE_SERVER. Should
# it not start, films are made silent, as before.
mkdir -p /tmp/pulse
# What a start before this one left: a restart keeps /tmp and the runtime
# link, and the daemon refuses to start beside them
rm -rf /tmp/pulse/native /tmp/pulse-* "$HOME"/.config/pulse/*-runtime
pulseaudio --daemonize=yes --exit-idle-time=-1 --disallow-exit -n \
    --load="module-native-protocol-unix socket=/tmp/pulse/native auth-anonymous=1" \
    --load="module-null-sink sink_name=quiet" >/tmp/pulse.log 2>&1 \
    || echo 'no sound server: films are silent'
