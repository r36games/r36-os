#!/bin/sh
# Checked-against: overlay/usr/local/lib/r36/wifi-keep.sh (every program it calls is a pretend one here that writes down what it was asked),
# devices/rpi4/test-wifi-5g.sh (the same way of testing). 30 Dec 2026, with the cases
# of a router that answers no ping (ip neigh is a pretend program too).
#   sh test-wifi-keep.sh [path of wifi-keep.sh]     one line a case, then "ALL PASSED" or "FAILED n". No radio is touched, nothing is waited for.
#   Its pretend programs and notes lie in a folder under the system's temp place: taken away one by one when all passed, left there (it says where) when not.
K=${1:-$(dirname "$0")/overlay/usr/local/lib/r36/wifi-keep.sh}; T=$(mktemp -d); B=$T/bin; mkdir -p "$B" "$T/lib"; bad=0; export T
cat > "$B/wpa_cli" <<'EOF'
#!/bin/sh
shift 2; echo "wpa $*" >> "$T/calls"
case "$1" in
  ping) [ -e "$T/wpa-away" ] || echo PONG;;
  status) echo "wpa_state=$(cat "$T/state")";;
  list_networks) printf 'network id / ssid / bssid / flags\n'; cat "$T/nets";;
  reassociate) [ -e "$T/heal-on-join" ] && echo COMPLETED > "$T/state";;
esac
exit 0
EOF
cat > "$B/systemctl" <<'EOF'
#!/bin/sh
echo "systemctl $*" >> "$T/calls"
case "$*" in
  *is-active*recover*) [ -e "$T/job-runs" ];;
  *is-active*) cat "$T/unit";;
  *try-restart*) [ -e "$T/heal-on-restart" ] && echo COMPLETED > "$T/state";;
esac
EOF
cat > "$B/ip" <<'EOF'
#!/bin/sh
echo "ip $*" >> "$T/calls"
case "$*" in
  *"addr show"*) [ -e "$T/no-address" ] || echo "    inet 192.0.2.31/24 scope global wlan0";;
  *"route show"*) echo "default via 192.0.2.1 proto dhcp";;
  *"neigh show"*) [ ! -e "$T/neigh" ] || cat "$T/neigh";;
esac
EOF
printf '#!/bin/sh\necho "ping $*" >> "$T/calls"\n[ ! -e "$T/router-silent" ]\n' > "$B/ping"
printf '#!/bin/sh\n[ -e "$T/switched-off" ] && printf "0: phy0: Wireless LAN\\n\\tSoft blocked: yes\\n"\nexit 0\n' > "$B/rfkill"
printf '#!/bin/sh\necho "dhcpcd $*" >> "$T/calls"\n' > "$B/dhcpcd"
printf '#!/bin/sh\ncase "$*" in *_home*) [ ! -e "$T/game" ];; *) exit 0;; esac\n' > "$B/pgrep"
printf '#!/bin/sh\necho "5g $*" >> "$T/calls"\n' > "$T/lib/wifi-5g.sh"
chmod +x "$B"/* "$T/lib/wifi-5g.sh"
fresh() {   # a healthy console on its menu: joined, an address, a router that answers, one saved network, Wi-Fi on
  for f in wpa-away heal-on-join heal-on-restart no-address router-silent switched-off game job-runs neigh; do [ -e "$T/$f" ] && unlink "$T/$f"; done
  echo COMPLETED > "$T/state"; echo active > "$T/unit"; printf '0\thome\tany\t[CURRENT]\n' > "$T/nets"; : > "$T/log"
}
run() {   # run <what> [most seconds lost]
  : > "$T/calls"; : > "$T/kmsg"
  PATH=$B:$PATH R36_LIB=$T/lib R36_WIFI_LOG=$T/log R36_KMSG=$T/kmsg R36_TICK=0 R36_OFF=0 R36_NEIGH=0 R36_MAX=${2:-} sh "$K" wlan0 "$1"
}
count() { grep -c -- "$1" "$T/calls"; }
check() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: wanted $3, got $2"; bad=$((bad + 1)); fi; }
lose() { fresh; echo DISCONNECTED > "$T/state"; }

echo "-- the signals"
fresh; run CONNECTED
check "joined: the job is stopped, and the device's own 5 GHz step is run" "$(count 'systemctl --no-block stop r36-wifi-recover@wlan0.service')-$(count '5g wlan0 CONNECTED')" 1-1
lose; run DISCONNECTED
check "lost: the job is started" "$(count 'systemctl --no-block start r36-wifi-recover@wlan0.service')" 1
lose; echo inactive > "$T/unit"; run DISCONNECTED
check "lost while Wi-Fi is switched off or taken for nearby: nothing" "$(count 'start r36-wifi-recover')" 0
fresh; run start
check "the listener starts on a joined radio: as joined" "$(count 'stop r36-wifi-recover')-$(count '5g wlan0')" 1-1
lose; run start
check "the listener starts on a lost radio: as lost" "$(count 'start r36-wifi-recover')" 1

echo "-- the five-minute look"
fresh; run check
check "all well: nothing is done or said" "$(count 'start r36-wifi-recover')-$(wc -l < "$T/log" | tr -d ' ')" 0-0
fresh; : > "$T/router-silent"; run check
check "joined but the router does not answer: the job starts, and it is said" "$(count 'start r36-wifi-recover')-$(grep -c 'five-minute look found no network' "$T/log")" 1-1
fresh; : > "$T/router-silent"; echo '192.0.2.1 lladdr 02:00:00:00:00:01 REACHABLE' > "$T/neigh"; run check
check "a router that answers no ping but answers 'who has this address': all well, nothing is done or said" "$(count 'start r36-wifi-recover')-$(wc -l < "$T/log" | tr -d ' ')" 0-0
fresh; : > "$T/router-silent"; echo '192.0.2.1  FAILED' > "$T/neigh"; run check
check "no ping and no answer to 'who has this address': the job starts" "$(count 'start r36-wifi-recover')" 1
fresh; : > "$T/router-silent"; echo '192.0.2.1 lladdr 02:00:00:00:00:01 DELAY' > "$T/neigh"; run check
check "an entry that stays in doubt is looked at three times, then counts as silent" "$(count 'start r36-wifi-recover')-$(count 'neigh show')" 1-3
fresh; : > "$T/no-address"; run check
check "joined but no address: the job starts" "$(count 'start r36-wifi-recover')" 1
lose; : > "$T/job-runs"; run check
check "the job runs already: not started twice" "$(count 'start r36-wifi-recover')" 0
lose; echo inactive > "$T/unit"; run check
check "Wi-Fi switched off: nothing" "$(count 'start r36-wifi-recover')" 0
lose; : > "$T/switched-off"; run check
check "the radio blocked: nothing" "$(count 'start r36-wifi-recover')" 0
lose; : > "$T/nets"; run check
check "no network saved: nothing" "$(count 'start r36-wifi-recover')" 0

echo "-- the job"
lose; run recover 25
check "the first 30 s: patience, nothing done, nothing said" "$(count 'reassociate\|dhcpcd\|restart\|link set')-$(wc -l < "$T/log" | tr -d ' ')" 0-0
lose; run recover 30
check "after 30 s: it joins again, once" "$(count 'wpa reassociate')-$(count 'dhcpcd\|restart\|link set wlan0 down')" 1-0
lose; printf '0\thome\tany\t[TEMP-DISABLED]\n1\told\tany\t[DISABLED]\n2\tshop\tany\t\n' > "$T/nets"; run recover 30
check "a network set aside for a while is switched back on, one the person switched off is not" "$(count 'wpa enable_network 0')-$(count 'wpa enable_network 1')" 1-0
lose; run recover 60
check "30 s later: the address is asked for again" "$(count 'dhcpcd -n wlan0')-$(count 'restart')" 1-0
lose; run recover 120
check "60 s later: the Wi-Fi service is started again" "$(count 'systemctl try-restart r36-wifi@wlan0.service')-$(count 'link set wlan0 down')" 1-0
lose; run recover 240
check "120 s later: the radio off and on" "$(count 'ip link set wlan0 down')" 1
lose; run recover 300
check "a round that did not help is said, with its rest" "$(grep -c 'not back after round 1, next round in 60 s' "$T/log")" 1
lose; run recover 3600
check "a whole hour lost: at most six service starts (the unit allows twelve)" "$([ "$(count 'try-restart')" -le 6 ] && echo few || count 'try-restart')" few
lose; : > "$T/heal-on-join"; run recover 3600
check "back after the first step: said once, nothing harder done" "$(grep -c 'back on the network after 30 s (joined again)' "$T/log")-$(count 'dhcpcd\|restart\|link set wlan0 down')" 1-0
lose; : > "$T/heal-on-restart"; run recover 3600
check "back after the service was started again: said, and the radio is left alone" "$(grep -c 'back on the network after 120 s (Wi-Fi started again)' "$T/log")-$(count 'link set wlan0 down')" 1-0
lose; : > "$T/game"; run recover 900
check "while a game plays: joining and the address, but no restart and no radio reset" "$(count 'dhcpcd -n wlan0')-$(count 'restart\|link set wlan0 down')" 1-0
lose; echo inactive > "$T/unit"; run recover 3600
check "Wi-Fi switched off or taken for nearby: the job ends at once" "$(count 'reassociate\|dhcpcd\|restart\|link set')" 0
lose; : > "$T/nets"; run recover 3600
check "no network saved: the job ends after its patience" "$(count 'reassociate\|dhcpcd\|restart\|link set')" 0
lose; : > "$T/nets"; : > "$T/wpa-away"; run recover 60
check "wpa_supplicant not answering is not 'no network saved': the job goes on" "$(count 'dhcpcd -n wlan0')" 1
fresh; run recover 3600
check "started although all is well: it ends without a word" "$(count 'reassociate')-$(wc -l < "$T/log" | tr -d ' ')" 0-0
fresh; : > "$T/router-silent"; echo '192.0.2.1 lladdr 02:00:00:00:00:01 REACHABLE' > "$T/neigh"; run recover 3600
check "started on a router that answers no ping: it ends without a word, the radio is never touched" "$(count 'reassociate\|dhcpcd\|restart\|link set')-$(wc -l < "$T/log" | tr -d ' ')" 0-0

echo "-- the log"
fresh; i=0; while [ $i -lt 6000 ]; do echo "1798560000.000000: wlan0: CTRL-EVENT-SOMETHING number $i"; i=$((i + 1)); done > "$T/log"; run trim
check "over 256 KB: cut to its last 800 lines" "$(wc -l < "$T/log" | tr -d ' ')-$(tail -n 1 "$T/log" | sed 's/.* //')" 800-5999
fresh; echo "one line" > "$T/log"; run trim
check "a small log is left alone" "$(cat "$T/log")" "one line"

if [ "$bad" != 0 ]; then echo "(the pretend programs and notes stay in $T)"; echo "FAILED $bad"; exit 1; fi
for f in bin/wpa_cli bin/systemctl bin/ip bin/ping bin/rfkill bin/dhcpcd bin/pgrep lib/wifi-5g.sh state unit nets log log.new calls kmsg neigh wpa-away heal-on-join heal-on-restart no-address router-silent switched-off game job-runs; do
  [ ! -e "$T/$f" ] || unlink "$T/$f"; done; rmdir "$T/bin" "$T/lib" "$T" 2>/dev/null || echo "(something is left in $T)"
echo "ALL PASSED"
