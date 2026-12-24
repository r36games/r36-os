#!/bin/bash
# Checked-against: the fork's RK3326 trees (&emmc = /mmc@ff390000 okay; vcc_host = a fixed 5 V regulator, always on), r36s_dt_otg.py
# (why the R36S must not push 5 V into a computer). 14 Dec 2026.
#   bash lock-dtb.sh <folder of .dtb>      (needs fdtput, fdtget)
# In every board file: the built-in storage is switched off, so this system cannot see it, let alone write to it; and the USB port's
# 5 V is not forced on at start. Each change is read back; any miss stops the build.
set -euo pipefail
SW="vcc_host regulator-vcc-host vcc-host vbus_host vbus-host-regulator"; NOSW=0
for f in "$1"/*.dtb; do
  # (a board without built-in storage may have no node, or one that is already off)
  if fdtget -t s "$f" /mmc@ff390000 compatible >/dev/null 2>&1; then fdtput -t s "$f" /mmc@ff390000 status disabled; [ "$(fdtget -t s "$f" /mmc@ff390000 status)" = disabled ]; else echo "no eMMC node: $f"; exit 1; fi
  fdtput -t s "$f" /usb@ff300000 dr_mode otg; [ "$(fdtget -t s "$f" /usb@ff300000 dr_mode)" = otg ]   # (the port can be a device or a host; the trees say host only)
  # Cable play (usb-drive.sh): the port starts as a device, so it never pushes 5 V into a computer, and powers the cable only while it
  # is a host. dwc2 switches vcc_host itself with the role (vbus-supply); nothing else holds that 5 V on.
  fdtput -t s "$f" /usb@ff300000 role-switch-default-mode peripheral; [ "$(fdtget -t s "$f" /usb@ff300000 role-switch-default-mode)" = peripheral ]
  # (usb-safety, 17 Dec) the host 5 V switch goes by several names in the community trees (vcc_host on the Ultra and most clones,
  # vbus_host on the R36 Ultra X and Gusgu H7, regulator-vcc-host on the Odroid Go 2). Some trees have none at all (the R36S
  # "gameconsole-r36s" family, the RG351 family): there the port's 5 V is not a switch Linux knows, nothing here can turn it on, and
  # the port still starts as a device. 4a30723 stopped the whole build at the first such tree (rk3326-anbernic-rg351m).
  V=; VN=; for n in $SW; do fdtget "$f" /$n compatible >/dev/null 2>&1 || continue; VN=$n
    V=$(fdtget -t x "$f" /$n phandle 2>/dev/null) || { echo "$n has no phandle: $f"; exit 1; }; break; done
  if [ -n "$V" ]; then fdtput -t x "$f" /usb@ff300000 vbus-supply "$V"; [ "$(fdtget -t x "$f" /usb@ff300000 vbus-supply)" = "$V" ]
  else NOSW=$((NOSW + 1)); echo "no host 5 V switch in $(basename "$f"): port a device, no vbus-supply"; fi
  for n in $SW; do for p in regulator-always-on regulator-boot-on; do fdtput -d "$f" /$n $p 2>/dev/null || true; done
    if fdtget "$f" /$n regulator-always-on >/dev/null 2>&1 || fdtget "$f" /$n regulator-boot-on >/dev/null 2>&1; then echo "5 V still forced: $f"; exit 1; fi; done
done
echo "locked $(ls "$1"/*.dtb | wc -l) board files ($NOSW with no host 5 V switch)"
