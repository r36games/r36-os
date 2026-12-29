#!/bin/bash
# Checked-against: test-switch-off.sh (our units under a real systemd in a container), the runtime's net/nearby.sh, r36-wifi@.service, console-programs.txt. 29 Dec 2026.
# PLAYING NEARBY WITH NO ROUTER ALWAYS GIVES THE HOME WI-FI BACK. The runtime's own net/nearby.sh and our own r36-wifi@.service under a real systemd (Debian trixie's, as on the console), with stand-ins for the radio's programs only: it says nothing
# about a real radio. The first script (15 Dec) ended the home Wi-Fi and nothing on a console started it again, and it joined with programs no console has; it was never in a card, so nobody met it.
#   R36_RT=<ultra-run> bash test-nearby.sh     needs docker. SYSD as in test-switch-off.sh. NEARBY=<another nearby.sh> tries that one
set -u; H=$(cd "$(dirname "$0")" && pwd); O=$H/overlay; S=${SYSD:-$HOME/r36os-build/sysd}; N=${NEARBY:-${R36_RT:?the runtime}/net/nearby.sh}; W=$(mktemp -d); mkdir $W/bin $W/out; chmod 777 $W/out
[ -x $S/usr/bin/systemctl ] || { echo "FAIL no systemd to test with (test-switch-off.sh makes it)"; exit 1; }
# every program the script calls is one the consoles have
miss=; for p in systemctl systemd-run hostapd dnsmasq iw ip dhcpcd wpa_supplicant wpa_cli readlink shuf sed grep sort tr; do grep -qx "$p" $H/console-programs.txt || miss="$miss $p"; done; [ -z "$miss" ] && echo "ok   the consoles have every program it calls" || echo "FAIL not on the consoles:$miss"
for p in nmcli dhclient udhcpc; do grep -v '^ *#' $N | grep -qw $p && echo "FAIL it calls $p, which no console has"; done
fake() { printf '#!/bin/sh\necho "%s $*" >> /run/fake/calls\n%s\n' "$1" "$2" > $W/bin/$1; chmod 755 $W/bin/$1; }
fake ip ''; fake dhcpcd 'exec sleep 99999'; fake dnsmasq 'exec sleep 99999'
fake iw 'case "$*" in list) [ -e /run/fake/no-ap ] || printf "\tSupported interface modes:\n\t\t * managed\n\t\t * AP\n\tBand 1:\n";; *scan) printf "BSS\n\tSSID: R36-NOVA\n\tSSID: Home\n\tSSID: R36-NOVA\n";; *"station dump") [ ! -e /run/fake/friend ] || echo "Station 02:00:00:00:00:01 (on wlan0)";; esac'
fake hostapd 'sleep 99999 & echo $! > "$3"'
fake wpa_supplicant 'while [ $# -gt 0 ]; do case $1 in -c) c=$2;; -P) p=$2;; esac; shift; done; cp "$c" /run/fake/on; sleep 99999 & echo $! > "$p"'
fake wpa_cli '[ ! -e /run/fake/away ] && ! grep -q r36play0000 /run/fake/on && echo wpa_state=COMPLETED || echo wpa_state=SCANNING'
sed 's#/usr/sbin/#/run/bin/#g; /^BindsTo=/d; /^After=sys-subsystem/d' "$O/etc/systemd/system/r36-wifi@.service" > "$W/r36-wifi@.service"; cp $N $W/nearby.sh; chmod 644 $W/nearby.sh   # (644: as patch-image.sh puts it on a card)
printf '[Unit]\nWants=r36-wifi@wlan0.service t.service\n' > $W/t.target; printf '[Service]\nType=oneshot\nEnvironment=HOME=/root\nExecStart=/bin/bash /t/in.sh\n' > $W/t.service
cat > $W/in.sh <<'X'
exec > /out/result 2> /out/err; say() { [ "$1" = 0 ] && echo "ok   $2" || echo "FAIL $2"; }; J=r36-wifi@wlan0.service; n() { sh /opt/r36/net/nearby.sh "$@"; }
# (home: the service is on, and the network it is on is the saved one)
home() { systemctl is-active --quiet $J && ! systemctl is-active --quiet r36-nearby.service && grep -q Home /run/fake/on; }; near() { systemctl is-active --quiet r36-nearby.service && ! systemctl is-active --quiet $J; }
back() { local t0=$(date +%s%N); while ! home; do sleep .05; [ $(( ($(date +%s%N) - t0) / 1000000000 )) -lt ${1:-20} ] || { echo never; return 1; }; done; echo "$(( ($(date +%s%N) - t0) / 1000000 )) ms"; }
back > /dev/null; say $? "the home Wi-Fi is on"; sum=$(sha256sum < /var/lib/r36/wpa.conf)
[ "$(n scan)" = R36-NOVA ]; say $? "it finds a console close by, once, and no other network"
o=$(n start NOVA 4821); [ "$o" = "R36-NOVA 4821 r36play4821" ] && near; say $? "start: the small network is up, the home Wi-Fi waits ($o)"
[ "$(stat -c %a /run/r36-nearby/hostapd.conf)" = 600 ]; say $? "its code is for the system only"
n stop; r=$(back); say $? "stop: the home Wi-Fi is back after $r"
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
grep -q "wpa_supplicant.*r36-nearby/join.conf" /run/fake/calls; say $? "(the stand-ins were really asked)"; echo end; systemctl --no-block poweroff
X
timeout 240 docker run --rm --cgroupns=private --cap-add SYS_ADMIN --cap-add SYS_BOOT --security-opt seccomp=unconfined --security-opt apparmor=unconfined --tmpfs /run:exec --tmpfs /tmp --tmpfs /var/lib/r36 --tmpfs /opt -e container=docker \
  -v $S/usr:/usr:ro -v $S/etc:/etc -v $S/var/lib/systemd:/var/lib/systemd:ro -v $W/out:/out -v $W:/t:ro debian:trixie sh -c "mount -o remount,rw /sys/fs/cgroup; mkdir -p /run/systemd/system /run/systemd/system.conf.d /run/bin /run/fake /opt/r36/net; cp /t/bin/* /run/bin/; cp /t/nearby.sh /opt/r36/net/; : > /run/r36-menu-up
    printf 'ctrl_interface=DIR=/run/wpa_supplicant GROUP=root\nupdate_config=1\nnetwork={\n ssid=\"Home\"\n}\n' > /var/lib/r36/wpa.conf; cp '/t/r36-wifi@.service' /t/t.target /t/t.service /run/systemd/system/
    printf '[Manager]\nDefaultEnvironment=PATH=/run/bin:/usr/sbin:/usr/bin NEARBY_IF=wlan0 NEARBY_TICK=.1\n' > /run/systemd/system.conf.d/t.conf; exec /usr/lib/systemd/systemd --unit=t.target" > $W/log 2>&1
cat $W/out/result 2>/dev/null; if [ -z "$miss" ] && grep -qx end $W/out/result 2>/dev/null && ! grep -q '^FAIL' $W/out/result && ! grep -v '^ *#' $N | grep -qwE 'nmcli|dhclient|udhcpc'; then echo "nearby play: passed"; else echo "nearby play: FAILED (kept in $W)"; tail -5 $W/out/err $W/log 2>/dev/null; exit 1; fi
