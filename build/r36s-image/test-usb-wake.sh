#!/bin/bash
# Checked-against: overlay/usr/local/lib/r36/usb-drive.sh (otg5v and rewake, 23 Dec 2026), test-usb-drive-give.sh (how its functions are taken out), assemble.sh and friend-card.sh (the console's own id).
#   bash test-usb-wake.sh      exit 1 on any failure. Offline: the port is plain files, so whether the real controller wakes is for a console to show.
set -u; D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); bad=0
ok() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; bad=1; fi; }
S=$D/overlay/usr/local/lib/r36/usb-drive.sh; bash -n $S || bad=1
sed -n '/^otg5v() {/,/^  logger -t r36-usb-drive .*return 0; }$/p' $S > $T/fns.sh; [ -s $T/fns.sh ] || { echo "FAIL functions not found"; exit 1; }
mkdir -p $T/sys/class/extcon/extcon0 $T/g; export R36_SYS=$T/sys R36_WAKE_REST=0; logger() { :; }; udevadm() { echo "$* [$(tr -d '\n' < UDC)]" >> $T/udev; }; source $T/fns.sh; cd $T/g
v() { printf 'USB=%s\nUSB-HOST=0\nSDP=%s\n' $1 $1 > $T/sys/class/extcon/extcon0/state; }
run() { local s=$1 a=$2 b=$3 t; N=0; for t in $(seq $a $b); do rewake "$s" $t port0 && N=$((N + 1)); done; }
echo port0 > UDC
v 0; run "not attached" 0 60; ok "no cable: never touched" '[ $N = 0 ]'
v 1; run "not attached" 100 102; ok "a cable just in: it gets 3 s first" '[ $N = 0 ]'
run "not attached" 103 103; ok "still not attached after 3 s: bound again" '[ $N = 1 ] && [ "$(cat UDC)" = port0 ]'
# (25 Dec 2026) udev asking the card for its name while no gadget is behind it crashes kernels 6.12.78 to 6.12.80: it is stopped before the port lets go and freed after the port is bound again, whatever happens between
ok "udev is held before the port lets go and freed once it is bound again" '[ "$(cat $T/udev)" = "settle -t 5 [port0]
control --stop-exec-queue [port0]
control --start-exec-queue [port0]" ]'
run "configured" 104 200; ok "attached: left alone" '[ $N = 0 ]'
v 0; run "not attached" 201 201; v 1; run "not attached" 300 400; ok "a plain charger: three tries, no more" '[ $N = 3 ]'
v 0; run "not attached" 401 401; v 1; run "not attached" 402 410; ok "out and in again: it tries afresh" '[ $N -ge 1 ]'
v 0; run "not attached" 411 411; v 1; run "suspended" 412 500; ok "a sleeping computer: left alone" '[ $N = 0 ]'
ok "every hold of udev is let go" '[ "$(grep -c stop-exec $T/udev)" = "$(grep -c start-exec $T/udev)" ] && tail -1 $T/udev | grep -q start-exec'
rm $T/sys/class/extcon/extcon0/state; run "not attached" 501 560; ok "a board with no 5 V sense: as before" '[ $N = 0 ]'
ok "the loop calls it only on a settled device port" 'grep -q "DEV -ge 2 \] && rewake" $S'
for f in $D/assemble.sh $D/overlay/usr/local/lib/r36/friend-card.sh; do ok "$(basename $f): the second copy of the id is a link to the first" 'grep -q "ln -s /etc/machine-id .*var/lib/dbus/machine-id" $f && bash -n $f'; done
# (23 Dec 2026, evening) the first finished card was refused twice over: the id was still in the base the card is made from, and the gate counted lines where it meant writes. Both are looked at here, before a card is built
ok "patch-image.sh: a card from an older base gets the link too" 'grep -qF "echo \"rm /var/lib/dbus/machine-id\"; echo \"symlink /var/lib/dbus/machine-id /etc/machine-id\"" $D/../patch-image.sh && bash -n $D/../patch-image.sh'
UD=$(cat $S); C=$(grep -F "usb-drive.sh writes UDC outside start" $D/../image-gate.sh | sed 's/ || no .*//'); ok "the image gate's own count of the port's writes passes on this usb-drive.sh" '[ -n "$C" ] && eval "$C"'
UD="$UD"$'\n''echo $U > UDC'; ok "and one write more is refused" '[ -n "$C" ] && ! eval "$C"'
[ $bad = 0 ] && echo "usb wake and ids: all passed" || { echo "usb wake and ids: FAILED"; exit 1; }
