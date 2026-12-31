#!/bin/bash
# Checked-against: test-switch-off.sh (our units under a real systemd in a container), the runtime's net/nearby.sh, r36-wifi@.service and since 30 Dec 2026 its three companions (r36-dhcp@, r36-wifi-events@, r36-wifi-check@.timer), the job r36-wifi-recover@ and wifi-keep.sh. 29 Dec 2026. (That every device has the programs the script calls: build/check-programs.py, for every update and card)
# PLAYING NEARBY WITH NO ROUTER ALWAYS GIVES THE HOME WI-FI BACK. The runtime's own net/nearby.sh and our own r36-wifi@.service under a real systemd (Debian trixie's, as on the console), with stand-ins for the radio's programs only: it says nothing
# about a real radio. The first script (15 Dec) ended the home Wi-Fi and nothing on a console started it again, and it joined with programs no console has; it was never in a card, so nobody met it.
#   R36_RT=<ultra-run> bash test-nearby.sh     needs docker. SYSD as in test-switch-off.sh. NEARBY=<another nearby.sh> tries that one
set -u; H=$(cd "$(dirname "$0")" && pwd); O=$H/overlay; S=${SYSD:-$HOME/r36os-build/sysd}; N=${NEARBY:-${R36_RT:?the runtime}/net/nearby.sh}; W=$(mktemp -d); mkdir $W/bin $W/out; chmod 777 $W/out
[ -x $S/usr/bin/systemctl ] || { echo "FAIL no systemd to test with (test-switch-off.sh makes it)"; exit 1; }
fake() { printf '#!/bin/sh\necho "%s $*" >> /run/fake/calls\n%s\n' "$1" "$2" > $W/bin/$1; chmod 755 $W/bin/$1; }
# (30 Dec 2026: the stand-ins answer what wifi-keep.sh asks too: an address, a router, the kernel's table; dhcpcd -n and ping come back at once)
fake ip 'case "$*" in *"addr show"*) echo "    inet 192.0.2.50/24 scope global wlan0";; *"route show"*) echo "default via 192.0.2.1 proto dhcp";; *"neigh show"*) echo "192.0.2.1 lladdr 02:00:00:00:00:01 REACHABLE";; esac'
fake dhcpcd 'case " $* " in *" -n "*) exit 0;; esac; exec sleep 99999'; fake dnsmasq 'exec sleep 99999'; fake ping 'exit 0'; fake rfkill ''; fake pgrep 'exit 1'
fake iw 'case "$*" in list) [ -e /run/fake/no-ap ] || printf "\tSupported interface modes:\n\t\t * managed\n\t\t * AP\n\tBand 1:\n";; *scan) printf "BSS\n\tSSID: R36-NOVA\n\tSSID: Home\n\tSSID: R36-NOVA\n";; *"station dump") [ ! -e /run/fake/friend ] || echo "Station 02:00:00:00:00:01 (on wlan0)";; esac'
fake hostapd 'sleep 99999 & echo $! > "$3"'
# (the Wi-Fi unit's own wpa_supplicant stays in the foreground, as the unit starts it since 30 Dec 2026; nearby's own, with -B, goes to the back and leaves its number)
fake wpa_supplicant 'b=; while [ $# -gt 0 ]; do case $1 in -c) c=$2;; -P) p=$2;; -B) b=1;; esac; shift; done; cp "$c" /run/fake/on; mkdir -p /run/wpa_supplicant; : > /run/wpa_supplicant/wlan0; [ -n "$b" ] || exec sleep 99999; sleep 99999 & echo $! > "$p"'
fake wpa_cli 'case " $* " in *" -a "*) exec sleep 99999;; *" ping "*) echo PONG; exit 0;; *" list_networks "*) printf "network id / ssid / bssid / flags\n0\tHome\tany\t[CURRENT]\n"; exit 0;; esac; [ ! -e /run/fake/away ] && ! grep -q r36play0000 /run/fake/on && echo wpa_state=COMPLETED || echo wpa_state=SCANNING'
# (the Wi-Fi unit and all that starts and stops with it, as they are on a card, but for the places of the programs: /usr is not ours to write in the container. The listener waits for a real socket on a console; the stand-in can only leave a file)
for u in r36-wifi@.service r36-dhcp@.service r36-wifi-events@.service r36-wifi-check@.service r36-wifi-check@.timer r36-wifi-recover@.service; do sed 's#/usr/sbin/#/run/bin/#g; s#/usr/local/lib/r36/#/run/lib/#g; s#\[ -S /run/wpa_supplicant/#[ -e /run/wpa_supplicant/#; /^BindsTo=/d; /^After=sys-subsystem/d' "$O/etc/systemd/system/$u" > "$W/$u"; done
cp "$O/usr/local/lib/r36/wifi-keep.sh" $W/wifi-keep.sh; cp $N $W/nearby.sh; chmod 644 $W/nearby.sh   # (644: as patch-image.sh puts it on a card)
printf '[Unit]\nWants=r36-wifi@wlan0.service t.service\n' > $W/t.target; printf '[Service]\nType=oneshot\nEnvironment=HOME=/root\nExecStart=/bin/bash /t/in.sh\n' > $W/t.service
cat > $W/in.sh <<'X'
exec > /out/result 2> /out/err; say() { [ "$1" = 0 ] && echo "ok   $2" || echo "FAIL $2"; }; J=r36-wifi@wlan0.service; n() { sh /opt/r36/net/nearby.sh "$@"; }
# (home: the service is on, and the network it is on is the saved one)
home() { systemctl is-active --quiet $J && ! systemctl is-active --quiet r36-nearby.service && grep -q Home /run/fake/on; }; near() { systemctl is-active --quiet r36-nearby.service && ! systemctl is-active --quiet $J; }
back() { local t0=$(date +%s%N); while ! home; do sleep .05; [ $(( ($(date +%s%N) - t0) / 1000000000 )) -lt ${1:-20} ] || { echo never; return 1; }; done; echo "$(( ($(date +%s%N) - t0) / 1000000 )) ms"; }
# (30 Dec 2026) what starts and stops with the Wi-Fi unit: its address, its listener for "joined" and "lost", its five-minute look. with: all three run (they come a moment after it). without: none of them, and the job that brings the network back does not run
C='r36-dhcp@wlan0.service r36-wifi-events@wlan0.service r36-wifi-check@wlan0.timer'; R=r36-wifi-recover@wlan0.service
with() { local i=0; while [ $i -lt 100 ]; do systemctl is-active --quiet $C && return 0; sleep .1; i=$((i + 1)); done; return 1; }
without() { local u; for u in $C $R; do ! systemctl is-active --quiet $u || return 1; done; }
back > /dev/null; say $? "the home Wi-Fi is on"; sum=$(sha256sum < /var/lib/r36/wpa.conf)
with; say $? "with it: its address, its listener and its five-minute look"
[ "$(n scan)" = R36-NOVA ]; say $? "it finds a console close by, once, and no other network"
o=$(n start NOVA 4821); [ "$o" = "R36-NOVA 4821 r36play4821" ] && near; say $? "start: the small network is up, the home Wi-Fi waits ($o)"
without; say $? "and so do its address, its listener and its look: none of them runs, and nothing tries to bring the home Wi-Fi back meanwhile"
[ "$(stat -c %a /run/r36-nearby/hostapd.conf)" = 600 ]; say $? "its code is for the system only"
n stop; r=$(back); say $? "stop: the home Wi-Fi is back after $r"
with; say $? "and the three are back with it"
n start NOVA 4821 > /dev/null; near && systemctl kill -s KILL r36-nearby.service; r=$(back); say $? "KILLED HARD while it is open: back after $r"
n start NOVA 4821 > /dev/null; near && kill -9 $(cat /run/r36-nearby/hostapd.pid); r=$(back); say $? "the network's own program dies: back after $r"
n start NOVA 4821 > /dev/null; near; systemd-run --quiet --collect --unit=wifi-back --on-active=2 --timer-property=AccuracySec=100ms systemctl start $J; r=$(back); say $? "the safety timer alone (2 s here), nothing else asked: back after $r"
n start NOVA 4821 > /dev/null; near; a=$?; r=$(back 40); b=$?; say $((a + b)) "nobody comes for 90 looks: it ends by itself, back after $r"
n join R36-NOVA 4821; near && grep -q R36-NOVA /run/fake/on; say $? "join: on the other console's network"; : > /run/fake/away; r=$(back 30); a=$?; rm -f /run/fake/away; say $a "the other console goes away (6 looks): back after $r"
n join R36-NOVA 4821; near && n stop; r=$(back); say $? "leave: back after $r"
n join R36-NOVA 0000; a=$?; r=$(back); b=$?; [ $a = 1 ] && [ $b = 0 ]; say $? "a wrong code: said so, and back after $r"
n join 'R36-X"' 4821; [ $? = 2 ] && home; say $? "a name with a quote mark in it is not taken"
p=$(systemctl show $J -p MainPID --value); : > /run/fake/no-ap; n start; a=$?; [ $a = 3 ] && [ "$p" = "$(systemctl show $J -p MainPID --value)" ]; say $? "a radio that cannot make a network: said so (3), the home Wi-Fi was never touched"; rm -f /run/fake/no-ap
[ "$sum" = "$(sha256sum < /var/lib/r36/wpa.conf)" ]; say $? "the saved networks are the same file, byte for byte"
with; a=$?; ! systemctl is-failed --quiet $R $C; b=$?; ! grep -qs 'r36: ' /var/lib/r36/wifi-log.txt; c=$?; say $((a + b + c)) "at the end the three run, none of the five has failed, and the job never had to act ($(grep -cs 'r36: ' /var/lib/r36/wifi-log.txt) lines of its own in the Wi-Fi log)"
grep -q "wpa_supplicant.*r36-nearby/join.conf" /run/fake/calls && grep -q 'wpa_cli -i wlan0 -a /run/lib/wifi-keep.sh' /run/fake/calls; say $? "(the stand-ins were really asked, the listener among them)"; echo end; systemctl --no-block poweroff
X
timeout 240 docker run --rm --cgroupns=private --cap-add SYS_ADMIN --cap-add SYS_BOOT --security-opt seccomp=unconfined --security-opt apparmor=unconfined --tmpfs /run:exec --tmpfs /tmp --tmpfs /var/lib/r36 --tmpfs /opt -e container=docker \
  -v $S/usr:/usr:ro -v $S/etc:/etc -v $S/var/lib/systemd:/var/lib/systemd:ro -v $W/out:/out -v $W:/t:ro debian:trixie sh -c "mount -o remount,rw /sys/fs/cgroup; mkdir -p /run/systemd/system /run/systemd/system.conf.d /run/bin /run/lib /run/fake /opt/r36/net; cp /t/bin/* /run/bin/; cp /t/nearby.sh /opt/r36/net/; cp /t/wifi-keep.sh /run/lib/; chmod 755 /run/lib/wifi-keep.sh; : > /run/r36-menu-up
    printf 'ctrl_interface=DIR=/run/wpa_supplicant GROUP=root\nupdate_config=1\nnetwork={\n ssid=\"Home\"\n}\n' > /var/lib/r36/wpa.conf; cp '/t/r36-wifi@.service' '/t/r36-dhcp@.service' '/t/r36-wifi-events@.service' '/t/r36-wifi-check@.service' '/t/r36-wifi-check@.timer' '/t/r36-wifi-recover@.service' /t/t.target /t/t.service /run/systemd/system/
    printf '[Manager]\nDefaultEnvironment=PATH=/run/bin:/usr/sbin:/usr/bin NEARBY_IF=wlan0 NEARBY_TICK=.1\n' > /run/systemd/system.conf.d/t.conf; exec /usr/lib/systemd/systemd --unit=t.target" > $W/log 2>&1
cat $W/out/result 2>/dev/null; if [ -z "$miss" ] && grep -qx end $W/out/result 2>/dev/null && ! grep -q '^FAIL' $W/out/result && ! grep -v '^ *#' $N | grep -qwE 'nmcli|dhclient|udhcpc'; then echo "nearby play: passed"; else echo "nearby play: FAILED (kept in $W)"; tail -5 $W/out/err $W/log 2>/dev/null; exit 1; fi
