#!/bin/bash
# Checked-against: overlay/usr/local/lib/r36/wifi-5g.sh; a pretend wpa_cli, no radio is touched.   bash devices/rpi4/test-wifi-5g.sh
cd "$(dirname "$0")"; T=$(mktemp -d); export PATH=$T:$PATH R36_RUN=$T R36_NAP=0 R36_KMSG=$T/log T; bad=0; ok() { if eval "$2"; then echo "ok   $1"; else echo "BAD  $1"; bad=1; fi; }
cat > "$T/wpa_cli" <<'X'
#!/bin/sh
echo "$*" >> "$T/calls"; case "$3" in status) printf 'freq=%s\nssid=Our House\n' "$(cat "$T/freq")";; scan_results) cat "$T/near";; esac
X
chmod 755 "$T/wpa_cli"; run() { : > "$T/calls"; : > "$T/log"; sh overlay/usr/local/lib/r36/wifi-5g.sh wlan0 "${1:-CONNECTED}"; }
printf 'bssid / frequency / signal level / flags / ssid\naa:1\t5180\t-88\t[WPA2]\tOur House\naa:2\t5280\t-75\t[WPA2]\tOur House\naa:3\t5500\t-40\t[WPA2]\tNext Door\naa:4\t2472\t-64\t[WPA2]\tOur House\n' > "$T/near"
echo 2472 > "$T/freq"; run; ok "moves to the strongest 5 GHz of the same network, never another's" 'grep -qx -- "-i wlan0 roam aa:2" "$T/calls"'
run; ok "back on 2.4 GHz within ten minutes: it stays" '! grep -q "roam\|scan" "$T/calls"'
rm -f "$T/r36-wifi-5g"; echo 5280 > "$T/freq"; run; ok "on 5 GHz already: nothing is done" '! grep -q "roam\|scan" "$T/calls"'
echo 2472 > "$T/freq"; sed -i 2,3d "$T/near"; run; ok "not heard on 5 GHz: it stays, and may look again" '! grep -q roam "$T/calls" && [ ! -e "$T/r36-wifi-5g" ]'
run DISCONNECTED; ok "a lost link asks nothing" '[ ! -s "$T/calls" ]'
rm -f "$T/calls" "$T/log" "$T/near" "$T/freq" "$T/wpa_cli" "$T/r36-wifi-5g"; rmdir "$T"; exit $bad
