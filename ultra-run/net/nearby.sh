#!/bin/sh
# Checked-against: ultra_net.mjs (api.nearby calls this; NEARBY 192.168.77.1 and the room server's port 47800), ultra_net_server.mjs (the room server the starting console runs), the system's r36-wifi@.service (wpa_supplicant on
# /var/lib/r36/wpa.conf and dhcpcd; ExecStopPost ends its wpa_supplicant), build/r36s-image/console-programs.txt (hostapd, dnsmasq, iw, dhcpcd, wpa_cli, systemd-run are there; nmcli, dhclient and udhcpc are not). 29 Dec 2026.
# Nearby play with no router: one console becomes a small Wi-Fi network (R36-WORD, WPA2, 2.4 GHz channel 6, DHCP on
# 192.168.77.0/24); the others join it with its 4-digit code. The room server is the console runtime's own (ultra_net.mjs).
#   nearby.sh start [WORD] [CODE]  make the network, prints "SSID CODE PASSWORD"     nearby.sh stop   back to normal Wi-Fi
#   nearby.sh scan                 one R36-* network name a line             nearby.sh join SSID CODE
#   nearby.sh able                 ends with 0 when this radio can make a network
#   nearby.sh conf SSID CODE DIR   only writes hostapd.conf and dnsmasq.conf into DIR (dry run check)
# Ends with 3 when this radio cannot make a network and with 4 when there is no radio: then nothing was touched.
# THE HOME WI-FI COMES BACK BY ITSELF (29 Dec 2026: the first version ended it and nothing on our consoles started it again). The small network is a service of its own, r36-nearby. It and r36-wifi@ shut each other out, and when it ends, for
# whatever reason (left, crashed, killed, the other console gone for a minute, nobody on it for 15 minutes), systemd starts r36-wifi@ again. The networks the player saved are never opened or changed: all of this is in /run, so switching
# off and on brings the home Wi-Fi back too.
# Passphrase is "r36play" + the 4 digits (WPA2 needs 8 or more).
set -eu
RUN=${NEARBY_RUN:-/run/r36-nearby}; NET=192.168.77; PFX=r36play; UNIT=r36-nearby; TICK=${NEARBY_TICK:-10}
WORDS="BLAZE COMET DRIFT EMBER FROST GECKO HAWK JOLT KITE LYNX MANGO NOVA ORBIT PIXEL QUAKE RIVET SPARK TURBO VIPER WHIRL"
IF=${NEARBY_IF:-}; [ -n "$IF" ] || for d in "${NEARBY_SYS:-/sys/class/net}"/*/wireless; do [ -e "$d" ] || continue; IF=${d%/wireless}; IF=${IF##*/}; break; done
say() { echo "nearby: $*" >&2; }
radio() { [ -n "$IF" ] || { say 'no Wi-Fi on this console'; exit 4; }; }
able() { iw list 2>/dev/null | grep -q '^[[:space:]]*\* AP$' || { say 'this radio cannot make a network'; exit 3; }; }
named() { case "$1" in R36-*[!A-Z]*|R36-) return 1;; R36-*) ;; *) return 1;; esac; case "$2" in [0-9][0-9][0-9][0-9]) ;; *) return 1;; esac; }
# (only what this script itself puts there, by name)
clean() { for f in up hostapd.pid wpa.pid hostapd.conf dnsmasq.conf join.conf leases; do rm -f "$RUN/$f"; done; }

conf() { ssid=$1; code=$2; d=$3; mkdir -p "$d"
  cat > "$d/hostapd.conf" <<EOF
interface=$IF
driver=nl80211
ssid=$ssid
country_code=AU
hw_mode=g
channel=6
ieee80211n=1
wmm_enabled=1
auth_algs=1
wpa=2
wpa_key_mgmt=WPA-PSK
rsn_pairwise=CCMP
wpa_passphrase=$PFX$code
max_num_sta=7
ctrl_interface=$RUN/hostapd
EOF
  cat > "$d/dnsmasq.conf" <<EOF
interface=$IF
bind-interfaces
port=0
dhcp-range=$NET.10,$NET.60,255.255.255.0,2h
dhcp-option=option:router,$NET.1
dhcp-leasefile=$RUN/leases
EOF
}

# the service, started and waited for. Not up in 20 s (a wrong code, a radio that will not): ended again, so the home Wi-Fi is back, and the player is told
service() { me=$(readlink -f "$0"); systemctl stop $UNIT.service 2>/dev/null || true; mkdir -p -m 700 "$RUN"; clean
  systemd-run --quiet --collect --unit=$UNIT --description='R36 Games: nearby play, no router' -p "Conflicts=r36-wifi@$IF.service" -p "After=r36-wifi@$IF.service" -p TimeoutStopSec=8 \
    -p "ExecStopPost=-/bin/sh $me after $IF" -E "NEARBY_IF=$IF" /bin/sh "$me" "$@" || { say 'the service did not start'; systemctl --no-block start "r36-wifi@$IF.service"; exit 1; }
  i=0; while [ $i -lt 40 ]; do [ -e "$RUN/up" ] && return 0; systemctl is-active --quiet $UNIT.service || break; sleep .5; i=$((i + 1)); done
  say "$1 did not come up"; systemctl stop $UNIT.service 2>/dev/null || true; exit 1; }

case "${1:-}" in
  conf) conf "$2" "$3" "$4" ;;
  able) radio; able ;;
  start) radio; able; word=${2:-$(echo $WORDS | tr ' ' '\n' | shuf -n1)}; code=${3:-$(printf %04d "$(shuf -i 0-9999 -n1)")}; ssid="R36-$word"; named "$ssid" "$code" || exit 2
    service host "$ssid" "$code"; echo "$ssid $code $PFX$code" ;;
  join) radio; named "${2:-}" "${3:-}" || exit 2; service guest "$2" "$3" ;;
  stop) radio; systemctl stop $UNIT.service 2>/dev/null || true; systemctl --no-block start "r36-wifi@$IF.service" ;;
  scan) radio; i=0; while [ $i -lt 3 ]; do o=$(iw dev "$IF" scan 2>/dev/null) && break; i=$((i + 1)); sleep 1; done   # (busy while the Wi-Fi itself looks round)
    printf '%s\n' "${o:-}" | sed -n 's/^[[:space:]]*SSID: \(R36-[A-Z]*\)$/\1/p' | sort -u ;;
  # ---- inside the service
  host) umask 077; conf "$2" "$3" "$RUN"; ip link set "$IF" up; ip addr flush dev "$IF"; ip addr add "$NET.1/24" dev "$IF"
    hostapd -B -P "$RUN/hostapd.pid" "$RUN/hostapd.conf"; dnsmasq --keep-in-foreground -C "$RUN/dnsmasq.conf" & : > "$RUN/up"; alone=0
    while kill -0 "$(cat "$RUN/hostapd.pid")" 2>/dev/null; do sleep "$TICK"; if iw dev "$IF" station dump 2>/dev/null | grep -q '^Station'; then alone=0; else alone=$((alone + 1)); [ $alone -lt 90 ] || { say 'nobody here for 15 minutes'; exit 0; }; fi; done
    say 'the network ended'; exit 1 ;;
  guest) umask 077; printf 'ctrl_interface=DIR=/run/wpa_supplicant GROUP=root\ncountry=AU\nnetwork={\n ssid="%s"\n psk="%s"\n}\n' "$2" "$PFX$3" > "$RUN/join.conf"; ip link set "$IF" up
    wpa_supplicant -B -i "$IF" -c "$RUN/join.conf" -P "$RUN/wpa.pid"; iw dev "$IF" set power_save off 2>/dev/null || true; dhcpcd -B -4 -q --noarp "$IF" &
    on() { wpa_cli -i "$IF" status 2>/dev/null | grep -q '^wpa_state=COMPLETED'; }; while ! on; do sleep .5; done; : > "$RUN/up"; lost=0   # (the one who asked waits 20 s, then ends this)
    while [ $lost -lt 6 ]; do sleep "$TICK"; if on; then lost=0; else lost=$((lost + 1)); fi; done; say 'the other console is gone' ;;
  after) IF=$2; ip addr flush dev "$IF" 2>/dev/null || true; clean; systemctl --no-block start "r36-wifi@$IF.service" ;;
  *) echo "usage: nearby.sh start|stop|scan|able|join SSID CODE|conf SSID CODE DIR" >&2; exit 2 ;;
esac
