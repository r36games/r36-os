#!/bin/bash
# Offline test of overlay/usr/local/lib/r36/usb-role.sh (0.3.6 usb-safety, 17 Dec 2026) on a fake sysfs: a battery and the rk817
# charger in power_supply, the usb2phy otg extcon (the OTG port's own VBUS sense), the vcc_host regulator, the dwc2 role switch and its
# bus, events through a pipe. The kernel's part (dwc2 turning vcc_host on in host mode) is played by the test (vh). Proves the
# interlock's logic only; the real controller, phy and power paths are the hardware test (docs/usb-role-hardware-test.md).
#   bash build/r36s-image/test-usb-role.sh        (bash, flock, mkfifo; the release preflight runs it in debian:trixie)
# Each case gets a new folder under one mktemp folder; nothing is deleted recursively.
set -u
S=$(cd "$(dirname "$0")" && pwd)/overlay/usr/local/lib/r36/usb-role.sh
B=$(mktemp -d); N=0; FAILS=0; PID=
ok() { echo "ok   $*"; }; bad() { echo "FAIL $*"; FAILS=$((FAILS + 1)); }
cleanup() { [ -n "$PID" ] && kill $PID 2>/dev/null; true; }; trap cleanup EXIT
# mk CHARGER OTG ROLE: charger online 0/1, OTG port VBUS 0/1 (- = no extcon), starting role
mk() { N=$((N + 1)); T=$B/$N; RL=$T/sys/class/usb_role/ff300000.usb-role-switch; PS=$T/sys/class/power_supply
  mkdir -p "$PS/battery" "$PS/rk817-charger" "$RL" "$T/run" "$T/sys/class/regulator/regulator.20" "$T/sys/devices/platform/ff300000.usb/usb1"
  echo Battery > "$PS/battery/type"; echo 45 > "$PS/battery/capacity"; echo 1 > "$PS/battery/online"
  echo USB > "$PS/rk817-charger/type"; echo "$1" > "$PS/rk817-charger/online"; echo 5012000 > "$PS/rk817-charger/voltage_avg"
  if [ "$2" != - ]; then mkdir -p "$T/sys/class/extcon/extcon0"; ex "$2"; fi
  echo vcc_host > "$T/sys/class/regulator/regulator.20/name"; echo disabled > "$T/sys/class/regulator/regulator.20/state"
  echo "$3" > "$RL/role"; : > "$T/log"; }
ex() { printf 'USB=%s\nUSB-HOST=0\nSDP=%s\n' "$1" "$1" > "$T/sys/class/extcon/extcon0/state"; }
RF() { cat "$RL/role"; }
mt() { stat -c %y "$RL/role"; }
changes() { grep -c -- "-> " "$T/log"; }
hosts() { grep -c -- "-> host" "$T/log"; }
vh() { echo "$1" > "$T/sys/class/regulator/regulator.20/state"; }       # the kernel's part: dwc2 switches vcc_host with the role
chg() { echo "$1" > "$T/sys/class/power_supply/rk817-charger/online"; echo "change power_supply" >&7; }
otg() { ex "$1"; echo "change extcon" >&7; }
ask() { touch "$T/run/r36-cable-host"; }
peer() { mkdir -p "$T/sys/devices/platform/ff300000.usb/usb1/1-1"; }
once() { R36_SYS=$T/sys R36_RUN=$T/run R36_LOG=$T/log R36_PEER_WAIT=${W:-2} bash "$S" --once; }
start() { mkfifo "$T/ev"
  R36_SYS=$T/sys R36_RUN=$T/run R36_LOG=$T/log R36_PEER_WAIT=${W:-2} R36_EVENTS="cat $T/ev" bash "$S" & PID=$!; exec 7>"$T/ev"; sleep 0.5; }
stop() { exec 7>&-; wait $PID 2>/dev/null; RC=$?; PID=; }
# watch the role while a case runs: any "host" seen at all is recorded (never host means never vcc_host on: dwc2 ties them)
spy() { ( while :; do [ "$(cat "$RL/role" 2>/dev/null)" = host ] && echo host >> "$T/seen"; sleep 0.05; done ) & SPY=$!; }
unspy() { kill $SPY 2>/dev/null; wait $SPY 2>/dev/null; [ -s "$T/seen" ] && echo yes || echo no; }

# THE FOUR SAFETY CASES
# 1. charger plus a computer (the 17 Dec set-up), port a host at start as on 0.3.5: device at once, Play over cable refused, never host
mk 1 1 host; spy; start; [ "$(RF)" = device ] && a=1 || a=0; : > "$T/seen"; ask; once; sleep 0.3; chg 1; otg 1; sleep 1.2
[ $a = 1 ] && [ "$(RF)" = device ] && [ "$(unspy)" = no ] && [ "$(hosts)" = 0 ] && [ ! -e "$T/run/r36-cable-host" ] \
  && grep -q "host refused: charger online, VBUS on the OTG port" "$T/log" && grep -q "charger online, VBUS on the OTG port" "$T/run/r36-cable-refused" \
  && [ "$(cat "$T/sys/class/regulator/regulator.20/state")" = disabled ] \
  && ok "charger + computer: device, cable play refused, never host, vcc_host never on" || bad "charger + computer: $(RF) $(cat $T/log)"; stop
# 2. a computer only, on the OTG port (the charger reads offline): device; asked to host: refused
mk 0 1 host; start; ask; once; sleep 0.3
[ "$(RF)" = device ] && [ "$(hosts)" = 0 ] && grep -q "host refused: VBUS on the OTG port" "$T/log" && ok "computer only: device, host refused" || bad "computer only: $(RF) $(cat $T/log)"; stop
# 3. nothing plugged in: the port stays a device (no 5 V on an idle port); asked: host is allowed, the power line says so
mk 0 0 device; m0=$(mt); start; sleep 0.3; a=$(RF); b=$(changes); ask; once
[ "$a" = device ] && [ "$b" = 0 ] && [ "$(RF)" = host ] && grep -q "role device -> host (Play over cable, no outside VBUS)" "$T/log" \
  && grep -q "power: charger=offline (5012 mV) otg_vbus=0 vcc_host=disabled role=device otg_switch=unknown" "$T/log" && ok "nothing plugged: idle device, host allowed when asked" || bad "nothing: $a $(RF) $(cat $T/log)"
# 3b. hosting: the console's own 5 V (vcc_host on, the OTG sense reads it) is not mistaken for a computer; a peer keeps it a host
vh enabled; ex 1; peer; echo "change extcon" >&7; sleep 3.2
[ "$(RF)" = host ] && [ "$(changes)" = 1 ] && ok "own 5 V while hosting is not outside VBUS; a peer on the bus keeps the host" || bad "own vbus: $(RF) $(cat $T/log)"
# 3c. the charger goes in while hosting: device at once, request removed, refused line
chg 1; sleep 0.8; vh disabled
[ "$(RF)" = device ] && [ ! -e "$T/run/r36-cable-host" ] && grep -q "host refused: charger online" "$T/log" && ok "charger in while hosting: device at once" || bad "charger while host: $(RF) $(cat $T/log)"; stop
# 3d. (0.3.7) a real host first (nothing plugged in, Play over cable asked, granted, own 5 V on, a peer on the bus); then the charger goes
# in: device within 0.15 s, before the 0.3 s settle (the console's 5 V never meets a charger for longer than one look)
mk 0 0 device; start; ask; once; vh enabled; ex 1; peer; echo "change extcon" >&7; sleep 0.5; h=$(RF); t0=$(date +%s%N); chg 1; t=
for i in $(seq 1 40); do [ "$(RF)" = device ] && { t=$((($(date +%s%N) - t0) / 1000000)); break; }; sleep 0.01; done
[ "$h" = host ] && [ -n "$t" ] && [ "$t" -lt 150 ] && ok "hosting, then the charger in: device in ${t} ms, before the settle" || bad "fast drop: was $h, $(RF) after ${t:-?} ms $(cat $T/log)"; vh disabled; stop
# 3e. (0.3.7) a real host first; then only the rk817's own plug-in bit (0xF0 bit 6) says a charger is in (the power_supply file still
# offline): hosting ends, the request is refused as "charger online"
mk 0 0 device; start; ask; once; vh enabled; ex 1; peer; echo "change extcon" >&7; sleep 0.5; h=$(RF)
mkdir -p "$T/sys/kernel/debug/regmap/0-0020"; printf 'e6: 40\nf0: 40\nf5: 80\n' > "$T/sys/kernel/debug/regmap/0-0020/registers"; echo "change power_supply" >&7; sleep 0.6
[ "$h" = host ] && [ "$(RF)" = device ] && grep -q "host refused: charger online" "$T/log" && ok "hosting, then the PMIC's plug-in bit alone: device" || bad "pmic plug-in: was $h, now $(RF) $(cat $T/log)"; vh disabled; stop
# 4. Play over cable with a charger attached (and nothing on the OTG port): refused, never host
mk 1 0 device; spy; start; ask; once; sleep 0.5
[ "$(RF)" = device ] && [ "$(unspy)" = no ] && grep -q "host refused: charger online" "$T/log" && [ ! -e "$T/run/r36-cable-host" ] && ok "cable play + charger: refused" || bad "cable + charger: $(RF) $(cat $T/log)"; stop

# THE REST OF THE RULES
# 5. hosting and nothing ever enumerates (the far end could be a computer, also a host): dropped after PEER_WAIT
mk 0 0 device; W=2 start; ask; once; vh enabled; ex 1; sleep 3.5
[ "$(RF)" = device ] && grep -q "nothing answered on the cable in 2 s" "$T/log" && ok "no peer in 2 s: host dropped" || bad "no peer: $(RF) $(cat $T/log)"; stop
# 6. a computer plugged in while idle, unplugged, plugged again, with bounces: device throughout, no writes
mk 0 0 device; m0=$(mt); start; otg 1; sleep 0.15; otg 0; sleep 0.4; otg 1; sleep 0.9; otg 0; sleep 1.5
[ "$(RF)" = device ] && [ "$(mt)" = "$m0" ] && [ "$(changes)" = 0 ] && ok "plug, unplug, bounce: device, never written" || bad "bounce: $(RF) $(cat $T/log)"
# 7. every power change is one journal line (and only a change)
n=$(grep -c "power: " "$T/log"); chg 1; sleep 0.8; chg 1; sleep 0.8
[ $(( $(grep -c "power: " "$T/log") - n )) = 1 ] && grep -q "power: charger=online (5012 mV) otg_vbus=0 vcc_host=disabled role=device otg_switch=unknown" "$T/log" && ok "power change: one line" || bad "power lines: $(cat $T/log)"
# 8. something else flips the role to host with VBUS there: put back by the 1 s re-check
otg 1; sleep 0.5; echo host > "$RL/role"; sleep 1.6
[ "$(RF)" = device ] && ok "role flipped to host: back to device by the re-check" || bad "re-assert: $(RF) $(cat $T/log)"
# 9. vcc_host found on while a device: a warning line
vh enabled; chg 0; sleep 0.8; grep -q "WARNING: vcc_host is on while the port is not a host" "$T/log" && ok "vcc_host on while a device: warned" || bad "warn: $(cat $T/log)"
# 10. the event source ends: the watcher exits (systemd restarts it)
stop; [ "$RC" = 1 ] && grep -q "event source ended" "$T/log" && ok "event source ended: exit 1" || bad "event end: rc=$RC"
# 11. no OTG VBUS sense on the board (no extcon): idle device, Play over cable refused
mk 0 - device; ask; once
[ "$(RF)" = device ] && grep -q "host refused: this board has no VBUS sense on the OTG port" "$T/log" && ok "no OTG sense: host refused" || bad "no otg sense: $(RF) $(cat $T/log)"
# 12. no VBUS sense at all (no charger supply, no extcon), port a host at start: device, request refused
mk 0 - host; rm "$T/sys/class/power_supply/rk817-charger/"*; rmdir "$T/sys/class/power_supply/rk817-charger"; ask; once
[ "$(RF)" = device ] && grep -q "host refused" "$T/log" && ok "no VBUS sense at all: device, refused" || bad "no sense: $(RF) $(cat $T/log)"
# 13. no role switch: says so once, writes nothing
mk 1 1 host; rm "$RL/role"; rmdir "$RL"; once; once
[ "$(grep -c "no usb_role switch" "$T/log")" -ge 1 ] && [ "$(changes)" = 0 ] && ok "no role switch: nothing written" || bad "no switch: $(cat $T/log)"
# 14. a refusal is cleared by the next granted request
mk 1 0 device; ask; once; chg 0 2>/dev/null; echo 0 > "$T/sys/class/power_supply/rk817-charger/online"; ask; once
[ "$(RF)" = host ] && [ ! -e "$T/run/r36-cable-refused" ] && ok "refused, then granted once the charger is out" || bad "re-ask: $(RF) $(cat $T/log)"
# 15. --state, as the start report prints it
mk 1 1 device; st=$(R36_SYS=$T/sys R36_RUN=$T/run bash "$S" --state)
[ "$st" = "role=device vbus=present source=power_supply/rk817-charger,extcon/extcon0 charger=1 otg_vbus=1 vcc_host=disabled cable=off otg_switch=unknown" ] && ok "--state: $st" || bad "--state: $st"
# THE FLIPPING PIN (26 Dec 2026, an R36 Ultra on battery: 28 events a second without an end). Every case twice, with a calm pin and with a flipping one. "flip" sends the events straight at the watcher, whatever it listens to
ms() { echo $(($(date +%s%N) / 1000000)); }
flip() { FP=; [ "$1" = calm ] || { ( while echo "UDEV  [1.0] change   /devices/x/extcon/extcon0 (extcon)" >&7; do sleep 0.035; done ) 2>/dev/null & FP=$!; }; sleep 0.6; }
unflip() { [ -n "$FP" ] && { kill $FP; wait $FP; } 2>/dev/null; FP=; }
gone() { local i t0=$(ms); T1=; for i in $(seq 1 $((${1:-5} * 100))); do [ "$(RF)" = device ] && { T1=$(($(ms) - t0)); return 0; }; sleep 0.01; done; return 1; }
for pin in calm flipping; do [ $pin = calm ] && MOST=150 || MOST=1200
  # 16. play cable, then a charger, five times: the slowest counts
  slow=0; r=0; for k in 1 2 3 4 5; do mk 0 0 device; start; flip $pin; ask; once; vh enabled; ex 1; peer; sleep 0.$((k * 17 + 10)); h=$(RF); chg 1; if [ "$h" = host ] && gone; then [ $T1 -gt $slow ] && slow=$T1; else slow=99999; fi
    sleep 0.05; grep -q "host refused: charger online" "$T/log" && [ ! -e "$T/run/r36-cable-host" ] && r=$((r + 1)); unflip; vh disabled; stop; done
  [ $r = 5 ] && [ $slow -lt $MOST ] && ok "$pin pin, play cable then charger: let go in $slow ms at the slowest of 5" || bad "$pin pin, play cable then charger: $slow ms, $r of 5 refused $(cat $T/log)"
  # 17. the same, and the charger's own event never comes (lost, or late behind others): the look finds it
  mk 0 0 device; start; flip $pin; ask; once; vh enabled; ex 1; peer; sleep 0.6; h=$(RF); echo 1 > "$PS/rk817-charger/online"; gone && [ "$h" = host ] && [ $T1 -lt 1200 ] && ok "$pin pin, no event from the charger: let go in $T1 ms" || bad "$pin pin, no charger event: was $h, ${T1:-never} ms"; unflip; vh disabled; stop
  # 18. a charger, then play cable is asked for: refused, never host
  mk 1 0 device; spy; start; flip $pin; ask; once; sleep 1.4; [ "$(RF)" = device ] && [ "$(unspy)" = no ] && [ ! -e "$T/run/r36-cable-host" ] && grep -q "host refused: charger online" "$T/log" && ok "$pin pin, charger then play cable: refused, never host" || bad "$pin pin, charger then cable: $(RF) $(cat $T/log)"; unflip; stop
  # 19. the cable comes out while hosting: the port stops giving power after PEER_WAIT, and not at once. The watcher looks about once a second and counts whole seconds, so it can end
  # up to two seconds short of PEER_WAIT after the pull (1 Jan 2027: 421 ms with 2 s, on GitHub). 4 s here: about 2 s at the earliest, about 5 s at the latest
  mk 0 0 device; W=4 start; flip $pin; ask; once; vh enabled; ex 1; peer; sleep 1.5; h=$(RF); rmdir "$T/sys/devices/platform/ff300000.usb/usb1/1-1"; gone 8; [ "$h" = host ] && [ -n "$T1" ] && [ $T1 -gt 900 ] && [ $T1 -lt 6500 ] && ok "$pin pin, cable out while hosting: device after $T1 ms" || bad "$pin pin, cable out: was $h, ${T1:-never} ms $(cat $T/log)"; unflip; vh disabled; stop
  # 20. a USB card reader (anything that enumerates) stays powered, well past PEER_WAIT
  mk 0 0 device; start; flip $pin; ask; once; vh enabled; ex 1; peer; sleep 4.5; [ "$(RF)" = host ] && [ "$(changes)" = 1 ] && ok "$pin pin, card reader on the port: stays powered" || bad "$pin pin, card reader: $(RF) $(cat $T/log)"; unflip; vh disabled; stop
  # 21. a computer goes in and comes out, then a charger, none with an event of its own: device throughout, never written, and each is in the log within 1.3 s
  mk 0 0 device; m0=$(mt); start; flip $pin; ex 1; sleep 1.3; a=$(grep -c "otg_vbus=1" "$T/log"); ex 0; sleep 1.3; echo 1 > "$PS/rk817-charger/online"; sleep 1.3; b=$(grep -c "power: charger=online" "$T/log")
  [ "$(mt)" = "$m0" ] && [ "$a" = 1 ] && [ "$b" = 1 ] && ok "$pin pin, computer in and out, charger in: device, each seen within 1.3 s" || bad "$pin pin, computer and charger: $a $b $(cat $T/log)"; unflip; stop
done
# 22. what the watcher listens to: the charger and the role, not the port's sense (the flipping pin's events come from there)
E22=$(grep '^EV=' "$S"); case "$E22" in *extcon*) bad "it still listens to extcon: $E22";; *--udev*power_supply*usb_role*) ok "it listens to power_supply and usb_role, not to extcon";; *) bad "it does not listen to the charger: $E22";; esac
# THE LIGHT LOOK (26 Dec 2026): what moves is still seen within a second though nothing announces it, and a charger's millivolts are no news
mk 1 0 device; start; sleep 0.3; n=$(grep -c "power: " "$T/log"); for v in 5011000 5013000 4999000 5020000 5001000 5012000 5007000; do echo $v > "$PS/rk817-charger/voltage_avg"; sleep 1; done
[ "$(grep -c "power: " "$T/log")" = "$n" ] && ok "millivolts moving for 7 s: no line in the journal" || bad "millivolts: $(cat $T/log)"
for i in 1 2 3; do vh enabled; sleep 1.3; vh disabled; sleep 1.3; done; [ "$(grep -c "WARNING: vcc_host is on while the port is not a host" "$T/log")" = 3 ] && ok "vcc_host on while a device, no event, three times: warned within 1.3 s each time" || bad "vcc_host without an event: $(cat $T/log)"
for i in 1 2 3; do echo host > "$RL/role"; gone 2 && [ $T1 -lt 1300 ] && x=ok || { x=bad; break; }; sleep 0.4; done; [ $x = ok ] && ok "role flipped to host three times, no event: back within 1.3 s each time" || bad "flipped role: ${T1:-never}"
for i in 1 2 3; do echo 0 > "$PS/rk817-charger/online"; sleep 1.3; a=$(tail -n 1 "$T/log"); echo 1 > "$PS/rk817-charger/online"; sleep 1.3; b=$(tail -n 1 "$T/log"); case "$a$b" in *charger=offline*charger=online*) x=ok;; *) x=bad; break;; esac; done; [ $x = ok ] && ok "charger out and in three times, no event: each seen within 1.3 s" || bad "charger without an event: $a / $b"; stop
[ $FAILS = 0 ] && echo "usb-role: all passed" || { echo "usb-role: $FAILS failed"; exit 1; }
