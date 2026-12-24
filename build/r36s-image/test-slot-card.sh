#!/bin/bash
# Checked-against: overlay slot.sh (lay, trylabel, card, setdef), try-init.sh, assemble.sh (disk id 52365301, the four parts, extlinux.conf). 24 Dec 2026.
# A SYSTEM UPDATE PUT ON FROM A COMPUTER, on a small card made here (a file, 4 parts, 24 MB sides), never on a card. As root in a throwaway container with loop devices:  test-slot-card.sh [an empty work folder]
# Held: the side in use byte for byte as before, whatever happens; no game of an update goes on and none is changed; a cut at three points starts the old system and the next try works; a second side with a
# system on it is never written; what the bootloader starts first is try-init.sh on the new side, and it names the old side again before anything else.
set -u; H=$(cd "$(dirname "$0")" && pwd); LIB=$H/overlay/usr/local/lib/r36; W=${1:-$(mktemp -d)}; mkdir -p "$W"; I=$W/card.img; U=$W/u; M=$W/m; mkdir -p "$M"; fail=0; for x in sfdisk mkfs.vfat mkfs.ext4 losetup blkid tune2fs e2fsck cmp awk tar; do command -v $x > /dev/null || { echo "NOT RUN: no $x here"; exit 2; }; done; ok() { echo "ok   $*"; }; no() { echo "FAIL $*"; fail=1; }
mnt() { mount "$1" "$M" || { echo "NOT RUN: $1 of the card does not open"; exit 2; }; }   # (never on with the plain folder below it)
node_() { [ -b "$1" ] || mknod "$1" b $(tr : ' ' < /sys/class/block/$(basename "$1")/dev); }
up() { D=$(losetup -Pf --show "$I"); for n in 1 2 3 4; do for k in 1 2 3 4 5 6 7 8; do [ -e /sys/class/block/$(basename $D)p$n ] && break; sleep 0.2; done; node_ ${D}p$n; done; }
down() { sync; losetup -d "$D"; for n in 1 2 3 4; do if [ -b ${D}p$n ]; then rm ${D}p$n; fi; done; }
make() { truncate -s 0 "$I"; truncate -s 100M "$I"; printf 'label: dos\nlabel-id: 0x52365301\n2048,16M,c,*\n34816,24M,83\n133120,30M,c\n83968,24M,83\n' | sfdisk -q "$I"; up; mkfs.vfat ${D}p1 > /dev/null; mkfs.vfat ${D}p3 > /dev/null; mkfs.ext4 -q -F ${D}p2; mkfs.ext4 -q -F ${D}p4
  mnt ${D}p1; mkdir -p "$M/extlinux"; { echo 'DEFAULT a'; for l in a:02 b:04; do printf 'LABEL %s\n  LINUX /Image\n  FDT /dtb/x.dtb\n  APPEND root=PARTUUID=52365301-%s rootfstype=ext4 rw rootwait panic=10 r36slot=%s\n' ${l%:*} ${l#*:} ${l%:*}; done; } > "$M/extlinux/extlinux.conf"; cp "$M/extlinux/extlinux.conf" "$M/extlinux/good.conf"; printf 'r36good=a\nr36try=\nr36tries=0\n' > "$M/r36slot.txt"
  mkdir -p "$M/dtb"; head -c 400000 /dev/urandom > "$M/Image"; head -c 9000 /dev/urandom > "$M/dtb/x.dtb"; (cd "$M" && sha256sum Image dtb/x.dtb) > "$W/board.sums"; umount "$M"
  mnt ${D}p2; mkdir -p "$M"/{sbin,etc/r36,opt/r36/games/{_home,blackline,ripvolt},opt/r36/state,var/lib/r36,usr/local/lib/r36,games,boot/firmware}; printf '#!/bin/sh\n' > "$M/sbin/init"; chmod +x "$M/sbin/init"; echo 'R36 Games OS for r36s 0.3.10' > "$M/etc/r36/version"; printf 'PARTUUID=52365301-02 / ext4 rw 0 1\nPARTUUID=52365301-01 /boot/firmware vfat rw 0 0\n' > "$M/etc/fstab"
  echo old-menu > "$M/opt/r36/games/_home/index.html"; head -c 3000000 /dev/urandom > "$M/opt/r36/games/blackline/index.html"; echo mine > "$M/opt/r36/games/ripvolt/index.html"; echo '{"pin":"x"}' > "$M/opt/r36/state/profiles.json"
  # what is this console's own: its Wi-Fi, players, name and time zone, and the board's own driver files
  mkdir -p "$M/lib/modules/6.6.0-board" "$M/opt/r36/state/saves/p1"; for f in var/lib/r36/wpa.conf opt/r36/state/console-name.json opt/r36/state/saves/p1/ripvolt.json etc/r36/name etc/localtime lib/modules/6.6.0-board/wifi.ko; do head -c 5000 /dev/urandom > "$M/$f"; done
  (cd "$M" && sha256sum var/lib/r36/wpa.conf opt/r36/state/profiles.json opt/r36/state/console-name.json opt/r36/state/saves/p1/ripvolt.json etc/r36/name etc/localtime lib/modules/6.6.0-board/wifi.ko opt/r36/games/blackline/index.html) > "$W/own.sums"; umount "$M"
  mnt ${D}p3; mkdir -p "$M/Saves/main/blackline" "$M/Movies"; head -c 9000 /dev/urandom > "$M/Saves/main/blackline/localStorage.json"; head -c 200000 /dev/urandom > "$M/Movies/film.mp4"; umount "$M"; down; [ "$(conf cat "$M/r36slot.txt" | head -1)" = r36good=a ] && [ "$(blkid -p -O 17825792 -S 25165824 -s TYPE -o value "$I")" = ext4 ] || { echo 'NOT RUN: the card could not be made'; exit 2; }; }
sums() { dd if="$I" bs=512 skip=34816 count=49152 status=none | sha256sum; dd if="$I" bs=512 skip=133120 count=61440 status=none | sha256sum; }
sideb() { dd if="$I" bs=512 skip=83968 count=49152 status=none | sha256sum; }
conf() { up; mnt ${D}p1; "$@"; umount "$M"; down; }; def() { sed -n 's/^DEFAULT //p' "$M/extlinux/extlinux.conf"; }; st() { tr '\n' ' ' < "$M/r36slot.txt"; }
mkdir -p "$U"/{opt/r36/games/{_home,blackline,brand-new},etc/r36,usr/local/lib/r36}; echo 'R36 Games OS for r36s 0.3.11' > "$U/etc/r36/version"; echo new-menu > "$U/opt/r36/games/_home/index.html"; echo NOT-THIS > "$U/opt/r36/games/blackline/index.html"; echo NOT-THIS > "$U/opt/r36/games/brand-new/index.html"; echo new > "$U/opt/r36/new.mjs"
cp "$LIB"/{slot.sh,try-init.sh,system-folders} "$U/usr/local/lib/r36/"; chmod +x "$U/usr/local/lib/r36/"*.sh; SH=$U/usr/local/lib/r36/slot.sh; KEEP=$W/slot.keep; cp "$SH" "$KEEP"
# CUT=1: the card is taken as it is at that moment, with what was still in memory lost, as a power cut loses it
run() { up; bash "$SH" card "$D" "$U" > "$W/out" 2> "$W/err"; R=$?; [ -z "${CUT:-}" ] || cp --sparse=always "$I" "$W/cut.img"; while grep -q "^${D}p" /proc/mounts; do umount "$(grep "^${D}p" /proc/mounts | head -1 | cut -d' ' -f2)"; done; down; [ -z "${CUT:-}" ] || mv "$W/cut.img" "$I"; }

[ -z "${ONLY_MAKE:-}" ] || { make; echo "made $I and $U"; exit; }   # (for the desktop app's own test)
make; A=$(sums); B0=$(sideb)
# ---- a cut at each point: the program kills itself there, with no time to put anything right
cut_() { sed "$1" "$KEEP" > "$SH"; cmp -s "$KEEP" "$SH" && no "the cut was not made: $2"; CUT=1 run; cp "$KEEP" "$SH"; [ $R -ne 0 ] || no "it did not stop: $2"; [ "$(sideb)" != "$B0" ] || no "nothing was written yet: $2"; [ "$(tail -1 "$W/out")" = "$3" ] || no "it stopped elsewhere: $2: $(tail -1 "$W/out") $(tail -1 "$W/err")"
  [ "$(sums)" = "$A" ] && [ "$(conf def)" = a ] && [ "$(conf st)" = 'r36good=a r36try= r36tries=0 ' ] && ok "power cut, $2: the old system starts; its side, the saves and the films byte for byte" || no "power cut, $2: $(conf def) $(conf st)"; }
cut_ 's/^  echo "stage copy"; dd if="$SRC" of="$DST" bs=4M/  echo "stage copy"; dd if="$SRC" of="$DST" bs=4M count=2 status=none conv=fsync; kill -9 $$; dd if="$SRC" of="$DST" bs=4M/' 'the system half copied' 'stage copy'
cut_ 's/lay "$U" $t\/new || {/tar -C "$U" -cf - .\/opt\/r36\/new.mjs | tar -C $t\/new -xf -; sync; kill -9 $$; {/' 'the update half on' 'stage update'
cut_ 's/^  state $G $N 1; sync -f $B; setdef "$L" $G;/  kill -9 $$;/' 'all written, before the start file changes' 'stage check'
# ---- the start file itself: a cut between its two steps (the trial is noted, DEFAULT is still the old side)
sed 's/^  state $G $N 1; sync -f $B; setdef "$L" $G;/  state $G $N 1; sync -f $B; kill -9 $$;/' "$KEEP" > "$SH"; cmp -s "$KEEP" "$SH" && no 'the last cut was not made'; CUT=1 run; cp "$KEEP" "$SH"; [ "$(conf def)" = a ] && [ "$(sums)" = "$A" ] && ok 'power cut inside the last step: the old system starts' || no "cut inside the last step: $(conf def)"
# (that start clears the trial, slot.sh boot: "slot b did not start")
up; mnt ${D}p1; printf 'r36good=a\nr36try=\nr36tries=0\n' > "$M/r36slot.txt"; umount "$M"; down
# ---- and after them all: whole
run; [ $R = 0 ] && [ "$(tail -1 "$W/out")" = 'done 0.3.10 0.3.11' ] && ok 'tried again after the cuts: done' || no "after the cuts: $(tail -2 "$W/out") $(tail -2 "$W/err")"
[ "$(sums)" = "$A" ] && ok 'the side in use, saves and films: byte for byte as before' || no 'the side in use or the games drive changed'
[ "$(conf def)" = try ] && [ "$(conf st)" = 'r36good=a r36try=b r36tries=1 ' ] && ok 'the next start is the new side, on trial' || no "$(conf def) $(conf st)"
up; mnt ${D}p4; g=$M/opt/r36/games; [ "$(cat $g/_home/index.html)" = new-menu ] && [ "$(cat $g/ripvolt/index.html)" = mine ] && [ ! -e $g/brand-new ] && [ "$(stat -c %s $g/blackline/index.html)" = 3000000 ] && [ -e "$M/opt/r36/new.mjs" ] && [ -s "$M/opt/r36/state/profiles.json" ] && grep -q '^PARTUUID=52365301-04 / ' "$M/etc/fstab" && ok 'the new side: the new menu, every game as it was, no game of the update, players and PIN' || no "the new side: $(ls $g)"
[ "$(wc -l < "$W/own.sums")" = 8 ] && (cd "$M" && sha256sum -c --quiet "$W/own.sums") && ok 'the new side: Wi-Fi, players, PIN, name, time zone, saves and the board'"'"'s driver files byte for byte' || no 'something of this console changed on the new side'; umount "$M"
mnt ${D}p1; [ "$(wc -l < "$W/board.sums")" = 2 ] && (cd "$M" && sha256sum -c --quiet "$W/board.sums") && ok "BOOT: the board's own kernel and board file byte for byte" || no 'the kernel or the board file changed'; umount "$M"
mnt ${D}p1; awk '/^LABEL /{on = ($2 == "try")} on' "$M/extlinux/extlinux.conf" > "$W/try"; grep -q 'PARTUUID=52365301-04 .*init=/usr/local/lib/r36/try-init.sh$' "$W/try" && [ "$(sed -n 's/^DEFAULT //p' "$M/extlinux/good.conf")" = a ] && ok "the trial's own label starts try-init.sh on side b; good.conf names a" || no "$(cat "$W/try")"
# ---- what try-init.sh does on that start: its own lines, run here on this BOOT (the mounts left out)
sed -n '/^back() {/,/umount $B; }$/p' "$LIB/try-init.sh" | grep -v 'mount -t \|^  id=' > "$W/back"; { echo 'umount() { :; }'; echo "B=$M"; cat "$W/back"; echo back; } | sh > "$W/back.out" 2>&1
[ "$(def)" = a ] && ok 'try-init.sh: the old side is the next start before the new system does anything' || no "try-init: $(def) $(cat "$W/back.out")"
# ---- a new side that is dead: the old one is on again and clears the trial; put on once more from the computer
printf 'r36good=a\nr36try=\nr36tries=0\n' > "$M/r36slot.txt"; umount "$M"; down; run; [ $R = 0 ] && [ "$(sums)" = "$A" ] && ok 'a new side that never started can be written again' || no "written again: $(tail -1 "$W/out")"
# ---- refused, and nothing written
run; [ $R -ne 0 ] && grep -q 'waiting on this card' "$W/out" && ok 'a trial that waits: refused' || no "a waiting trial: $(tail -1 "$W/out")"
make; up; mnt ${D}p4; mkdir -p "$M/opt/r36" "$M/games/Saves"; echo keep > "$M/games/Saves/hidden"; umount "$M"; down; B4=$(sideb); run; [ $R -ne 0 ] && grep -q 'not empty' "$W/out" && [ "$(sideb)" = "$B4" ] && ok 'a second side with a system on it: refused, not a byte written' || no "a full second side: $(tail -1 "$W/out")"
[ $fail = 0 ] && echo 'SLOT CARD TEST PASSED' || echo 'SLOT CARD TEST FAILED'; exit $fail
