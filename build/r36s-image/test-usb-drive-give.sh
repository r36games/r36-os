#!/bin/bash
# Checked-against: overlay/usr/local/lib/r36/usb-drive.sh (0.3.7: gamebusy() and give(), the drive offered to a computer only with no
# game running and only on a clean unmount). The two functions are taken out of the script and run with stand-ins for pgrep and umount.
#   bash test-usb-drive-give.sh      exit 1 on any failure
set -u; D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); bad=0
ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; bad=1; fi; }
sed -n '/^gamebusy() {/,/^  echo on > \$F; echo "\$P" > \$M\/lun.0\/file; }$/p' $D/overlay/usr/local/lib/r36/usb-drive.sh > $T/fns.sh
[ -s $T/fns.sh ] || { echo "FAIL gamebusy/give not found in usb-drive.sh"; exit 1; }
mkdir -p $T/run $T/lun.0; F=$T/flag; M=$T; P=/dev/mmcblk1p3; : > $T/lun.0/file
printf '#!/bin/sh\n[ -e %s/game ]\n' $T > $T/pgrep; printf '#!/bin/sh\n[ -e %s/busy ] && exit 32\necho "$@" > %s/umounted\n' $T $T > $T/umount; chmod +x $T/pgrep $T/umount
export R36_RUN_DIR=$T/run R36_PGREP=$T/pgrep R36_UMOUNT=$T/umount; source $T/fns.sh
fresh() { : > $T/lun.0/file; rm -f $F $T/umounted; }
fresh; touch $T/game; give; r=$?; ok "a PC plugged in while a game runs: the drive is not given, nothing unmounted, the game keeps running" '[ $r = 1 ] && [ ! -e $F ] && [ ! -s $T/lun.0/file ] && [ ! -e $T/umounted ]'
rm -f $T/game; fresh; touch $T/run/ultra-playing; give; r=$?; ok "playing (the runtime mark): not given" '[ $r = 1 ] && [ ! -e $F ]'
rm -f $T/run/ultra-playing; fresh; touch $T/busy; give; r=$?; ok "no game but /games busy: no lazy unmount, the drive stays with the console" '[ $r = 1 ] && [ ! -e $F ] && [ ! -s $T/lun.0/file ]'
grep -q "umount -l" $D/overlay/usr/local/lib/r36/usb-drive.sh && { echo "FAIL usb-drive.sh still has a lazy unmount"; bad=1; } || echo "ok   no lazy unmount anywhere in usb-drive.sh"
rm -f $T/busy; fresh; give; r=$?; ok "the menu only, /games free: the drive is given (clean unmount, exported)" '[ $r = 0 ] && [ -e $F ] && [ "$(cat $T/lun.0/file)" = /dev/mmcblk1p3 ] && [ -e $T/umounted ]'
[ $bad = 0 ] && echo "usb-drive give: all passed" || { echo "usb-drive give: FAILED"; exit 1; }
