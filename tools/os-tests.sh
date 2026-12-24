#!/bin/bash
# Checked-against: build/rt-suite.sh (the same way for the player's tests). 23 Dec 2026.
# Every card test that needs no console and no container, one line each. The whole output of each is in work/os-tests/.
#   bash tools/os-tests.sh            exit 1 when one fails
set -u; cd "$(dirname "$0")/.." || exit 1; R=$PWD; N=${NODE:-node}; export NODE=$N R36_RT=$R/ultra-run R36_RUNTIME=$R/ultra-run; O=${OUT:-$R/work/os-tests}; mkdir -p "$O"; bad=0
# these are tools that want an argument (a card, a signed update, a runtime), not tests that run by themselves
ASKS=' build/test-runtime.sh build/test-update-cut.mjs build/test-update-from-old.mjs build/r36s-image/test-ota-link.mjs build/r36s-image/test-ota-testkey.mjs build/r36s-image/test-after-a-game.mjs build/r36s-image/test-back-in.mjs build/r36s-image/test-film-to-menu.sh build/r36s-image/test-game-fence.sh build/test-arrow-gate.sh build/test-boot-script.sh build/test-trial-card.sh '
for t in build/r36s-image/test-*.mjs build/test-*.mjs build/r36s-image/test-*.sh build/test-*.sh build/r36s-image/test-*.py devices/test-*.py devices/*/test-*.sh devices/*/test-*.py; do [ -f "$t" ] || continue
  case "$ASKS" in *" $t "*) echo "SKIP $t (needs something to test: read its first lines)"; continue;; esac
  case "$t" in *test-slot-card.sh) [ "$(id -u)" = 0 ] || { echo "SKIP $t (needs root and loop devices: a throwaway container)"; continue; };; esac
  grep -q "docker run" "$t" && { echo "SKIP $t (needs a container)"; continue; }
  grep -q "dtc " "$t" && ! command -v fdtget >/dev/null && { echo "SKIP $t (needs device-tree-compiler)"; continue; }
  f=$O/$(echo "$t" | tr / _).txt; case "$t" in *.mjs) c=("$N" "$t");; *.py) c=(python3 -B "$t"); [[ "$t" =~ test-(crash-save|plug-limits) ]] && c+=("$R/build/r36s-image/overlay/usr/local/lib/r36" "$R/devices/r36s/device.json"); [[ "$t" = *test-middle-button.py ]] && c+=("$R/ultra-run");; *) c=(bash "$t");; esac
  timeout 300 "${c[@]}" > "$f" 2>&1 < /dev/null; r=$?; [ $r = 0 ] && echo "PASS $t" || { bad=1; echo "FAIL($r) $t: $(tail -2 "$f" | tr '\n' ';' | cut -c1-200)"; }; done
exit $bad
