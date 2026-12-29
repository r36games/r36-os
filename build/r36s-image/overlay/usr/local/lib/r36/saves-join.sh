#!/bin/bash
# Checked-against: home.sh (the one-time move from /opt/r36/state, which never looks under the mount), slot.sh write (wipes the other system drive), settings/profiles.mjs SAVES_ROOT. 19 Dec 2026.
# SAVES NOBODY COULD SEE ARE JOINED TO THE OTHERS. /games is the games drive, mounted over an empty folder. Saves made while the drive was not there (a slow start on cards
# before 0.3.8, or a games part that did not open) lie in that folder on the system drive, out of sight once the drive is back; and after an update they lie on the other
# system drive, which the next update wipes. At each start, with the drive there, both places are looked at (a look costs nothing when there is nothing):
#   a game with no save on the drive gets the hidden one. With both it depends on how the hidden one was made:
#     in a run that HAD the drive (written as the console switched off, the drive already gone): file by file, the newer of each is played, a file only one has stays
#     in a run WITHOUT the drive, or not known: the game began from nothing, so a minute's play is newer than weeks of progress: the drive's save stays
#   What is not played is kept in Saves/.found/<n>; a copy is checked before it counts.
# The file games-drive tells which: it is there only while every hidden save can only be from a run that had the drive. A start without the drive takes it away.
# Nothing is ever deleted: what was joined is moved to /var/lib/r36/saves-joined. home.sh runs "here" before the menu starts and "other" once it is up.
# (25 Dec 2026) locked: saves made while the kernel had locked the drive (usb-drive.sh). They began from the drive's own, so the newer of each file is played.
#   saves-join.sh here | other | locked      Tests: R36_SJ_HIDDEN (the folder under the mount), R36_SJ_SAVES, R36_SJ_KEEP, R36_SJ_HAD, R36_SJ_AWAY=1 (a start without the drive)
set -u; SV=${R36_SJ_SAVES:-/games/Saves}; KEEP=${R36_SJ_KEEP:-/var/lib/r36/saves-joined}; HAD=${R36_SJ_HAD:-/var/lib/r36/games-drive}; NEWER=0; TEST=${R36_SJ_HIDDEN:-}; log() { echo "saves-join: $*"; logger -t r36-saves "$*" 2>/dev/null; true; }
put() { # put FROM TO: copied beside, checked, then in place with one move, so a cut or a stop never leaves half a save that looks new
  local t="$SV/.found/tmp-$$-$RANDOM"; mkdir -p "$t" "$(dirname "$2")" && cp -r --preserve=timestamps "$1/." "$t/" && diff -rq "$1" "$t" >/dev/null && sync -f "$t" && mv "$t" "$2"; }
one() { # one FROM TO: one file, the same way: each is whole or not there, so a cut start leaves every file the old or the new one and the next start goes on
  local t="$SV/.found/tmp-$$-$RANDOM"; mkdir -p "$SV/.found" "$(dirname "$2")" && cp --preserve=timestamps "$1" "$t" && cmp -s "$1" "$t" && sync "$t" && mv -f "$t" "$2"; }
join() { # join HIDDEN_SAVES: every profile's every game. 0 when all of it is safe on the drive
  local h=$1 ok=0 p g n f bad to
  for p in "$h"/*/; do [ -d "$p" ] || continue; for g in "$p"*/; do [ -d "$g" ] || continue; [ -n "$(find "$g" -type f 2>/dev/null | head -1)" ] || continue
    g=${g%/}; to="$SV/$(basename "$p")/$(basename "$g")"; n="$SV/.found/$(date +%Y%m%d-%H%M%S)-$RANDOM-$(basename "$p")-$(basename "$g")"
    if diff -rq "$g" "$to" >/dev/null 2>&1; then continue; fi
    if [ $NEWER = 0 ] && [ -n "$(find "$to" -type f 2>/dev/null | head -1)" ]; then
      put "$g" "$n-hidden" && log "$(basename "$g"): the save on the drive stays; the one made without the drive is kept in ${n#"$SV"/}-hidden" || { ok=1; log "$(basename "$g"): not joined, left where it was"; }
    elif [ -n "$(find "$to" -type f 2>/dev/null | head -1)" ]; then   # both have saves: file by file, the newer of each; a file only one of them has stays
      bad=0; while IFS= read -r -d '' f; do f=${f#./}; cmp -s "$g/$f" "$to/$f" && continue
        if [ ! -e "$to/$f" ]; then one "$g/$f" "$to/$f" || bad=1
        elif [ "$g/$f" -nt "$to/$f" ]; then one "$to/$f" "$n/$f" && one "$g/$f" "$to/$f" || bad=1
        else one "$g/$f" "$n-hidden/$f" || bad=1; fi; done < <(cd "$g" && find . -type f -print0)
      [ $bad = 0 ] && log "$(basename "$g"): joined file by file; what is not played is kept in .found" || { ok=1; log "$(basename "$g"): not all joined, the rest left where it was"; }
    else [ -d "$to" ] && rmdir "$to" 2>/dev/null; put "$g" "$to" && log "$(basename "$g"): a hidden save is back" || { ok=1; log "$(basename "$g"): not joined, left where it was"; }; fi; done; done
  sync -f "$SV" 2>/dev/null; return $ok; }
some() { [ -d "$1" ] && [ -n "$(find "$1" -type f 2>/dev/null | head -1)" ]; }
had() { mkdir -p "$(dirname "$HAD")" && touch "$HAD" && sync -f "$HAD"; }   # nothing is hidden now, and the drive is here
# from ROOT (slot.sh write, before it formats the other system drive, mounted at ROOT): looked at whatever the notes say; anything but 0 means a save is not safe yet
if [ "${1:-}" = from ]; then some "$2/games/Saves" || exit 0; [ -n "${R36_SJ_SAVES:-}" ] || mountpoint -q /games || { log "the games drive is not there to take the hidden saves"; exit 1; }
  NEWER=0; [ -e "$2/var/lib/r36/games-drive" ] && NEWER=1; join "$2/games/Saves"; exit; fi
if [ -n "${R36_SJ_AWAY:-}" ] || { [ -z "$TEST" ] && ! mountpoint -q /games; }; then [ "${1:-here}" = here ] && rm -f "$HAD" && sync -f "$(dirname "$HAD")" 2>/dev/null; exit 0; fi
[ -e "$HAD" ] && NEWER=1
if [ -n "$TEST" ]; then some "$TEST" || { had; exit 0; }; join "$TEST" && mkdir -p "$KEEP" && mv "$TEST" "$KEEP/$(date +%s)-$RANDOM" && had; exit; fi
LOCKED=${R36_SAVES_ASIDE:-/var/lib/r36/saves-locked}; unlock() { local was=$NEWER; some "$LOCKED" || return 0; touch "$SV/.w" 2>/dev/null && rm -f "$SV/.w" || return 1; NEWER=1; join "$LOCKED" && mkdir -p "$KEEP" && mv "$LOCKED" "$KEEP/$(date +%s)-$RANDOM" && log 'what was saved while the drive was locked is back on it'; NEWER=$was; }
if [ "${1:-}" = locked ]; then unlock; exit; fi; [ "${1:-here}" != here ] || unlock
W=/run/r36-saves-from; mkdir -p $W; trap 'umount $W 2>/dev/null; true' EXIT
case ${1:-here} in
here) mount --bind / $W 2>/dev/null || exit 0; mount --make-private $W; some $W/games/Saves || { had; exit 0; }
  join $W/games/Saves && mkdir -p "$KEEP" && mv $W/games/Saves "$W$KEEP/$(date +%s)-$RANDOM" && had && log "done";;
other) exec 9>/run/r36-other-side.lock; flock -w 1200 9 || exit 0   # (slot.sh write formats that drive: one at a time, and what is on trial is asked after the wait)
  S=$(sed -n 's/.*r36slot=\([ab]\).*/\1/p' /proc/cmdline); case $S in a) N=04;; b) N=02;; *) exit 0;; esac; R0=$(findmnt -no SOURCE / 2>/dev/null); case $R0 in *p[0-9]|/dev/vd[a-z][0-9]) P=${R0%[0-9]}${N#0}; [ -b "$P" ] || exit 0;; *) P=$(findfs PARTUUID=52365301-$N 2>/dev/null) || exit 0;; esac   # (the card the system runs from, slot.sh part())
  U=$(blkid -s UUID -o value "$P" 2>/dev/null); [ -n "$U" ] || exit 0; [ -e "/var/lib/r36/saves-other-$U" ] && exit 0
  [ "$(bash /usr/local/lib/r36/slot.sh status | sed -n 's/.*"try":"\([ab]*\)".*/\1/p')" = "" ] || exit 0   # (an update is on trial: its drive is left alone)
  mount -o ro "$P" $W 2>/dev/null || exit 0; find $W/games > /dev/null 2>&1 || exit 0; NEWER=0; [ -e $W/var/lib/r36/games-drive ] && NEWER=1; if some $W/games/Saves; then join $W/games/Saves || exit 0; fi; touch "/var/lib/r36/saves-other-$U";;
esac
