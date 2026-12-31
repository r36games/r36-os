#!/bin/bash
# Checked-against: U-Boot boot/pxe_utils.c (extlinux.conf: DEFAULT <label>, LABEL, LINUX, FDT, APPEND; sysboot reads any file name),
# U-Boot cmd/nvedit.c (env import -t / env export -t: name=value lines), assemble.sh (p1 BOOT, p2 system A, p3 R36GAMES, p4 system B,
# disk id 52365301), README.md (a clone R36S: its own bootloader reads /extlinux/extlinux.conf by itself and runs no script),
# panel.py (a start that cannot go on switches the console off; the next press of power starts the right way). 15 Dec 2026.
# Two system drives, A (p2) and B (p4), so an update can never leave a console that does not start. BOOT's extlinux.conf has a label
# for each, and its DEFAULT line names the one that starts. BOOT/r36slot.txt: r36good (the slot known to start), r36try (a new slot
# on trial), r36tries (starts left for it; our own bootloader's boot.scr counts it down).
#   write <folder>  the running system is copied to the other drive, the update's files (opt, etc, usr) laid over it, checked;
#                   then it is on trial: DEFAULT names it, and it starts at the next power-on.
#   boot            (setup.sh, each start) on the trial slot: DEFAULT goes back to the good slot at once, so a start that dies goes
#                   back by itself on any bootloader; a guard starts the good slot again if the menu has not drawn in GUARD seconds.
#                   On the good slot with a trial set: the trial did not come through its first start; it gets one more (slot-again), then it is cleared and noted (slot-wentback.json).
#   good            (home.sh, when the menu has drawn) the trial slot becomes the good slot and the DEFAULT.
#   drop            (25 Dec 2026) the version written to the other side is not offered any more, or a newer one takes its place: it goes off
#                   trial before it has ever started, so the next start is the system in use. Nothing on either side is changed.
#   guard | status  (the guard's timer) | one JSON line for Settings and the updater.
#   card <disk> <folder>   (24 Dec 2026: on a computer with Linux, the card in its reader, run by the desktop app as root) the same update put on a card whose own system cannot take one. The side in use is
#                   only read, as raw blocks, and compared; the update goes on the empty other side, on trial. Never onto a side that holds a system.
# A NEW SYSTEM BRINGS NO GAMES AND CHANGES NONE (24 Dec 2026): of an update's opt/r36/games only the folders named in system-folders are laid over (the menu, Settings, Store ...). Every other game is the player's,
# whichever way it came, and only the Store, the desktop app or the player changes it.
set -uo pipefail
LIB=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# the update's files ($1) over the system in $2, games left alone
# (30 Dec 2026: and without READY, the mark the updater leaves in a folder it staged. It is no file of the update. It was laid on the new side, taken off again, and then missed by the read-back: every update that came by itself stopped at its last check)
lay() { local U=$1 M=$2 f=$1/usr/local/lib/r36/system-folders d x=(--exclude=./READY); [ -s "$f" ] || f=$LIB/system-folders; [ -s "$f" ] || { echo "the list of system folders is not there"; return 1; }
  for d in "$U"/opt/r36/games/* "$U"/opt/r36/games/.[!.]*; do [ -e "$d" ] || continue; grep -qxF "$(basename "$d")" "$f" || x+=(--exclude="./opt/r36/games/$(basename "$d")"); done
  tar -C "$U" --numeric-owner --anchored --no-wildcards -cf - ${x[@]+"${x[@]}"} . | tar -C "$M" --numeric-owner -xpf -; }
# a label for the trial start: the new side's own, with try-init.sh as its first program (it puts DEFAULT back before anything else). Printed: the label to start
trylabel() { local ext=$1 n=$2 m=$3; pi && { echo "$n"; return; }; [ -x "$m/usr/local/lib/r36/try-init.sh" ] || { echo "$n"; return; }
  awk '/^LABEL /{skip = ($2 == "try")} !skip' "$ext" > "$ext.try"
  awk -v n="$n" '/^LABEL /{on = ($2 == n)} on{ if (/^LABEL /) print "LABEL try"; else if (/^ *APPEND /) print $0 " init=/usr/local/lib/r36/try-init.sh"; else print }' "$ext" >> "$ext.try"
  if grep -q '^LABEL try' "$ext.try" && grep -q 'init=/usr/local/lib/r36/try-init.sh' "$ext.try"; then sync "$ext.try"; mv -f "$ext.try" "$ext"; echo try; else rm -f "$ext.try"; echo "$n"; fi; }
ID=52365301; B=/boot/firmware; EXT=$B/extlinux/extlinux.conf; ST=$B/r36slot.txt; V=/var/lib/r36; GUARD=180; S=
for a in $(cat /proc/cmdline); do case $a in r36slot=*) S=${a#r36slot=};; r36guard=*) GUARD=${a#r36guard=};; esac; done
other() { [ "$1" = a ] && echo b || echo a; }
# (25 Dec 2026: on the card the system runs from. By number alone it could be the built-in storage's side of the same number)
part() { local n=4 r; [ "$1" != a ] || n=2; r=$(findmnt -no SOURCE / 2>/dev/null); case $r in *p[0-9]|/dev/vd[a-z][0-9]) [ -b "${r%[0-9]}$n" ] && echo "${r%[0-9]}$n" && return 0;; esac; echo /dev/disk/by-partuuid/$ID-0$n; }
get() { sed -n "s/^$1=//p" "$ST" 2>/dev/null | tr -d '\r' | tail -1; }
log() { mkdir -p $V; echo "$(date -Is) $*" >> $V/slot-log.txt; echo "r36 slot: $*" > /dev/kmsg 2>/dev/null; echo "r36 slot: $*"; }
# (26 Dec 2026: BOOT can be read only, after the kernel met a fault on it. The update was then written whole and only its last step failed, in the shell's own words. Asked before anything is written)
bootopen() { ( : > "$ST.new" ) 2>/dev/null && rm -f "$ST.new" || { echo "the start drive is read only, so the update was not put on"; return 1; }; }
state() { printf 'r36good=%s\nr36try=%s\nr36tries=%s\n' "$1" "$2" "$3" > "$ST.new" && sync "$ST.new" && mv -f "$ST.new" "$ST"; }
# (24 Dec) BOOT is FAT, which has no journal: a file's bytes are on the card before its name is, or a power cut leaves an empty start file
# DEFAULT <label> in extlinux.conf; extlinux/good.conf is the same with the good slot, for boot.scr when a trial never reached here
# (18 Dec, 0.3.7) "1i" before "/^DEFAULT /d": with DEFAULT on line 1, d ended that line before 1i ran, so no DEFAULT was written and
# the console started the first label (A) whatever the trial was: an update never took (the qemu A/B proof, start 2)
# A RASPBERRY PI (28 Dec 2026) starts from its own firmware, not from extlinux.conf. Its config.txt names cmdline-a.txt or cmdline-b.txt: always the side known to start. tryboot.txt is the same file with the other side;
# the firmware reads it in place of config.txt for ONE start, when the start before asked for it ("0 tryboot"), and forgets that by itself (raspberrypi.com, config.txt; linux drivers/firmware/raspberrypi.c). So a new side
# that dies, at whatever point, is followed by the old one, and nothing on BOOT had to be put back. Both files change only when a side is kept
pi() { [ -s "$B/config.txt" ] && [ -s "$B/cmdline-a.txt" ] && [ -s "$B/cmdline-b.txt" ]; }
two() { pi || grep -q '^LABEL b' "$EXT" 2>/dev/null; }   # (a card with two sides)
names() { if pi; then sed -n 's/^cmdline=cmdline-\([ab]\)\.txt.*/\1/p' "$B/config.txt" | tail -1; else sed -n 's/^DEFAULT //p' "$EXT" | tr -d '\r'; fi; }   # (what the start file names)
pifile() { sed -E "s/^cmdline=.*/cmdline=cmdline-$2.txt/" "$B/config.txt" > "$B/$1.new" && grep -qx "cmdline=cmdline-$2.txt" "$B/$1.new" || { rm -f "$B/$1.new"; return 1; }
  if cmp -s "$B/$1.new" "$B/$1"; then rm -f "$B/$1.new"; else sync "$B/$1.new" && mv -f "$B/$1.new" "$B/$1" && sync -f "$B"; fi; }
setdef() { if pi; then pifile config.txt "$2" && pifile tryboot.txt "$(other "$2")"; return; fi
  sed -E -e "1i DEFAULT $1" -e "/^DEFAULT /d" "$EXT" > "$EXT.new" && sync "$EXT.new" && mv -f "$EXT.new" "$EXT"
  sed -E -e "1i DEFAULT $2" -e "/^DEFAULT /d" "$EXT" > "$B/extlinux/good.conf.new" && sync "$B/extlinux/good.conf.new" && mv -f "$B/extlinux/good.conf.new" "$B/extlinux/good.conf"; sync; }
# ---- card: from a computer. Each step says "stage <name>" for the app; the last line is "done <old> <new>" or why not ----
card() { local D=${1:?the card} U=${2:?the update folder} o n SRC DST G N L f g bad have mark; [ -b "$D" ] && [ -d "$U/opt/r36" ] && [ -s "$U/etc/r36/version" ] || { echo "no such card or update"; return 1; }
  p() { case $D in *[0-9]) echo "${D}p$1";; *) echo "$D$1";; esac; }
  [ "$(blkid -p -s PTUUID -o value "$D")" = $ID ] && [ -b "$(p 1)" ] && [ -b "$(p 2)" ] && [ -b "$(p 4)" ] || { echo "this card has no second system side"; return 1; }
  for n in 1 2 4; do while grep -q "^$(p $n) " /proc/mounts; do umount "$(p $n)" || { echo "the card is in use"; return 1; }; done; done
  t=$(mktemp -d); mkdir $t/boot $t/new; trap 'umount $t/boot 2>/dev/null; umount $t/new 2>/dev/null; rmdir $t/boot $t/new $t 2>/dev/null' EXIT
  mount "$(p 1)" $t/boot || { echo "the card's BOOT drive cannot be read"; return 1; }
  B=$t/boot; EXT=$B/extlinux/extlinux.conf; ST=$B/r36slot.txt; two || { echo "this card has one system side"; return 1; }
  G=$(get r36good); G=${G:-a}; [ -z "$(get r36try)" ] || { echo "an update is waiting on this card already: start the console once"; return 1; }
  if [ $G = a ]; then N=b SRC=$(p 2) DST=$(p 4) o=4; else N=a SRC=$(p 4) DST=$(p 2) o=2; fi
  [ "$(blockdev --getsize64 "$SRC")" = "$(blockdev --getsize64 "$DST")" ] || { echo "the two system sides differ in size"; return 1; }
  # the other side must be empty: a system there may hold saves of its own. A write from here notes on BOOT (r36-card-side) which side it fills and the drive number of the system it came from: while both are the same,
  # that side has never become the system in use (an update that does gives the other side a new number), so a write that was cut, or a new side that did not start, can be written again
  mark="$N $(blkid -p -s UUID -o value "$SRC")"
  if [ "$(cat $B/r36-card-side 2>/dev/null)" != "$mark" ] && [ -n "$(blkid -p -s TYPE -o value "$DST")" ]; then
    mount -o ro,noload "$DST" $t/new 2>/dev/null || { echo "the other system side cannot be read, so nothing was written"; return 1; }
    if [ -e $t/new/opt ] || [ -e $t/new/etc ] || [ -e $t/new/games ]; then echo "the other system side is not empty: this card can take its update on the console"; return 1; fi; umount $t/new; fi
  echo "$mark" > $B/r36-card-side; sync -f $B
  echo "stage copy"; dd if="$SRC" of="$DST" bs=4M conv=fsync status=none || { echo "the system could not be copied to the other side"; return 1; }
  echo "stage check"; blockdev --flushbufs "$DST"; cmp "$SRC" "$DST" || { echo "the copy is not the same as the system in use: the card may be faulty"; return 1; }
  e2fsck -fy "$DST" > /dev/null; [ $? -le 1 ] || { echo "the copy could not be made sound"; return 1; }; tune2fs -U random -L r36system-$N "$DST" > /dev/null || { echo "the copy could not be named"; return 1; }
  echo "stage update"; mount "$DST" $t/new || { echo "the new side cannot be opened"; return 1; }
  have=$(sed 's/.* //' $t/new/etc/r36/version); lay "$U" $t/new || { echo "the update could not be written"; return 1; }
  rm -f $t/new/var/lib/r36/slot-wentback.json $t/new/READY
  sed -i -E "s#^PARTUUID=$ID-0[24] / #PARTUUID=$ID-0$o / #" $t/new/etc/fstab
  { [ -x $t/new/sbin/init ] || [ -L $t/new/sbin/init ]; } && grep -q "^PARTUUID=$ID-0$o / " $t/new/etc/fstab || { echo "the new side is not whole"; return 1; }
  sync; umount $t/new; blockdev --flushbufs "$DST"; e2fsck -fn "$DST" > /dev/null || { echo "the new side is not sound"; return 1; }
  # every file the update brought is read back from the card
  echo "stage check"; mount -o ro "$DST" $t/new; bad=$(cd "$U" && find . -type f ! -path ./READY | while IFS= read -r f; do case $f in ./opt/r36/games/*) g=${f#./opt/r36/games/}; grep -qxF "${g%%/*}" "$U/usr/local/lib/r36/system-folders" 2>/dev/null || continue;; esac; cmp -s "$f" "$t/new/$f" || { echo "$f"; break; }; done)
  [ -z "$bad" ] || { echo "a file of the update did not read back the same: $bad"; return 1; }
  L=$(trylabel "$EXT" $N $t/new); umount $t/new
  state $G $N 1; sync -f $B; setdef "$L" $G; umount $t/boot; blockdev --flushbufs "$D"
  echo "done $have $(sed 's/.* //' "$U/etc/r36/version")"; }
if [ "${1:-}" = card ]; then shift; card "$@"; exit; fi
one() { case ${1:-} in status) echo '{"slots":1}';; write) echo "this card has one system drive: no second slot to write"; exit 1;; esac; exit 0; }
[ -n "$S" ] && [ -b "$(part b)" ] || one "${1:-}"   # a card with one system drive (or not a card: the PC simulation)
# (26 Dec 2026) BOOT IS OPENED BY THE SYSTEM, AFTER ITS CHECK. It was mounted by hand here whenever it was not there yet: after an unclean switch-off that is while fat-check.sh still mends it, and the start file lies on it. Now the system's own mount is asked for, which waits
# for the check (80 s at most; the check has 75, and the menu waits for it too), and by hand only once that check is over, or where there is no such check
hand() { [ ! -d /run/systemd/system ] || systemctl show r36-fat-check.service -p LoadState -p ActiveState 2>/dev/null | grep -E '^(ActiveState=(active|failed)|LoadState=not-found)$' > /dev/null; }
mountpoint -q $B || timeout 80 systemctl start boot-firmware.mount 2>/dev/null || { hand && { mount $B 2>/dev/null || mount PARTUUID=$ID-01 $B; }; } || { echo "no BOOT drive"; exit 1; }
two || one "${1:-}"
G=$(get r36good); T=$(get r36try); G=${G:-a}
# BEFORE THE OTHER SIDE IS FORMATTED (19 Dec): saves hidden on it are joined to the others first (saves-join.sh does it once the menu is up; an update put on before that wiped
# them). A side that cannot be read, or a save that cannot be copied, stops the update; nothing is formatted. Three sides need no look, or a cut write or a new card would block
# every update after it: one this side was already writing (the note slot-writing-X: it was looked at then and has not started since), one that is all zeros, and on a first side
# a whose log never names side b (a new card: whatever lay on the card before; a side that came from b has b's own starts in its log)
# (And one whose saves were joined already, the note saves-other-<its UUID>: it cannot have started since, only a write makes it start and that gives it a new UUID. Joined again
# weeks later an old save could pass for a newer one by its time, or one the player deleted come back)
look() { local O=/run/r36-slot-other k u; [ -e "$V/slot-writing-$N" ] && return 0; u=$(blkid -p -s UUID -o value "$P" 2>/dev/null); [ -n "$u" ] && [ -e "$V/saves-other-$u" ] && return 0; mkdir -p $O; if mountpoint -q $O; then umount $O; fi
  for k in 1 2; do
    if mount -o ro "$P" $O 2>/dev/null; then
      if [ -d $O/games ] && [ -d $O/opt/r36 ] && find $O/games $O/var/lib/r36 > /dev/null 2>&1; then
        timeout 300 bash /usr/local/lib/r36/saves-join.sh from $O || { umount $O; echo "a save on the other system drive could not be copied to the games drive, so the update was not put on"; return 1; }
        [ -z "$u" ] || touch "$V/saves-other-$u"; umount $O; return 0; fi
      umount $O; fi
    [ $k = 2 ] && break
    if dd if="$P" bs=1M count=8 status=none > /run/r36-slot-head 2>/dev/null && { [ -z "$(tr -d '\0' < /run/r36-slot-head | head -c 1 | od -An -tx1)" ] || { [ "$S" = a ] && ! grep -q " slot b " $V/slot-log.txt 2>/dev/null; }; }; then rm -f /run/r36-slot-head; return 0; fi
    rm -f /run/r36-slot-head; e2fsck -fy "$P" > /dev/null 2>&1; done
  echo "the other system drive cannot be read, so it was left as it is and the update was not put on"; return 1; }
clear_() { local m k; for k in 1 2 3 4 5; do m=$(findmnt -rno TARGET -S "$P") || return 0; while IFS= read -r m; do umount "$m" 2>/dev/null; done <<< "$m"; findmnt -rno TARGET -S "$P" > /dev/null || return 0; sleep 2; done
  echo "the other system drive is still in use [$(echo $(findmnt -rno TARGET -S "$P"))]"; return 1; }
# THE OTHER SIDE IS OPEN TO THE WRITE ALONE (29 Dec 2026, an R36 Ultra: a game was closed half a minute before a write was over. The job that gets games ready (shader-warm.sh, apart.sh) began a run in that half minute, and the run's own view of the drives took a copy of
# the open side along. Closed here, the side stayed open there for four minutes, and the last look at it was refused: "already mounted or mount point busy"). So the write has a view of its own (write, "own"): what it opens is seen by no other program and goes away with
# it. What the console opens and closes meanwhile, the games drive for a computer, still reaches it (slave).
# And it has patience: somebody may have that drive open all the same, out of our sight. Such a program ends by itself, and the write behind us took longer than that: five minutes. (Refused for another reason, a card that does not read: four tries.) In vain, the last
# line says it in plain words, for the person (the app shows them), and in [ ] behind them, for the log: what was refused, why, and who has it
WAIT=${R36_OPEN_TRIES:-100}; flat() { grep -v 'dmesg(1) may have' <<< "$1" | tr -s '\n\t *' ' ' | cut -c1-300 | sed 's/ $//'; }
who() { local d p n= i=0; d=" $((0x$(stat -c %t "$P"))):$((0x$(stat -c %T "$P"))) "; for p in /proc/[0-9]*; do grep -qsF "$d" $p/mountinfo || continue; i=$((i + 1)); [ $i -gt 3 ] || n="$n, $(tr '\0' ' ' < $p/cmdline 2>/dev/null | cut -c1-120 | sed 's/ *$//')"; done; [ -n "$n" ] || { [ -e /proc/fs/ext4/${P##*/} ] && n=', a program that is ending'; }; echo "${n:+; open in${n#,}}"; }
free_() { local k n; for k in $(seq 1 $WAIT); do [ -e /proc/fs/ext4/${P##*/} ] || return 0; [ $k != 1 ] || log "slot $N is still open, waiting$(who)"; sleep 3; done; n=$(who); echo "the other system drive is still open [${n#; }]"; return 1; }
open_() { local e k; for k in $(seq 1 $WAIT); do e=$(mount "$@" "$P" $M 2>&1) && return 0; [ $k != 1 ] || log "slot $N does not open, waiting: $(flat "$e")$(who)"; [ $k -lt 4 ] || [ -e /proc/fs/ext4/${P##*/} ] || grep -q "busy\|t open blockdev" <<< "$e" || break; sleep 3; done; echo "the other system drive could not be opened [$(flat "$e")$(who)]"; return 1; }
# THE RUNNING SYSTEM, COPIED: a file that goes away in the middle (a log turned over) made cp fail and the update with it. Twice at most; what went away both times is left out.
# Any other error, a full drive or one that cannot be read, stops the update
# (25 Dec 2026: "pct 40 copy" on a line of its own says how far the whole write is, for the progress the player sees: the bytes that are on the new side, of what is copied. Copy to 80, the update's files to 90, the checks to 99.
# It ends with the writer, however that ends: left over, it kept the lock of the other side, and in the writer's own view the new side open too, and every later update was refused until the next restart. 29 Dec 2026)
far() { local t f0 f; t=$(df -B1 --output=used $W | tail -1); f0=$(df -B1 --output=used $M | tail -1); while sleep 1 && kill -0 $$ 2>/dev/null; do f=$(df -B1 --output=used $M 2>/dev/null | tail -1) || return; [ "${t:-0}" -gt 0 ] && f=$(( (f - f0) * 80 / t )) && echo "pct $(( f < 0 ? 0 : f > 80 ? 80 : f )) copy"; done; }
live() { local k e; for k in 1 2; do e=$(LC_ALL=C cp -ax $W/. $M/ 2>&1) && return 0; [ -n "$e" ] || { echo "the copy stopped"; return 1; }
    e=$(grep -vE "^cp: (cannot (stat|open|access|read symbolic link) |skipping file )'$W/.*(: No such file or directory|, as it was replaced while being copied)$" <<< "$e"); [ -z "$e" ] || { tail -1 <<< "$e"; return 1; }; sleep 1; done
  log "files went away during the copy and were left out"; return 0; }
# THE OTHER SIDE MADE THE SAME, NOT MADE ANEW (29 Dec 2026: an update of 1.8 MB took nine minutes, nearly all of it for copying the whole system again). slot-same.py compares every file with the running system's, its bytes too, writes only what differs, and what
# was written is read back from the card. Only on a side that holds one of our systems on a file system that is sound, or was made sound; it gets a new number, as every write gives it one (the notes above go by it). Cut off in the middle: the trial is not
# open, the side in use starts, and the next write goes on from there. Anything that is not right: 1, and the whole copy is made, as before. R36_WHOLE=1 asks for that one
sameside() { local t=$LIB/slot-same.py l; [ -z "${R36_WHOLE:-}" ] && [ -s "$t" ] && [ "$(blkid -p -s TYPE -o value "$P")" = ext4 ] || return 1; l=$(blkid -p -s LABEL -o value "$P"); case $l in r36system|r36system-$N) ;; *) return 1;; esac
  e2fsck -fy "$P" > /dev/null 2>&1; [ $? -le 1 ] && tune2fs -U random -L "r36system-$N" "$P" > /dev/null 2>&1 && open_ && [ -d $M/opt/r36 ] || return 1
  python3 -I "$t" fill $W $M && sync && umount $M && blockdev --flushbufs "$P" && open_ -o ro && { l=$(python3 -I "$t" read $W $M 2>&1) || { log "slot $N: what was written did not read back [$(flat "$l")]"; false; }; } && umount $M && open_; }
# (DEFAULT first: a power cut between the two leaves a trial that reads as "did not start" on the system in use, never an unwatched start of the other side.
# The side never ran, so it holds no save of its own: noted as looked at, or the next write would join its old copies and bring back a save the player has deleted since)
drop() { local u; [ "$G" = "$S" ] || { echo "the system in use is on trial itself"; return 1; }; [ -n "$T" ] || return 0; u=$(blkid -p -s UUID -o value "$(readlink -f "$(part "$T")")" 2>/dev/null)
  [ -z "$u" ] || echo "$u" > $V/slot-again   # (taken off trial: a cut in the middle must not give it another try)
  onestart off; setdef "$S" "$S" || { echo "the start file could not be written"; return 1; }; [ -z "$u" ] || touch "$V/saves-other-$u"; state "$S" "" 0 || { echo "the start note could not be written"; return 1; }; sync -f "$B"; log "slot $T taken off trial before it started"; }
# may that side have one more first start? Yes once for each system written there, and not when it did run and its own guard found it wanting (r36bad in the start note); when the note cannot be written, no, or a broken one would be tried for ever
again() { local u; u=$(blkid -p -s UUID -o value "$(readlink -f "$(part "$1")")" 2>/dev/null); [ -n "$u" ] && [ "$(get r36bad)" != "$1" ] && [ "$(cat $V/slot-again 2>/dev/null)" != "$u" ] || return 1; mkdir -p $V; echo "$u" > $V/slot-again && sync $V/slot-again && [ "$(cat $V/slot-again)" = "$u" ]; }
# THE PI'S ONE START OF THE NEW SIDE: asked for with the restart itself, so the update's own restart already is that start (systemd hands this note to the kernel, reboot(2)). Switched off instead of started again, the Pi forgets it:
# then the old side comes up with the trial still to do (r36tries=1), and goes there by itself, at once. Four times at most for one written system, counted in this side's log, not on BOOT: a BOOT that loses what is written would go round for ever
PARAM=${R36_START_PARAM:-/run/systemd/reboot-param}
onestart() { pi || return 0; if [ "$1" = on ]; then echo '0 tryboot' > "$PARAM" 2>/dev/null || true; elif [ "$(cat "$PARAM" 2>/dev/null)" = '0 tryboot' ]; then rm -f "$PARAM"; fi; }
gothere() { local u n; pi && [ "$(get r36tries)" = 1 ] && [ "$(names)" = "$S" ] || return 1; u=$(blkid -p -s UUID -o value "$(readlink -f "$(part "$T")")" 2>/dev/null); n=$(grep -c "to side $T now, system $u" $V/slot-log.txt 2>/dev/null); [ -n "$u" ] && [ "${n:-0}" -lt 4 ] || return 1
  state "$S" "$T" 0 && sync -f "$B" && [ "$(get r36tries)" = 0 ] && pifile tryboot.txt "$T" || return 1; log "to side $T now, system $u"; sync -f $V; grep -q "to side $T now, system $u" $V/slot-log.txt && onestart on; }
case ${1:-} in
boot)
  if [ -n "$T" ] && [ "$T" != "$S" ] && gothere; then systemctl --no-block reboot
  elif [ "$T" = "$S" ]; then state "$G" "$T" 0; setdef "$G" "$G"; log "slot $S on trial: the next start is $G unless the menu draws"
    systemd-run -q --on-active="$GUARD" --unit=r36-slot-guard /bin/bash /usr/local/lib/r36/slot.sh guard || log "no guard timer"
  # (26 Dec 2026) ONE MORE TRY: a first start that was cut off, a console switched off or a battery that ran out, looks the same from here as a system that does not start, and one of those barred the update for good.
  # So the new side stays on trial for one start more; the note slot-again says which system on it that was (its UUID, a new one with every write). The second time it is gone back for good
  elif [ -n "$T" ] && again "$T"; then L=$T; sed -n '/^LABEL try$/,/APPEND/p' "$EXT" 2>/dev/null | grep -q "r36slot=$T .*try-init\.sh" && L=try; state "$S" "$T" 1; setdef "$L" "$S"; log "slot $T did not come through its first start: it gets one more, at the next start"
  elif [ -n "$T" ]; then rm -f $V/slot-again; state "$S" "" 0; setdef "$S" "$S"
    printf '{"slot":"%s","at":%s}\n' "$T" "$(date +%s)" > $V/slot-wentback.json; log "slot $T did not start: back on $S"
  else log "slot $S (good)"; fi ;;
good)
  touch /run/r36-slot-good
  if [ "$T" = "$S" ]; then state "$S" "" 0; setdef "$S" "$S"; systemctl stop r36-slot-guard.timer 2>/dev/null; rm -f $V/slot-wentback.json $V/slot-again; log "slot $S marked good"; fi ;;
guard)
  # (25 Dec 2026: while the player's things are still coming over, bring-over.sh, the menu has not had its time yet: it gets it afterwards. 20 minutes at most)
  if [ -e /run/r36-bring/busy ]; then for i in $(seq 1 240); do [ -e /run/r36-bring/busy ] || break; sleep 5; done; sleep "$GUARD"; fi
  # (25 Dec 2026: it goes back by itself, into the side known to start. Only when the start file on the card names that side, read again here: then this cannot go round and round. If it does not, off, as before)
  [ -e /run/r36-slot-good ] && exit 0
  [ "$T" != "$S" ] || { state "$G" "$T" 0; echo "r36bad=$S" >> "$ST"; sync "$ST"; }
  if [ "$G" != "$S" ] && [ "$(names)" = "$G" ]; then onestart off; log "slot $S: not kept (no menu in $GUARD s, or the player's things did not come over); starting $G again"; sync; systemctl reboot
  else log "slot $S: no menu in $GUARD s, switching off; the next start is $G"; systemctl poweroff; fi ;;
status)
  W=$(head -c 200 $V/slot-wentback.json 2>/dev/null | tr -d '\n\0'); grep -qxE '\{"slot":"[ab]","at":[0-9]+\}' <<< "$W" || { [ -e $V/slot-wentback.json ] && W='{"slot":"","at":0}' || W=; }   # (a damaged note still says it went back, and never breaks this line)
  printf '{"slots":2,"slot":"%s","good":"%s","try":"%s","wentBack":%s}\n' "$S" "$G" "$T" "${W:-null}" ;;
drop) drop ;;
back)
  # (28 Dec 2026, menu-mend.sh) THE MENU OF THE SYSTEM IN USE CANNOT START: the other side, when it holds a whole system that was not found wanting, is put on trial for the next switch-on, like an update. Its menu comes up: it is
  # kept. It does not: this side again, and the note menu-back (its drive number) says that it was tried. Nothing on the other side is changed, and nothing starts here
  { [ "$G" = "$S" ] && [ -z "$T" ]; } || { echo "a trial is open"; exit 1; }
  N=$(other "$S"); P=$(readlink -f "$(part "$N")"); M=/run/r36-slot-$N; u=$(blkid -p -s UUID -o value "$P" 2>/dev/null); [ -n "$u" ] || { echo "the other side is empty"; exit 1; }
  [ "$(cat $V/menu-back 2>/dev/null)" != "$u" ] || { echo "the other side was tried already"; exit 1; }
  { [ ! -e $V/slot-writing-$N ] && ! grep -qs "\"slot\":\"$N\"" $V/slot-wentback.json; } || { echo "the other side is not one that started"; exit 1; }
  exec 9>${R36_OTHER_LOCK:-/run/r36-other-side.lock}; flock -w 60 9 || { echo "the other side is in use"; exit 1; }; clear_ || exit 1
  mkdir -p $M; mount -o ro "$P" $M || { echo "the other side cannot be read"; exit 1; }
  { { [ -x $M/sbin/init ] || [ -L $M/sbin/init ]; } && [ -s $M/etc/r36/version ] && [ -s $M/opt/r36/pack/launcher.mjs ] && [ -s $M/usr/local/lib/r36/home.sh ]; } || { umount $M; echo "the other side holds no whole system"; exit 1; }
  W=$(tr -d '\n' < $M/etc/r36/version); L=$N; if [ "$(timeout 20 chroot $M /bin/sh /usr/local/lib/r36/try-init.sh --check 2>/dev/null)" = ok ]; then L=$(trylabel "$EXT" "$N" $M); fi; umount $M
  { bootopen && echo "$u" > $V/menu-back && sync -f $V/menu-back && [ "$(cat $V/menu-back)" = "$u" ]; } || { echo "it cannot be written down"; exit 1; }
  { state "$S" "$N" 1 && setdef "$L" "$S" && { pi || [ "$(names)" = "$L" ]; }; } || { echo "the start file could not be written"; exit 1; }; onestart on; log "the menu cannot start here: slot $N ($W) on trial at the next start" ;;
write)
  exec 2>&1   # (all it says in one line of time: the last word is the reason. A program's own words came on the other line, where e2fsck's name and number stood as the reason)
  U=${2:?the update folder}; [ -d "$U" ] || { echo "no folder $U"; exit 1; }
  { [ "$G" = "$S" ] && [ -z "$T" ]; } || { echo "a trial is open: start again first"; exit 1; }
  # the battery: never under 30 % unless on the charger (the updater asks first; this is the last word, docs/ota-updates.md)
  PCT=; CHG=0; for p in /sys/class/power_supply/*; do [ "$(cat $p/scope 2>/dev/null)" = Device ] && continue; case $(cat $p/type 2>/dev/null) in Battery) PCT=$(cat $p/capacity 2>/dev/null); grep -qE 'Charging|Full' $p/status 2>/dev/null && CHG=1;; *) [ "$(cat $p/online 2>/dev/null)" = 1 ] && CHG=1;; esac; done
  [ -z "$PCT" ] || [ "$CHG" = 1 ] || [ "$PCT" -gt 30 ] || { echo "battery $PCT %: an update waits for 31 % or the charger"; exit 3; }
  bootopen || exit 1
  N=$(other "$S"); P=$(readlink -f "$(part "$N")"); M=/run/r36-slot-$N; set -e
  if mountpoint -q $M; then umount $M; fi; mkdir -p $M
  rm -f $V/slot-wentback.json; sync   # (that note was about an earlier update; gone before anything is written, so a cut in the middle is never read as this one going back)
  # ONE AT A TIME ON THE OTHER SIDE (25 Dec 2026): saves-join.sh mounts it too, once the menu is up, and the update then stopped with "is mounted; will not make a filesystem here". Whoever has the lock finishes;
  # what is still mounted from that side afterwards comes off, or the update says what holds it and is tried again later
  if [ "${3:-}" != own ]; then exec 9>${R36_OTHER_LOCK:-/run/r36-other-side.lock}; flock -w 600 9 || { echo "the other system drive is in use"; exit 1; }; clear_ || exit 1
    if unshare -m --propagation slave true 2>/dev/null; then exec unshare -m --propagation slave -- /bin/bash "$0" write "$U" own; fi; fi   # (the lock goes along. A system that cannot do this goes on as before)
  { clear_ && free_ && look; } || exit 1; : > $V/slot-writing-$N; sync -f $V
  # (19 Dec: the unpacked update lies in the system being copied, 107 MB on the Ultra, and each update left its own in the next until none had room.
  # The copy is taken from a second view of / where the two folders updates are unpacked in (Wi-Fi: stage, the desktop app: link) are covered
  # by empty ones, and -x stays out of them. The view is private first: else the covers would show in the running system too, over the update itself)
  W=/run/r36-slot-from; if mountpoint -q $W; then umount -R $W; fi; mkdir -p $W; trap 'umount -R $W 2>/dev/null || true' EXIT
  mount --bind / $W; mount --make-private $W
  # (and the two places drives are mounted: what was once written there with the drive not mounted yet is not carried on)
  for d in opt/r36-update/stage opt/r36-update/link games boot/firmware; do if [ -d $W/$d ] && [ ! -L $W/$d ]; then mount -t tmpfs -o ro,mode=755 none $W/$d; fi; done
  if sameside; then log "slot $N made the same as slot $S"; else log "slot $N made anew, the whole copy"; if mountpoint -q $M; then umount $M; fi
    # (the same 32 MB journal as the image, and no room kept for a resize that never comes: with the defaults each side an update made was 41 MB smaller)
    mkfs.ext4 -q -F -J size=32 -O ^resize_inode -L r36system-$N "$P"; open_ || exit 1
    far & FAR=$!; live || { kill $FAR 2>/dev/null; exit 1; }; kill $FAR 2>/dev/null || true; wait $FAR 2>/dev/null || true; fi; echo "pct 80 files"; umount -R $W
  lay "$U" $M; echo "pct 90 check"; rm -f $M/var/lib/r36/slot-wentback.json $M/var/lib/r36/slot-writing-* $M/READY
  sed -i -E "s#^PARTUUID=$ID-0[24] / #PARTUUID=$ID-0$([ "$N" = a ] && echo 2 || echo 4) / #" $M/etc/fstab
  { test -x $M/sbin/init || test -L $M/sbin/init; } && test -s $M/etc/r36/version; sync; umount $M; F=$(e2fsck -fn "$P" 2>&1) || { echo "the new side is not sound [$(flat "$(tail -4 <<< "$F")")]"; exit 1; }; echo "pct 97 check"
  # (24 Dec 2026: what starts first on that side is tried from here; if it does not run, the old way: DEFAULT names the side itself and setup.sh puts it back)
  blockdev --flushbufs "$P" 2>/dev/null || true; open_ -o ro || exit 1
  # (every file of the update is read back from the card before the trial opens, 29 Dec 2026)
  # (30 Dec 2026: what it found wrong is one line in slot-log.txt and the journal too, with the file and the kind of fault. Before, only the program that asked had it)
  if [ -s $LIB/slot-same.py ]; then K=$(python3 -I $LIB/slot-same.py laid "$U" $M 2>&1) || { umount $M; K=$(tail -1 <<< "$K"); log "slot $N not put on trial, the update's files did not read back [$(flat "$K")]"; echo "$K"; exit 1; }; echo "$K"; fi
  L=$N; if [ "$(timeout 20 chroot $M /bin/sh /usr/local/lib/r36/try-init.sh --check 2>/dev/null)" = ok ]; then L=$(trylabel "$EXT" "$N" $M); fi; umount $M
  rm -f $V/slot-writing-$N; sync -f $V   # (before the trial opens: a note left behind would let the next write skip the look at a side that has started since. And not earlier: a side whose last look failed never started, and the next write must not stop at it)
  state "$S" "$N" 1; setdef "$L" "$S"; onestart on; log "slot $N written ($(tr -d '\n' < "$U/etc/r36/version" 2>/dev/null)): on trial at the next start" ;;
*) echo "slot.sh boot | good | guard | status | drop | back | write <folder>"; exit 2 ;;
esac
