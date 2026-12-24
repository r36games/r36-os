#!/bin/bash
# Checked-against: ultra_mesa_build.sh builds the console's graphics driver on the build host and nothing builds a node addon
# (the other build.sh files on this PC build unrelated projects); this builds ultra-run's native half
# (native/ultra_native.c + native/ultra_audio.c) as ultra_native.node.
# Usage: bash ultra_run_build.sh x64    on the home server, for the PC proof (links the machine's own SDL2 and GLES libraries)
#        bash ultra_run_build.sh a64    with an aarch64 cross compiler (CC_A64, default aarch64-linux-gnu-gcc), for the console
# NODE_INC: node's headers (include/node of a node tarball). SYSROOT: the console's headers and the two libraries it
# links (include/SDL2, include/GLES3, include/EGL, include/KHR, lib/libSDL2-2.0.so.0, lib/libGLESv2.so.2), copied from
# the console itself so the addon is built against exactly what it will load there.
set -e
cd "$(dirname "$0")"
NODE_INC=${NODE_INC:-../dl/node-v22.24.0-linux-x64/include/node}
SYSROOT=${SYSROOT:-../sysroot-a64}
SRC="native/ultra_native.c native/ultra_audio.c native/ultra_gpuc.c native/ultra_rumble.c"
FLAGS="-shared -fPIC -O2 -Wall -Wno-unused-function -Wno-misleading-indentation -I$NODE_INC -I$SYSROOT/include"
case "$1" in
  x64) mkdir -p out/x64; gcc $FLAGS $SRC -o out/x64/ultra_native.node /usr/lib/x86_64-linux-gnu/libSDL2-2.0.so.0 /usr/lib/x86_64-linux-gnu/libGLESv2.so.2 -lm; ls -la out/x64/ultra_native.node;;
  # (23 Dec 2026) for the console's own processor, a Cortex-A35, which runs instructions in the order they come: the sound effects took about two thirds of the time (fx-bench, an arm64 computer). No -ffast-math: it lets NaN and infinity checks go
  a64) mkdir -p out/a64; ${CC_A64:-aarch64-linux-gnu-gcc} $FLAGS -O3 -mcpu=cortex-a35 -fno-math-errno -fno-trapping-math $SRC -o out/a64/ultra_native.node $SYSROOT/lib/libSDL2-2.0.so.0 $SYSROOT/lib/libGLESv2.so.2 -lm -Wl,--allow-shlib-undefined; ls -la out/a64/ultra_native.node;;
  *) echo "usage: bash ultra_run_build.sh x64|a64"; exit 1;;
esac
