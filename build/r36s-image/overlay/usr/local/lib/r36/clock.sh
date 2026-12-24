#!/bin/bash
# keeps the time across power off (no clock battery on these boards)
# (0.3.7) and the RTC (rk817, /dev/rtc0 where the board has one) written once NTP has synced on Wi-Fi (systemd-timesyncd), so the next
# start reads a good time even before Wi-Fi; timeset.py writes it too when the card or the desktop app sets the time
rtc=0
while sleep 60; do date +%s > /var/lib/r36/clock.new && mv /var/lib/r36/clock.new /var/lib/r36/clock
  if [ $rtc = 0 ] && [ -e /dev/rtc0 ] && [ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" = yes ]; then python3 -B /usr/local/lib/r36/timeset.py --rtc_write | grep -q written && rtc=1 && echo "r36 clock: RTC written after the NTP sync"; fi; done
