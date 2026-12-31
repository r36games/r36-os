#!/bin/bash
# THE SHADER CACHE, WARMED (0.3.8, 18 Dec 2026). Checked-against: home.sh (the warm compile-cache job this copies: after the menu
# is up, never while a game plays), slot.sh write (cp -ax /. carries /var/cache/r36-mesa to the new slot, so an update keeps it and
# Mesa itself drops entries of an older driver build), friend-card.sh (leaves it out on purpose: a new card starts empty and is
# warmed here), usb-drive.sh gamebusy (how a running game is seen), ultra-run.mjs --step (the warm pass: own clock, no screen).
# Every preloaded game in /opt/r36/games is run once off screen through its opening and first seconds of play, so Mesa compiles and
# keeps its shader programs in MESA_SHADER_CACHE_DIR and the player's first minute does not. Runs after first boot, after an update
# and after a Mesa change (the KEY below: the driver, the runtime and each game's settings), one game at a time, only while no game
# is being played and the console is on the charger or above 50 % battery; a game started meanwhile stops the warm run at once
# and it goes on later. Done games are kept in STATE, so an interrupted pass never starts over.
#   shader-warm.sh            wait for the menu, then warm what is not warm yet (home.sh starts it in the background)
#   shader-warm.sh status     one JSON line
# Tests set R36_SW_* (games folder, state file, power folder, run command, busy command, poll seconds).
GAMES=${R36_SW_GAMES:-/opt/r36/games}; STATE=${R36_SW_STATE:-/var/cache/r36-mesa/warm.state}; PS=${R36_SW_PS:-/sys/class/power_supply}
POLL=${R36_SW_POLL:-15}; RT=${R36_SW_RT:-/opt/r36}; MESA=${R36_SW_MESA:-/usr/lib/ultra-mesa/lib}
log() { echo "$(date -Is) $*"; }
# WHILE A GAME IS OPEN IT STANDS STILL (29 Dec 2026). It never made a game ready beside another, but it looked every 15 s whether one was still open, and each look read every game's settings again: a dozen small programs, 50 to 90 ms of a core
# in the middle of play (measured on an R36 Ultra). Now it waits on the launcher's one note and starts no program for that; at the menu the note is gone and it goes on. First thing here too: a pass that a game stopped begins again from the top
exec {NAP}<> <(:); aside() { while [ -e "${R36_BG_RUN:-/run}/r36-game" ]; do read -rt "${R36_SW_ASIDE:-2}" -u "$NAP"; [ $? -gt 128 ] || sleep 2; done; }; [ "${1:-}" = status ] || aside
# the console is on the charger (a Mains or USB supply online) or its battery is at 50 % or more
power_ok() { local d t own=; for d in "$PS"/*; do [ -d "$d" ] || continue; t=$(cat "$d/type" 2>/dev/null); [ "$(cat "$d/scope" 2>/dev/null)" = Device ] || own=1
    case "$t" in Mains|USB|USB_C|USB_PD) [ "$(cat "$d/online" 2>/dev/null)" = 1 ] && return 0;; esac; done; [ -n "$own" ] || return 0   # (29 Dec 2026: neither a battery nor a charger of its own, a Raspberry Pi: it runs from the wall. No game was ever made ready there)
  for d in "$PS"/*; do [ "$(cat "$d/type" 2>/dev/null)" = Battery ] && [ "$(cat "$d/scope" 2>/dev/null)" != Device ] && [ "$(cat "$d/capacity" 2>/dev/null || echo 0)" -ge 50 ] && return 0; done; return 1; }
# (19 Dec) ONE BIG JOB AT A TIME, see bg.sh: a warm run is a whole game (BLACKLINE about 500 MB), so it waits two minutes after the menu,
# needs NEED MB free, takes bg.sh's turn, and ends at once when a game starts (launcher.mjs kills what /run/r36-bg names) or memory runs low
RUND=${R36_BG_RUN:-/run}; NEED=${R36_SW_NEED:-550}; LOW=${R36_SW_LOW:-120}; mkdir -p "$RUND/r36-bg"
free_mb() { local k v _; while read -r k v _; do [ "$k" = MemAvailable: ] && { echo $((v / 1024)); return; }; done < "${R36_BG_MEMINFO:-/proc/meminfo}"; echo 0; }
# (29 Dec 2026) AN UPDATE IS BEING WRITTEN: never beside it, and ended for it, as for a game. It took processor, memory and card from the write, and its view of the drives (apart.sh) kept the new side open after the writer had closed it: on an R36 Ultra the
# write's last look at that side was refused. The writer's lock says that it is at work, and is gone with it, however it ends (slot.sh write)
OTHER=${R36_OTHER_LOCK:-/run/r36-other-side.lock}; writing() { [ -e "$OTHER" ] && ! flock -n "$OTHER" true; }
# a game is being played (not the menu, not a warm run of ours)
busy() { [ -e "$RUND/r36-game" ] && return 0; writing && return 0; if [ -n "${R36_SW_BUSY:-}" ]; then eval "$R36_SW_BUSY"; return; fi; [ -e /run/ultra-playing ] && return 0
  local p; for p in $(pgrep -f "ultra-run.mjs [a-z0-9]"); do tr '\0' ' ' < /proc/$p/cmdline 2>/dev/null | grep -q -- "--warmshaders" || return 0; done; return 1; }
. "$(dirname "$(readlink -f "$0")")/hold.sh"   # (held)
APART=$(dirname "$(readlink -f "$0")")/apart.sh
# (0.3.12, 25 Dec 2026) THE KEY IS WHAT THE FILES SAY, NOT THEIR DATE. An update lays every file down again with a new date and changes ultra-run.mjs each time: every game was run again, up to four minutes each, and the console sat at
# 64 to 73 C in its menu for over an hour. Only three files decide what a shader program is: the driver, the WebGL layer that writes the shader text, and the addon that hands it over.
gkey() { cat "$1/ultra-game.json" "$1/index.html" 2>/dev/null | cksum | tr ' ' '.'; }
DRV=$(ls "$MESA"/libgallium*.so* 2>/dev/null | head -1); FILES=("$DRV" "$RT/ultra_webgl2.mjs" "$RT/out/a64/ultra_native.node")
dates() { stat -c %Y.%s "$@" 2>/dev/null | tr '\n' ' '; }
# (the driver is large: it is read again only when a date or a size changed)
SEEN="$(dates "${FILES[@]}")"; if [ "$(head -1 "$STATE.sum" 2>/dev/null)" = "$SEEN" ]; then KEY=$(sed -n 2p "$STATE.sum"); else mkdir -p "$(dirname "$STATE")"
  KEY=c-$(for f in "${FILES[@]}"; do cat "$f" 2>/dev/null | sha256sum; done | sha256sum | cut -c1-24); printf '%s\n%s\n' "$SEEN" "$KEY" > "$STATE.sum"; fi
# (29 Dec 2026: no folder that begins with _: the menu, the play check and the empty bench are no games. The last two stood first in the list, up to four minutes of a busy console each, and Blackline waited behind them)
games() { local g; for g in "$GAMES"/*/; do g=${g%/}; case ${g##*/} in _*) continue;; esac; [ -f "$g/ultra-game.json" ] && echo "$g"; done; }
done_has() { grep -qxF "$1" "$STATE" 2>/dev/null; }
mkdir -p "$(dirname "$STATE")"
# a changed driver, WebGL layer or addon starts the list again (the cache keeps what still matches)
if [ "$(head -1 "$STATE" 2>/dev/null)" != "key $KEY" ]; then
  # (a list from before 0.3.12, made with the very driver that is here: its games stay done. Else the first start after this update would run them all once more)
  KEPT=; case "$(head -1 "$STATE" 2>/dev/null)" in "key c-"*) ;; "key $(dates "$DRV")"[0-9]*) [ -n "$DRV" ] && KEPT=$(for g in $(games); do done_has "$(basename "$g") $(dates "$g/ultra-game.json" "$g/index.html")" && echo "$(basename "$g") $(gkey "$g")"; done);; esac
  { printf 'key %s\n' "$KEY"; [ -z "$KEPT" ] || printf '%s\n' "$KEPT"; } > "$STATE.new" && mv -f "$STATE.new" "$STATE"; fi
# (0.3.10, 20 Dec 2026) HOW FAR IT IS, for the menu's top bar ("Getting ready 3 of 9"): on a new card games open slowly until this is done and nothing on the screen said why. Gone when all is done, or while it has to wait for the charger
READY=${R36_SW_READY:-$RUND/r36-getting-ready.json}
tell() { local g h n=0 w=0; for g in $(games); do n=$((n + 1)); done_has "$(basename "$g") $(gkey "$g")" && w=$((w + 1)); done
  if [ "$1" = off ] || [ $w -ge $n ]; then rm -f "$READY"; else h=''; [ "$1" = held ] && h=',"held":true'; printf '{"total":%d,"done":%d,"at":%s000%s}\n' $n $w "$(date +%s)" "$h" > "$READY.new" && mv -f "$READY.new" "$READY"; fi; }
if [ "${1:-}" = status ]; then n=0; w=0; for g in $(games); do n=$((n + 1)); done_has "$(basename "$g") $(gkey "$g")" && w=$((w + 1)); done
  echo "{\"games\":$n,\"warm\":$w}"; exit 0; fi
[ -n "${R36_SW_RUN:-}${R36_SW_NOW:-}" ] || { for i in $(seq 1 600); do [ -e /run/r36-menu-up ] && break; sleep 0.5; done; if power_ok; then tell on; fi; sleep 120; }
run_one() {   # $1 game folder; 0 warm, 1 stopped for a game or power, 2 failed, 3 too little memory, 4 not started at all
  local g=$1 id pre; id=$(basename "$g")
  pre=$(python3 -I -c 'import json,sys;print(((json.load(open(sys.argv[1])).get("test") or {}).get("prekeys")) or "wait:1 ENTER:0.15")' "$g/ultra-game.json" 2>/dev/null || echo "wait:1 ENTER:0.15")
  if [ -n "${R36_SW_RUN:-}" ]; then $R36_SW_RUN "$id" "$pre" 9>&- & else
    # (on a copy of the save, with every drive read only: apart.sh. Until 0.3.13 this ran on the player's own save and wrote over it)
    ( cd "$RT" && exec nice -n 15 ionice -c 3 bash "$APART" "$RT" "$GAMES" "$id" -- "${R36_SW_NODE:-$RT/node/bin/node}" ultra-run.mjs "$id" --site="$GAMES" --offscreen --warmshaders --nosystem --noplay --nonotices \
        --step=${R36_SW_FRAMES:-600} --seed=1 --prekeys="$pre" --seconds=86400 ) > "/run/r36-shader-warm-$id.txt" 2>&1 9>&- & fi
  local pid=$! c still=0 ran=0 was=$SECONDS; echo $pid > "$RUND/r36-bg/shaders"
  while kill -0 $pid 2>/dev/null; do if busy || ! power_ok; then kill -9 $pid 2>/dev/null; wait $pid 2>/dev/null; return 1; fi
    # (paused while the menu is used, hold.sh. Its four minutes are counted here, of running only: by the clock a paused game would end unfinished and be called warm)
    if held; then [ $still = 1 ] || { kill -STOP $pid 2>/dev/null; still=1; tell held; }; elif [ $still = 1 ]; then kill -CONT $pid 2>/dev/null; still=0; tell on; fi
    [ $still = 1 ] || ran=$((ran + SECONDS - was)); was=$SECONDS; [ $ran -ge ${R36_SW_LIMIT:-240} ] && { kill $pid 2>/dev/null; sleep 1; kill -9 $pid 2>/dev/null; wait $pid 2>/dev/null; return 0; }
    [ "$(free_mb)" -lt "$LOW" ] && { kill -9 $pid 2>/dev/null; wait $pid 2>/dev/null; return 3; }; sleep "${R36_SW_TICK:-0.5}"; done
  wait $pid; c=$?; [ $c = 0 ] && return 0; [ $c = 97 ] && return 4; [ $c -ge 128 ] && busy && return 1; return 2; }
# (26 Dec 2026) 97 is apart.sh saying "not started": the reason is the console at this start (a drive it could not close), not the game. It was noted as done all the same and the game never made ready. Now it is left open: the next start tries again
LEFT=0
for g in $(games); do id=$(basename "$g"); line="$id $(gkey "$g")"; done_has "$line" && continue
  nap=0; while :; do aside; if held; then [ $((nap % 15)) = 0 ] && { if power_ok; then tell held; else tell off; fi; }; nap=$((nap + 1)); sleep 1; continue; fi
    if power_ok; then tell on; else tell off; fi; nap=0; exec 9> "$RUND/r36-bg.lock"; flock 9; busy || ! power_ok || [ "$(free_mb)" -lt "$NEED" ] || held || break; exec 9>&-; sleep "$POLL"; done
  run_one "$g"; r=$?; rm -f "$RUND/r36-bg/shaders"; exec 9>&-
  case $r in 0) echo "$line" >> "$STATE"; log "warm: $id";; 1) log "stopped for a game, an update being written or power: $id (again later)"; exec "$0" "$@";; 3) echo "$line" >> "$STATE"; log "too little memory, left as it is: $id";; 4) LEFT=$((LEFT + 1)); log "not started, again at the next start: $id";; *) echo "$line" >> "$STATE"; log "failed, not retried until it changes: $id";; esac
done
tell off; if [ $LEFT = 0 ]; then log "all warm"; else log "$LEFT left for the next start"; fi
