#!/bin/bash
# Checked-against: ultra-zram.sh (the Ultra's start-up), R36S-HARDWARE.md (1296 MHz as shipped on the R36S), Ultra-Home.sh (clock file). 14 Dec 2026.
# Once at each start, before the menu: which board this is, memory, clocks, the time, and the built-in storage locked read only.
mkdir -p /var/lib/r36 /run/user/0; [ -e /run/r36-gauge-first ] || : > /run/r36-gauge-wait; chmod 700 /run/user/0
MODEL=$(tr -d '\0' < /proc/device-tree/model)
# (one Python start for the board, what hardware it has, the clock ceiling and the heat points: each start is 0.25 to 0.6 s on the
# card, and the menu waits for this unit; FAST START 16 Dec 2026). hardware.py (18 Dec): the board variant, stick lights and speaker
# amplifier found once per build and console, recorded in device.json "detected", the route and default volume in /run/r36-board.json
read KHZ T1 T2 LIGHTS < <(python3 /usr/local/lib/r36/hardware.py setup "$MODEL" 2>/dev/null || echo 1008000 70 85 1)
# no stick lights on this board: the lights service is held off for this start, so a game's ultraLights reaches nothing
[ "${LIGHTS:-1}" = 0 ] && [ -e /etc/systemd/system/ultra-lights.service ] && { systemctl mask --runtime ultra-lights.service; systemctl stop --no-block ultra-lights.service; } >/dev/null 2>&1
# the built-in storage (an eMMC, type MMC): the device tree already leaves it out; if one ever shows up it is locked read only
for b in /sys/block/mmcblk[0-9]; do [ "$(cat $b/device/type 2>/dev/null)" = MMC ] && blockdev --setro /dev/${b##*/}; done
# the clock has no battery: the newest of now and the last time this console was on
S=$(cat /var/lib/r36/clock 2>/dev/null); [ "${S:-0}" -gt "$(date +%s)" ] && date -s "@$S" >/dev/null
# (0.3.7) the RTC when the board has one and it is ahead (it was written after an NTP sync or by timeset.py): newest of the three wins
RT=$(cat /sys/class/rtc/rtc0/since_epoch 2>/dev/null); [ "${RT:-0}" -gt "$(date +%s)" ] && [ "${RT:-0}" -lt 4102444800 ] && date -s "@$RT" >/dev/null
# THE TIME ZONE (28 Dec 2026): one console lost its own and stood on world time without a word. The one chosen last lies in /var/lib/r36/zone (timeset.py); a console on UTC or with none takes it back, one that has a zone and no copy yet keeps a copy
Z=$(cat "${R36_ROOT:-}/var/lib/r36/zone" 2>/dev/null); L=$(readlink "${R36_ROOT:-}/etc/localtime" 2>/dev/null); L=${L#*zoneinfo/}; case "$L" in ''|UTC|GMT|Etc/UTC|Etc/UCT|Etc/GMT|Etc/Zulu|Etc/Universal) U=1;; *) U=0;; esac
if [ $U = 1 ] && [ -n "$Z" ] && [ "$Z" != "$L" ] && [ -f "${R36_ROOT:-}/usr/share/zoneinfo/$Z" ]; then ln -sfn "/usr/share/zoneinfo/$Z" "${R36_ROOT:-}/etc/localtime.new" && mv -Tf "${R36_ROOT:-}/etc/localtime.new" "${R36_ROOT:-}/etc/localtime" && echo "$Z" > "${R36_ROOT:-}/etc/timezone"; echo "setup: the time zone was lost, back to $Z"
elif [ $U = 0 ] && [ "$Z" != "$L" ]; then mkdir -p "${R36_ROOT:-}/var/lib/r36"; echo "$L" > "${R36_ROOT:-}/var/lib/r36/zone"; fi
# MEMORY (16 Dec 2026: an R36 Ultra game and a clone R36S ran out of memory): compressed swap in RAM at half the RAM, lz4, and the kernel
# swaps to it eagerly and a page at a time (swappiness 100, page-cluster 0: zram has no seek cost)
modprobe zram 2>/dev/null; if [ -e /sys/block/zram0 ] && ! grep -q zram0 /proc/swaps; then echo lz4 > /sys/block/zram0/comp_algorithm; echo $(( $(awk '/MemTotal/{print $2}' /proc/meminfo) / 2 ))K > /sys/block/zram0/disksize; mkswap /dev/zram0 >/dev/null && swapon -p 100 /dev/zram0; fi
sysctl -q -w vm.swappiness=100 vm.page-cluster=0 2>/dev/null
# (max-out pass, 18 Dec 2026; ROCKNIX ships the same two on its RK3326 builds, on the same kernel line and Panfrost) with 1 GB and
# swap in RAM a game must never wait for memory inside a frame: 16 MB is kept free so the background reclaimer works ahead of a
# game's allocations (the kernel's own figure for 1 GB is about 4 MB), and the kernel no longer lifts its reclaim target after
# every fragmented allocation (the boost sets off a burst of compression on all four cores in the middle of play).
# Live A/B on a console: sysctl -w vm.min_free_kbytes=3900 vm.watermark_boost_factor=15000 gives the old behaviour back.
sysctl -q -w vm.min_free_kbytes=16384 vm.watermark_boost_factor=0 2>/dev/null
# the card reads ahead 512 KB instead of 128 KB (a game's files are read front to back at load; ArkOS ships the same for its SD cards)
for q in /sys/block/mmcblk[0-9]/queue/read_ahead_kb; do [ -w "$q" ] && echo 512 > "$q"; done 2>/dev/null
# clocks and heat points from the device folder (devices/<id>/device.json): 1008 MHz gave the Ultra the same frame rate as 1296 at 0.7 W less
KHZ=${KHZ:-1008000}
for c in /sys/devices/system/cpu/cpufreq/policy*; do echo schedutil > $c/scaling_governor; echo $KHZ > $c/scaling_max_freq; done 2>/dev/null
T1=${T1:-70} T2=${T2:-85}
for z in /sys/class/thermal/thermal_zone*; do [ -w $z/trip_point_0_temp ] && echo $((T1*1000)) > $z/trip_point_0_temp; [ -w $z/trip_point_1_temp ] && echo $((T2*1000)) > $z/trip_point_1_temp; done 2>/dev/null
echo performance > /sys/class/devfreq/ff400000.gpu/governor 2>/dev/null   # (0.3.5) what settings/power.mjs writes at a program start (the 8 s settle), so boot and the menu agree: power.mjs owns the clocks
# the graphics ceiling: the top step under device.json gpu_max_mhz (the Ultra: 480), so no boot starts with a lower one left over
GMHZ=$(python3 -c "import json;print(json.load(open('/etc/r36/device.json')).get('gpu_max_mhz',0))" 2>/dev/null || echo 0); GTR=$(sed -n 's/.*"gpu_max_mhz": *\([0-9]*\).*/\1/p' /run/r36-trial-device.json 2>/dev/null); GMHZ=${GTR:-$GMHZ}; G=/sys/class/devfreq/ff400000.gpu
GT=0; for f in $(cat $G/available_frequencies 2>/dev/null); do [ "$GMHZ" -gt 0 ] && [ "$f" -gt $((GMHZ * 1000000)) ] && continue; [ "$f" -gt "$GT" ] && GT=$f; done
[ "$GT" -gt 0 ] && echo $GT > $G/max_freq 2>/dev/null
# the memory clock follows the load instead of sitting at its top (the kernel left it on performance: 666 MHz all the time, heat for nothing in the menu)
# (0.3.5, 17 Dec) the memory clock stays at its top on performance, as up to 0.3.3: on the R36 Ultra every memory clock change
# (dmc_ondemand, or a lowered ceiling at a plan switch) made a faint screen flicker; settings/power.mjs holds it the same way
D=/sys/class/devfreq/dmc; grep -qw performance $D/available_governors 2>/dev/null && echo performance > $D/governor
# the processor wakes for less: idle states on, and the clock may fall fast but must earn a rise
for f in /sys/devices/system/cpu/cpufreq/schedutil/rate_limit_us /sys/devices/system/cpu/cpufreq/policy*/schedutil/rate_limit_us; do [ -w $f ] && echo 10000 > $f; done 2>/dev/null
echo 1500 > /proc/sys/vm/dirty_writeback_centisecs 2>/dev/null   # (the card is written every 15 s, not every 5 s)
# which system drive this is (A or B), and an update on trial goes back by itself if this start does not reach the menu (slot.sh)
bash /usr/local/lib/r36/slot.sh boot
[ "$(cat /run/r36-stage 2>/dev/null || echo 0)" -ge 1 ] 2>/dev/null || echo 1 > /run/r36-stage   # (the menu may be further on: it no longer waits for this unit)
# (the boot loader under the splash: board, memory and clocks are set)
exit 0
