#!/bin/sh
# Checked-against: qemu-boot.sh CHECK=1 (writes this and services-known.txt into a COPY of the card and runs it in the emulator; never on a card), our units in overlay/ and devices/*/overlay, needs-gate.py (the same question asked of the files, before the build). 29 Dec 2026.
# EVERY SERVICE OF OURS IS STARTED ONCE ON THE BUILT CARD, and one that stops, starts again, or complains and lives on is a no. nearby.sh, device-art/ and the key were missing on every card since 15 December: the programs that wanted them went on without a word.
# Prints "QEMU-CHECK PASS|FAIL ..." lines. K=<services-known.txt>: what an emulator cannot have, by service, with the reason.   sh services-check.sh [K]
K=${1:-/usr/local/lib/r36/services-known.txt}; no() { echo "QEMU-CHECK FAIL $*"; }; yes() { echo "QEMU-CHECK PASS $*"; }
hush() { sed -n "s/^hush  *$1  *//p; s/^hush  *any  *//p" "$K" | sed 's/  *#.*//' | grep . ; }
word() { sed -n "s/^$1  *$2  *//p" "$K" | head -1; }
BAD='Traceback|[A-Za-z]Error\b|ENOENT|No such file|[Nn]ot found|cannot (open|find|access|stat|execute)|Cannot find|Permission denied|Exec format|Failed (to|at)|status=[1-9][0-9]*/|[Mm]issing|core.?dump|Segmentation'
# (what a service said, less what the emulator cannot have; one line of it, cut short)
said() { h=$(hush "$1" | tr '\n' '|' | sed 's/|$//'); grep -aE "$BAD" | { if [ -n "$h" ]; then grep -avE "$h"; else cat; fi; } | head -1 | cut -c1-200; }
n=0; for f in /etc/systemd/system/r36-*.service /etc/systemd/system/ultra-*.service /etc/systemd/system/r36-*.socket; do [ -f "$f" ] || continue; u=${f##*/}; case $u in *@.service|r36-qemu-check.service) continue;; esac; n=$((n + 1))
  # every file its start lines name is there
  for p in $(grep -E '^Exec[A-Za-z]*=' "$f" | grep -oE '/(opt|usr|etc)/[A-Za-z0-9_.@+/-]+[A-Za-z0-9_]' | sort -u); do [ -e "$p" ] || { h=$(hush "$u" | grep -xF "$p"); [ -n "$h" ] || no "$u: $p is not on the card"; }; done
  w=$(word skip "$u"); [ -z "$w" ] || { yes "$u: not started here: $w"; continue; }
  # (started at its own time already, or now)
  [ -n "$(systemctl show "$u" -p ActiveEnterTimestampMonotonic -p ExecMainStartTimestampMonotonic --value | grep -v '^0*$')" ] || timeout 40 systemctl start "$u" 2>/dev/null
  ActiveState= Result= NRestarts= ConditionResult= Restart=; eval "$(systemctl show "$u" -p ActiveState -p Result -p NRestarts -p ConditionResult -p Restart | sed "s/=\(.*\)/='\1'/")"; e=
  [ "${ConditionResult:-yes}" = yes ] || { yes "$u: asleep, its own condition says so"; continue; }
  [ "$ActiveState" != failed ] && [ "${Result:-success}" = success ] || e="$e ended badly ($ActiveState, $Result);"
  [ "${NRestarts:-0}" = 0 ] || e="$e started again $NRestarts times;"
  [ "${Restart:-no}" != always ] || [ "$ActiveState" = active ] || e="$e is not running ($ActiveState);"
  s=$(journalctl -b -u "$u" -o cat --no-pager 2>/dev/null | said "$u"); [ -z "$s" ] || e="$e says: $s"
  if [ -n "$e" ]; then no "$u:$e"; else yes "$u: started once, no complaint"; fi; done
[ $n -ge 20 ] && yes "services looked at: $n" || no "only $n services of ours found"
# the menu, the store and the games write into this log, not into the journal
s=$(cat /opt/r36/log.txt 2>/dev/null | said log); [ -z "$s" ] && yes "the player's log has no complaint" || no "the player's log says: $s"
# every port that waits for a call stands in the list with its reason (door PORT here|home|cable why): "here" is answered inside the console only, "cable" on the computer's cable only. udp: one that a program took at random for its own questions is no door
R=$(cut -f1 /proc/sys/net/ipv4/ip_local_port_range 2>/dev/null); R=${R:-32768}
for l in $({ sed 's/^/tcp /' /proc/net/tcp; sed 's/^/tcp /' /proc/net/tcp6; } 2>/dev/null | awk '$5 == "0A" {print $1 "/" $3}' | sort -u) $({ sed 's/^/udp /' /proc/net/udp; sed 's/^/udp /' /proc/net/udp6; } 2>/dev/null | awk '$5 == "07" {print $1 "/" $3}' | sort -u); do t=${l%%/*}; l=${l#*/}; a=${l%:*}; p=$(printf %d "0x${l##*:}"); w=$(word door "$t$p")
  case $a in ??????7F|0000000000000000FFFF0000??????7F|00000000000000000000000001000000) i=here;; *) i=home;; esac
  if [ -z "$w" ]; then if [ $t = udp ] && [ "$p" -ge "$R" ]; then yes "port $t $p: a program's own question"; else no "port $t $p is open ($i) and stands in no list"; fi
  elif [ $i = home ] && [ "${w%% *}" = here ]; then no "port $t $p can be reached from the home network"; else yes "port $t $p: $w"; fi; done
# the one that gives addresses out listens on the computer's cable and nowhere else, whatever address it is bound to
f=/etc/r36/link-dnsmasq.conf; o=$(grep -E '^(interface|listen-address)=' $f 2>/dev/null | sort | tr '\n' ' '); [ "$o" = 'interface=usb0 interface=usb1 ' ] && grep -qx bind-dynamic $f && grep -qx port=0 $f && [ -z "$(ls /etc/dnsmasq.d/*.conf 2>/dev/null)" ] && yes 'addresses are given out on the cable only' || no "addresses may be given out elsewhere: $o"
# programs that are started only when somebody asks: each is there and starts
o=$(sh /opt/r36/net/nearby.sh able 2>&1); r=$?; case $r in 0|3|4) yes "nearby.sh starts ($r: $o)";; *) no "nearby.sh does not start ($r)";; esac
for f in $(sed -n 's/^load  *//p' "$K"); do o=$(timeout 40 /opt/r36/node/bin/node --input-type=module -e "await import('$f'); process.exit(0)" 2>&1 | grep -aE "$BAD" | head -1 | cut -c1-200); [ -z "$o" ] && [ -f "$f" ] && yes "$f loads" || no "$f: ${o:-is not on the card}"; done
