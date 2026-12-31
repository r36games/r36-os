#!/bin/sh
# Checked-against: r36-wifi@.service (wpa_supplicant is its program now, started again by systemd, its words go to /var/lib/r36/wifi-log.txt),
# r36-dhcp@.service, r36-wifi-events@.service (wpa_cli -a calls this file with <radio> CONNECTED or DISCONNECTED), r36-wifi-recover@.service,
# r36-wifi-check@.timer, /etc/dhcpcd.exit-hook, the runtime's net/nearby.sh (it stops r36-wifi@ to take the radio: then nothing here acts) and
# ultra_settings.mjs (it reads NRestarts and ActiveState of r36-wifi@). wpa_cli(8): ping, status, list_networks, enable_network, reassociate.
# 30 Dec 2026. The router counts as answering when it answers "who has this address" too (answers(), ip-neighbour(8)).
#
# WI-FI THAT COMES BACK BY ITSELF, BY TRIGGERS (30 Dec 2026). A Raspberry Pi stood on its menu for three hours with no network and
# only a restart brought it back: wpa_supplicant ran with -B beside dhcpcd, so nothing noticed when it ended, and a lost link stayed lost.
#
# Nothing of this runs while the network is fine. What starts it:
#   <radio> DISCONNECTED  wpa_supplicant says the network is lost       -> the job r36-wifi-recover@<radio> starts
#   <radio> CONNECTED     wpa_supplicant says it is joined              -> that job is stopped; the device's own wifi-5g.sh, if it has one, is run
#   <radio> start         the listener itself has just started          -> one of the two above, by what is true now
#   dhcpcd's hook         the address is lost or refused                -> the job starts
#   <radio> check         the timer, every five minutes                 -> the job starts if the router does not answer (a radio that fell silent)
#   <radio> recover       THE JOB. 30 s of patience (most losses mend themselves), then rising steps, each only if the one before did not help:
#        1 wpa_supplicant joins again; networks it had set aside for a while are switched back on        then 30 s
#        2 the address is asked for again                                                               then 60 s
#        3 the Wi-Fi service is started again                                                           then 120 s
#        4 the radio off and on, and the device's own harder reset if it has one (wifi-reset.sh)        then 60 s
#      then a rest of 1, 2, 5, then 10 minutes and the next round. It never gives up and never hammers: six service starts an hour at the
#      most, the unit allows twelve. Steps 3 and 4 wait while a game plays (a reset of the radio can make a game stutter). The job ends the
#      moment the network is back, Wi-Fi is switched off, the radio is taken for playing nearby, or no network is saved. No saved setting changes.
#   <radio> trim          before wpa_supplicant starts: the log is cut to its last 800 lines once it is over 256 KB
# A ROUTER THAT ANSWERS NO PING IS NOT A LOST NETWORK. Some routers, guest networks and hotspots never answer a ping. Taken for lost, such a console
# would have its Wi-Fi joined again, started again and its radio reset every few minutes for ever, on a network that works. So after two pings
# without an answer the kernel's own table is read: a router that has just answered "who has this address" (REACHABLE) is there. Only one that
# answers neither is silent. An entry still in doubt is looked at for six seconds more.
# For its test only: R36_RUN, R36_LIB, R36_WIFI_LOG, R36_KMSG (other places), R36_TICK (seconds really slept a look), R36_OFF, R36_NEIGH (seconds
# between two looks at the kernel's table), R36_MAX (the job ends after so many seconds lost).
I=${1:-wlan0}; E=${2:-check}
LIB=${R36_LIB:-/usr/local/lib/r36}; LOG=${R36_WIFI_LOG:-/var/lib/r36/wifi-log.txt}
NAP=5; TICK=${R36_TICK:-$NAP}; MAX=${R36_MAX:-}
U="r36-wifi@$I.service"; J="r36-wifi-recover@$I.service"
say() { echo "r36 wifi: $1" > "${R36_KMSG:-/dev/kmsg}" 2>/dev/null; echo "$(date +%s).000000: r36: $1" >> "$LOG" 2>/dev/null; return 0; }
wpa() { wpa_cli -i "$I" "$@" 2>/dev/null; }
on() { case $(systemctl is-active "$U" 2>/dev/null) in active|activating|reloading) return 0;; esac; return 1; }
there() { [ "$(wpa ping)" = PONG ]; }
saved() { [ -n "$(wpa list_networks | awk -F'\t' 'NR > 1 && $4 !~ /\[DISABLED\]/ { print $1; exit }')" ]; }
blocked() { rfkill list wifi 2>/dev/null | grep -q 'Soft blocked: yes'; }
game() { pgrep -f 'ultra-run\.mjs' > /dev/null 2>&1 && ! pgrep -f 'ultra-run\.mjs _home' > /dev/null 2>&1; }
linked() { [ "$(wpa status | sed -n 's/^wpa_state=//p')" = COMPLETED ]; }
answers() {   # answers <router>: a ping, or at least "who has this address"
  ping -c 1 -W 2 -I "$I" "$1" > /dev/null 2>&1 && return 0
  ping -c 1 -W 3 -I "$I" "$1" > /dev/null 2>&1 && return 0
  k=0
  while [ "$k" -lt 3 ]; do
    case $(ip neigh show dev "$I" to "$1" 2>/dev/null) in *REACHABLE*|*PERMANENT*|*NOARP*) return 0;; *FAILED*|*INCOMPLETE*|'') return 1;; esac
    sleep "${R36_NEIGH:-2}"; k=$((k + 1))
  done
  return 1
}
joined() {
  linked || return 1
  ip -4 addr show dev "$I" 2>/dev/null | grep -q 'inet ' || return 1
  g=$(ip -4 route show default dev "$I" 2>/dev/null | awk '{ print $3; exit }'); [ -n "$g" ] || return 1
  answers "$g"
}
is_joined() { systemctl --no-block stop "$J" > /dev/null 2>&1; [ -x "$LIB/wifi-5g.sh" ] && "$LIB/wifi-5g.sh" "$I" CONNECTED; return 0; }
is_lost() { on && systemctl --no-block start "$J" > /dev/null 2>&1; return 0; }

case $E in
  trim) [ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 262144 ] && tail -n 800 "$LOG" > "$LOG.new" && mv "$LOG.new" "$LOG"; exit 0 ;;
  CONNECTED) is_joined; exit 0 ;;
  DISCONNECTED) is_lost; exit 0 ;;
  start) if linked; then is_joined; else is_lost; fi; exit 0 ;;
  check)
    on || exit 0; blocked && exit 0
    there && ! saved && exit 0
    joined && exit 0
    systemctl is-active --quiet "$J" && exit 0
    say "the five-minute look found no network"; systemctl --no-block start "$J" > /dev/null 2>&1; exit 0 ;;
  recover) ;;
  *) exit 0 ;;
esac

lost=0; n=0
back() { say "back on the network after $lost s ($1)"; exit 0; }
wait_back() {   # wait_back <seconds>: true as soon as the network is back; the job ends when Wi-Fi is no longer ours to mend
  t=0
  while [ "$t" -lt "$1" ]; do
    on || exit 0; blocked && exit 0
    joined && return 0
    [ -n "$MAX" ] && [ "$lost" -ge "$MAX" ] && exit 0
    sleep "$TICK"; t=$((t + NAP)); lost=$((lost + NAP))
  done
  return 1
}
on || exit 0
wait_back 30 && exit 0
there && ! saved && exit 0
say "the network is lost, joining again"
while :; do
  ip link set "$I" up 2>/dev/null
  for id in $(wpa list_networks | awk -F'\t' 'NR > 1 && $4 ~ /TEMP-DISABLED/ { print $1 }'); do wpa enable_network "$id" > /dev/null; done
  wpa reassociate > /dev/null
  wait_back 30 && back "joined again"
  say "still lost, asking for the address again"; dhcpcd -n "$I" > /dev/null 2>&1; wpa reassociate > /dev/null
  wait_back 60 && back "the address asked for again"
  while game; do wait_back 15 && back "by itself, in a game"; done
  say "still lost, starting Wi-Fi again"; systemctl try-restart "$U" > /dev/null 2>&1
  wait_back 120 && back "Wi-Fi started again"
  while game; do wait_back 15 && back "by itself, in a game"; done
  on || exit 0
  say "still lost, the radio off and on"; ip link set "$I" down; sleep "${R36_OFF:-2}"; ip link set "$I" up
  [ -x "$LIB/wifi-reset.sh" ] && "$LIB/wifi-reset.sh" "$I" > /dev/null 2>&1
  wpa reassociate > /dev/null
  wait_back 60 && back "the radio off and on"
  n=$((n + 1)); case $n in 1) r=60;; 2) r=120;; 3) r=300;; *) r=600;; esac
  say "not back after round $n, next round in $r s"
  wait_back "$r" && back "by itself"
done
