#!/bin/sh
# Checked-against: devices/r36-ultra/overlay/etc/systemd/system/r36-charge.service (the Ultra's fast shell answer, 0.3.6.1), pmic.py
# (the same rule in r36s-charge's decide()), a clone type 2 R36S start report (power supplies "battery" with voltage_avg, no voltage_now, and the
# charger's "online"; rk817 regmap 0-0020). 17 Dec 2026.
# THE R36S CHARGE-ONLY START, the fast answer (0.3.6.2): r36-charge.service's ExecCondition. Exit 0 runs r36s-charge (the charging
# screen), exit 1 skips it and the start goes on, in a few milliseconds (no Python on the common path). It runs when:
#   charger in, and the charger switched the console on (RK817 0xF5: 0x40 set, 0x80 clear), however it was last switched off
#   charger in, and the battery under the safe start voltage, even if the power key switched it on (a full start on a weak battery
#     and a weak charger browns out and starts again, over and over: the 0.3.5 nights)
#   no charger, and the battery under the critical voltage: the "Battery empty" picture, then off (never a start it cannot finish)
# Anything unreadable counts as "start as usual", except a charger start, which the register alone decides.
# Tests: R36_CHARGE_ROOT=<folder> (a made-up /sys and /etc) - devices/r36s/test-charge-start.sh
R=${R36_CHARGE_ROOT:-}
# (0.3.7) a running console never gets this screen: /run/r36-stage is there from setup.sh on (r36-charge.service says why)
[ -e "$R/run/r36-stage" ] && exit 1
num() { sed -n "s/.*\"$1\": *\([0-9][0-9]*\).*/\1/p" "$R/etc/r36/device.json" 2>/dev/null | head -1; }
SAFE=$(num safe_start_mv); SAFE=${SAFE:-3450}; CRIT=$(num critical_mv); CRIT=${CRIT:-3350}
online=0; for f in "$R"/sys/class/power_supply/*/online; do [ "$(cat "$f" 2>/dev/null)" = 1 ] && online=1; done
mv=""; for p in "$R"/sys/class/power_supply/*; do [ "$(cat "$p/type" 2>/dev/null)" = Battery ] || continue
  v=$(cat "$p/voltage_avg" 2>/dev/null || cat "$p/voltage_now" 2>/dev/null); case "$v" in ''|*[!0-9]*) ;; *) [ "$v" -gt 0 ] && mv=$((v / 1000));; esac; break; done
if [ $online = 0 ]; then [ -n "$mv" ] && [ "$mv" -lt "$CRIT" ] && exit 0; exit 1; fi
[ -n "$mv" ] && [ "$mv" -lt "$SAFE" ] && exit 0
for r in "$R"/sys/kernel/debug/regmap/*-0020/registers; do v=$(sed -n 's/^f5: \([0-9a-f][0-9a-f]\).*/\1/p' "$r" 2>/dev/null); [ -n "$v" ] || continue
  [ $((0x$v & 0x40)) -ne 0 ] && [ $((0x$v & 0x80)) -eq 0 ] && exit 0; exit 1; done
exit 1
