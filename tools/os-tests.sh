#!/bin/bash
# Checked-against: build/rt-suite.sh (the same way for the player's tests), the first lines of every test below: what each one wants handed in. 29 Dec 2026.
# Every card test that needs no console and no container, one line each. The whole output of each is in work/os-tests/.
#   bash tools/os-tests.sh            exit 1 when one fails; with PART=1/2 only that part (tools/part.sh)
#   (1800 s for one test, as the player's: the lights are watched for more than 400)
#   ROOT=1 bash tools/os-tests.sh     the tests that mount drives of their own too, with sudo. Only on a computer you can throw away
set -uo pipefail; cd "$(dirname "$0")/.." || exit 1; R=$PWD; N=${NODE:-node}; export NODE=$N R36_RT=$R/ultra-run PYTHONDONTWRITEBYTECODE=1; unset R36_RUNTIME; O=${OUT:-$R/work/os-tests}; mkdir -p "$O"; bad=0; W=$(mktemp -d); OV=$R/build/r36s-image/overlay
# (PYTHONDONTWRITEBYTECODE: what Python compiles beside the card's programs would go into an update made after it, and the update's own gate refuses it, for it holds this computer's paths)
# tools that want a card, a signed update, a runtime made for a console or a log of one, not tests that run by themselves
ASKS=' build/test-runtime.sh build/test-update-cut.mjs build/test-update-from-old.mjs build/r36s-image/test-ota-link.mjs build/r36s-image/test-ota-testkey.mjs build/r36s-image/test-after-a-game.mjs build/r36s-image/test-back-in.mjs build/r36s-image/test-film-to-menu.sh build/r36s-image/test-game-fence.sh build/test-arrow-gate.sh build/test-boot-script.sh build/test-trial-card.sh build/r36s-image/test-link-signin-app.mjs '
# tests with real drives in them: a loop device, a FAT drive the kernel itself locks, a view of the drives of their own
DRIVES=' build/r36s-image/test-slot-card.sh build/r36s-image/test-fat-check.sh build/r36s-image/test-one-drive.sh build/test-drive-locked.sh build/test-apart.sh '
L=$({ ls -d build/r36s-image/test-*.mjs build/test-*.mjs build/r36s-image/test-*.sh build/test-*.sh build/r36s-image/test-*.py build/test-after-reset.py build/test-one-tile.py build/test-panel-files.py devices/test-*.py devices/*/test-*.sh devices/*/test-*.py 2>/dev/null || true; } | bash tools/part.sh "${PART:-}") || exit 2
# the start film with the words that lie over it, together in one folder as on a card
film() { [ -d "$W/film" ] || { mkdir "$W/film"; cp "$OV"/opt/r36/splash/*.r36t devices/r36-ultra/overlay/opt/r36/splash/*.r36v "$W/film/"; }; echo "$W/film"; }
# (a program started with python3 -I does not listen to that setting, so each test is looked at: the one that leaves such a file is named, not the one that trips over it later)
left() { find build devices -name __pycache__ | sort | tr '\n' ' '; }; had=$(left)
for t in $L; do [ -f "$t" ] || continue; s=$(date +%s); a=(); e=(); b=$(basename "$t")
  case "$ASKS" in *" $t "*) echo "SKIP $t (needs something to test: read its first lines)"; continue;; esac
  case "$DRIVES" in *" $t "*) [ "${ROOT:-0}" = 1 ] && sudo -n true 2>/dev/null || { echo "SKIP $t (makes and mounts drives: ROOT=1, with sudo, on a computer you can throw away)"; continue; };; esac
  grep -q "docker run" "$t" && { echo "SKIP $t (needs a container)"; continue; }
  grep -q "dtc " "$t" && ! command -v fdtget >/dev/null && { echo "SKIP $t (needs device-tree-compiler)"; continue; }
  [ "$t" = build/test-jobs.sh ] && [ -f /.dockerenv ] && { echo "SKIP $t (not inside a container: the build steps it looks at go on by themselves there)"; continue; }
  [ "$t" = build/test-panel-files.py ] && [ ! -d /dev/input ] && { echo "SKIP $t (needs /dev/input)"; continue; }
  [ "$b" = test-sound.py ] && ! command -v amixer >/dev/null && { echo "SKIP $t (needs alsa-utils)"; continue; }
  # what a test is handed: a new folder, the player, the start film, a game, the card's own programs
  case "$b" in test-trial-from-menu.sh|test-trial-good.sh|test-test-files-off.sh|test-update-gate.sh) a=("$W/$b");;
    test-update-parts.mjs|test-middle-button.py) a=("$R/ultra-run");; test-splash-left.sh|test-splash-update.sh) a=("$(film)");; test-one-drive.sh) a=("$OV");;
    test-crash-save.py|test-plug-limits.py) a=("$OV/usr/local/lib/r36" "$R/devices/r36s/device.json");; test-apart.sh) e=(RT="$R/ultra-run" NODE="$(command -v "$N")");;
    test-update-picture.mjs) gcc -O2 -w -o "$W/ultra-splash" build/r36s-image/ultra-splash.c -lm && a=("$W/ultra-splash" "$(film)" "$R/ultra-run" "$R/ultra-run/node_modules");;
    test-ai-together.mjs) e=(R36_GAME="$R/ultra-run/games/bumper-park");;
    test-readahead.sh) e=(TMPDIR=/var/tmp);; esac   # (it asks which files are in memory, and on a memory drive, as /tmp is on some systems, all of them are)
  grep -q 'process\.env\.R36_RUNTIME' "$t" && e+=(R36_RUNTIME="$R/ultra-run")   # (only the tests that ask for it: one that makes a runtime of its own must not get this one)
  f=$O/$(echo "$t" | tr / _).txt; case "$t" in *.mjs) c=("$N" "$t");; *.py) c=(python3 -B "$t");; *) c=(bash "$t");; esac; case "$DRIVES" in *" $t "*) c=(sudo env "PATH=$PATH" "${e[@]}" "${c[@]}");; esac
  timeout 1800 env "${e[@]}" "${c[@]}" "${a[@]}" > "$f" 2>&1 < /dev/null; r=$?; [ $r = 0 ] && echo "PASS $t $(($(date +%s)-s))s" || { bad=1; echo "FAIL($r) $t $(($(date +%s)-s))s: $(grep -vE '^ *(ok|PASS)\b' "$f" | tail -2 | tr '\n' ';' | cut -c1-200)"; [ -z "${CI:-}" ] || { bash "$R/build/say-red.sh" "$t" "$f"; tail -60 "$f"; }; }
  now=$(left); [ "$now" = "$had" ] || { bad=1; had=$now; echo "FAIL $t leaves what Python compiled beside the card's programs ($now): start Python with -B there, or an update made after it is refused"; }; done
echo "what the tests made lies in $W ($(du -sm "$W" | cut -f1) MB): yours to take away"; exit $bad
