#!/bin/bash
# Checked-against: pack/R36 Games OS.sh (the same player on other systems), pack/launcher.mjs. The menu, started again if it ever ends.
# (28 Dec 2026) and a menu that ends again and again before it is up gets help: menu-mend.sh. After its first help the menu starts without the two things made here to start faster (PLAIN)
bash /usr/local/lib/r36/menu-mend.sh count; PLAIN=; [ ! -e /run/r36-menu-plain ] || PLAIN=1
# (29 Dec 2026) THE STARTUP SNAPSHOT CARRIES ITS OWN SUM (below). Node checks none: with one wrong page in it a start ends with SIGSEGV or goes on wrongly. The sum is taken of what memory gives, which is what node reads a moment later, beside the next steps:
# 65 ms on an R36 Ultra, and the menu does not wait for it
SNAP=/var/cache/r36/ultra-run.blob; sha256sum 2>/dev/null < $SNAP > /run/r36-snapshot.sum & SUMS=$!
# SAVES ON THE GAMES DRIVE, once (settings/profiles.mjs SAVES_ROOT: /games/Saves/main for the first profile, /games/Saves/<id> for the
# others). Each game's save folder in /opt/r36/state is copied there and checked with diff -rq; the marker is written only when every
# copy matches, so a failed copy tries again next start. The old folders stay where they were. settings.json, profiles.json,
# _account.json, privacy.json and the play reports (_play) stay on the system.
RT=${R36_OS_ROOT:-}; ST=$RT/opt/r36/state; SV=${ULTRA_SAVES_ROOT:-${R36_DRIVE:-/games}/Saves}; MK=$ST/.saves-moved
# (19 Dec: only onto the drive itself, never the empty folder it is mounted on: the move is made once, and saves put there would be out of sight)
if [ ! -e "$MK" ] && { [ -n "${R36_DRIVE:-}${ULTRA_SAVES_ROOT:-}" ] || mountpoint -q /games; } && [ -d "${R36_DRIVE:-/games}" ] && [ -d "$ST" ]; then
  ok=1; mv1() { mkdir -p "$2" && cp -r "$1" "$2/" && diff -rq "$1" "$2/$(basename "$1")" >/dev/null || { ok=0; echo "saves move: $1 did not copy"; }; }
  for d in "$ST"/*/; do n=$(basename "$d"); case "$n" in _play|_media|profiles|screenshots) continue;; esac; mv1 "${d%/}" "$SV/main"; done
  for p in "$ST"/profiles/*/; do [ -d "$p" ] || continue; for d in "$p"*/; do [ -d "$d" ] && mv1 "${d%/}" "$SV/$(basename "$p")"; done; done
  mkdir -p "$SV/main"; [ $ok = 1 ] && date > "$MK" && echo "saves move: done"
fi > /run/r36-saves-move.txt 2>&1
# (25 Dec) after "Start again like new": the networks and the paired computers go before the menu is back
[ ! -e "$ST/.forget-all" ] || timeout 40 python3 -B /usr/local/lib/r36/after-reset.py forget > /run/r36-after-reset.txt 2>&1
# (19 Dec) saves made while the games drive was not there, on this system drive now and on the other one once the menu is up
timeout 20 bash /usr/local/lib/r36/saves-join.sh here > /run/r36-saves-join.txt 2>&1
( for i in $(seq 1 600); do [ -e /run/r36-menu-up ] && break; sleep 0.5; done; sleep 10; nice -n 15 bash /usr/local/lib/r36/saves-join.sh other >> /run/r36-saves-join.txt 2>&1 ) &
mkdir -p /run/user/0 && chmod 700 /run/user/0   # (also made by setup.sh, which the menu no longer waits for)
cd /opt/r36 || exit 1
# YOUR OWN GAMES from the drive, beside the menu instead of before it (FAST START, 16 Dec 2026: the copy walks every file on the drive;
# 1.4 s warm and 7.3 s cold on test7 with one 676 MB folder there, all of it before the menu began). When it added or took off a game it
# writes /run/r36-games-changed and the menu reads its list again (home.mjs). Low priority, so the menu's own start comes first.
rm -f /run/r36-games-changed /run/r36-menu-up /run/r36-game /run/r36-first-run
# (BOOT SPEED, 17 Dec 2026: the copy starts once the menu is up, or after 20 s, so its node start never shares the 4 slow cores with the
# menu's own start; on the 0.3.5 Ultra both node programs started in the same second. A game it adds still appears: games-changed.)
( for i in $(seq 1 200); do [ -e /run/r36-menu-up ] && break; sleep 0.1; done
  nice -n 10 ionice -c 3 node/bin/node /usr/local/lib/r36/import-games.mjs > /run/r36-import.txt 2>&1
  grep -qE '^(added|taken off|kept) ' /run/r36-import.txt && touch /run/r36-games-changed ) &
# OUR MESA (ultra-gl.env, 16 Dec): Panfrost 26 with the index-cache patch lives in /usr/lib/ultra-mesa; Debian's stock Mesa is the
# fallback only (r36-report says STOCK MESA when the menu runs on it)
if ls /usr/lib/ultra-mesa/lib/libEGL_mesa.so* /usr/lib/ultra-mesa/lib/libGLESv2.so* 2>/dev/null | grep -q .; then export LD_LIBRARY_PATH=/usr/lib/ultra-mesa/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}
  [ -e /usr/lib/ultra-mesa/share/glvnd/egl_vendor.d/50_mesa.json ] && export __EGL_VENDOR_LIBRARY_FILENAMES=/usr/lib/ultra-mesa/share/glvnd/egl_vendor.d/50_mesa.json
  [ -d /usr/lib/ultra-mesa/lib/dri ] && export LIBGL_DRIVERS_PATH=/usr/lib/ultra-mesa/lib/dri; fi
# THE SHADER CACHE (0.3.8): Mesa keeps compiled shader programs on the system drive (ext4), not under HOME: slot.sh write copies it to
# the new slot so an update keeps it; a new card starts empty and shader-warm.sh fills it in the background (idle, on the charger
# or above 50 %), after first boot, an update or a Mesa change, so a game's first minute does not compile them
mkdir -p /var/cache/r36-mesa 2>/dev/null; export MESA_SHADER_CACHE_DIR=/var/cache/r36-mesa MESA_SHADER_CACHE_MAX_SIZE=192M; [ ! -e /run/r36-menu-noshaders ] || export MESA_SHADER_CACHE_DISABLE=true   # (menu-mend.sh)
[ -x /usr/local/lib/r36/shader-warm.sh ] && ! pgrep -f shader-warm.sh >/dev/null && { setsid /usr/local/lib/r36/shader-warm.sh > /run/r36-shader-warm.txt 2>&1 & }
# V8 compile cache on the card (FAST START): the second start reuses the compiled runtime; ultra-run.mjs writes it once the menu plays
mkdir -p /var/cache/r36/node-compile 2>/dev/null; [ -n "$PLAIN" ] || export NODE_COMPILE_CACHE=/var/cache/r36/node-compile
# FIRST-BOOT CODE CACHE (0.3.7): on a new card only what the menu itself loaded was compiled and kept, so the first start of each game
# compiled the rest of the runtime (settings, system layer, pad, menus, kit). warm_compile_cache.mjs compiles all of it into the same
# cache without starting anything; it runs once per node binary and runtime (WK), after the menu is up, never while a game plays, at the
# lowest priority. A run that fails is not tried again for the same WK. /run/r36-warm.txt holds its one line.
WK="$(stat -c %Y.%s node/bin/node ultra-run.mjs warm_compile_cache.mjs 2>/dev/null | tr '\n' ' ')"
if [ -e warm_compile_cache.mjs ] && [ "$(cat /var/cache/r36/node-compile.warm 2>/dev/null)" != "$WK" ]; then ( for i in $(seq 1 600); do [ -e /run/r36-menu-up ] && break; sleep 0.5; done; sleep 8
  while pgrep -f "ultra-run.mjs [a-z0-9]" >/dev/null; do sleep 30; done
  bash /usr/local/lib/r36/bg.sh compile 350 nice -n 15 ionice -c 3 node/bin/node warm_compile_cache.mjs /opt/r36 > /run/r36-warm.txt 2>&1; echo "$WK" > /var/cache/r36/node-compile.warm ) > /dev/null 2>&1 & fi
export HOME=/root XDG_RUNTIME_DIR=/run/user/0 ULTRA_AUDIO_RATE=48000 ULTRA_PAD_SWAP_AB=0 ULTRA_PAD_RANGE=1800 SDL_VIDEODRIVER=kmsdrm; [ -s /run/r36-trial-device.json ] && export ULTRA_DEVICE_JSON=/run/r36-trial-device.json   # (the second only in a graphics trial on a test card, r36-trial) (16 Dec: always the panel, never an inherited or off-screen driver; ultra-run logs SCREEN MISMATCH if the screen is not the panel)
# NODE STARTUP SNAPSHOT (FAST START, 16 Dec 2026): linkedom already in memory when node starts (ultra-run's vendor/snapshot-entry.cjs). A
# blob only fits the node binary that made it, so it is made here, on this console, once the menu is up, and used from the next start
# on, only while the binary and the entry are the ones it was made and checked with (.ok, whose second line is its sum). Any doubt: no blob, node starts as before, and a new one is made.
# It is written whole: onto the card first, then under its name, then the .ok
SE=/opt/r36/vendor/snapshot-entry.cjs
SK="$(stat -c %Y.%s node/bin/node "$SE" 2>/dev/null | tr '\n' ' ')"
wait $SUMS; SUM=$(cut -c1-64 /run/r36-snapshot.sum 2>/dev/null)
if [ -n "$PLAIN" ]; then :; elif [ -s "$SNAP" ] && [ "$(cat "$SNAP.ok" 2>/dev/null)" = "$SK"$'\n'"$SUM" ]; then export NODE_OPTIONS="--snapshot-blob=$SNAP${NODE_OPTIONS:+ $NODE_OPTIONS}"
elif [ -e "$SE" ] && [ "$(cat "$SNAP.fail" 2>/dev/null)" != "$SK" ]; then ( for i in $(seq 1 600); do [ -e /run/r36-menu-up ] && break; sleep 0.5; done; sleep 20
  while pgrep -f "ultra-run.mjs [a-z0-9]" >/dev/null; do sleep 30; done   # (never while a game plays: only the menu, _home, may run)
  bash /usr/local/lib/r36/bg.sh snapshot 300 nice -n 15 ionice -c 3 node/bin/node --snapshot-blob "$SNAP.new" --build-snapshot "$SE" >/dev/null 2>&1 &&
  [ "$(NODE_OPTIONS=--snapshot-blob=$SNAP.new node/bin/node -e 'process.stdout.write(String(!!globalThis.__r36linkedom))' 2>/dev/null)" = true ] &&
  H=$(sha256sum < "$SNAP.new" | cut -c1-64) && sync "$SNAP.new" && mv -f "$SNAP.new" "$SNAP" && printf '%s\n%s\n' "$SK" "$H" > "$SNAP.ok.new" && sync "$SNAP.ok.new" && mv -f "$SNAP.ok.new" "$SNAP.ok" || { rm -f "$SNAP.new"; echo "$SK" > "$SNAP.fail"; } ) > /dev/null 2>&1 & fi   # (a blob that failed is not tried again with the same binary and entry)
# THE MENU'S FILES READ AHEAD (18 Dec 2026, boot speed): once the menu is up, readahead.py records which parts of node, skia, Mesa and
# the runtime its start read; r36-readahead.service reads exactly those at the next power-on, beside udev and the film. Learned again
# when node, the runtime or the startup snapshot change (RK). A Pi 5, cold page cache: home.mjs ready 2.10 s -> 1.59 s after node starts.
RK="$(stat -c %Y.%s node/bin/node ultra-run.mjs /var/cache/r36/ultra-run.blob 2>/dev/null | tr '\n' ' ')"
if [ -x /usr/local/lib/r36/readahead.py ] && [ "$(cat /var/cache/r36/readahead.key 2>/dev/null)" != "$RK" ]; then ( for i in $(seq 1 600); do [ -e /run/r36-menu-up ] && break; sleep 0.5; done; sleep 3; [ -e /run/r36-first-run ] && exit   # (a first start is learned at the next one: its screens have the console to themselves, and it reads what no later start does)
  nice -n 15 ionice -c 3 python3 /usr/local/lib/r36/readahead.py learn > /run/r36-readahead.txt 2>&1 && echo "$RK" > /var/cache/r36/readahead.key ) > /dev/null 2>&1 & fi
echo 3 > /run/r36-stage   # (loader: your games are in; the menu program starts)
# (the last start's log goes aside first, as launcher.mjs would: a restarted menu once found the old "[home] ready" and said up at once)
[ -e log.txt ] && mv -f log.txt log.txt.1
# THE HEALTH CHECK of an update on trial (slot.sh, docs/ota-updates.md): the menu's own "[home] ready" line, and then a small test that this system can play a game (trial-good.sh), keep it.
# /run/r36-menu-up still comes after 90 s for the loader's sake, but a menu that never draws is never kept: slot.sh's guard starts
# the slot known to start again.
( for i in $(seq 1 600); do grep -qs "^\[home\] ready" log.txt && { touch /run/r36-menu-up; bash /usr/local/lib/r36/trial-good.sh > /run/r36-trial-good.txt 2>&1; exit; }; [ $i = 2 ] && echo 4 > /run/r36-stage; sleep 0.15; done; touch /run/r36-menu-up
  until grep -qs "^\[home\] ready" log.txt; do sleep 1; done; bash /usr/local/lib/r36/trial-good.sh > /run/r36-trial-good.txt 2>&1 ) &
( until grep -qs "^\[home\] ready" log.txt; do sleep 1; done; sleep 20; bash /usr/local/lib/r36/menu-mend.sh up ) > /dev/null 2>&1 &   # (up and stayed: the count begins again)
echo "menu_program $(cut -d' ' -f1 /proc/uptime)" >> /run/r36-stages   # (boot stages for the start report, devreport.py stages())
exec node/bin/node pack/launcher.mjs
