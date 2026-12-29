#!/bin/bash
# slot.sh setdef: DEFAULT names the given label whatever line it was on, and good.conf names the good slot (18 Dec 2026: with
# DEFAULT on line 1 the old sed wrote none, so an update never took). Runs setdef alone from slot.sh (SLOT_SH=) on a scratch BOOT.
set -u; H=$(cd "$(dirname "$0")" && pwd); S=${SLOT_SH:-$H/overlay/usr/local/lib/r36/slot.sh}; T=$(mktemp -d); S0=$S; fail=0
eval "$(sed -n "/^pi() {/,/^setdef() {/{/^setdef() {/!p};/^onestart() {/p;/^PARAM=/p;/^gothere() {/,/onestart on; }$/p;/^other() {/p" "$S")"; eval "$(sed -n "/^setdef() {/,/sync; }$/p" "$S")"; B=$T; EXT=$T/extlinux/extlinux.conf; mkdir -p $T/extlinux
for first in "DEFAULT a" "# boot menu" ""; do printf "%s\nDEFAULT a\nLABEL a\n  APPEND r36slot=a\nLABEL b\n  APPEND r36slot=b\n" "$first" | sed "/^$/d" > $EXT
  setdef b a; d=$(grep -c "^DEFAULT " $EXT); v=$(sed -n "s/^DEFAULT //p" $EXT); g=$(sed -n "s/^DEFAULT //p" $T/extlinux/good.conf)
  [ "$d" = 1 ] && [ "$v" = b ] && [ "$g" = a ] && grep -q "^LABEL b" $EXT || { echo "FAIL (first line \"$first\"): $d DEFAULT lines, DEFAULT=$v good.conf=$g"; fail=1; }; done
# drop (25 Dec 2026): the side on trial goes off it, the start file names the system in use, and the side is noted as looked at; with no trial nothing changes; never from a side on trial itself
eval "$(sed -n "/^state() {/p;/^get() {/p;/^drop() {/,/^case /{/^case /!p}" "$S")"; ST=$T/r36slot.txt; V=$T/v; mkdir -p $V; blkid() { echo uuid-1; }; part() { echo $T/side-$1; }; log() { echo "$*" >> $V/log; }
S=a; state a b 1; setdef try a; G=$(get r36good); W=$(get r36try); ( T=$W; drop ) || { echo "FAIL drop said no"; fail=1; }
[ "$(get r36try)" = "" ] && [ "$(get r36good)" = a ] && [ "$(sed -n 's/^DEFAULT //p' $EXT)" = a ] && [ -e $V/saves-other-uuid-1 ] || { echo "FAIL drop left the trial open"; fail=1; }
c=$(cat $ST $EXT | cksum); ( T=; drop ) && [ "$c" = "$(cat $ST $EXT | cksum)" ] || { echo "FAIL drop with no trial changed something"; fail=1; }
state a b 0; ( S=b; T=b; drop > /dev/null ) && { echo "FAIL drop from the side on trial"; fail=1; }; [ "$(get r36try)" = b ] || { echo "FAIL drop took the running side off trial"; fail=1; }
# a BOOT that cannot be written (26 Dec 2026): said before anything is written; one that can is left as it was; and "write" asks before it names the other side
eval "$(sed -n '/^bootopen() {/p' "$S0")"; c=$(cat $ST $EXT | cksum); bootopen > $T/said && [ ! -s $T/said ] && [ ! -e $ST.new ] && [ "$c" = "$(cat $ST $EXT | cksum)" ] || { echo "FAIL bootopen: a sound BOOT"; fail=1; }
( ST=$T/none/r36slot.txt; bootopen ) > $T/said && { echo "FAIL bootopen: a BOOT that cannot be written passed"; fail=1; }; grep -q 'start drive is read only' $T/said || { echo "FAIL bootopen said: $(cat $T/said)"; fail=1; }
[ "$(grep -n '^  bootopen || exit 1' "$S0" | cut -d: -f1)" -lt "$(grep -n 'mkfs.ext4 -q -F -J' "$S0" | cut -d: -f1)" ] || { echo "FAIL bootopen is not asked before the write"; fail=1; }
# guard (25 Dec 2026): a new side whose menu never draws starts the old side again by itself, only while the start file names the old side; else off; a side that was kept is left alone
GU=$(sed -n '/^guard)/,/;;$/p' "$S0" | sed -e 1d -e 's/;;$//' -e "s#/run/r36-#$T/run-#g"); guard() { ( systemctl() { echo "$1" > $T/said; }; sync() { :; }; GUARD=0; S=b; G=$1; : > $T/said; eval "$GU" ); cat $T/said; }
setdef a a; [ "$(guard a)" = reboot ] || { echo "FAIL guard: did not start the old side again: $(cat $T/said)"; fail=1; }; setdef b a; [ "$(guard a)" = poweroff ] || { echo "FAIL guard: the start file names the new side: $(cat $T/said)"; fail=1; }
setdef b b; [ "$(guard b)" = poweroff ] || { echo "FAIL guard: no other side to go to: $(cat $T/said)"; fail=1; }; setdef a a; : > $T/run-slot-good; [ -z "$(guard a)" ] || { echo "FAIL guard: a side that was kept"; fail=1; }; rm -f $T/run-slot-good $T/said
# boot on the system in use while a trial is noted (26 Dec 2026): the first start was cut off, so the new side gets one more, from the same label; the second time it is gone back for good. Not when its own guard found it wanting,
# not when that cannot be written down, and again for the next system written there
BO=$(sed -n '/^boot)/,/;;$/p' "$S0" | sed -e 1d -e '$s/;;$//'); eval "$(sed -n '/^again() {/p' "$S0")"; boot() { ( S=a; G=$(get r36good); T=$(get r36try); systemd-run() { :; }; date() { echo 1; }; eval "$BO" ); echo "$(sed -n 's/^DEFAULT //p' $EXT) $(get r36try) $([ -e $V/slot-wentback.json ] && echo back || echo open)"; }
want() { [ "$2" = "$3" ] || { echo "FAIL $1: $2, not $3"; fail=1; }; }; printf 'LABEL try\n  APPEND root=x r36slot=b x init=/usr/local/lib/r36/try-init.sh\n' >> $EXT; rm -f $V/*
state a b 0; setdef a a; want 'cut once' "$(boot)" 'try b open'; state a b 0; setdef a a; want 'cut twice' "$(boot)" 'a  back'; want 'the start after it' "$(boot)" 'a  back'
rm -f $V/*; echo uuid-0 > $V/slot-again; state a b 0; want 'the next system written there' "$(boot)" 'try b open'; rm -f $V/*; state a b 0; echo r36bad=b >> $ST; want 'its own guard found it wanting' "$(boot)" 'a  back'
rm -f $V/*; mkdir $V/slot-again; state a b 0; want 'it cannot be written down' "$(boot 2>/dev/null)" 'a  back'; rmdir $V/slot-again; blkid() { :; }; rm -f $V/*; state a b 0; want 'the side has no name' "$(boot)" 'a  back'; rm -f $V/*; state a '' 0; want 'no trial' "$(boot)" 'a  open'
# (and the guard writes its verdict down)
setdef a a; state a b 0; ( systemctl() { :; }; log() { :; }; GUARD=0; S=b; G=a; T=b; eval "$GU" ); want 'the guard says so in the start note' "$(get r36bad)" b
rm -f $V/* $ST; rmdir $V
for f in $T/extlinux/*; do rm -f "$f"; done; rmdir $T/extlinux $T
[ $fail = 0 ] && echo "slot default: all passed"; exit $fail
