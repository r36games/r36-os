#!/bin/bash
# Builds the native part (window, GLES 3 calls, sound mixer) for the computer you are on, into out/x64 or out/a64.
# Needs a C compiler, pkg-config, and the SDL2 and GLES 3 development packages (Debian: libsdl2-dev libgles-dev).
# NODE_INC: node's C headers; taken from your node install, or downloaded once from nodejs.org into .cache/.
set -euo pipefail
cd "$(dirname "$0")/.."
V=$(node -p process.versions.node); A=$(node -p "process.arch === 'arm64' ? 'a64' : 'x64'")
if [ -z "${NODE_INC:-}" ]; then NODE_INC=$(node -p "require('path').join(process.execPath, '../../include/node')")
  if [ ! -f "$NODE_INC/node_api.h" ]; then mkdir -p .cache; NODE_INC=.cache/node-v$V/include/node
    [ -f "$NODE_INC/node_api.h" ] || curl -fsSL "https://nodejs.org/dist/v$V/node-v$V-headers.tar.gz" | tar -xz -C .cache; fi; fi
mkdir -p "out/$A"
${CC:-gcc} -shared -fPIC -O2 -Wall -Wno-unused-function -Wno-misleading-indentation -I"$NODE_INC" native/ultra_native.c native/ultra_audio.c native/ultra_gpuc.c native/ultra_rumble.c \
  $(pkg-config --cflags --libs sdl2 glesv2) -lm -o "out/$A/ultra_native.node"
echo "built out/$A/ultra_native.node"
