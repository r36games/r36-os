#!/bin/bash
# Checked-against: home.sh (count at every start of the menu, up once it has drawn and stayed; the snapshot and its sum), launcher.mjs (fell, and the note r36-menu-fell when the menu fell twice), memory-look.py, shader-warm.sh (its list lies in the
# graphics driver's cache), r36-home.service (starts it again for ever), slot.sh back and its guard, ultra-splash.c say, build/menu-files.sh (the list). 29 Dec 2026.
# A MENU THAT DIES AGAIN AND AGAIN. Seen twice on real Ultras, and the card was right both times. 28 Dec: one script was read wrong from the card, stayed in memory like that, and the menu died with a SyntaxError every 6 s, 43 times, until somebody switched the
# console off. 29 Dec: something that every program loads was wrong in memory, and a page, the menu and the menu again died with SIGSEGV, six in a row, until this script let memory go 35 s later.
#   the first fall     of any program (the launcher asks "fell"): what memory holds is held against the card (memory-look.py: the file gets a name) and let go, before the next one starts
#   the menu fell twice, or ended quickly 3 times    let go again, the menu's own files read from the card, and what the console made for itself to start faster is set aside: the startup snapshot and node's compiled pieces. New ones are made (r36-menu-plain)
#   twice more, or one quick end more                the graphics driver's cache is set aside too
#   twice more, or two quick ends more               the other system side, if there is one that can start, is put on trial for the next switch-on (slot.sh back), and a plain screen says: switch it off and on again, and what to do if that does not help
#   a side on trial itself is left alone: slot.sh's guard takes it back after its 180 s
# What was found and done is in BOOT/r36-menu.txt. The screen stays; the console can be switched off as ever, and the app can still reach it. An end is quick when the menu had not drawn, or not stayed 20 s. The count is in memory: a switch-on begins again; that
# the other side was tried is kept (menu-back), so two broken sides never pass the console to and fro
#   menu-mend.sh count | up | fell PROGRAM HOW [PID]          Tests: R36_RUN, R36_LIB, R36_VAR, R36_BOOT, R36_ROOT, R36_MM_FB, R36_MM_SPLASH, R36_MM_WAIT, R36_MM_DROP
set -u; RUN=${R36_RUN:-/run}; V=${R36_VAR:-/var/lib/r36}; L=${R36_LIB:-/usr/local/lib/r36}; B=${R36_BOOT:-/boot/firmware}; R=${R36_ROOT:-}; N=$RUN/r36-menu-ends; H=$RUN/r36-menu-helps; FELL=$RUN/r36-menu-fell; PLAIN=$RUN/r36-menu-plain; LIST=$L/menu-files.txt
C=$R/var/cache/r36; NOSH=$RUN/r36-menu-noshaders; DROP=${R36_MM_DROP:-/proc/sys/vm/drop_caches}
log() { echo "menu-mend: $*"; { echo "r36 menu: $*" > /dev/kmsg; } 2>/dev/null; echo "$(date '+%F %T') $(sed 's/.* //' "$R/etc/r36/version" 2>/dev/null) $*" >> $RUN/r36-menu-mend.txt; cp $RUN/r36-menu-mend.txt $B/r36-menu.txt 2>/dev/null && sync -f $B/r36-menu.txt 2>/dev/null; true; }
# SET ASIDE, not thrown away: renamed into /var/tmp, which takes no time. The system clears that folder of what is 30 days old, and until then somebody can look at what was wrong. One set at a time, so it never fills the card: false when one is there already
KEEP=$R/var/tmp/r36-aside; aside() { mkdir -p "$KEEP"; [ ! -e "$1" ] || { [ ! -d "$KEEP/${1##*/}" ] && mv -f "$1" "$KEEP/" && touch "$KEEP/${1##*/}"; }; }
case ${1:-} in
up) rm -f $N $H $FELL $NOSH; [ ! -e $V/menu-back ] || rm -f $V/menu-back
  # (it came up without them: they are made again, home.sh)
  if [ -e $PLAIN ]; then log "the menu is up again"; rm -f $C/ultra-run.blob.ok $C/node-compile.warm $PLAIN; fi; exit 0 ;;
fell) # (nothing is written back first: only what is the same as on the card is let go, and a sync can wait long behind a download. A page that a running program has in use stays, and that program goes on as it was)
  W=$(R36_OS_ROOT=$R timeout 7 python3 -I -B $L/memory-look.py 2>&1); echo 3 > $DROP 2>/dev/null
  K=$(dmesg 2>/dev/null | grep -F "[${4:-no}]" | grep -iE 'segfault|unhandled|trap' | tail -1 | cut -c1-300)
  log "${2:-a program} fell: ${3:-?}${K:+. The kernel: $K}"; while IFS= read -r x; do [ -z "$x" ] || log "$x"; done <<< "$(head -8 <<< "${W:-memory was not looked at}")"; exit 0 ;;
count) ;;
*) echo "menu-mend.sh count | up | fell PROGRAM HOW [PID]"; exit 2 ;;
esac
[ -e ${R36_MM_FB:-/dev/fb0} ] || exit 0   # (no screen at all, the emulator: there is no menu to wait for)
n=$(cat $N 2>/dev/null); n=$((${n:-0} + 1)); echo $n > $N; h=$(cat $H 2>/dev/null); h=${h:-0}; W=0
# (the launcher ends when the menu fell twice, and leaves a note: every start after one gets the next help. A menu that only ended quickly is given 3 tries first)
how=$(cat $FELL 2>/dev/null); if [ -e $FELL ]; then W=$((h < 3 ? h + 1 : 3)); elif [ $n -ge 7 ]; then W=3; elif [ $n -ge 5 ]; then W=2; elif [ $n -ge 4 ]; then W=1; fi; rm -f $FELL
if [ $W -gt $h ]; then echo $W > $H; case $W in
1) log "${how:-the menu ended $((n - 1)) times before it was up}: $(grep -hm1 -E 'FAULT |^[A-Za-z]*Error' $R/opt/r36/log.txt $R/opt/r36/log.txt.1 2>/dev/null | head -1 | cut -c1-200)"
  # the files that are not as the list has them, as memory gives them: about 500 small ones
  F=; [ ! -s $LIST ] || F=$(cd "$R/" && LC_ALL=C sha256sum -c --quiet $LIST 2>/dev/null | sed -n 's/: FAILED.*//p'); sync; echo 3 > $DROP 2>/dev/null
  while IFS= read -r f; do [ -n "$f" ] || continue; dd if="$R/$f" iflag=nocache count=0 status=none 2>/dev/null
    s=$(dd if="$R/$f" iflag=direct bs=1M status=none 2>/dev/null | sha256sum | cut -c1-64); if grep -qxF "$s  $f" $LIST; then log "read wrong into memory, right on the card: $f"; else log "WRONG ON THE CARD: $f"; fi; done <<< "$F"
  [ -n "$F" ] || log "no file on the list is wrong"
  aside $C/ultra-run.blob; aside $C/node-compile; log "the startup snapshot and node's compiled pieces are set aside"; touch $PLAIN ;;
2) log "${how:-one quick end more}"; aside $C-mesa || touch $NOSH; echo 3 > $DROP 2>/dev/null; log "the graphics driver's cache is set aside"; touch $PLAIN ;;
3) log "${how:-more ends}"; S= T=; read -r S T < <(bash $L/slot.sh status 2>/dev/null | sed -n 's/.*"slot":"\([ab]*\)".*"try":"\([ab]*\)".*/\1 \2/p')
  if [ -n "$T" ] && [ "$S" = "$T" ]; then log "this side is on trial: its guard takes it back"; exit 0; fi
  O=$(bash $L/slot.sh back 2>&1) && log "$(tail -1 <<< "$O")" || log "no other side to go to: $(tail -1 <<< "$O")"
  log "the screen says what to do"; touch $RUN/r36-menu-stuck ;;
esac; fi
[ -e $RUN/r36-menu-stuck ] || exit 0
while :; do ${R36_MM_SPLASH:-/usr/local/bin/ultra-splash} say stuck; ${R36_MM_WAIT:-sleep 20}; [ -z "${R36_MM_SPLASH:-}" ] || exit 9; done
