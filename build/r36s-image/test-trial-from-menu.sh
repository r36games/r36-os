#!/bin/bash
# Checked-against: overlay home.sh (what it exports before it starts the menu, and who calls trial-good.sh), trial-good.sh, slot.sh status/good/guard (their words), ultra-run.mjs 8a536f03 line 123 (--offscreen takes SDL's off-screen driver only when no driver is named
# already), tools/splash-corner/panel.sh. 27 Dec 2026.
# THE PLAY CHECK AS THE CONSOLE STARTS IT: from home.sh itself, beside a menu that has the screen. test-trial-good.sh started it from a clean shell, and so it passed while 0.3.14 went back on the first real Ultra: home.sh names the console's screen
# for the menu (SDL_VIDEODRIVER=kmsdrm) and the check, which must play off the screen, was given that name too. The menu had the screen, so the check could not have it, three times.
#   bash test-trial-from-menu.sh FOLDER                        (FOLDER: a new one) home.sh and trial-good.sh to the byte but for where things lie; the programs are stand-ins. Any computer with Linux
#   bash test-trial-from-menu.sh FOLDER RUNTIME NODE PANEL     on an arm64 computer (an empty HDMI socket as the 720x720 screen, PANEL: the folder of panel.sh with e720.bin): the same with the real menu on the real screen and the real check beside it.
#                                                              RUNTIME: /opt/r36 of an update with node_modules in it, on a drive with room; it is written in (log.txt, state)
# TRIAL=file: another trial-good.sh (the one before the cure sends a good system back)
# BROKEN=words: this system cannot play and says these words: it must go back, with them on the card. By itself with stand-ins; with a RUNTIME, one that is broken is given (an older out/a64/ultra_native.node: the menu draws, no sound, no game: BROKEN='aStore16')
set -u; H=$(cd "$(dirname "$0")" && pwd); O=$H/overlay/usr/local/lib/r36
if [ "${1:-}" = --inside ]; then   # one start: home.sh in a group of its own, until the check has said what is to be done
  W=$2; setsid bash "$W/lib/home.sh" > "$W/home.out" 2>&1 & p=$!; for i in $(seq 1 ${WAIT:-60}); do [ -s "$W/said" ] && break; sleep 1; done; sleep .5; kill -- -$p 2>/dev/null; sleep .5; kill -9 -- -$p 2>/dev/null; exit 0; fi
W=${1:?FOLDER}; RT=${2:-}; NODE=${3:-}; PANEL=${4:-}; [ ! -e "$W" ] || { echo "$W is there already"; exit 2; }; mkdir -p "$W"/{lib,run,etc,boot,root,opt} && W=$(cd "$W" && pwd) || exit 2; bad=0; P=$W/opt/r36; [ -z "$RT" ] || P=$(cd "$RT" && pwd -P) || exit 2   # (P: the folder itself, never a link to it: the runtime's loader goes by real paths)
cp "${TRIAL:-$O/trial-good.sh}" "$W/lib/trial-good.sh"; sed -e "s#/opt/r36#$P#g; s#/usr/local/lib/r36#$W/lib#g; s#/run/#$W/run/#g; s#/var/cache#$W/cache#g; s#HOME=/root#HOME=$W/root#" "$O/home.sh" > "$W/lib/home.sh"
echo 'R36 Games OS for r36-ultra 9.9.9' > "$W/etc/version"
printf '#!/bin/bash\ncase $1 in status) echo "{\\"slots\\":2,\\"slot\\":\\"b\\",\\"good\\":\\"a\\",\\"try\\":\\"b\\",\\"wentBack\\":null}";; *) echo "$1" >> %s/said;; esac\n' "$W" > "$W/lib/slot.sh"
[ -n "$RT" ] || mkdir -p "$P/pack" "$P/games"; mkdir -p "$P/state" "$P/node/bin"; : > "$P/state/.saves-moved"; rm -f "$P/log.txt" "$P/log.txt.1"
# node: the menu's launcher is a stand-in in both; everything else is the real program, or one that asks for the screen as the runtime does
if [ -n "$RT" ]; then cat > "$P/node/bin/node" <<N
#!/bin/bash
case \$1 in pack/launcher.mjs) env > $W/menu.env; exec "$NODE" ultra-run.mjs _home --site=$P/games --state=$W/state/_home --nosound --wifistate=off --verbose --seconds=300 > log.txt 2>&1;; ultra-run.mjs) env > $W/check.env; exec "$NODE" "\$@";; esac
N
else cat > "$P/node/bin/node" <<N
#!/bin/bash
case \$1 in pack/launcher.mjs) env > $W/menu.env; echo '[home] ready' > log.txt; sleep 100;;
ultra-run.mjs) env > $W/check.env; case " \$* " in *" --offscreen "*) d=\${SDL_VIDEODRIVER:-offscreen};; *) d=\${SDL_VIDEODRIVER:-none};; esac; [ -z "${BROKEN:-}" ] || { echo "[playcheck] NO: ${BROKEN:-}"; exit 0; }; [ "\$d" = offscreen ] && echo "[playcheck] ok: 30 pictures, 2 sounds" || { echo "Error: the menu has the screen (\$d)"; exit 1; };; esac
N
fi; chmod 755 "$P/node/bin/node"
export R36_RT=$P R36_RUN=$W/run R36_BOOT=$W/boot R36_ETC=$W/etc R36_SLOT_SH=$W/lib/slot.sh R36_DRIVE=$W/none
if [ -n "$PANEL" ]; then WAIT=120 bash "$PANEL/panel.sh" 720 bash "$H/$(basename "$0")" --inside "$W" > "$W/panel.out" 2>&1; else export R36_CHECK_NAP=0; bash "$H/$(basename "$0")" --inside "$W"; fi
ok() { if [ "$1" = 0 ]; then echo "ok   $2"; else bad=$((bad + 1)); echo "FAIL $2${3:+: $3}"; fi; }
grep -q '^SDL_VIDEODRIVER=kmsdrm$' "$W/menu.env" 2>/dev/null; ok $? 'the menu is told to take the screen, as on the console' "$(tail -2 "$W/home.out" "$W/panel.out" 2>/dev/null | tr '\n' ' ')"
[ -z "$RT" ] || { grep -aq '\] screen 720x720' "$P/log.txt"; ok $? 'the real menu has the screen' "$(tail -3 "$P/log.txt" | cut -c1-200 | tr '\n' ' ')"; }
if [ -n "${BROKEN:-}" ]; then [ "$(cat "$W/said" 2>/dev/null)" = guard ]; ok $? 'a system that cannot play is still sent back' "$(cat "$W/said" 2>/dev/null) | $(cat "$W/run/r36-trial-good.txt" 2>/dev/null | tr '\n' ' ')"
  head -1 "$W/boot/r36-check.txt" 2>/dev/null | grep -qF -- "$BROKEN"; ok $? 'and why is on the card' "$(cat "$W/boot/r36-check.txt" 2>/dev/null | tr '\n' ' ')"; [ $bad = 0 ] && echo "trial from the menu, broken: passed ($(head -1 "$W/boot/r36-check.txt"))" || echo 'trial from the menu, broken: FAILED'; exit $((bad > 0)); fi
[ "$(cat "$W/said" 2>/dev/null)" = good ]; ok $? 'beside the menu the check can play: the system is kept' "$(cat "$W/said" 2>/dev/null) | $(cat "$W/run/r36-trial-good.txt" 2>/dev/null | tr '\n' ' ')"
[ ! -e "$W/boot/r36-check.txt" ]; ok $? 'nothing is written against it' "$(cat "$W/boot/r36-check.txt" 2>/dev/null | tr '\n' ' ')"
[ $bad = 0 ] && echo "trial from the menu: passed ($(head -1 "$W/run/r36-trial-good.txt"))" || echo 'trial from the menu: FAILED'
[ -n "$RT" ] || { BROKEN='native.aStore16 is not a function' bash "$H/$(basename "$0")" "$W-broken" || bad=1; }; exit $((bad > 0))
