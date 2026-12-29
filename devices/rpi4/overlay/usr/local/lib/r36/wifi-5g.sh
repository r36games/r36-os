#!/bin/sh
# Checked-against: r36-wifi@.service (wpa_supplicant on /var/lib/r36/wpa.conf, ctrl_interface /run/wpa_supplicant), wpa_cli(8): -a FILE runs FILE <interface> CONNECTED at every join; status, scan_results, roam. 28 Dec 2026.
# THE RASPBERRY PI ONLY. Its Wi-Fi chip shares the 2.4 GHz band with Bluetooth: with a Bluetooth pad in use a 2.4 GHz link fell to 5 to 7 Mbit/s and the
# sign-in timed out (seen 28 Dec 2026). So after EVERY join, also the first one from Settings: if the same network is also heard on 5 GHz, well enough,
# move there. Changes no saved setting. One try in ten minutes, so a weak 5 GHz signal never makes it go to and fro.
I=${1:-wlan0}; [ "${2:-CONNECTED}" = CONNECTED ] || exit 0; say() { echo "r36 wifi: $1" > "${R36_KMSG:-/dev/kmsg}"; }
S=$(wpa_cli -i "$I" status 2>/dev/null); F=$(echo "$S" | sed -n 's/^freq=//p'); N=$(echo "$S" | sed -n 's/^ssid=//p')
[ -n "$F" ] && [ -n "$N" ] || exit 0
[ "$F" -gt 4000 ] && { say "on 5 GHz ($F MHz)"; exit 0; }
M=${R36_RUN:-/run}/r36-wifi-5g; [ -n "$(find "$M" -mmin -10 2>/dev/null)" ] && [ "$(cat "$M")" = "$N" ] && exit 0
wpa_cli -i "$I" scan > /dev/null 2>&1; sleep "${R36_NAP:-5}"
B=$(wpa_cli -i "$I" scan_results 2>/dev/null | awk -F'\t' -v s="$N" '$5 == s && $2 > 4000 && $3 >= -82 { print $3, $1 }' | sort -n | tail -1 | cut -d' ' -f2)
[ -n "$B" ] || { say "$F MHz, this network is not heard on 5 GHz"; exit 0; }
echo "$N" > "$M"; say "$F MHz, moving to 5 GHz"; wpa_cli -i "$I" roam "$B" > /dev/null 2>&1
