#!/bin/bash
# Checked-against: slot.sh (write copies the running system to the other side, a trial gets one start), r36-bring.service (starts this before the menu and every service that writes there), saves-join.sh (hidden saves), ultra_update.mjs place(). 25 Dec 2026.
# WHAT THE PLAYER DID SINCE THE UPDATE WAS WRITTEN COMES ALONG. An update is written quietly and may wait for days; until the restart the player goes on with the old side: adds a game, removes one, changes a setting.
# So the first start of a new side, before its menu, makes the player's places the same as on the old side: what was added or changed is copied, what was removed is removed. The old side is only read.
# WHOLE OR NOT AT ALL: afterwards both are listed again and must be equal. If not, or with no room, or a cut: the new side is never kept, and the next start is the old side, with everything as it was (a trial gets one start).
# It is the new side's own program, so an update from any older version has it too.
# Done once for each side that is written: the note bring-done holds this side's drive number, and only a write gives it a new one.
#   bring-over.sh            done, or nothing to do. Not whole: the console starts the old side again, the way of every trial that did not work (slot.sh guard). Why: BOOT/r36-bring.txt (room | copy)
#   bring-over.sh ahead      (25 Dec 2026) run by the OLD side when the restart is pressed: the same work onto the side that waits, while its menu can still say what is wrong. No room or a copy that fails is found here and not
#                            after the restart. The last line is then "room <bytes missing>" or "copy", and nothing starts. It leaves no note: the new side looks for itself, whole or not at all, and finds next to nothing left to do
# "pct 40 keep" on a line of its own, and $T/pct: how far it really is, by the bytes copied
# Tests (test-bring-over.sh): R36_BR_OLD, R36_BR_NEW (two folders in place of the sides), R36_BR_FREE (bytes free). Then it only answers 1
set -uo pipefail; LC_ALL=C; export LC_ALL; L=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd); AHEAD=; [ "${1:-}" = ahead ] && AHEAD=1; O=${R36_BR_OLD:-}; N=${R36_BR_NEW:-/}; T=${R36_BR_TMP:-/run/r36-bring}; WHY=${R36_BR_WHY:-/boot/firmware/r36-bring.txt}
# the player's places. Each is a file or a folder with all that is in it
PLACES="opt/r36/games opt/r36/state opt/r36/state-trash opt/r36-store var/lib/r36 var/lib/bluetooth var/lib/ultra-lights-mode etc/localtime etc/timezone etc/r36/name etc/r36/games-kept etc/r36/headphones-two-sides etc/r36/usb-layout"
# not the player's: the system's own folders among the games (system-folders), and this side's own notes about itself
OWN='var/lib/r36/(slot-|saves-other-|bring-done$|games-drive$|clock|hardware[.]json$|link(/|$)|test-runtimes(/|$))'
log() { echo "bring-over: $*"; [ -n "${R36_BR_OLD:-}" ] || echo "r36 bring-over: $*" > /dev/kmsg 2>/dev/null; true; }
pct() { [ "$1" -gt "${AT:--1}" ] || return 0; AT=$1; echo "$1" > $T/pct; echo "pct $1 keep" >&3; }; exec 3>&1   # (a way of its own: inside the copy, the ordinary one is the copied files themselves)
no() { log "NOT brought over ($1): $2"; [ -z "$AHEAD" ] || { sync -f "$N" 2>/dev/null; echo "$1${3:+ $3}"; exit 1; }; echo "$1" > "$WHY" 2>/dev/null && sync -f "$WHY" 2>/dev/null; [ -n "${R36_BR_OLD:-}" ] && exit 1; rm -f $T/busy; bash "$L/slot.sh" guard; sleep 90; exit 1; }   # (nothing else starts meanwhile: the menu waits for this)
DONE=$N/var/lib/r36/bring-done; ID=${R36_BR_ID:-$(findmnt -no UUID / 2>/dev/null)}; [ -z "$AHEAD" ] && [ -n "$ID" ] && [ "$(cat "$DONE" 2>/dev/null)" = "$ID" ] && exit 0
mkdir -p "$T"; [ -n "$AHEAD" ] || : > $T/busy; : > $T/began; trap 'rm -f $T/busy' EXIT   # (slot.sh guard: a trial is not switched off while this works)
end() { rm -f "$WHY"; mkdir -p "${DONE%/*}"; echo "$ID" > "$DONE.new" && sync -f "$DONE.new" && mv -f "$DONE.new" "$DONE"; sync -f "$DONE"; }
if [ -z "$O" ] && [ -n "$AHEAD" ]; then
  S= W=; read -r S W < <(bash "$L/slot.sh" status | sed -n 's/.*"slot":"\([ab]*\)".*"try":"\([ab]*\)".*/\1 \2/p'); [ -n "${W:-}" ] && [ "$S" != "$W" ] || no copy "no new side waits"
  O=/; N=$T/new; mkdir -p $N; case $W in a) P=02;; *) P=04;; esac; mount "$(readlink -f /dev/disk/by-partuuid/52365301-$P)" $N || no copy "the new side cannot be opened"; trap 'umount $N 2>/dev/null; rm -f $T/pct' EXIT
elif [ -z "$O" ]; then
  for i in $(seq 1 80); do mountpoint -q /boot/firmware && break; sleep 0.25; done; S= W=; read -r S W < <(bash "$L/slot.sh" status | sed -n 's/.*"slot":"\([ab]*\)".*"try":"\([ab]*\)".*/\1 \2/p'); [ -n "${W:-}" ] && [ "$S" = "$W" ] || { [ -n "$S" ] && mountpoint -q /boot/firmware && end; exit 0; }   # (only a side on trial: a new card, or one from a computer, has nothing to bring)
  O=$T/old; mkdir -p $O; case $S in a) P=04;; *) P=02;; esac; mount -o ro "$(readlink -f /dev/disk/by-partuuid/52365301-$P)" $O || no copy "the old side cannot be read"
  trap 'umount $O 2>/dev/null; rm -f $T/busy' EXIT; fi
[ -d "$O/opt/r36/state" ] && [ -d "$O/opt/r36/games" ] || no copy "the old side is not whole"
SF=$N/usr/local/lib/r36/system-folders; [ -s "$SF" ] || SF=$L/system-folders; SYS=$(sed 's/[.]/[.]/g' "$SF" | grep -v '^$' | paste -sd'|')
# one line for each thing: a folder by its name and rights, a file also by its size and time, a link by where it goes (slot.sh copies all of that)
list() { ( cd "$1" || exit 1; for p in $PLACES; do [ -e "$p" ] || [ -L "$p" ] || continue; find "$p" \( -type d -printf 'd %m %U:%G - -\t%p\0' \) -o \( -type l -printf 'l - - - %l\t%p\0' \) -o -printf '%y %m %U:%G %s %T@\t%p\0' || exit 1; done ) > "$2.all" || return 1
  grep -zvP "\t(opt/r36/games/($SYS)(/|\$)|$OWN)" "$2.all" | sort -z > "$2"; }
list "$O" $T/old.0 && list "$N" $T/new.0 || no copy "a place could not be read"
pct 5
# (a second and a third time only when something still wrote there meanwhile, such as setup.sh, which runs beside this)
for k in 1 2 3; do
comm -z -13 $T/old.0 $T/new.0 | cut -z -f2- | sort -zr > $T/out.0      # (on the new side only, or another one there: goes, the deepest first)
comm -z -23 $T/old.0 $T/new.0 | cut -z -f2- | sort -z > $T/in.0         # (parents before what is in them)
[ -s $T/in.0 ] || [ -s $T/out.0 ] || break; [ $k -lt 3 ] || { [ -n "$AHEAD" ] && break; no copy "the two sides are not the same afterwards"; }   # (ahead: the console goes on writing meanwhile; the new side brings the last of it)
  size() { local s; s=$(cd "$1" && xargs -0 -r stat -c '%s %F' -- < "$2" 2>/dev/null | awk '$2 == "regular" {s += int(($1 + 8191) / 4096) * 4096} END{printf "%d", s}'); echo "${s:-0}"; }
  IN=$(size "$O" $T/in.0); OUT=$(size "$N" $T/out.0); FREE=${R36_BR_FREE:-$(( $(stat -f -c '%a * %S' "$N") ))}
  log "$(tr -cd '\0' < $T/in.0 | wc -c) to bring ($((IN / 1048576)) MB), $(tr -cd '\0' < $T/out.0 | wc -c) to take away"
  [ $((FREE + OUT - IN)) -gt 33554432 ] || no room "$((IN / 1048576)) MB to bring, $((FREE / 1048576)) MB free" $((IN + 33554433 - FREE - OUT))
  # what is gone on the old side, or became something else, goes first, one by one. A folder with other rights stays: the copy sets them
  while IFS= read -r -d '' f; do if [ -d "$N/$f" ] && [ ! -L "$N/$f" ]; then { [ -d "$O/$f" ] && [ ! -L "$O/$f" ]; } || rmdir "$N/$f" || no copy "$f"; else rm -f "$N/$f" || no copy "$f"; fi; done < $T/out.0
  : > $T/tar.txt; tar -C "$O" --format=posix --null --no-recursion --numeric-owner --checkpoint=50 --checkpoint-action='echo=ck %u' -T $T/in.0 -cf - 2> >(while IFS= read -r l; do case $l in *"ck "*) p=$((5 + ${l##*ck } * 10240 * 75 / (IN + 1))); pct $((p > 80 ? 80 : p));; *) echo "$l" >> $T/tar.txt;; esac; done) | tar -C "$N" --numeric-owner -xpf - 2>> $T/tar.txt || no copy "$(tail -1 $T/tar.txt)"
  while IFS= read -r -d '' f; do [ -L "$O/$f" ] || [ ! -f "$O/$f" ] || cmp -s "$O/$f" "$N/$f" || { [ -n "$AHEAD" ] && [ "$O/$f" -nt $T/began ]; } || no copy "$f reads back different"; done < $T/in.0; AT=80; pct 95
  [ -z "$AHEAD" ] || list "$O" $T/old.0 || no copy "a place could not be read"
  list "$N" $T/new.0 || no copy "a place could not be read"; done
# (games made ready to open fast while the update waited, shader-warm.sh: only what is newer, only with room to spare, and never a reason to go back: at worst they are made ready again)
C=var/cache/r36-mesa; [ -d "$O/$C" ] && [ ${R36_BR_FREE:-$(( $(stat -f -c '%a * %S' "$N") ))} -gt 268435456 ] && { mkdir -p "$N/$C" && cp -au "$O/$C/." "$N/$C/"; } 2>/dev/null; true
sync -f "$N" || no copy "the card did not take it"
AT=95; pct 100; [ -z "$AHEAD" ] || exit 0
end; log "the player's things are the same on both sides"
