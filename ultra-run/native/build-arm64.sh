#!/bin/bash
# Builds the native part for the handhelds: 64-bit ARM against Debian 10 (glibc 2.28, SDL 2.0.9), the oldest base that
# Node 22 itself accepts, so one file loads on every system with glibc 2.28 or newer. Needs docker; nothing is installed on
# your computer. Output: out/a64/ultra_native.node
set -euo pipefail
cd "$(dirname "$0")/.."
V=${NODE_VERSION:-22.24.0}; mkdir -p .cache out/a64
[ -f ".cache/node-v$V/include/node/node_api.h" ] || curl -fsSL "https://nodejs.org/dist/v$V/node-v$V-headers.tar.gz" | tar -xz -C .cache
docker run --rm -v "$PWD/native:/src:ro" -v "$PWD/.cache/node-v$V/include/node:/nodeinc:ro" -v "$PWD/out/a64:/out" debian:buster bash -c '
set -e; export DEBIAN_FRONTEND=noninteractive
printf "deb http://archive.debian.org/debian buster main\ndeb http://archive.debian.org/debian-security buster/updates main\n" > /etc/apt/sources.list
dpkg --add-architecture arm64; apt-get -o Acquire::Check-Valid-Until=false update -qq
apt-get install -y -qq --no-install-recommends gcc-aarch64-linux-gnu libc6-dev-arm64-cross libsdl2-dev:arm64 libgles2-mesa-dev:arm64 binutils-aarch64-linux-gnu >/dev/null
aarch64-linux-gnu-gcc -shared -fPIC -O3 -mcpu=cortex-a35 -fno-math-errno -fno-trapping-math -Wall -Wno-unused-function -Wno-misleading-indentation -I/nodeinc /src/ultra_native.c /src/ultra_audio.c /src/ultra_gpuc.c /src/ultra_rumble.c -o /out/ultra_native.node \
  /usr/lib/aarch64-linux-gnu/libSDL2-2.0.so.0 /usr/lib/aarch64-linux-gnu/libGLESv2.so.2 -lm -Wl,--allow-shlib-undefined
echo "newest glibc symbol: $(aarch64-linux-gnu-objdump -T /out/ultra_native.node | grep -o "GLIBC_[0-9.]*" | sort -V -u | tail -1)"
chmod a+rw /out/ultra_native.node'
echo "built out/a64/ultra_native.node"
