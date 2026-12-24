#!/bin/bash
# Checked-against: build/sign-update.sh (REAL, OS_KEYS, the out/updates folder), ultra-run/ultra_update.mjs (OS_KEYS), docs/ota-updates.md (GET /api/os/DEV/latest). 24 Dec 2026.
# THE VERY FIRST UPDATE KEY, once in the life of the system. A console takes an update only from the key it was made with, so a second key would shut out every console there is. It refuses when there is any
# key here, when a runtime trusts one already, when a version was ever signed or put out, and when it cannot find out. A lost key is put back from its safe copy, never made again.
#   RTO=<runtime folder holding opt/r36> build/make-update-key.sh        prints the public half, for OS_KEYS
set -euo pipefail
B=$HOME/r36os-build; KEYS=$B/keys; SITE=${R36_SITE:-https://r36sgames.com}; no() { echo "No key was made: $*"; exit 1; }
[ -n "${RTO:-}" ] && [ -f "$RTO/opt/r36/ultra_update.mjs" ] || no "RTO=<runtime folder with opt/r36> is needed, to see which key the consoles trust."
[ -z "$(ls -A "$KEYS" 2>/dev/null)" ] || no "there is a key in $KEYS already."
grep -qE '^export const OS_KEYS = \[ *\];' "$RTO/opt/r36/ultra_update.mjs" || no "the consoles trust a key already. If it is lost here, put it back from its safe copy."
[ -z "$(ls -A "$B/out/updates" 2>/dev/null)" ] || no "a version was signed already (in $B/out/updates)."
for d in "$(cd "$(dirname "$0")/.." && pwd)"/devices/*/device.json; do n=$(basename "$(dirname "$d")"); c=$(curl -s -m 20 -o /dev/null -w '%{http_code}' "$SITE/api/os/$n/latest" || true); [ "$c" = 404 ] || no "$SITE did not say that no update is out for $n (it answered ${c:-nothing})."; done
mkdir -p "$KEYS"; chmod 700 "$KEYS"; ( umask 077; set -C; openssl genpkey -algorithm ed25519 2>/dev/null > "$KEYS/update-ed25519.pem" )
echo "The first update key is made: $KEYS/update-ed25519.pem. Make a safe copy now. Its public half, for OS_KEYS: $(openssl pkey -in "$KEYS/update-ed25519.pem" -pubout -outform DER | tail -c 32 | od -An -v -tx1 | tr -d ' \n')"
