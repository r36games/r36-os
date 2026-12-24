#!/bin/bash
# Checked-against: the kernel's rk817_charger.c (6.12.79-r36s: rk817_battery_calib, "Set the SOC to 0 if we are below the minimum
# system voltage": ONE averaged reading at or under voltage-min-design zeroes the gauge and its counter) and ArkOS's battery values on
# these consoles. 17 Dec 2026, 0.3.7.
# THE BATTERY GAUGE (0.3.7: both consoles were "flat" when they were not). The trees said voltage-min-design 3.3 V, so a single sag to
# 3.3 V under load (a game, the Wi-Fi radio, a cold battery) set the charge to 0 % at once, and the low-battery power-off followed.
# In every board file with a simple-battery node: voltage-min-design 3.0 V (well under any sag in use; the OS and runtime power-off
# rules still act on the real voltage), charge-full-design 3124 mAh and voltage-max-design 4.2 V, as ArkOS. Each value is read back;
# any miss stops the build. (Kernel route not taken: requiring several low readings in a row needs a new kernel on both cards.)
# THE CHARGER'S CURRENT (0.3.10, 20 Dec 2026): 500 mA from the charger and 500 mA to the battery, as both consoles' factory trees say (max_input_current 500, max_chrg_current 500). The trees and the driver said
# 1.5 A for each, from the instant a charger went in. input-current-limit-microamp is read by our kernel patch 0003 (an older kernel leaves it alone); r36-keys.py holds the same limit for a card whose kernel is older.
#   bash battery-dtb.sh <folder of .dtb>      (needs fdtput, fdtget)
set -euo pipefail
VMIN=${BAT_VMIN_UV:-3000000} FULL=${BAT_FULL_UAH:-3124000} VMAX=${BAT_VMAX_UV:-4200000} CHG=${BAT_CHG_UA:-500000} ILIM=${BAT_ILIM_UA:-500000}; n=0; c5=0; none=0
for f in "$1"/*.dtb; do B=
  for c in $(fdtget -l "$f" / 2>/dev/null); do case "$(fdtget "$f" /$c compatible 2>/dev/null || true)" in simple-battery) B=/$c; break;; esac; done
  [ -n "$B" ] || { none=$((none + 1)); continue; }
  fdtput -t u "$f" $B voltage-min-design-microvolt $VMIN && fdtput -t u "$f" $B charge-full-design-microamp-hours $FULL && fdtput -t u "$f" $B voltage-max-design-microvolt $VMAX
  [ "$(fdtget -t u "$f" $B voltage-min-design-microvolt)" = $VMIN ] && [ "$(fdtget -t u "$f" $B charge-full-design-microamp-hours)" = $FULL ] && [ "$(fdtget -t u "$f" $B voltage-max-design-microvolt)" = $VMAX ] || { echo "battery values read back wrong: $f"; exit 1; }
  fdtput -t u "$f" $B constant-charge-current-max-microamp $CHG; [ "$(fdtget -t u "$f" $B constant-charge-current-max-microamp)" = $CHG ] || { echo "charge current read back wrong: $f"; exit 1; }
  C=; for i in $(fdtget -l "$f" / 2>/dev/null | grep '^i2c@'); do for p in $(fdtget -l "$f" /$i 2>/dev/null | grep '^pmic@'); do fdtget -l "$f" /$i/$p 2>/dev/null | grep -qx charger && C=/$i/$p/charger; done; done
  if [ -n "$C" ]; then fdtput -t u "$f" $C input-current-limit-microamp $ILIM; [ "$(fdtget -t u "$f" $C input-current-limit-microamp)" = $ILIM ] || { echo "input limit read back wrong: $f"; exit 1; }; c5=$((c5 + 1)); fi
  n=$((n + 1)); done
echo "battery gauge: $n board files at min $((VMIN / 1000)) mV, full $((FULL / 1000)) mAh, max $((VMAX / 1000)) mV ($none with no simple-battery node)"
echo "charger: $n board files at $((CHG / 1000)) mA to the battery, $c5 of them at $((ILIM / 1000)) mA from the charger"
[ "$c5" = "$n" ] || { echo "a tree with a battery has no charger node to limit"; exit 1; }
