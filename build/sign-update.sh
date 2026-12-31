#!/bin/bash
# Checked-against: build/patch-image.sh (what a card gets: build/r36s-image/overlay, devices/<dev>/overlay, RTO=<runtime folder>,
# /etc/r36/version "R36 Games OS for DEV V", /etc/r36/device.json, the multi-user.target.wants links), ultra-run/ultra_update.mjs
# (makeBundleUpdater: CTX.bundle, OS_KEYS, manifest {kind, device, version, size, sha256}, sig {alg, key, sig} in hex),
# tools/store/ultra_store_server.mjs (GET /api/os/DEV/latest, /api/os/DEV/V/bundle), OpenSSL 3 on the build computer. 15 Dec 2026.
# One signed Wi-Fi update for the R36 Games OS: the files patch-image.sh writes onto a card, as one tar.zst, plus a small manifest
# and its ed25519 signature. A console takes it only when the signature is from a key baked into its runtime (OS_KEYS).
#   RTO=<runtime folder holding opt/r36> [RTO_COMMIT=<its commit>] [MIN_FROM=0.3.2] [KEY=<test key .pem>] build/sign-update.sh VERSION DEVICE [OUTDIR]
# MIN_FROM: the oldest installed version that may take this one (default 0.3.6.2, the oldest one 0.3.13 was shown to go onto; never above 0.3.7 while consoles on 0.3.7 to 0.3.12 are out: they do not say what they have, and the site would offer them that step for ever).
# URL: where the console fetches the bundle (default https://downloads.r36sgames.com/os/DEVICE/VERSION/bundle.tar.zst, the R2 bucket);
# it is inside the signed manifest, and the console checks size and sha256 anyway, so the download host is never trusted.
# KEY: a test key for qemu proofs (never the release key); its private half stays off every image and out of git.
# Out (default ~/r36os-build/out/updates/DEVICE/VERSION, a new folder): bundle.tar.zst, manifest.json, manifest.json.sig, and tree/
# (the files as bundled, to look at or diff). Nothing is published: the release owner copies bundle.tar.zst, manifest.json and
# manifest.json.sig to the store's <releases>/os/DEVICE/VERSION and writes VERSION into <releases>/os/DEVICE/LATEST.
# (25 Dec 2026) MADE AND TESTED FIRST, SIGNED AFTER, and the signed file is the tested one to the byte:
#   UNSIGNED=1 RTO=... build/sign-update.sh VERSION DEVICE OUTDIR    the same files, no signature: no key is looked for or read
#   build/sign-update.sh --sign OUTDIR                               the owner of the key: signs that folder's manifest and changes nothing else. A bundle that is not the one in its manifest is not signed
# WHAT'S NEW (25 Dec 2026): docs/release-notes/VERSION.json, {"version", "important", "en": [lines], "es": [lines]}, goes into the signed manifest, and the console shows it on the card and in Settings. It has to be there, name this
# very version, have as many lines in Spanish as in English (1 to 8, 120 letters each) and not repeat another version's text; else nothing is made. A test version (0.3.13-TEST2) takes 0.3.13's, or none. NOTES=<folder> for tests
# Key: ~/r36os-build/keys/update-ed25519.pem. Missing, or not the one the consoles trust (OS_KEYS in the runtime): it stops and writes nothing. No key is ever made here (24 Dec 2026: it made a new one without
# a word, and every console refuses what a new key signs). The very first key: build/make-update-key.sh. Only the public half is ever printed.
set -euo pipefail
MADE=; if [ "${1:-}" = --sign ]; then MADE=$(cd "${2:?OUTDIR}" && pwd); [ -z "${UNSIGNED:-}" ] || { echo 'UNSIGNED and --sign do not go together'; exit 1; }; [ -f "$MADE/manifest.json" ] && [ -f "$MADE/bundle.tar.zst" ] || { echo "no made update in $MADE"; exit 1; }
  [ ! -e "$MADE/manifest.json.sig" ] || { echo "$MADE is signed already: a version is signed once"; exit 1; }; m() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$MADE/manifest.json" "$1"; }
  [ "$(sha256sum < "$MADE/bundle.tar.zst" | cut -c1-64)" = "$(m sha256)" ] && [ "$(stat -c %s "$MADE/bundle.tar.zst")" = "$(m size)" ] || { echo "the bundle in $MADE is not the one its manifest names: nothing was signed"; exit 1; }; set -- "$(m version)" "$(m device)" "$MADE"; RTO=$MADE/tree; fi
V=${1:?VERSION}; DEV=${2:?DEVICE}; R=$(cd "$(dirname "$0")/.." && pwd); OUT=${3:-$HOME/r36os-build/out/updates/$DEV/$V}
REAL=$HOME/r36os-build/keys/update-ed25519.pem; KEY=${KEY:-$REAL}; MIN_FROM=${MIN_FROM:-0.3.6.2}; URL=${URL:-https://downloads.r36sgames.com/os/$DEV/$V/bundle.tar.zst}; CTX='r36os-bundle-v1'
[[ $V =~ ^[A-Za-z0-9._-]{1,64}$ ]] && [[ $MIN_FROM =~ ^[A-Za-z0-9._-]{1,64}$ ]] || { echo "bad version: $V / $MIN_FROM"; exit 1; }
[[ $URL =~ ^https?://[A-Za-z0-9./_:-]+$ ]] || { echo "bad url: $URL"; exit 1; }
[ -f "$R/devices/$DEV/device.json" ] || { echo "no such device: $DEV"; exit 1; }
! grep -q '"updates": *false' "$R/devices/$DEV/device.json" || { echo "$DEV takes no updates yet (its device.json says so): its card has no second system to go back to. Nothing was signed."; exit 1; }
[ -n "${RTO:-}" ] && [ -d "$RTO/opt/r36" ] || { echo "RTO=<runtime folder with opt/r36> is needed"; exit 1; }
[ -z "$MADE" ] && [ -e "$OUT" ] && { echo "$OUT is there already: a version is signed once"; exit 1; }
if [ -z "${UNSIGNED:-}" ]; then
[ -f "$KEY" ] || { echo "The update key is not here ($KEY). Nothing was signed and no new key was made: put the key back from its safe copy."; exit 1; }
PUB=$(openssl pkey -in "$KEY" -pubout -outform DER 2>/dev/null | tail -c 32 | od -An -v -tx1 | tr -d ' \n') || PUB=; [ ${#PUB} = 64 ] || { echo "The file at $KEY is not a key. Nothing was signed."; exit 1; }
if [ "$KEY" -ef "$REAL" ]; then grep -E '^export const OS_KEYS = ' "$RTO/opt/r36/ultra_update.mjs" 2>/dev/null | grep -qF "'$PUB'" || { echo "The key here is not the one the consoles trust. Nothing was signed: every console would refuse the update."; exit 1; }; fi
fi
if [ -z "$MADE" ]; then
NEWS=$(python3 - "${NOTES:-$R/docs/release-notes}" "$V" <<'PY'
import glob, json, os, re, sys
d, v = sys.argv[1:]; base = re.sub(r'-TEST.*$', '', v); f = os.path.join(d, base + '.json')
def no(w): sys.exit("What's new for %s: %s. Nothing was made." % (v, w))
if not os.path.exists(f):
    if base != v: print(''); sys.exit(0)
    no('there is no ' + f)
try: n = json.load(open(f, encoding='utf-8'))
except ValueError as e: no('%s cannot be read: %s' % (f, e))
if n.get('version') != base: no('%s is about %s' % (f, n.get('version')))
for l in ('en', 'es'):
    t = n.get(l)
    if not isinstance(t, list) or not 1 <= len(t) <= 8 or any(not isinstance(x, str) or not x.strip() or len(x) > 120 for x in t): no('"%s" needs 1 to 8 lines of 120 letters at most' % l)
if len(n['en']) != len(n['es']): no('%d lines in English, %d in Spanish' % (len(n['en']), len(n['es'])))
for g in glob.glob(os.path.join(d, '*.json')):
    if os.path.abspath(g) != os.path.abspath(f) and json.load(open(g, encoding='utf-8')).get('en') == n['en']: no('the same text as ' + os.path.basename(g))
print(',"notes":' + json.dumps({'en': n['en'], 'es': n['es']}, ensure_ascii=False, separators=(',', ':')) + (',"important":true' if n.get('important') is True else ''))
PY
) || exit 1
# (25 Dec 2026) THE STAMP TRAVELS WITH THE UPDATE: a console that took TEST5 went on naming the runtime of its card, because only patch-image.sh wrote /etc/r36/build.json. The runtime's commit: RTO_COMMIT, else the end
# of the folder's name (rto-<...>-<commit>), as there. Not known: nothing is signed
RC=${RTO_COMMIT:-$(basename "$RTO" | sed -n 's/.*-\([0-9a-f]\{7,40\}\)$/\1/p')}; [[ $RC =~ ^[0-9a-f]{7,40}$ ]] || { echo "RTO_COMMIT=<the runtime's commit> is needed: the folder's name does not say it"; exit 1; }
BC=${BUILD_COMMIT:-$(git -C "$R" rev-parse --short=8 HEAD 2>/dev/null || true)}
W=$OUT/tree; mkdir -p "$W/etc/r36" "$W/etc/systemd/system/multi-user.target.wants"
cp -a "$R/build/r36s-image/overlay/." "$W/"
DO=$R/devices/$DEV/overlay; if [ -d "$DO" ]; then cp -a "$DO/." "$W/"
  for u in "$DO"/etc/systemd/system/*.service; do [ -f "$u" ] && grep -q '^WantedBy=multi-user.target' "$u" && ln -sf "/etc/systemd/system/$(basename "$u")" "$W/etc/systemd/system/multi-user.target.wants/$(basename "$u")"; done; fi
for u in r36-firstboot r36-panel r36-usb-drive r36-usb-role; do ln -sf "/etc/systemd/system/$u.service" "$W/etc/systemd/system/multi-user.target.wants/$u.service"; done
# (20 Dec 2026) the doors systemd holds (r36-library.socket), on as patch-image.sh does
mkdir -p "$W/etc/systemd/system/sockets.target.wants"; for u in "$W"/etc/systemd/system/*.socket; do if grep -qs "^WantedBy=sockets.target" "$u"; then ln -sf "/etc/systemd/system/$(basename "$u")" "$W/etc/systemd/system/sockets.target.wants/$(basename "$u")"; fi; done
# (28 Dec 2026) services for parts this console does not have (devices/<device>/services-off): its card has them off, and an update must not switch them on
if [ -f "$R/devices/$DEV/services-off" ]; then while read -r u; do for t in multi-user sysinit; do rm -f "$W/etc/systemd/system/$t.target.wants/$u.service"; done; done < "$R/devices/$DEV/services-off"; fi
cp -a "$RTO/." "$W/"
# (29 Dec 2026) WHAT PYTHON COMPILED BESIDE THE SCRIPTS IS NO FILE OF OURS (a test had left one in the source folder, and two packs carried it): left out here, as patch-image.sh does. update-gate.sh refuses a pack that has one all the same
PYC=$(cd "$W" && find . \( -name __pycache__ -o -name '*.pyc' -o -name '*.pyo' \) -prune -print | sed 's#^\./##'); if [ -n "$PYC" ]; then while IFS= read -r p; do mkdir -p "$OUT/left-out/$(dirname "$p")"; mv "$W/$p" "$OUT/left-out/$p"; done <<< "$PYC"; echo "compiled by Python, not in the update: $(tr '\n' ' ' <<< "$PYC")"; fi
# (25 Dec 2026) THE GAMES DRIVE GETS 30 s TO SHOW UP, NOT 10 (fstab's x-systemd.device-timeout, which an update does not touch). On an overloaded emulator it took longer, and the console began without it: "games drive missing", until usb-drive.sh
# mounted it half a minute later. Written here, for Windows cannot hold a file with this name. 60-: after the generator's own 50-device-timeout.conf
D3="$W/etc/systemd/system/dev-disk-by\\x2dpartuuid-52365301\\x2d03.device.d"; mkdir -p "$D3"; printf '[Unit]\nJobRunningTimeoutSec=30\n' > "$D3/60-r36-games.conf"
# (24 Dec 2026) A SYSTEM UPDATE BRINGS NO GAMES AND CHANGES NONE: of the runtime's games only the system's own folders go in (the overlay's list, system-folders: the menu, Settings, Store ...). Games come from the
# Store and the desktop app. slot.sh leaves any other game in a bundle out too
SF=$W/usr/local/lib/r36/system-folders; [ -s "$SF" ] || { echo "no list of system folders in the overlay"; exit 1; }
LEFT=; for d in "$W"/opt/r36/games/* "$W"/opt/r36/games/.[!.]*; do [ -e "$d" ] || continue; n=$(basename "$d"); grep -qxF "$n" "$SF" || { mkdir -p "$OUT/left-out"; mv "$d" "$OUT/left-out/"; LEFT="$LEFT $n"; }; done
[ -d "$W/opt/r36/games/_home" ] || { echo "NOT SHIPPED: no menu in the runtime overlay"; exit 1; }; echo "games in the overlay, not in the update:${LEFT:- none}"
# (24 Dec 2026) NO KERNEL, SO NO DRIVERS: an update leaves the start drive alone, and with it the kernel. A driver out of the device overlay would be laid over the one built with that very kernel (TEST5 would have
# put the Wi-Fi driver of 17 December over TEST4's own). The drivers a card has stay; they come with a card, beside their kernel
if [ -d "$W/usr/lib/modules" ]; then mkdir -p "$OUT/left-out"; mv "$W/usr/lib/modules" "$OUT/left-out/modules"; echo "drivers in the device overlay, not in the update: $(cd "$OUT/left-out/modules" && find . -type f | sed 's#^\./##' | tr '\n' ' ')"; fi
# (20 Dec 2026) two empty logs go in, so that a menu which starts again during an update does not turn its log over.
# What the bundle brings is never moved, so the live logs are left alone. build/test-update-from-old.mjs. The bundle only: no card image has them
: > "$W/opt/r36/log.txt"; : > "$W/opt/r36/log.txt.1"
cp "$R/devices/$DEV/device.json" "$W/etc/r36/device.json"; echo "R36 Games OS for $DEV $V" > "$W/etc/r36/version"
printf '{"build": "%s", "device": "%s", "runtime": "%s", "build_commit": "%s", "made": "%s"}\n' "${BUILD_NAME:-$V}" "$DEV" "$RC" "$BC" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$W/etc/r36/build.json"
# (28 Dec 2026) the sums of the menu's own files go in, so they are signed with it: menu-mend.sh reads them on the console
bash "$R/build/menu-files.sh" "$OUT/menu-files.txt" "$W" && chmod 644 "$OUT/menu-files.txt" && mv "$OUT/menu-files.txt" "$W/usr/local/lib/r36/menu-files.txt" || { echo "NOT MADE: no list of the menu's files"; exit 1; }
# (28 Dec 2026) every program our system calls is on the cards of this very device (devices/<device>/programs.txt): the first 0.3.15.1 called three that no console has
python3 -I "$R/build/check-programs.py" "$W" "$DEV" || { echo "NOT MADE: a program is called that is not on this device's cards. No bundle, no signature"; exit 1; }
# (29 Dec 2026) and every file they name is one we bring; no key, token or password goes along (what is found is named by its file only)
# (NEEDS_GATE=off is for a test's made-up runtime of a few files, and only a runtime without ultra-run.mjs, which no console could start, gets it)
[ "${NEEDS_GATE:-}" = off ] && [ ! -e "$W/opt/r36/ultra-run.mjs" ] && echo "a made-up runtime: the files it names were not looked for" || python3 -I "$R/build/needs-gate.py" "$W" || { echo "NOT MADE: a program names a file that is not in the pack. No bundle, no signature"; exit 1; }
python3 -I "$R/build/secret-gate.py" "$W" || { echo "NOT MADE: see the lines above. No bundle, no signature"; exit 1; }
# (25 Dec 2026) no private title and no private word, looked for in the very files that go in
bash "$R/build/update-gate.sh" "$W" "update $DEV $V" || { echo "NOT MADE: see the lines above. No bundle, no signature"; exit 1; }
# (25 Dec 2026) in pieces a console can fetch one by one, build/bundle-parts.py: one ordinary .tar.zst to every older console, and unpacked it is the very tar that was made
tar --owner=0 --group=0 --numeric-owner --sort=name -cf "$OUT/.tar" -C "$W" .
PARTS=$(python3 "$R/build/bundle-parts.py" "$OUT/.tar" "$OUT/bundle.tar.zst") && zstd -dcq "$OUT/bundle.tar.zst" | cmp - "$OUT/.tar" || { echo "NOT MADE: the pieces do not make the update"; exit 1; }; rm -f "$OUT/.tar"
zstd -tq "$OUT/bundle.tar.zst" || { echo "NOT SHIPPED: bundle.tar.zst fails zstd -t"; exit 1; }
SIZE=$(stat -c %s "$OUT/bundle.tar.zst"); SHA=$(sha256sum "$OUT/bundle.tar.zst" | cut -c1-64)
printf '{"kind":"r36os-bundle","device":"%s","devices":["%s"],"version":"%s","min_from":"%s","size":%s,"sha256":"%s","url":"%s","made":"%s","parts":%s%s}' "$DEV" "$DEV" "$V" "$MIN_FROM" "$SIZE" "$SHA" "$URL" "$(date -u +%FT%TZ)" "$PARTS" "$NEWS" > "$OUT/manifest.json"
[ -z "${UNSIGNED:-}" ] || { echo "update $DEV $V made, NOT signed: $OUT ($((SIZE / 1048576)) MB, sha256 ${SHA:0:12})"; exit 0; }
else SIZE=$(m size); SHA=$(m sha256); fi
# (25 Dec 2026) the real key signs nothing that has a test card's files in it, whatever the version is called: read out of the packed bundle, so one made earlier or by hand is looked at too
if [ "$KEY" -ef "$REAL" ]; then python3 -I "$R/build/test-files.py" "$OUT/bundle.tar.zst" || { echo "NOT SIGNED: see the line above"; exit 1; }; fi
{ printf '%s\0' "$CTX"; cat "$OUT/manifest.json"; } > "$OUT/.msg"
openssl pkeyutl -sign -inkey "$KEY" -rawin -in "$OUT/.msg" -out "$OUT/.sig"
printf '{"alg":"ed25519","key":"%s","sig":"%s"}' "$PUB" "$(od -An -v -tx1 "$OUT/.sig" | tr -d ' \n')" > "$OUT/manifest.json.sig"
openssl pkey -in "$KEY" -pubout -out "$OUT/.pub.pem"; openssl pkeyutl -verify -pubin -inkey "$OUT/.pub.pem" -rawin -in "$OUT/.msg" -sigfile "$OUT/.sig" >/dev/null
rm -f "$OUT/.msg" "$OUT/.sig" "$OUT/.pub.pem"
echo "signed update $DEV $V: $OUT ($((SIZE / 1048576)) MB, sha256 ${SHA:0:12}, key $PUB)"
