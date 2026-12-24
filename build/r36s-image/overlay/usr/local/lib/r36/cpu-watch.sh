#!/bin/bash
# THE CPU CEILING SELF-CHECK (16 Dec 2026, after test7: the R36 Ultra ran BLACKLINE with the processor held at 408 MHz).
# While a game runs, the processor ceiling (scaling_max_freq) must be the boot ceiling: the hardware top under device.json
# clock_max_khz (setup.sh sets it), unless the heat guard lowered it (the console is hot). If not, one line "CPU CAPPED"
# goes to the card's BOOT drive (R36-REPORT.txt) and the system log, once per game start. It looks every 20 s.
# The graphics the same way (16 Dec, the Ultra booted with the GPU held at 400 MHz): devfreq max_freq below the top step under
# device.json gpu_max_mhz while a Full game runs and the console is not hot: one line "GPU CAPPED".
P=/sys/devices/system/cpu/cpufreq/policy0; R=/boot/firmware/R36-REPORT.txt; told=
cap=$(python3 -c "import json;print(json.load(open('/etc/r36/device.json')).get('clock_max_khz',0))" 2>/dev/null || echo 0)
top=0; for f in $(cat $P/scaling_available_frequencies 2>/dev/null); do [ "$cap" -gt 0 ] && [ "$f" -gt "$cap" ] && continue; [ "$f" -gt "$top" ] && top=$f; done
[ "$top" -gt 0 ] || exit 0
G=$(ls -d /sys/class/devfreq/*gpu* 2>/dev/null | head -1); gm=$(python3 -c "import json;print(json.load(open('/etc/r36/device.json')).get('gpu_max_mhz',0))" 2>/dev/null || echo 0)
gtop=0; for f in $(cat $G/available_frequencies 2>/dev/null); do [ "$gm" -gt 0 ] && [ "$f" -gt $((gm * 1000000)) ] && continue; [ "$f" -gt "$gtop" ] && gtop=$f; done; gtold=
while sleep 20; do
  [ -e "${R36_RUN:-/run}/r36-game" ] || { told=; gtold=; continue; }   # (no game: the launcher says so with a file, no curl, grep and sed to ask it)
  j=$(curl -s -m 3 http://127.0.0.1:8082/running); echo "$j" | grep -q '"running": *true' || { told=; gtold=; continue; }
  g=$(echo "$j" | sed -n 's/.*"game": *"\([^"]*\)".*/\1/p'); mx=$(cat $P/scaling_max_freq); t=$(( $(cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null || echo 0) / 1000 ))
  if [ "$mx" -lt "$top" ] && [ "$t" -lt 75 ] && [ "$told" != "$g" ]; then told=$g
    m="CPU CAPPED $(date -u '+%F %T') UTC: $g runs with the processor ceiling at $((mx / 1000)) MHz, boot ceiling $((top / 1000)) MHz, $t C"
    logger -t r36-cpu "$m"; echo "$m" >> $R; sync; fi
  # (a game on Saver or Balanced lowers the GPU ceiling on purpose: only the performance governor, the Full plan, must be at the top)
  if [ "$gtop" -gt 0 ] && [ "$(cat $G/governor)" = performance ]; then gx=$(cat $G/max_freq)
    if [ "$gx" -lt "$gtop" ] && [ "$t" -lt 75 ] && [ "$gtold" != "$g" ]; then gtold=$g
      m="GPU CAPPED $(date -u '+%F %T') UTC: $g runs with the graphics ceiling at $((gx / 1000000)) MHz, top $((gtop / 1000000)) MHz, $t C"
      logger -t r36-cpu "$m"; echo "$m" >> $R; sync; fi; fi
done
