#!/bin/bash
# Checked-against: src/screen-hold.c, overlay/etc/systemd/system/r36-screen.service, overlay/etc/systemd/system/r36-splash.service.d/20-rpi4-screen.conf. 29 Dec 2026.
# THE SIGNAL TO THE TELEVISION GOES ON BETWEEN TWO PROGRAMS: the parts of it that need no screen.   test-screen-hold.sh   any Linux, no root, a second (where gcc and the kernel's headers are, it is built and run too)
# That the signal does not stop is counted on a real Pi, from the kernel: kprobes on vc4_crtc_atomic_disable and _enable over menu to game, game to menu, film to menu (the numbers are in the head of src/screen-hold.c).
set -u; H=$(cd "$(dirname "$0")" && pwd); S=$H/src/screen-hold.c; B=$H/overlay/usr/local/lib/r36/screen-hold; U=$H/overlay/etc/systemd/system/r36-screen.service; C=$H/overlay/etc/systemd/system/r36-splash.service.d/20-rpi4-screen.conf; T=$(mktemp -d); fail=0
ok() { echo "ok   $*"; }; no() { echo "FAIL $*"; fail=1; }
A=$(sha256sum < $S | cut -c1-64); grep -qa "screen-hold made from $A" $B && ok "the program in the overlay is made from this source" || no "the program in the overlay is not made from src/screen-hold.c: build it again (its head says how)"
[ "$(head -c 20 $B | od -An -tx1 | tr -d ' \n' | cut -c1-8,37-40)" = 7f454c46b700 ] && ok 'it is a program for the Pi (64 bit ARM)' || no 'not a program for a 64 bit ARM'
grep -qx 'ExecStart=/usr/local/lib/r36/screen-hold' $U && ! grep -qE '^(Restart|Before|Requires|BindsTo)=' $U && ok 'its service: started once, never again by itself, and nothing is held up by it' || no 'the service part'
grep -qx 'Wants=r36-screen.service' $C && ok 'the start film brings it along' || no 'nothing starts it'
grep -rlE '^(After|Requires|BindsTo|Requisite|PartOf)=.*r36-screen' "$H/overlay" "$H/../../build/r36s-image/overlay" 2>/dev/null | grep . && no 'something waits for it now, so a Pi without it would not start as before' || ok 'nothing in the system waits for it'
if command -v gcc > /dev/null && [ -e /usr/include/drm/drm_mode.h ]; then
  gcc -O2 -Wall -Wextra -Werror -DBUILT_FROM='"a test"' -o $T/h $S 2> $T/err && ok 'the source builds without a warning' || { no 'the source does not build'; cat $T/err; }
  if [ -x $T/h ] && ! grep -qs drmfb /sys/class/graphics/fb0/name; then OUT=$(timeout 10 $T/h 2); E=$?; [ $E = 0 ] && [ "$OUT" = 'screen: no screen to hold' ] && ok 'no such screen: it says so and ends' || no "without a screen: end $E, $OUT"; fi
else echo '--   not built here: no gcc or no headers of the kernel'; fi
[ $fail = 0 ] && echo 'SCREEN HOLD TEST PASSED' || echo 'SCREEN HOLD TEST FAILED'; exit $fail
