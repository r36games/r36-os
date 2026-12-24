#!/bin/bash
# THE START GATE (17 Dec 2026: SUNFALL shipped with no assets/ folder; its model names are joined at run time, so asset-gate.sh's read
# of whole literals could not see them). Every game in an overlay is started offscreen for a few seconds with the runtime of that
# overlay; any "[ultra-run] missing file" line (a file the game asked for that is not there), or a run with no "done" line, fails it.
#   bash build/start-gate.sh OVERLAY [SECONDS]    OVERLAY as make-rto makes it (OVERLAY/opt/r36); SECONDS default 4
# The overlay ships no native addon and no node_modules (the console has its own): NATIVE_OUT and NODE_MODULES (defaults: ultra-run/out and
# ultra-run/node_modules in this repo) are linked in for the run, in a scratch
# folder of links (the overlay itself is not changed; the scratch folder is left as .done). A game that faults for another reason
# is reported, not failed.
set -uo pipefail
O=${1:?OVERLAY}/opt/r36; S=${2:-4}; [ -f "$O/ultra-run.mjs" ] || { echo "start gate: no runtime in $O"; exit 1; }
NODE=${NODE:-node}; NO=${NATIVE_OUT:-$(cd "$(dirname "$0")/../ultra-run" && pwd)/out}; NM=${NODE_MODULES:-$(cd "$(dirname "$0")/../ultra-run" && pwd)/node_modules}
T=$(mktemp -d "${GATE_TMP:-${TMPDIR:-/tmp}}/startgate.XXXXXX"); trap 'mv "$T" "$T.done"' EXIT
mkdir "$T/run" && for e in "$O"/*; do if [ -d "$e" ]; then ln -s "$e" "$T/run/"; else cp -p "$e" "$T/run/"; fi; done; ln -s "$NO" "$T/run/out"; ln -s "$NM" "$T/run/node_modules"   # (files copied: ultra-run.mjs finds out/ next to its own real path)
bad=""; good=""
for g in "$O"/games/*/; do g=$(basename "$g"); [ -f "$O/games/$g/ultra-game.json" ] || continue
  (cd "$T/run" && timeout $((S + 60)) "$NODE" ultra-run.mjs "$g" --site="$T/run/games" --state="$T/state/$g" --offscreen --seconds="$S") > "$T/log.$g" 2>&1
  m=$(grep -c "^\[ultra-run\] missing file" "$T/log.$g")
  if [ "$m" != 0 ]; then grep "^\[ultra-run\] missing file" "$T/log.$g" | sort -u | head -20 | sed "s/^/MISSING: game $g: /"; bad="$bad $g"
  elif ! grep -q "^\[ultra-run\] done " "$T/log.$g"; then echo "DID NOT RUN: game $g: $(grep -m1 -E "^[A-Za-z]*Error" "$T/log.$g" | cut -c1-160) ($T.done/log.$g)"; bad="$bad $g"
  else f=$(sed -n 's/.*"faults":\([0-9]*\).*/\1/p' "$T/log.$g" | tail -1); good="$good $g"; [ "${f:-0}" = 0 ] || echo "note: game $g started with $f faults (not a missing file): $T.done/log.$g"; fi; done
echo "start: $S s each; no missing file:$good${bad:+; FAILED:$bad}"; [ -z "$bad" ]
