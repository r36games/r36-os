#!/bin/bash
# Checked-against: overlay slot.sh (pi, two, names, pifile, setdef, onestart, gothere, drop, again, boot, good, guard), devices/rpi4/build-card.sh (config.txt, tryboot.txt, cmdline-a.txt, cmdline-b.txt), raspberrypi.com
# config.txt (tryboot.txt is read in place of config.txt for one start, and the wish is forgotten by itself). 28 Dec 2026.
# THE RASPBERRY PI'S TWO SIDES, start by start, with a pretend firmware: slot.sh's own lines, a BOOT folder, nothing of this machine.   test-slot-pi.sh          any Linux
#   test-slot-pi.sh card [an empty work folder]   the same update put on from a computer, on a small card in a file (test-slot-card.sh makes it). As root in a throwaway container with loop devices
# Not here, only on a real Pi: that its firmware does what the page says, and a power cut in the middle.
set -u; H=$(cd "$(dirname "$0")" && pwd); S0=${SLOT_SH:-$H/overlay/usr/local/lib/r36/slot.sh}; fail=0; ok() { echo "ok   $*"; }; no() { echo "FAIL $*"; fail=1; }; want() { [ "$2" = "$3" ] && ok "$1" || no "$1: $2, not $3"; }
piboot() { printf '# R36\narm_64bit=1\ncmdline=cmdline-a.txt\ndtoverlay=vc4-kms-v3d\n' > "$1/config.txt"; sed 's/-a[.]txt/-b.txt/' "$1/config.txt" > "$1/tryboot.txt"; echo 'root=PARTUUID=52365301-02 r36slot=a' > "$1/cmdline-a.txt"; echo 'root=PARTUUID=52365301-04 r36slot=b' > "$1/cmdline-b.txt"; printf 'r36good=a\nr36try=\nr36tries=0\n' > "$1/r36slot.txt"; }
if [ "${1:-}" = card ]; then W=${2:-$(mktemp -d)}; ONLY_MAKE=1 bash "$H/test-slot-card.sh" "$W" > /dev/null || { echo 'NOT RUN: the card could not be made'; exit 2; }; M=$W/m
  D=$(losetup -Pf --show "$W/card.img"); for n in 1 2 3 4; do [ -b ${D}p$n ] || mknod ${D}p$n b $(tr : ' ' < /sys/class/block/$(basename $D)p$n/dev); done
  mount ${D}p1 "$M"; rm -f "$M/extlinux/extlinux.conf" "$M/extlinux/good.conf"; rmdir "$M/extlinux"; piboot "$M"; umount "$M"; A=$(sha256sum < ${D}p2); bash "$W/u/usr/local/lib/r36/slot.sh" card "$D" "$W/u" > "$W/out" 2> "$W/err"; R=$?
  [ $R = 0 ] && [ "$(tail -1 "$W/out")" = 'done 0.3.10 0.3.11' ] && ok 'the update goes on from a computer' || no "$(tail -2 "$W/out") $(tail -2 "$W/err")"; [ "$A" = "$(sha256sum < ${D}p2)" ] && ok 'the side in use: byte for byte as before' || no 'the side in use changed'
  mount ${D}p1 "$M"; want 'the start file still names the side in use, the one-time file the new one, and the trial is noted' "$(grep ^cmdline "$M/config.txt") $(grep ^cmdline "$M/tryboot.txt") $(tr '\n' ' ' < "$M/r36slot.txt")" 'cmdline=cmdline-a.txt cmdline=cmdline-b.txt r36good=a r36try=b r36tries=1 '; umount "$M"
  mount ${D}p4 "$M"; [ "$(cat "$M/opt/r36/games/_home/index.html")" = new-menu ] && grep -q '^PARTUUID=52365301-04 / ' "$M/etc/fstab" && ok 'the new side holds the new system' || no 'the new side'; umount "$M"; losetup -d "$D"; for n in 1 2 3 4; do if [ -b ${D}p$n ]; then rm ${D}p$n; fi; done
  [ $fail = 0 ] && echo 'SLOT PI CARD TEST PASSED' || echo 'SLOT PI CARD TEST FAILED'; exit $fail; fi

TOP=$(mktemp -d); N=0; GUARD=0
eval "$(sed -n '/^other() {/p;/^get() {/p;/^state() {/p;/^again() {/p;/^onestart() {/p' "$S0")"; eval "$(sed -n '/^pi() {/,/^setdef() {/{/^setdef() {/!p}' "$S0")"; eval "$(sed -n '/^setdef() {/,/sync; }$/p;/^drop() {/,/taken off trial before it started"; }$/p;/^gothere() {/,/onestart on; }$/p' "$S0")"
for f in other get state again onestart pi two names pifile setdef drop gothere; do declare -F $f > /dev/null || { echo "NOT RUN: slot.sh has no $f"; exit 2; }; done
blkid() { echo uuid-$SYS; }; part() { echo "$X/side-$1"; }; log() { echo "$*" >> $V/slot-log.txt; }; systemd-run() { :; }; systemctl() { case "$*" in stop*) ;; *off) echo off > $X/power;; *) echo again > $X/power;; esac; }
part_() { sed -n "/^$1)/,/;;\$/p" "$S0" | sed -e 1d -e '$s/;;$//' -e 's#/run/r36-#$X/run-#g'; }; BO=$(part_ boot); GD=$(part_ good); GU=$(part_ guard)
# one start as the firmware does it: tryboot.txt when the last system asked for it, else config.txt; the wish is gone afterwards. $1: how the new side behaves (dead: never gets to slot.sh; black: no menu; fine). Said: the side
start() { local f=config.txt; [ "$(cat $PARAM 2>/dev/null)" = '0 tryboot' ] && f=tryboot.txt; rm -f $PARAM $X/power $X/run-slot-good; S=$(sed -n 's/^cmdline=cmdline-\([ab]\).txt$/\1/p' $B/$f); WAY="$WAY$S"; V=$X/v-$S; mkdir -p $V; [ "$S" = b ] && [ "$1" = dead ] && { echo again > $X/power; return; }
  G=$(get r36good); T=$(get r36try); eval "$BO"; [ -e $X/power ] && return; G=$(get r36good); T=$(get r36try); if [ "$S" = b ] && [ "$1" = black ]; then ( eval "$GU" ); else eval "$GD"; fi; }
run() { local n=0; while start "$1"; [ -e $X/power ] && [ "$(cat $X/power)" = again ]; do n=$((n + 1)); [ $n -lt 12 ] || { WAY="$WAY..."; break; }; [ -z "${LOSE:-}" ] || cp $X/keep $ST; done; }   # (until a side stays on)
new() { N=$((N + 1)); X=$TOP/$N; B=$X/boot; mkdir -p $B $X/v-a; PARAM=$X/param; ST=$B/r36slot.txt; EXT=$B/extlinux/extlinux.conf; piboot $B; SYS=${1:-1}; WAY=; V=$X/v-a; S=a; G=a; T=; }; written() { state a b 1; setdef b a; onestart on; }
say() { echo "$WAY $(names) $(sed -n 's/^cmdline=cmdline-\([ab]\).txt$/\1/p' $B/tryboot.txt) $(tr '\n' ' ' < $ST)$([ -e $X/v-a/slot-wentback.json ] && echo back || echo -)"; }
new; two && ok 'the card is known as one with two sides' || no 'not known as two sides'
new; written; want 'written: the normal start file still names the old side' "$(names)" a; run fine; want 'a good new side: its restart starts it, it is kept, and the files change places' "$(say)" 'b b a r36good=b r36try= r36tries=0 -'
WAY=; run fine; want 'and from then on every start is the new side' "$WAY" b
new; written; rm $PARAM; run fine; want 'switched off instead of started again: the old side comes up and goes there by itself' "$(say)" 'ab b a r36good=b r36try= r36tries=0 -'
new; written; run dead; want 'a new side that is dead: tried twice, then the old side stays on' "$WAY $(names) $(get r36try)" 'baba a b'; WAY=; run dead; want 'one more at the next start, then never again, and it is said' "$(say)" 'aba a b r36good=a r36try= r36tries=0 back'; WAY=; run dead; want 'the start after that' "$WAY" a
new; written; run black; want 'a new side with no menu: back by itself, not tried again, and it is said' "$(say)" 'ba a b r36good=a r36try= r36tries=0 back'
new; written; T=b; drop > /dev/null; run fine; want 'taken off trial before it started: the old side, no new start' "$(say)" 'a a b r36good=a r36try= r36tries=0 -'
new; written; cp $ST $X/keep; LOSE=1 run dead; case $WAY in *...) no "a BOOT that loses what is written goes round for ever: $WAY";; *) ok "a BOOT that loses what is written: the old side stays on after a few starts ($WAY)";; esac
new; run fine; want 'no update: nothing changes' "$(say)" 'a a b r36good=a r36try= r36tries=0 -'; new 2; for i in 1 2 3 4; do echo 'to side b now, system uuid-1' >> $V/slot-log.txt; done; written; rm $PARAM; run fine; want 'the next version, after one that went back' "$WAY" ab
rm $B/cmdline-b.txt; two && no 'a card with one side passed for two' || ok 'a card with one side only is still one'
echo "(looked at in $TOP)"; [ $fail = 0 ] && echo 'SLOT PI TEST PASSED' || echo 'SLOT PI TEST FAILED'; exit $fail
