#!/bin/bash
# Builds the card's three small C programs (arm64), which are not kept in this repo as binaries: overlay/usr/local/bin/ultra-splash,
# overlay/usr/local/bin/r36-landing and overlay/usr/local/lib/r36/r36-memguard (static), in a Debian trixie container (the image's own Debian), with the
# Debian cross compiler, so any x86 machine with docker makes the same binary. 17 Dec 2026.
set -euo pipefail
D=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$D/overlay/usr/local/bin" "$D/overlay/usr/local/lib/r36"
docker run --rm -v "$D":/s debian:trixie bash -c 'apt-get -qq update >/dev/null && apt-get -qq install -y --no-install-recommends gcc-aarch64-linux-gnu libc6-dev-arm64-cross >/dev/null && dpkg --add-architecture arm64 && apt-get -qq update >/dev/null && apt-get -qq install -y --no-install-recommends libasound2-dev:arm64 >/dev/null 2>&1 \
  && aarch64-linux-gnu-gcc -O2 -Wall -o /s/overlay/usr/local/bin/r36-landing.new /s/r36-landing.c -lasound -lm && mv /s/overlay/usr/local/bin/r36-landing.new /s/overlay/usr/local/bin/r36-landing \
  && aarch64-linux-gnu-gcc -O2 -Wall -DBUILT_FROM="\"$(sha256sum < /s/ultra-splash.c | cut -c1-64)\"" -o /s/overlay/usr/local/bin/ultra-splash.new /s/ultra-splash.c -lm && mv /s/overlay/usr/local/bin/ultra-splash.new /s/overlay/usr/local/bin/ultra-splash \
  && aarch64-linux-gnu-gcc -O2 -Wall -static -s -o /s/overlay/usr/local/lib/r36/r36-memguard.new /s/r36-memguard.c && mv /s/overlay/usr/local/lib/r36/r36-memguard.new /s/overlay/usr/local/lib/r36/r36-memguard \
  && chown '"$(id -u):$(id -g)"' /s/overlay/usr/local/lib/r36/r36-memguard /s/overlay/usr/local/bin/ultra-splash /s/overlay/usr/local/bin/r36-landing && chmod 755 /s/overlay/usr/local/lib/r36/r36-memguard /s/overlay/usr/local/bin/ultra-splash /s/overlay/usr/local/bin/r36-landing'
sha256sum "$D/overlay/usr/local/bin/ultra-splash" "$D/overlay/usr/local/bin/r36-landing"
