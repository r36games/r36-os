#!/bin/bash
# Checked-against: home.sh (count at every start of the menu, up once it has drawn and stayed), r36-home.service (starts it again for ever), slot.sh back and its guard, ultra-splash.c say, build/menu-files.sh (the list). 28 Dec 2026.
# A MENU THAT DIES AGAIN AND AGAIN. Seen on a real Ultra: one file was read wrong from the card, stayed in memory like that, and the menu died with a SyntaxError every 6 s, 43 times, until somebody switched the console off.
#   3 quick ends     what is in memory is let go and read from the card again, and the menu starts without what the console made for itself to start faster (r36-menu-plain). Which file was wrong, and where, goes to BOOT/r36-menu.txt
#   3 more           the other system side, if there is one that can start, is put on trial for the next switch-on (slot.sh back), and a plain screen says: switch it off and on again, and what to do if that does not help
#   a side on trial itself is left alone: slot.sh's guard takes it back after its 180 s
# The screen stays; the console can be switched off as ever, and the app can still reach it. An end is quick when the menu had not drawn, or not stayed 20 s. The count is in memory: a switch-on begins again; that the other
# side was tried is kept (menu-back), so two broken sides never pass the console to and fro
#   menu-mend.sh count | up          Tests: R36_RUN, R36_LIB, R36_VAR, R36_BOOT, R36_ROOT, R36_MM_FB, R36_MM_SPLASH, R36_MM_WAIT
set -u; RUN=${R36_RUN:-/run}; V=${R36_VAR:-/var/lib/r36}; L=${R36_LIB:-/usr/local/lib/r36}; B=${R36_BOOT:-/boot/firmware}; R=${R36_ROOT:-}; N=$RUN/r36-menu-ends; PLAIN=$RUN/r36-menu-plain; LIST=$L/menu-files.txt; C=$R/var/cache/r36
log() { echo "menu-mend: $*"; { echo "r36 menu: $*" > /dev/kmsg; } 2>/dev/null; echo "$(date '+%F %T') $(sed 's/.* //' "$R/etc/r36/version" 2>/dev/null) $*" >> $RUN/r36-menu-mend.txt; cp $RUN/r36-menu-mend.txt $B/r36-menu.txt 2>/dev/null && sync -f $B/r36-menu.txt 2>/dev/null; true; }
case ${1:-} in
up) rm -f $N; [ ! -e $V/menu-back ] || rm -f $V/menu-back
  # (it came up without them: they are made again, home.sh. The compiled pieces of node carry a sum of their own)
  if [ -e $PLAIN ]; then log "the menu is up again"; rm -f $C/ultra-run.blob.ok $C/node-compile.warm $PLAIN; fi; exit 0 ;;
count) ;;
*) echo "menu-mend.sh count | up"; exit 2 ;;
esac
[ -e ${R36_MM_FB:-/dev/fb0} ] || exit 0   # (no screen at all, the emulator: there is no menu to wait for)
n=$(cat $N 2>/dev/null); n=$((${n:-0} + 1)); echo $n > $N; [ $n -ge 4 ] || exit 0
if [ $n = 4 ]; then
  log "the menu ended 3 times before it was up: $(grep -hm1 -E 'FAULT |^[A-Za-z]*Error' $R/opt/r36/log.txt $R/opt/r36/log.txt.1 2>/dev/null | head -1 | cut -c1-200)"
  # the files that are not as the list has them, as memory gives them: about 500 small ones
  W=; [ ! -s $LIST ] || W=$(cd "$R/" && LC_ALL=C sha256sum -c --quiet $LIST 2>/dev/null | sed -n 's/: FAILED.*//p'); sync; echo 3 > /proc/sys/vm/drop_caches 2>/dev/null
  while IFS= read -r f; do [ -n "$f" ] || continue; dd if="$R/$f" iflag=nocache count=0 status=none 2>/dev/null
    h=$(dd if="$R/$f" iflag=direct bs=1M status=none 2>/dev/null | sha256sum | cut -c1-64); if grep -qxF "$h  $f" $LIST; then log "read wrong into memory, right on the card: $f"; else log "WRONG ON THE CARD: $f"; fi; done <<< "$W"
  [ -n "$W" ] || log "no file on the list is wrong"
  touch $PLAIN; exit 0; fi
[ $n -ge 7 ] || exit 0
if [ $n = 7 ]; then log "3 more ends"; S= T=; read -r S T < <(bash $L/slot.sh status 2>/dev/null | sed -n 's/.*"slot":"\([ab]*\)".*"try":"\([ab]*\)".*/\1 \2/p')
  if [ -n "$T" ] && [ "$S" = "$T" ]; then log "this side is on trial: its guard takes it back"; exit 0; fi
  O=$(bash $L/slot.sh back 2>&1) && log "$(tail -1 <<< "$O")" || log "no other side to go to: $(tail -1 <<< "$O")"
  log "the screen says what to do"; touch $RUN/r36-menu-stuck; fi
[ -e $RUN/r36-menu-stuck ] || exit 0
while :; do ${R36_MM_SPLASH:-/usr/local/bin/ultra-splash} say stuck; ${R36_MM_WAIT:-sleep 20}; [ -z "${R36_MM_SPLASH:-}" ] || exit 9; done
