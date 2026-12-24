#!/bin/bash
# The R36 Ultra's charge-only start (r36-charge.service), 0.3.6.1: runs the unit's own ExecCondition against a fake sysfs and debugfs.
# The charging screen must come up whenever the charger switched the console on (RK817 0xF5: 0x40 set, 0x80 clear), however it was
# last switched off: a flat battery or a forced off leaves no mark, and 0.3.6 booted a flat Ultra fully instead of charging it.
#   bash devices/r36-ultra/test-charge-start.sh
set -u; U=$(cd "$(dirname "$0")" && pwd)/overlay/etc/systemd/system/r36-charge.service; bad=0
C=$(sed -n "s/^ExecCondition=\/bin\/sh -c '\(.*\)'$/\1/p" "$U" | sed 's/\$\$/$/g'); [ -n "$C" ] || { echo "FAIL no ExecCondition"; exit 1; }
grep -q clean-off "$U" && { echo "FAIL r36-charge.service still asks for a clean power off"; bad=1; }
run() { local name=$1 online=$2 f5=$3 want=$4 up=${5:-} R; R=$(mktemp -d); mkdir -p $R/sys/class/power_supply/rk817-charger $R/sys/kernel/debug/regmap/0-0020 $R/run; [ -n "$up" ] && echo 4 > $R/run/r36-stage
  echo $online > $R/sys/class/power_supply/rk817-charger/online; [ -n "$f5" ] && printf 'f4: 00\nf5: %s\nf6: 00\n' $f5 > $R/sys/kernel/debug/regmap/0-0020/registers
  C2=${C//\/sys\//$R/sys/}; sh -c "${C2//\/run\//$R/run/}"; got=$?; rm -f $R/run/r36-stage; rm -f $R/sys/class/power_supply/rk817-charger/online $R/sys/kernel/debug/regmap/0-0020/registers
  [ $got = $want ] && echo "ok   $name (exit $got)" || { echo "FAIL $name: exit $got, want $want"; bad=1; }; }
run "flat battery, charger plugged in: charging screen" 1 40 0
run "forced off, then the charger: charging screen" 1 41 0
run "power key start with the charger in: normal start" 1 c0 1
run "power key start, no charger: normal start" 0 80 1
run "charger online but no PMIC register: normal start" 1 "" 1
# (0.3.7) the charger plugged into a running console (the system started: /run/r36-stage), the chip reading a charger start: never
run "plugged in while running, chip says charger start: no charging screen, the menu stays" 1 40 1 up
grep -qx "ConditionPathExists=!/run/r36-stage" "$U" && grep -qx "RemainAfterExit=yes" "$U" && echo "ok   the unit never runs once started (!/run/r36-stage, once per boot)" || { echo "FAIL r36-charge.service lacks the started-system guard"; bad=1; }
[ $bad = 0 ] && echo "charge start: all passed" || exit 1
