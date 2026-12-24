#!/bin/sh
# Checked-against: ultra_net.mjs (api.nearby calls this; NEARBY 192.168.77.1 and the room server's port 47800) and
# ultra_net_server.mjs (the room server the starting console runs). 15 Dec 2026.
# Nearby play with no router: one console becomes a small Wi-Fi network (R36-WORD, WPA2, 2.4 GHz channel 6, DHCP on
# 192.168.77.0/24); the others join it with its 4-digit code. The room server is the console runtime's own (ultra_net.mjs).
#   nearby.sh start [WORD] [CODE]  make the network, prints "SSID CODE PASSWORD"     nearby.sh stop   back to normal Wi-Fi
#   nearby.sh scan                 one R36-* network name a line             nearby.sh join SSID CODE
#   nearby.sh conf SSID CODE DIR   only writes hostapd.conf and dnsmasq.conf into DIR (dry run check)
# Passphrase is "r36play" + the 4 digits (WPA2 needs 8 or more). Needs hostapd, dnsmasq-base and iw (base image).
set -eu
IF=${NEARBY_IF:-wlan0}; RUN=/run/r36-nearby; NET=192.168.77; PFX=r36play
WORDS="BLAZE COMET DRIFT EMBER FROST GECKO HAWK JOLT KITE LYNX MANGO NOVA ORBIT PIXEL QUAKE RIVET SPARK TURBO VIPER WHIRL"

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

case "${1:-}" in
  conf) conf "$2" "$3" "$4" ;;
  start)
    word=${2:-$(echo $WORDS | tr ' ' '\n' | shuf -n1)}; code=${3:-$(printf %04d "$(shuf -i 0-9999 -n1)")}; ssid="R36-$word"
    mkdir -p "$RUN"; conf "$ssid" "$code" "$RUN"; chmod 600 "$RUN/hostapd.conf"
    if command -v nmcli >/dev/null; then nmcli dev set "$IF" managed no 2>/dev/null || true; fi
    pkill -f "wpa_supplicant.*$IF" 2>/dev/null || true
    ip addr flush dev "$IF"; ip link set "$IF" up; ip addr add "$NET.1/24" dev "$IF"
    hostapd -B -P "$RUN/hostapd.pid" "$RUN/hostapd.conf" >/dev/null
    dnsmasq -C "$RUN/dnsmasq.conf" -x "$RUN/dnsmasq.pid"
    echo "$ssid $code $PFX$code" ;;
  stop)
    for p in hostapd dnsmasq; do if [ -f "$RUN/$p.pid" ]; then kill "$(cat "$RUN/$p.pid")" 2>/dev/null || true; rm -f "$RUN/$p.pid"; fi; done
    ip addr flush dev "$IF" 2>/dev/null || true
    if command -v nmcli >/dev/null; then nmcli dev set "$IF" managed yes 2>/dev/null || true; fi ;;
  scan)
    if command -v nmcli >/dev/null; then nmcli -t -f SSID dev wifi list --rescan yes 2>/dev/null | grep '^R36-[A-Z]*$' | sort -u || true
    else ip link set "$IF" up; iw dev "$IF" scan 2>/dev/null | sed -n 's/^[[:space:]]*SSID: \(R36-[A-Z]*\)$/\1/p' | sort -u; fi ;;
  join)
    ssid=$2; code=$3; case "$ssid" in R36-*) ;; *) exit 2 ;; esac
    if command -v nmcli >/dev/null; then nmcli dev wifi connect "$ssid" password "$PFX$code" ifname "$IF" >/dev/null
    else id=$(wpa_cli -i "$IF" add_network); wpa_cli -i "$IF" set_network "$id" ssid "\"$ssid\"" >/dev/null
      wpa_cli -i "$IF" set_network "$id" psk "\"$PFX$code\"" >/dev/null; wpa_cli -i "$IF" select_network "$id" >/dev/null
      dhclient -1 "$IF" 2>/dev/null || udhcpc -n -q -i "$IF"; fi ;;
  *) echo "usage: nearby.sh start|stop|scan|join SSID CODE|conf SSID CODE DIR" >&2; exit 2 ;;
esac
