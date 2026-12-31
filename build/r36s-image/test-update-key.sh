#!/usr/bin/env bash
# Checked-against: build/sign-update.sh, build/make-update-key.sh. 24 Dec 2026. HOME is a made-up folder, so the real key is never looked at; the site is a stand-in on this computer.
# A MISSING KEY STOPS, NOTHING MAKES A SECOND ONE.   bash build/r36s-image/test-update-key.sh      needs openssl 3, zstd, curl, python3. Leaves its small folder behind and says where.
set -uo pipefail
R=$(cd "$(dirname "$0")/../.." && pwd); T=$(mktemp -d); export HOME=$T/home; mkdir -p "$HOME"; K=$HOME/r36os-build/keys; SF=$R/build/r36s-image/overlay/usr/local/lib/r36/system-folders; n=0; bad=0; O=0
ok() { n=$((n + 1)); if eval "$2"; then echo "ok $1"; else echo "NOT OK $1"; bad=1; fi; }
rto() { mkdir -p "$T/$1/opt/r36"; bash "$R/build/stand-ins.sh" "$T/$1"; for d in $(grep -v '^#' "$SF"); do mkdir -p "$T/$1/opt/r36/games/$d"; echo x > "$T/$1/opt/r36/games/$d/index.html"; done; echo "export const OS_KEYS = [$2];" > "$T/$1/opt/r36/ultra_update.mjs"; }
export RTO_COMMIT=0123abcd NEEDS_GATE=off
export NOTES=$T/notes; mkdir -p "$NOTES"; echo '{"version": "9.9.9", "en": ["A line."], "es": ["Una línea."]}' > "$NOTES/9.9.9.json"   # (25 Dec 2026: no version without its "What's new")
sign() { O=$((O + 1)); RTO=$T/$1 bash "$R/build/sign-update.sh" 9.9.9 r36s "$T/out$O" > "$T/say" 2>&1; S=$?; }   # with the key in its usual place
make() { RTO=$T/$1 R36_SITE=${2:-$SITE} bash "$R/build/make-update-key.sh" > "$T/say" 2>&1; S=$?; }
files() { find "$HOME" -type f | wc -l; }
mkdir -p "$T/www"; (cd "$T/www" && exec python3 -m http.server 8697 --bind 127.0.0.1 > /dev/null 2>&1) & W=$!; trap 'kill $W' EXIT; SITE=http://127.0.0.1:8697; sleep 1; rto new ''; rto other "'$(printf '%064d' 7)'"
sign new; ok 'no key: it stops, in one line' '[ $S != 0 ] && [ "$(wc -l < "$T/say")" = 1 ] && grep -q "The update key is not here" "$T/say"'
ok 'and no key, no version folder is made' '[ "$(files)" = 0 ] && [ ! -e "$T/out$O" ]'
RTO=$T/new KEY=$T/no-such.pem bash "$R/build/sign-update.sh" 9.9.9 r36s "$T/outk" > "$T/say" 2>&1; S=$?; ok 'a test key that is not there: the same' '[ $S != 0 ] && [ ! -e "$T/no-such.pem" ] && [ ! -e "$T/outk" ]'
make other; ok 'the consoles trust a key: none is made' '[ $S != 0 ] && grep -q "trust a key already" "$T/say" && [ "$(files)" = 0 ]'
make new http://127.0.0.1:9; ok 'the site does not answer: none is made' '[ $S != 0 ] && [ "$(files)" = 0 ]'
mkdir -p "$T/www/api/os/r36s"; echo 9 > "$T/www/api/os/r36s/latest"; make new; ok 'a version is out: none is made' '[ $S != 0 ] && grep -q "for r36s" "$T/say" && [ "$(files)" = 0 ]'; mv "$T/www/api" "$T/www/was"
mkdir -p "$HOME/r36os-build/out/updates/r36s"; make new; ok 'a version was signed here: none is made' '[ $S != 0 ] && [ "$(files)" = 0 ]'; mv "$HOME/r36os-build/out" "$T/out-was"
make new; ok 'the very first time: one key, only for its owner' '[ $S = 0 ] && [ "$(files)" = 1 ] && [ "$(stat -c %a "$K/update-ed25519.pem")" = 600 ]'; ok 'its private half is not printed' '! grep -q PRIVATE "$T/say"'
A=$(sha256sum < "$K/update-ed25519.pem"); P=$(grep -oE '[0-9a-f]{64}$' "$T/say"); make new; ok 'a second time: refused, the key is the same file' '[ $S != 0 ] && [ "$(sha256sum < "$K/update-ed25519.pem")" = "$A" ] && [ "$(files)" = 1 ]'
sign other; ok 'a key the consoles do not trust: it stops, nothing is signed' '[ $S != 0 ] && grep -q "not the one the consoles trust" "$T/say" && [ ! -e "$T/out$O" ]'
rto right "'$P'"; sign right; ok 'the right key: signed' '[ $S = 0 ] && grep -q "\"key\":\"$P\"" "$T/out$O/manifest.json.sig"'; ok 'the key is as it was' '[ "$(sha256sum < "$K/update-ed25519.pem")" = "$A" ]'
mv "$K/update-ed25519.pem" "$K/other.pem"; make new; ok 'any key in the folder, whatever its name: refused' '[ $S != 0 ] && [ "$(files)" = 1 ]'
[ $bad = 0 ] && echo "UPDATE KEY TEST PASSED ($n checks), folder $T" || { echo "UPDATE KEY TEST FAILED, folder $T"; exit 1; }
