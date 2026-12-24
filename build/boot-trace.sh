#!/bin/bash
# boot-trace.sh: time the menu loader on a console. Restarts r36-home.service with a cold page cache (as at power-on) and prints,
# in seconds from the restart, when each loader line reaches /opt/r36/log.txt and when the loader's files appear.
# Usage on the console: bash boot-trace.sh [warm]   (warm: keep the page cache)
L=/opt/r36/log.txt
# the clocks as setup.sh leaves them at power-on (a menu that ran before left its Saver ceiling)
for c in /sys/devices/system/cpu/cpufreq/policy*; do echo schedutil > $c/scaling_governor; done
K=$(python3 -c "import json;print(json.load(open('/etc/r36/device.json')).get('clock_max_khz',1008000))" 2>/dev/null || echo 1008000)
for c in /sys/devices/system/cpu/cpufreq/policy*; do echo $K > $c/scaling_max_freq; done
sync; [ "$1" = warm ] || echo 3 > /proc/sys/vm/drop_caches
up() { awk '{print $1}' /proc/uptime; }
t0=$(up); rm -f /run/r36-menu-up /run/r36-import.txt; mv -f $L $L.1 2>/dev/null
systemctl restart r36-home.service &
seen=0; end=$(( $(date +%s) + 45 )); im=; mu=
while [ $(date +%s) -lt $end ]; do
  now=$(up); d=$(awk -v a=$now -v b=$t0 'BEGIN{printf "%6.2f", a-b}')
  [ -z "$im" ] && [ -s /run/r36-import.txt ] && { im=1; echo "$d import-games done"; }
  if [ -e $L ]; then n=$(wc -l < $L); if [ $n -lt $seen ]; then seen=0; fi
    if [ $n -gt $seen ]; then sed -n "$((seen+1)),${n}p" $L | grep -v '^\[ultra-run\] {' | cut -c1-120 | sed "s/^/$d /"; seen=$n; fi; fi
  grep -qs "^\[home\] ready" $L && { echo "$d home ready"; break; }
  sleep 0.05
done
