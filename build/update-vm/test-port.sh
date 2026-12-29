#!/bin/bash
# Checked-against: usb-role.sh (R36_SYS, R36_RUN, R36_LOG, --state; it writes the role file and its own notes in RUN, nothing else), r36-usb-role.service, test-usb-role.sh (the fake sysfs), one tested own reports of 24 Dec (cable in: charger online 5015 mV, SYS_STS bit 6, extcon USB=1 SDP=1, role device, gadget configured; a start with the cable in: role none), update-vm-drive.mjs port. 26 Dec 2026
# THE CABLE TO A COMPUTER IS HOW THAT CONSOLE IS REACHED AT ALL: the port's guard may never drop it. The emulator has no USB port, so the port is a made-up one with exactly that console's own readings, watched by the guard's file on the console, with the console's own bash and event source; and the console's own guard service is watched as it runs, for HOLD seconds.
# Not shown by this: the port itself. On the console: the computer on its cable has to see it again after the update and after a restart
#   HOLD=600 SERVICE=1 bash test-port.sh        GUARD=another usb-role.sh   SERVICE=0 off the console   (not S: the emulator's start script hands its step on under that name, 26 Dec)
set -u; S=${GUARD:-/usr/local/lib/r36/usb-role.sh}; [ -s "$S" ] || { echo "FAIL there is no $S"; exit 1; }; SECONDS=0; HOLD=${HOLD:-600}; SERVICE=${SERVICE:-1}; bad=0; ok() { echo "ok   $*"; }; no() { echo "FAIL $*"; bad=$((bad + 1)); }
T=$(mktemp -d); Y=$T/sys; R=$Y/class/usb_role/ff300000.usb-role-switch; C=$Y/class/power_supply/rk817-charger; E=$Y/class/extcon/extcon0; G=$Y/kernel/debug/regmap/0-0020; PID=
mkdir -p $T/run $R $C $E $G $Y/class/power_supply/battery $Y/class/regulator/regulator.1 $Y/class/regulator/regulator.2 $Y/class/udc/ff300000.usb $Y/devices/platform/ff300000.usb/usb1
echo Battery > $Y/class/power_supply/battery/type; echo 1 > $Y/class/power_supply/battery/online; echo USB > $C/type; echo vcc_host > $Y/class/regulator/regulator.1/name; echo OTG_SWITCH > $Y/class/regulator/regulator.2/name; echo disabled | tee $Y/class/regulator/regulator.1/state > $Y/class/regulator/regulator.2/state; echo configured > $Y/class/udc/ff300000.usb/state; : > $T/log
cable() { echo $1 > $C/online; echo $(($1 * 5015000)) > $C/voltage_avg; printf 'USB=%s\nUSB-HOST=0\nSDP=%s\nCDP=0\nDCP=0\nSLOW-CHARGER=0\n' $1 $1 > $E/state; [ $1 = 1 ] && echo 'f0: 40' > $G/registers || echo 'f0: 00' > $G/registers; }
on() { R36_SYS=$Y R36_RUN=$T/run R36_LOG=$T/log setsid bash $S 2>> $T/err & PID=$!; }; off() { [ -z "$PID" ] || { kill -- -$PID; wait $PID; } 2>/dev/null; PID=; }   # (its event listener is a program of its own: the whole group goes, or it stays behind)
trap off EXIT
role() { cat $R/role; }; at() { stat -c %y $R/role; }; rest() { find $Y -type f ! -path $R/role -exec sha256sum {} + | sort -k2 | sha256sum; }; alive() { [ -n "$PID" ] && kill -0 $PID 2>/dev/null; }
until_role() { local i; for i in $(seq 100); do [ "$(role)" = device ] && return 0; sleep .1; done; return 1; }
main() { systemctl show r36-usb-role -p "$1" --value; }
if [ $SERVICE = 1 ]; then [ "$(main ActiveState)" = active ] && ok "the console's own guard runs, process $(main MainPID)" || no "the console's own guard does not run: $(main ActiveState)"; P0="$(main MainPID) $(main NRestarts)"; grep -qF "$S" /etc/systemd/system/r36-usb-role.service && ok "and it is this file, $(sha256sum < $S | cut -c1-16)" || no 'the service runs another file'; fi
# 1. a start with the cable in, as after the update's own restart
echo none > $R/role; cable 1; F0=$(rest); on; until_role && ok 'a start with the cable in: the port is a device, as a computer needs it' || no "a start with the cable in: $(role)"; sleep 2
# 2. it stays so: not one write to the role for HOLD seconds, nothing else on the port touched
W0=$(at); t=0; while [ $t -lt $HOLD ]; do sleep 5; t=$((t + 5)); [ "$(role)" = device ] && [ "$(at)" = "$W0" ] && alive || break; done
[ $t -ge $HOLD ] && ok "the cable stays in for $t s: device, the role never written, the guard alive" || no "after $t s: $(role), guard $(alive && echo alive || echo gone), $(tail -3 $T/log)"
[ "$(rest)" = "$F0" ] && ok 'nothing else of the port, the charger or the switches was written' || no 'something else was written'
# 3. the cable comes out and goes in again, five times, with a bounce
for i in 1 2 3 4 5; do cable 0; sleep 1.3; cable 1; sleep .1; cable 0; sleep .1; cable 1; sleep 1.5; done; [ "$(role)" = device ] && [ "$(at)" = "$W0" ] && alive && ok 'out and in five times: device, never written' || no "out and in: $(role) $(tail -3 $T/log)"
x=$(R36_SYS=$Y R36_RUN=$T/run bash $S --state); [ "$x" = 'role=device vbus=present source=power_supply/rk817-charger,rk817 plug-in,extcon/extcon0 charger=1 otg_vbus=1 vcc_host=disabled cable=off otg_switch=disabled' ] && ok "it reads as that console's own report did" || no "it reads: $x"
# 4. the guard itself starts again with the cable in: nothing to change, so nothing is written
off; on; sleep 3; [ "$(role)" = device ] && [ "$(at)" = "$W0" ] && alive && ok 'the guard starts again: the role is not written' || no "the guard starts again: $(role)"
# 5. never a host, and the test can tell: the same port as a host is put back
! grep -qE -- '-> host|refused' $T/log && [ ! -e $T/run/r36-cable-refused ] && ok 'never a host, no 5 V of its own, nothing refused' || no "$(grep -E -- '-> host|refused' $T/log | head -2)"
echo host > $R/role; sleep 3; [ "$(role)" = device ] && [ "$(at)" != "$W0" ] && ok 'made a host by something else: put back (so a write would have been seen)' || no "made a host by something else: $(role)"
off; if [ $SERVICE = 1 ]; then while [ $SECONDS -lt $HOLD ]; do sleep 5; done; [ "$(main ActiveState)" = active ] && [ "$(main MainPID) $(main NRestarts)" = "$P0" ] && [ $SECONDS -ge $HOLD ] && ok "the console's own guard after $SECONDS s: the same process, never started again" || no "the console's own guard: $(main ActiveState), $(main MainPID) $(main NRestarts), before $P0, after $SECONDS s"; fi
[ $bad = 0 ] && echo 'port: ALL PASSED' || { echo "port: $bad FAIL"; exit 1; }
