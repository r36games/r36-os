#!/bin/bash
# Writes what this start did to the card's BOOT drive (R36-REPORT.txt), so a start with a black screen can be read on any computer.
# No names, networks or serials: the board, the screen, the sound card, the pad, failed services and the kernel's messages.
# (device reports, 16 Dec 2026: this gathers the readable part in /run; devreport.py scrubs it (no Wi-Fi names, IP or MAC addresses),
# adds r36-report.json and writes both safely, keeping the last 3 starts in BOOT/r36-reports. Format: docs/device-reports.md)
# (20 Dec 2026) report.sh SECONDS changed : the second look of a start. The whole report again (some 4 s of processor time on the R36S, beside
# a game perhaps) only when something it would say is different: the menu up or not, the start finished, a failed service, a new kernel error.
RUN=${R36_RUN:-/run}; F=$RUN/r36-report.raw; sleep "${1:-20}"
said() { echo "menu $([ -e "$RUN/r36-menu-up" ] && echo up || echo no), system $(systemctl is-system-running 2>/dev/null), failed $(systemctl --failed --no-legend --plain 2>/dev/null | cut -d' ' -f1 | sort | tr '\n' ' '), kernel errors $(dmesg --level=err,crit,alert,emerg 2>/dev/null | wc -l)"; }
NOW=$(said); if [ "${2:-}" = changed ] && [ -s "$RUN/r36-report.said" ] && [ "$NOW" = "$(cat "$RUN/r36-report.said")" ]; then exit 0; fi; echo "$NOW" > "$RUN/r36-report.said"
{ echo "R36 Games OS start report $(date -u '+%F %T') UTC"; echo "board: $(tr -d '\0' </proc/device-tree/model)"; uname -r; cat /etc/r36/version; cat /proc/cmdline
  echo "== screen"; cat /sys/class/drm/card*-*/status /sys/class/drm/card*-*/modes 2>/dev/null; ls /dev/dri; cat /sys/class/graphics/fb0/virtual_size /sys/class/graphics/fb0/bits_per_pixel 2>/dev/null
  echo "== sound"; cat /proc/asound/cards; amixer -c 0 contents 2>/dev/null | grep -A2 -E "Master|Mux|Speakers"; echo "== input"; grep -E "Name|Handlers" /proc/bus/input/devices
  echo "== storage"; cat /proc/partitions; for b in /sys/block/mmcblk[0-9]; do echo "$b $(cat $b/device/type) ro=$(cat $b/ro)"; done
  for b in /sys/block/mmcblk[0-9]; do [ "$(cat $b/device/type 2>/dev/null)" = MMC ] && echo "built-in storage ${b##*/}: read only $([ "$(cat $b/ro)" = 1 ] && echo YES || echo NO)"; done; echo "screen: $(cat /boot/firmware/r36-panel-ok 2>/dev/null || echo not chosen yet)"
  echo "== battery"; grep -H . /sys/class/power_supply/*/{capacity,status,voltage_now,voltage_avg,current_avg} 2>/dev/null; echo "== clocks"; cat /sys/devices/system/cpu/cpufreq/policy0/scaling_cur_freq /sys/class/devfreq/*/cur_freq /sys/class/thermal/thermal_zone*/temp 2>/dev/null
  echo "== graphics"; gl=$(grep -h "\] screen " /opt/r36/log.txt /opt/r36/log.txt.1 2>/dev/null | tail -1); echo "${gl:-the menu has not logged its screen yet}"; ls -d /usr/lib/ultra-mesa/lib 2>/dev/null; echo "$gl" | grep -q "deb[0-9]" && { echo "STOCK MESA: the menu runs on Debian's Mesa, not /usr/lib/ultra-mesa"; logger -t r36-report "STOCK MESA"; }
  echo "== services"; systemctl --failed --no-legend; systemd-analyze 2>/dev/null; cat /run/r36-import.txt 2>/dev/null; echo "== menu"; tail -60 /opt/r36/log.txt; tail -60 /opt/r36/log.txt.1 2>/dev/null
  echo "== usb port"; bash /usr/local/lib/r36/usb-role.sh --state; grep -H . /sys/class/udc/*/state /sys/class/usb_role/*/role 2>/dev/null
  # (usb-safety, 17 Dec) the interlock's inputs: the host 5 V switch, the OTG port's own VBUS sense, any refusal of Play over cable
  for r in /sys/class/regulator/*; do case "$(cat $r/name 2>/dev/null)" in vcc_host|vbus_host|vcc-host|vbus-host-regulator) echo "regulator $(cat $r/name): $(cat $r/state 2>/dev/null)";; esac; done
  grep -H . /sys/class/extcon/*/state 2>/dev/null; echo "cable refused: $(cat /run/r36-cable-refused 2>/dev/null || echo no)"
  for p in /sys/class/power_supply/*; do for k in type online input_current_limit constant_charge_current current_now voltage_now current_avg voltage_avg; do [ -f $p/$k ] && echo "$p/$k: $(cat $p/$k 2>/dev/null)"; done; done
  journalctl -b -t r36-usb-role --no-pager -o short-monotonic | tail -40; echo "-- controller, phy and charger"; dmesg | grep -iE "dwc2|usb2phy|ff300000|role.?switch|configfs-gadget|disconnect|reset (high|full)|rk817.*(charg|current)|charger|current.limit|vbus" | grep -v "Looking up" | tail -80
  echo "== landing"; cat /run/r36-landing 2>/dev/null; echo "== home"; journalctl -b -u r36-home -u r36-keys -u r36-setup -u r36-splash --no-pager | tail -60; echo "== kernel"; dmesg; } > $F 2>&1; /usr/bin/python3 -I /usr/local/lib/r36/devreport.py full
