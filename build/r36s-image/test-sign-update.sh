#!/usr/bin/env bash
# Checked-against: build/sign-update.sh, overlay/usr/local/lib/r36/system-folders. 24 Dec 2026.
# A system update holds the system's own folders and no game. A made-up runtime and a throwaway key in a folder of its own (HOME is set there, so the real key is never looked at).
#   bash build/r36s-image/test-sign-update.sh        needs openssl 3, zstd. Leaves its small folder behind and says where.
set -euo pipefail
R=$(cd "$(dirname "$0")/../.." && pwd); T=$(mktemp -d); export HOME=$T/me NEEDS_GATE=off; mkdir -p "$HOME/r36os-build/keys"; openssl genpkey -algorithm ed25519 -out "$HOME/r36os-build/keys/test.pem" 2>/dev/null; G=$T/rto/opt/r36/games; SF=$R/build/r36s-image/overlay/usr/local/lib/r36/system-folders
for d in $(grep -v '^#' "$SF") heave blackline .hidden-game my-own; do mkdir -p "$G/$d"; echo x > "$G/$d/index.html"; done; echo rt > "$T/rto/opt/r36/runtime.txt"; bash "$R/build/stand-ins.sh" "$T/rto"
export NOTES=$T/notes; mkdir -p "$NOTES"; note() { python3 -c 'import json,sys; v,about,l,k=sys.argv[1:]; json.dump({"version":about,"en":[l]*int(k),"es":["Línea ñ"]},open(sys.argv[1]+".json","w",encoding="utf-8"))' "$NOTES/$1" "$2" "$3" "$4"; }; note 9.9.9 9.9.9 "Plain words." 1; note 9.9.8 9.9.8 "Other words." 1; note 9.9.7 9.9.7 "Seven." 1
n=0; ok() { n=$((n + 1)); if eval "$2"; then echo "ok $1"; else echo "NOT OK $1"; exit 1; fi; }
for DEV in r36s r36-ultra; do [ -f "$R/devices/$DEV/device.json" ] || continue; O=$T/out-$DEV
  if RTO=$T/rto KEY=$T/me/r36os-build/keys/test.pem bash "$R/build/sign-update.sh" 9.9.8 $DEV "$T/none-$DEV" > "$T/none.log" 2>&1; then echo "NOT OK a runtime without a commit was signed"; exit 1; fi; ok "$DEV: a runtime whose commit is not known is not signed" 'grep -q RTO_COMMIT "$T/none.log" && [ ! -e "$T/none-$DEV" ]'
  RTO=$T/rto RTO_COMMIT=0123abcd BUILD_COMMIT=4567cdef KEY=$T/me/r36os-build/keys/test.pem bash "$R/build/sign-update.sh" 9.9.9 $DEV "$O" > "$T/$DEV.log" 2>&1 || { cat "$T/$DEV.log"; exit 1; }
  tar --zstd -tf "$O/bundle.tar.zst" > "$T/$DEV.list"; games=$(sed -nE 's#^\./opt/r36/games/([^/]+)/.*#\1#p' "$T/$DEV.list" | sort -u | tr '\n' ' '); want=$(grep -v '^#' "$SF" | sed '/^$/d' | sort -u | tr '\n' ' ')
  ok "$DEV: the folders in it are the system's own: $games" '[ "$games" = "$want" ]'
  ok "$DEV: no game at all, a hidden one neither" '! grep -qE "games/(heave|blackline|my-own|\.hidden-game)(/|$)" "$T/$DEV.list"'
  ok "$DEV: the runtime and the board's own file are in it" 'grep -qx "./opt/r36/runtime.txt" "$T/$DEV.list" && grep -qx "./etc/r36/device.json" "$T/$DEV.list"'
  ok "$DEV: the stamp in it names this runtime, this system and this version" 'python3 -c "import json,sys; j=json.load(open(sys.argv[1])); assert (j[\"runtime\"],j[\"build_commit\"],j[\"build\"],j[\"device\"])==(\"0123abcd\",\"4567cdef\",\"9.9.9\",\"$DEV\")" "$O/tree/etc/r36/build.json" && grep -qx "./etc/r36/build.json" "$T/$DEV.list"'
  ok "$DEV: no save, player, PIN or Wi-Fi file in it" '! grep -qE "opt/r36/state/.|profiles\.json|NetworkManager/system-connections/.|var/lib/r36/wpa\.conf" "$T/$DEV.list" && ! grep -rqE "^[[:space:]]*(ssid|psk)=" "$O/tree/etc/wpa_supplicant"'
  ok "$DEV: no driver in it: the kernel stays the card's own, so its drivers do too" '! grep -q "usr/lib/modules" "$T/$DEV.list" && { [ ! -d "$R/devices/$DEV/overlay/usr/lib/modules" ] || grep -q "not in the update:.*\.ko" "$T/$DEV.log"; }'
  ok "$DEV: what was left out is named" 'grep -q "not in the update:.*heave" "$T/$DEV.log"'
  # (25 Dec 2026) made without a key: the same files, no signature, and nothing asks for the key that is not there
  M=$T/made-$DEV; RTO=$T/rto RTO_COMMIT=0123abcd BUILD_COMMIT=4567cdef KEY=$T/no-key.pem UNSIGNED=1 bash "$R/build/sign-update.sh" 9.9.9 $DEV "$M" > "$T/made.log" 2>&1 || { cat "$T/made.log"; exit 1; }
  ok "$DEV: made without a key: not signed, and it says so" '[ ! -e "$M/manifest.json.sig" ] && grep -q "made, NOT signed" "$T/made.log"'
  tar --zstd -tvf "$M/bundle.tar.zst" | awk '{print $1,$2,$6,$7,$8}' > "$T/a"; tar --zstd -tvf "$O/bundle.tar.zst" | awk '{print $1,$2,$6,$7,$8}' > "$T/b"
  ok "$DEV: it holds what a signed one holds: names, rights, links" 'cmp "$T/a" "$T/b" && diff -r --no-dereference -x build.json "$M/tree" "$O/tree"'
  before=$(cat "$M"/bundle.tar.zst "$M"/manifest.json | sha256sum); r=0; KEY=$T/no-key.pem bash "$R/build/sign-update.sh" --sign "$M" > "$T/s1.log" 2>&1 || r=$?
  ok "$DEV: --sign with no key: refused, nothing changed" '[ $r != 0 ] && grep -q "update key is not here" "$T/s1.log" && [ ! -e "$M/manifest.json.sig" ] && [ "$(cat "$M"/bundle.tar.zst "$M"/manifest.json | sha256sum)" = "$before" ]'
  r=0; bash "$R/build/sign-update.sh" --sign "$O" > "$T/s2.log" 2>&1 || r=$?; ok "$DEV: --sign on one that is signed: refused" '[ $r != 0 ] && grep -q "signed already" "$T/s2.log"'
  echo x >> "$M/bundle.tar.zst"; r=0; bash "$R/build/sign-update.sh" --sign "$M" > "$T/s3.log" 2>&1 || r=$?; ok "$DEV: --sign on a bundle that changed after the test: refused" '[ $r != 0 ] && grep -q "not the one its manifest names" "$T/s3.log" && [ ! -e "$M/manifest.json.sig" ]'
  # (25 Dec 2026) the two things that nearly went into 0.3.12: a private title's pictures, and a private word in a comment. Each planted on its own: no bundle is made
  P=$(grep -vE '^#|^$|\*' "$R/build/private-titles.txt" | sed -n 1p || true); H=$T/rto/opt/r36/games/_home; plant() { local r=0; RTO=$T/rto RTO_COMMIT=0123abcd BUILD_COMMIT=4567cdef KEY=$T/me/r36os-build/keys/test.pem bash "$R/build/sign-update.sh" 9.9.7 $DEV "$T/$1-$DEV" > "$T/$1.log" 2>&1 || r=$?; [ $r != 0 ] && grep -q "NOT MADE" "$T/$1.log" && [ ! -e "$T/$1-$DEV/bundle.tar.zst" ] && [ ! -e "$T/$1-$DEV/manifest.json.sig" ]; }
  if [ -n "$P" ]; then mkdir -p "$H/art" "$H/pack"; echo x > "$H/art/$P-hero.jpg"; ok "$DEV: a picture of a private title in the menu: no update is made" 'plant art && grep -q "private title" "$T/art.log"'; rm "$H/art/$P-hero.jpg"
  echo x > "$H/pack/$P.t.jpg"; ok "$DEV: the same in the menu's pack: no update is made" 'plant pack'; rm "$H/pack/$P.t.jpg"; else echo "skip $DEV: a planted title (build/private-titles.txt is empty)"; fi
  echo madeupname > "$T/words"; export PRIVATE_EXTRA=$T/words; echo "// asked for by Madeupname" > "$T/rto/opt/r36/comment.mjs"; ok "$DEV: a private word in a comment: no update is made, the file is named, the word is not said" 'plant word && grep -q "comment.mjs:1" "$T/word.log" && ! grep -qi "asked for by" "$T/word.log"'; rm "$T/rto/opt/r36/comment.mjs"
  # (25 Dec 2026) what's new: in the signed manifest, and always this version's own
  ok "$DEV: what's new is in the manifest, in both languages" 'python3 -c "import json,sys; j=json.load(open(sys.argv[1],encoding=\"utf-8\")); assert j[\"notes\"]=={\"en\":[\"Plain words.\"],\"es\":[\"Línea ñ\"]} and \"important\" not in j" "$O/manifest.json"'
  mk() { r=0; RTO=$T/rto RTO_COMMIT=0123abcd KEY=$T/no-key.pem UNSIGNED=1 bash "$R/build/sign-update.sh" "$1" $DEV "$T/n-$DEV-$1" > "$T/n.log" 2>&1 || r=$?; }
  mk 9.9.3; ok "$DEV: no notes: nothing is made" '[ $r != 0 ] && grep -q "there is no" "$T/n.log" && [ ! -e "$T/n-$DEV-9.9.3" ]'
  note 9.9.6 9.9.5 "Six." 1; mk 9.9.6; ok "$DEV: notes about another version: nothing is made" '[ $r != 0 ] && grep -q "is about 9.9.5" "$T/n.log"'
  note 9.9.4 9.9.4 "Plain words." 1; mk 9.9.4; ok "$DEV: another version's text: nothing is made" '[ $r != 0 ] && grep -q "the same text as 9.9.9.json" "$T/n.log"'; note 9.9.4 9.9.4 "Four." 2; mk 9.9.4; ok "$DEV: a line without its Spanish: nothing is made" '[ $r != 0 ] && grep -q "2 lines in English, 1 in Spanish" "$T/n.log"'
  mk 9.9.9-TEST1; ok "$DEV: a test version takes the notes of its version" '[ $r = 0 ] && grep -q "Plain words" "$T/n-$DEV-9.9.9-TEST1/manifest.json"'
done; [ $n -ge 5 ] || { echo "NOT RUN: no device found"; exit 1; }; echo "SIGN UPDATE TEST PASSED ($n checks), folder $T"
