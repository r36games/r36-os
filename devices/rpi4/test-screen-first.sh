#!/bin/bash
# Checked-against: overlay/usr/local/lib/r36/screen-first.sh, overlay/etc/systemd/system/r36-splash.service.d/20-rpi4-screen.conf, build/r36s-image/overlay/etc/systemd/system/r36-splash.service. 29 Dec 2026.
# THE PI'S SCREEN DRIVER BEFORE THE FILM, with a pretend Pi in a folder.   test-screen-first.sh      any Linux, no root, about 12 s
# In the emulator (a Pi 4B with the Pi's own kernel and a whole card) it was run by hand on 29 Dec 2026. Only a real Pi shows that a television keeps up.
set -u; H=$(cd "$(dirname "$0")" && pwd); P=$H/overlay/usr/local/lib/r36/screen-first.sh; C=$H/overlay/etc/systemd/system/r36-splash.service.d/20-rpi4-screen.conf; T=$(mktemp -d); fail=0; N=0
ok() { echo "ok   $*"; }; no() { echo "FAIL $*"; fail=1; }
new() { N=$((N + 1)); R=$T/$N; mkdir -p $R/var/lib/r36 $R/sys/bus/platform/devices/gpu $R/sys/class/graphics/fb0 $R/sys/class/vtconsole/vtcon0 $R/sys/class/vtconsole/vtcon1 $R/proc; echo '4.21 9.9' > $R/proc/uptime
  echo simple > $R/sys/class/graphics/fb0/name; echo '(S) dummy device' > $R/sys/class/vtconsole/vtcon0/name; echo 0 > $R/sys/class/vtconsole/vtcon0/bind; echo '(M) frame buffer device' > $R/sys/class/vtconsole/vtcon1/name; echo 1 > $R/sys/class/vtconsole/vtcon1/bind; }
# a pretend modprobe: says what it was asked, then does what the driver does. $1 how: come (screen gone, new screen, console on it after a while), never, hang (does not come back by itself)
prog() { printf '#!/bin/sh\necho "$*" >> %s/asked\n[ -e %s/var/lib/r36/screen-first.on ] && echo note >> %s/asked\n' $R $R $R > $R/mp; case $1 in
  come) printf 'S=%s/sys/class; sleep 0.2; echo 0 > $S/vtconsole/vtcon1/bind; rm -f $S/graphics/fb0/name; sleep 0.2; echo vc4drmfb > $S/graphics/fb0/name; sleep 0.4; date +%%s%%N > %s/bound; echo 1 > $S/vtconsole/vtcon1/bind\n' $R $R;; hang) echo 'exec sleep 20';; esac >> $R/mp; chmod 755 $R/mp; }
run() { local a b; a=$(date +%s%N); R36_ROOT=$R R36_MODPROBE=$R/mp timeout 10 sh $P > $R/out 2> $R/err; E=$?; b=$(date +%s%N); OUT=$(cat $R/out); END=$b; MS=$(( (b - a) / 1000000 )); }
note() { [ -e $R/var/lib/r36/screen-first.on ]; }
new; prog come; run; [ $E = 0 ] && [ "$(head -1 $R/asked)" = '-a -q i2c-brcmstb vc4' ] && [ "$END" -gt "$(cat $R/bound)" ] && [ $MS -lt 2000 ] && ! note && ok "the driver comes: the film waits for it and for the text console on it ($MS ms), and no note stays ($OUT)" || no "the driver comes: end $E after $MS ms, $OUT $(cat $R/err)"
grep -qx note $R/asked && ok 'the note lies there before the driver is asked for' || no 'no note while the driver is loaded'
new; prog never; run; [ $E = 0 ] && [ $MS -ge 2900 ] && [ $MS -lt 6000 ] && ! note && ok "the driver never comes: the film starts after $MS ms ($OUT)" || no "the driver never comes: end $E after $MS ms, $OUT"
new; prog hang; run; [ $E = 0 ] && [ $MS -lt 6000 ] && ! note && ok "the loading does not come back: the film starts after $MS ms all the same" || no "the loading hangs: end $E after $MS ms"
new; prog come; echo > $R/var/lib/r36/screen-first.on; run; [ $E = 0 ] && [ ! -e $R/asked ] && [ $MS -lt 500 ] && ! note && ok "the start before ended in here: this one leaves the driver to the system ($OUT)" || no "after a start that ended in here: $MS ms, $OUT"
run; [ -e $R/asked ] && ok 'and the one after that asks for it again' || no 'never asked again'
new; prog hang; ( R36_ROOT=$R R36_MODPROBE=$R/mp exec sh $P > /dev/null 2>&1 ) & K=$!; sleep 0.6; kill -9 $K 2>/dev/null; wait $K 2>/dev/null; note && ok 'cut off in the middle: the note stays for the next start' || no 'cut off in the middle and no note'
new; prog come; rmdir $R/sys/bus/platform/devices/gpu; run; [ $E = 0 ] && [ ! -e $R/asked ] && [ $MS -lt 300 ] && ok 'a board without this screen: nothing is done' || no "no such screen: $MS ms, asked: $(cat $R/asked 2>/dev/null)"
new; prog come; rmdir $R/var/lib/r36; run; [ $E = 0 ] && [ -e $R/asked ] && [ -e $R/bound ] && ok 'a drive that takes no note: the driver is loaded all the same' || no "no note possible: end $E, $OUT $(cat $R/err)"
new; prog come; rm $R/sys/class/graphics/fb0/name; run; [ $E = 0 ] && [ ! -s $R/err ] && [ $MS -lt 2000 ] && ok 'no screen from the firmware: no fault' || no "no first screen: end $E, $(cat $R/err)"
grep -qx 'ExecStartPre=-/bin/sh /usr/local/lib/r36/screen-first.sh' $C && [ "$(grep -c '^Exec' $C)" = 1 ] && grep -qx 'TimeoutStartSec=90' $C && ok 'it runs just before the film, and the film starts whatever it says' || no 'the service part'
grep -rlE '^(After|Requires|BindsTo|Requisite)=.*r36-splash' "$H/overlay" "$H/../../build/r36s-image/overlay" 2>/dev/null | grep . && no 'something waits for the film now, so it would wait for the driver too' || ok 'nothing in the system waits for the film'
[ $fail = 0 ] && echo 'SCREEN FIRST TEST PASSED' || echo 'SCREEN FIRST TEST FAILED'; exit $fail
