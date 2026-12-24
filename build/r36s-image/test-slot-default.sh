#!/bin/bash
# slot.sh setdef: DEFAULT names the given label whatever line it was on, and good.conf names the good slot (18 Dec 2026: with
# DEFAULT on line 1 the old sed wrote none, so an update never took). Runs setdef alone from slot.sh (SLOT_SH=) on a scratch BOOT.
set -u; H=$(cd "$(dirname "$0")" && pwd); S=${SLOT_SH:-$H/overlay/usr/local/lib/r36/slot.sh}; T=$(mktemp -d); fail=0
eval "$(sed -n "/^setdef() {/,/sync; }$/p" "$S")"; B=$T; EXT=$T/extlinux/extlinux.conf; mkdir -p $T/extlinux
for first in "DEFAULT a" "# boot menu" ""; do printf "%s\nDEFAULT a\nLABEL a\n  APPEND r36slot=a\nLABEL b\n  APPEND r36slot=b\n" "$first" | sed "/^$/d" > $EXT
  setdef b a; d=$(grep -c "^DEFAULT " $EXT); v=$(sed -n "s/^DEFAULT //p" $EXT); g=$(sed -n "s/^DEFAULT //p" $T/extlinux/good.conf)
  [ "$d" = 1 ] && [ "$v" = b ] && [ "$g" = a ] && grep -q "^LABEL b" $EXT || { echo "FAIL (first line \"$first\"): $d DEFAULT lines, DEFAULT=$v good.conf=$g"; fail=1; }; done
for f in $T/extlinux/*; do rm -f "$f"; done; rmdir $T/extlinux $T
[ $fail = 0 ] && echo "slot default: all passed"; exit $fail
