#!/bin/bash
# Checked-against: assemble.sh's boot.cmd (taken from there word for word; only its sysboot lines are changed, to say which file they would start, and the memory address, which this small machine keeps for itself), mkscr.py, build/trial/r36-trial.sh (its own sum), test-trial.sh (which plays the
# bootloader). 24 Dec 2026
# BOOT.SCR IN A REAL U-BOOT, no console: U-Boot 2025.10 built as an ordinary program ("sandbox", with the console's own script reader) runs the script on a small BOOT drive.
#   bash build/test-boot-script.sh <u-boot of the sandbox> [its u-boot.dtb]        made by: build/r36s-image/build-boot.sh's source, make sandbox_defconfig, HUSH_OLD_PARSER on
set -u; H=$(cd "$(dirname "$0")" && pwd); U=${1:?the sandbox u-boot}; D=${2:-$(dirname "$U")/u-boot.dtb}; T=$(mktemp -d); bad=0; cd $T || exit 1
ok() { if eval "$1"; then echo "ok   $2"; else echo "FAIL $2"; bad=1; sed 's/^/     /' $T/said | tail -25; fi; }
sed -n "/^cat > \"\$S\/boot.cmd\" <<'C'/,/^C\$/p" $H/r36s-image/assemble.sh | sed '1d;$d' > real.cmd; [ "$(grep -c '^sysboot ' real.cmd)" = 4 ] || { echo "boot.cmd is not the one this test knows"; exit 1; }
sed -E 's#^sysboot .* ([^ ]+)$#echo WOULD-START \1; exit#; s#0x0c00#0x0300#g' real.cmd > test.cmd; python3 $H/r36s-image/mkscr.py test.cmd boot.scr
truncate -s 34M fat.img; mkfs.vfat -F 32 -n BOOT fat.img > /dev/null || exit 1
export R36_ROOT=$T/root; B=$R36_ROOT/boot/firmware; mkdir -p $B/extlinux $R36_ROOT/{etc/r36,run,var/lib/r36,proc/device-tree}; echo 'x 0.3.10-TEST4' > $R36_ROOT/etc/r36/version; echo x > $R36_ROOT/proc/cmdline
printf 'DEFAULT a\nLABEL a\n  LINUX /Image\n' > $B/extlinux/extlinux.conf
slot() { printf 'r36good=%s\nr36try=%s\nr36tries=%s\n' "$1" "$2" "$3" > r36slot.txt; }
number() { printf '%s\0' "$1" > $R36_ROOT/proc/device-tree/serial-number; }
# start <the console's number, or none>: puts r36slot.txt and r36fast.txt (or none) on BOOT, starts, and reads r36slot.txt back
start() { local c="host bind 0 fat.img; " f; for f in r36slot.txt r36fast.txt; do if [ -s $f ]; then c+="load hostfs - 0x1000000 $f; fatwrite host 0:0 0x1000000 /$f \${filesize}; "; else c+="fatrm host 0:0 /$f; "; fi; done
  [ "$1" = none ] || c+="setenv serial# $1; "; c+="setenv devtype host; setenv devnum 0; setenv distro_bootpart 0; load hostfs - 0x2000000 boot.scr; source 0x2000000; load host 0:0 0x1000000 /r36slot.txt; save hostfs - 0x1000000 after.txt \${filesize}; poweroff"
  rm -f after.txt; timeout 60 "$U" -d "$D" -c "$c" 2>&1 < /dev/null | sed 's/\x1b\[[0-9;?]*[a-zA-Z]//g' | tr -d '\r' > said; W=$(sed -n 's/^WOULD-START //p' said | tr -d '\r' | head -1); }
fast=/extlinux/extlinux.conf plain=/extlinux/good.conf
rm -f r36fast.txt; slot a "" 0; start 0a1b2c3d4e5f6071; ok '[ "$W" = $fast ]' "nothing asked for: the file with the usual start"
slot a b 1; start 0a1b2c3d4e5f6071; ok '[ "$W" = $fast ] && grep -qx r36tries=0 after.txt && grep -qx r36try=b after.txt' "an update's try: started, and counted"; slot a b 0; start none; ok '[ "$W" = $plain ]' "an update's try used up: the good one"
# (25 Dec 2026: each console is a start of its own, so /run is empty again. Since 24 Dec r36-trial's guard runs once in a start, and the second console here kept the first one's word)
n=0; for i in 0a1b2c3d4e5f6071 ffeeddccbbaa9988 0000000000000001 c0ffee0012345678 $(for k in $(seq 26); do printf '%016x ' $((k * 7919 * 104729 * 65537)); done); do number $i; rm -f $R36_ROOT/run/r36-trial-*; bash $H/trial/r36-trial.sh back > /dev/null 2>&1; cp $B/r36fast.txt r36fast.txt; slot a t 1; start $i
  [ "$W" = $fast ] && grep -qx r36tries=0 after.txt && n=$((n + 1)) || { ok false "console $n: its own fast start was refused"; break; }; done; ok '[ $n = 30 ]' "thirty consoles, each with its own word: the bootloader and r36-trial get the same sum ($(grep -cE -- '=[0-9a-f]?-|-[0-9a-f]-|-[0-9a-f]$' r36fast.txt) short byte in the last)"
number 0a1b2c3d4e5f6071; rm -f $R36_ROOT/run/r36-trial-*; bash $H/trial/r36-trial.sh back; cp $B/r36fast.txt r36fast.txt; slot a t 1; start ffeeddccbbaa9988; ok '[ "$W" = $plain ] && grep -qx r36tries=1 after.txt' "the card in another console: plain, and the try is not used up"
start 0a1b2c3d4e5f6070; ok '[ "$W" = $plain ]' "a number that differs in its last figure: plain"; start none; ok '[ "$W" = $plain ]' "a console that gives no number: plain"
slot a t 0; start 0a1b2c3d4e5f6071; ok '[ "$W" = $plain ]' "its own console, the one try used up: plain"
cp r36fast.txt keep; slot a t 1; rm r36fast.txt; start 0a1b2c3d4e5f6071; ok '[ "$W" = $plain ]' "no r36fast.txt: plain"; for x in 'r36id=' 'r36id=none' 'r36salt=' 'rubbish' "$(grep r36id keep)" "$(grep r36salt keep)"; do printf '%s\n' "$x" > r36fast.txt; start 0a1b2c3d4e5f6071; ok '[ "$W" = $plain ]' "r36fast.txt with only \"${x%%=*}\": plain"; done
cp keep r36fast.txt; slot a b 1; start ffeeddccbbaa9988; ok '[ "$W" = $fast ]' "an update's try does not ask whose console it is"
ok '! grep -qi "0a1b2c3d4e5f6071" keep' "the number is not on the card"
[ $bad = 0 ] && echo "boot script in a real U-Boot: passed" || echo "boot script in a real U-Boot: FAILED"; exit $bad
