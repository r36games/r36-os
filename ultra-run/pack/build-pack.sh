#!/bin/bash
# Checked-against: ../../build/make-rto.sh (the player's own files, laid over this), build/r36s-image/assemble.sh (unpacks this into
# /opt/r36), the file list of a 0.3.10 card. 23 Dec 2026.
# Makes dist/r36-player-base.zip: what the player needs beside its own files. Node.js for arm64, its two libraries, the native part, the
# fonts, sounds, console pictures, the store's public key and the licences. Run native/build-arm64.sh first. Every download is checked.
#   bash ultra-run/pack/build-pack.sh
set -euo pipefail
cd "$(dirname "$0")/.."; R=$PWD; TOP=$(cd .. && pwd); NV=22.24.0
[ -f out/a64/ultra_native.node ] || { echo "run: bash native/build-arm64.sh"; exit 1; }
mkdir -p .cache "$TOP/dist"; B=$(mktemp -d); P=$B/ports/r36-games-os; mkdir -p "$P/node/bin" "$P/fonts" "$P/licenses" "$P/out/a64"
T=node-v$NV-linux-arm64.tar.xz; [ -f ".cache/$T" ] || curl -fsSL -o ".cache/$T" "https://nodejs.org/dist/v$NV/$T"
curl -fsSL "https://nodejs.org/dist/v$NV/SHASUMS256.txt" | grep " $T\$" | (cd .cache && sha256sum -c -)
tar -xJf ".cache/$T" -C "$B" "node-v$NV-linux-arm64/bin/node" "node-v$NV-linux-arm64/LICENSE"
mv "$B/node-v$NV-linux-arm64/bin/node" "$P/node/bin/node"; mv "$B/node-v$NV-linux-arm64/LICENSE" "$P/licenses/node-LICENSE.txt"
cp package.json package-lock.json "$P/"; (cd "$P" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --os=linux --cpu=arm64 --libc=glibc >/dev/null)
[ -f "$P/node_modules/@napi-rs/canvas-linux-arm64-gnu/skia.linux-arm64-gnu.node" ] || { echo "the arm64 canvas module is missing"; exit 1; }
cp fonts/R36Sans-*.ttf "$P/fonts/"; cp out/a64/ultra_native.node "$P/out/a64/"; cp -r keys net device-art menu-sounds "$P/"
cp "$TOP/LICENSING.md" "$TOP/THIRD-PARTY-NOTICES.md" "$TOP/TRADEMARKS.md" "$P/"; cp -r "$TOP/LICENSES/." "$P/licenses/"; cp native/minimp3-LICENSE.txt "$P/licenses/"
python3 - "$B" "$TOP/dist/r36-player-base.zip" <<'PY'
import os, sys, zipfile
b, out = sys.argv[1:3]; n = 0
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for d, ds, fs in os.walk(os.path.join(b, 'ports')):
        ds[:] = sorted(x for x in ds if x != '.bin' and x != 'canvas-linux-arm64-musl')
        for f in sorted(fs):
            if f == '.package-lock.json': continue
            p = os.path.join(d, f); z.write(p, os.path.relpath(p, b)); n += 1
print(n, 'files in', os.path.basename(out))
PY
