#!/bin/bash
# Checked-against: build/patch-image.sh (its trial lines) and build/image-gate.sh (its trial block, taken out of the file and run as it stands), build/test-trial.sh (the program itself). 23 Dec 2026
# THE TRIALS ON A REAL BOOT DRIVE. The board files go onto a COPY of a finished Ultra card's BOOT drive, then the gate's own block looks at it: right, only partly there, one voltage changed,
# starting by itself, another kernel, a fast step in the plain files, on a card for sale, and a card with none of it. The finished card is only read.
# In a debian:trixie container:  bash build/test-trial-card.sh <finished card .img> <work folder> <the fast settings' Image>
set -u; H=$(cd "$(dirname "$0")" && pwd); I=$1; T=$2; BI=$3; export MTOOLS_SKIP_CHECK=1 W=$T/g; bad=0; mkdir -p $W
command -v fdtput > /dev/null && command -v mcopy > /dev/null && command -v sfdisk > /dev/null || { apt-get -qq update > /dev/null; apt-get -qq install -y --no-install-recommends device-tree-compiler mtools fdisk e2fsprogs > /dev/null 2>&1; }
card() { local f=$T/$1; mkdir -p $f/etc/r36 $f/usr/local/sbin $f/etc/systemd/system/sysinit.target.wants $f/etc/systemd/system/multi-user.target.wants; cp $H/../devices/r36-ultra/device.json $f/etc/r36/; echo "R36 Games OS for r36-ultra $2" > $f/etc/r36/version; [ "$3" = 1 ] || return 0
  cp $H/trial/r36-trial.sh $f/usr/local/sbin/r36-trial; cp $H/trial/r36-trial-back.service $H/trial/r36-trial-end.service $f/etc/systemd/system/; ln -s ../r36-trial-end.service $f/etc/systemd/system/multi-user.target.wants/r36-trial-end.service; ln -s ../r36-trial-back.service $f/etc/systemd/system/sysinit.target.wants/r36-trial-back.service; }
card test 0.3.10-TEST4 1; card sale 0.3.11 1; card none 0.3.11 0; card quick 0.3.11 0; sed -i 's/"gpu_max_mhz": 480/"gpu_max_mhz": 600/' $T/quick/etc/r36/device.json
FIRST=$(sfdisk -d "$I" | sed -nE 's/.*1 : start= *([0-9]+), size= *([0-9]+).*/\1 \2/p' | head -1); dd if="$I" of=$T/boot0 bs=512 skip=${FIRST% *} count=${FIRST#* } status=none; cp $T/boot0 $T/boot1
P=$(mdir -b -i $T/boot0 ::/dtb | tr -d '\r' | sed 's#.*/##' | grep -E '^rk3326-gameconsole-r36ultra(-v2)?\.dtb$'); [ -n "$P" ] || { echo "FAIL no Ultra board files on that card"; exit 1; }
for n in $P; do mcopy -o -i $T/boot1 ::dtb/$n $T/$n && bash $H/trial/trial-dtb.sh $T/$n $T/tr || bad=1; done; for n in $(mdir -b -i $T/boot0 ::/ | tr -d '\r' | grep -o 'trial-[a-z]*' | sort -u); do mdeltree -i $T/boot0 ::$n; mdeltree -i $T/boot1 ::$n; done; cp $BI $T/tr/trial-best/Image; for t in best mem gpu; do mcopy -s -o -i $T/boot1 $T/tr/trial-$t ::/ || bad=1; done
{ echo 'no() { echo "NO: $*"; }'; awk '/^# THE HARDWARE TRIALS ONLY/{on=1} /^if \[ -f \$W\/p2 \]; then TK=/{on=0} on' $H/image-gate.sh; } > $H/trial-block.tmp
look() { truncate -s 0 $W/p2; truncate -s 8M $W/p2; mke2fs -q -F -t ext4 -d $T/$1 $W/p2; local o; o=$(bash $H/trial-block.tmp 2>&1); if { [ "$(wc -l <<< "$o")" = 1 ] || [ -n "${lots:-}" ]; } && grep -qF -- "$2" <<< "$o" && [ ! -e $W/tr ]; then echo "ok   $3: $o"; else echo "FAIL $3: $o"; bad=1; fi; }
cp $T/boot1 $W/p1; look test "hardware trials, the plain start is the usual one, $(( $(wc -w <<< "$P") * 3 )) board files" "a test card with all of it"
cp $T/boot0 $W/p1; look test "NO: the hardware trials are only partly" "the program without its board files"
cp $T/boot1 $W/p1; F=$T/tr/trial-best/$(head -1 <<< "$P"); cp $F $T/keep.dtb; fdtput -t u $F /dmc_opp_table/opp-786000000 opp-microvolt 1000000; mcopy -o -i $W/p1 $F ::/trial-best/; cp $T/keep.dtb $F; look test "NO: trial-best/" "one voltage changed"
cp $T/boot1 $W/p1; mcopy -n -i $W/p1 ::extlinux/extlinux.conf $T/e; sed 's/^DEFAULT a/DEFAULT trial/' $T/e > $T/e2; mcopy -o -i $W/p1 $T/e2 ::extlinux/extlinux.conf; look test "NO: a hardware trial would start by itself" "a trial named as the usual start"
cp $T/boot1 $W/p1; printf 'r36good=a\nr36try=t\nr36tries=1\n' > $T/st; mcopy -o -i $W/p1 $T/st ::r36slot.txt; look test "NO: a hardware trial would start by itself" "a try left open for the bootloader"
cp $T/boot1 $W/p1; head -c 1000 $BI > $T/ki; mcopy -o -i $W/p1 $T/ki ::trial-best/Image; look test "kernel is not the one named" "another kernel"
cp $T/boot0 $W/p1; mcopy -o -i $W/p1 $T/keep.dtb "::dtb/$(head -1 <<< "$P")"; lots=1 look none "a step no console for sale may have" "a card for sale whose own board file has the fast steps"
cp $T/boot0 $W/p1; lots=1 look quick "the graphics ceiling in device.json is 600" "a card for sale with the ceiling at 600"
cp $T/boot1 $W/p1; look sale "NO: hardware trials on a card that is not a test card" "on a card for sale"
cp $T/boot0 $W/p1; look none "no hardware trials on this card" "a card for sale without them"
[ $bad = 0 ] && echo "trials on a card: passed" || echo "trials on a card: FAILED"; exit $bad
