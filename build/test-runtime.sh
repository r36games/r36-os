#!/bin/bash
# Checked-against: test-door.mjs (the manifest, the signature, what a bundle may hold). 20 Dec 2026. Makes one signed test runtime for a TEST card. Runs where the test key is; the key never goes anywhere
#   bash build/test-runtime.sh ULTRA_RUN_FOLDER ADD_ON.node NAME OUT_FOLDER      then: link-client.mjs testruntime OUT_FOLDER/NAME, and launch a game with {runtime: NAME}
#   bash build/test-runtime.sh key                                                makes the test key once (~/r36os-build/keys/test-ed25519.pem, .pub): never the release key
set -euo pipefail; K=${TEST_PEM:-$HOME/r36os-build/keys/test-ed25519.pem}; pub() { openssl pkey -in "$1" -pubout -outform DER | tail -c 32 | od -An -v -tx1 | tr -d ' \n'; }
if [ "${1:-}" = key ]; then [ -e "$K" ] || (umask 077; openssl genpkey -algorithm ed25519 -out "$K"); pub "$K" > "${K%.pem}.pub"; echo >> "${K%.pem}.pub"; U=$HOME/r36os-build/keys/update-ed25519.pem; [ ! -e "$U" ] || [ "$(pub "$K")" != "$(pub "$U")" ] || { echo "the test key is the release key"; exit 1; }; echo "test key, public half: $(pub "$K")"; exit 0; fi
R=$(readlink -f "$1"); A=$(readlink -f "$2"); N=$3; O=$4/$N; [[ "$N" =~ ^[a-z0-9][a-z0-9._-]{0,60}$ ]] || { echo "a name of small letters, digits, . _ -"; exit 1; }
[ -s "$R/ultra-run.mjs" ] || { echo "no runtime in $R"; exit 1; }; [ "$(head -c 20 "$A" | od -An -tx1 | tr -d ' \n' | cut -c1-8,37-40)" = 7f454c46b700 ] || { echo "the add-on is not built for the console"; exit 1; }
mkdir -p "$O"; tar --sort=name --owner=0 --group=0 --numeric-owner --mtime=@0 --exclude=./games --exclude=./node_modules --exclude=./out --exclude=./state --exclude=./dev --exclude=./proof --exclude='*.test.mjs' --exclude='./log.txt*' --exclude=./.compile-cache \
  --transform="s,^$(basename "$A")\$,out/a64/ultra_native.node," -cf - -C "$R" . -C "$(dirname "$A")" "$(basename "$A")" | zstd -q -12 -f -o "$O/bundle.tar.zst"
printf '{"kind":"r36-test-runtime","name":"%s","sha256":"%s","size":%s,"made":"%s"}' "$N" "$(sha256sum < "$O/bundle.tar.zst" | cut -c1-64)" "$(stat -c %s "$O/bundle.tar.zst")" "$(date -u +%FT%TZ)" > "$O/manifest.json"
{ printf 'r36-test-runtime-v1\0'; cat "$O/manifest.json"; } > "$O/signed-bytes"; openssl pkeyutl -sign -inkey "$K" -rawin -in "$O/signed-bytes" | od -An -v -tx1 | tr -d ' \n' > "$O/manifest.sig"; rm -f "$O/signed-bytes"
echo "$O: $(du -h "$O/bundle.tar.zst" | cut -f1), signed with the test key"
