#!/bin/bash
# Checked-against: home.sh (its warm jobs looked for a running game only before they began), shader-warm.sh (looked every 2 s), usb-drive.sh gamebusy. 19 Dec 2026.
# ONE BACKGROUND JOB AT A TIME, NEVER BESIDE A GAME. A 1 GB console had 176 MB left a minute after its first start: the screen check, the
# compile warm-up and the startup snapshot all ran at once, and a game started then would have had no room.
# It is paused while the first-run screens are up or the menu is being used, see hold.sh. (20 Dec 2026, "super slow" on a new card: the code cache, the startup picture, the read-ahead notes and whole games run for their shaders all worked beside the first-run screens, for only a game counted as busy)
#   bg.sh NAME NEED_MB command...    waits until no other job runs, no game is open and NEED_MB is free; then runs the command.
# A game started meanwhile ends it at once: launcher.mjs writes /run/r36-game and kills what /run/r36-bg/* names, and this watches too.
# Memory under 100 MB ends it as well. A job that was ended goes on again later from its start; the exit code is the command's own.
RUN=${R36_BG_RUN:-/run}; D=$RUN/r36-bg; mkdir -p "$D"; NAME=$1 NEED=$2; shift 2; LOW=${R36_BG_LOW:-100} TICK=${R36_BG_TICK:-0.5} WAIT=${R36_BG_WAIT:-5}
free_mb() { local k v _; while read -r k v _; do [ "$k" = MemAvailable: ] && { echo $((v / 1024)); return; }; done < "${R36_BG_MEMINFO:-/proc/meminfo}"; echo 0; }
game() { [ -e "$RUN/r36-game" ]; }
. "$(dirname "$(readlink -f "$0")")/hold.sh"   # (held: while the first-run screens are up or the menu is being used)
while :; do
  exec 9> "$RUN/r36-bg.lock"; flock 9
  if game || [ "$(free_mb)" -lt "$NEED" ]; then exec 9>&-; sleep "$WAIT"; continue; fi
  if held; then exec 9>&-; sleep "${R36_BG_TICK:-1}"; continue; fi
  setsid "$@" 9>&- & P=$!; echo "-$P" > "$D/$NAME"; cut=0; still=0
  while kill -0 $P 2>/dev/null; do if game || [ "$(free_mb)" -lt "$LOW" ]; then cut=1; kill -9 -- -$P 2>/dev/null || kill -9 $P 2>/dev/null; break; fi
    if held; then [ $still = 1 ] || { kill -STOP -- -$P 2>/dev/null || kill -STOP $P 2>/dev/null; still=1; }; elif [ $still = 1 ]; then kill -CONT -- -$P 2>/dev/null || kill -CONT $P 2>/dev/null; still=0; fi; sleep "$TICK"; done
  wait $P 2>/dev/null; c=$?; rm -f "$D/$NAME"; exec 9>&-
  if [ $cut = 0 ] && ! { [ $c = 137 ] && game; }; then exit $c; fi
  echo "$NAME: stopped for a game or memory, again later"; sleep "$WAIT"
done
