#!/bin/bash
# keeps the time across power off (no clock battery on these boards)
# (0.3.7) and the RTC (rk817, /dev/rtc0 where the board has one) written once NTP has synced on Wi-Fi (systemd-timesyncd), so the next
# start reads a good time even before Wi-Fi; timeset.py writes it too when the card or the desktop app sets the time
rtc=0; old=0
while sleep 60; do date +%s > /var/lib/r36/clock.new && mv /var/lib/r36/clock.new /var/lib/r36/clock
  if [ $rtc = 0 ] && [ -e /dev/rtc0 ] && [ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" = yes ]; then python3 -B /usr/local/lib/r36/timeset.py --rtc_write | grep -q written && rtc=1 && echo "r36 clock: RTC written after the NTP sync"; fi
  # (25 Dec 2026) once a start, with the right time: what "Start again like new" moved aside goes after 7 days (after-reset.py)
  if [ $old = 0 ] && [ -e /run/r36-menu-up ] && [ -e /run/systemd/timesync/synchronized ]; then old=1; nice -n 15 python3 -B /usr/local/lib/r36/after-reset.py old; fi; done
