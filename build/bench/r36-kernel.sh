#!/bin/bash
# Checked-against: slot.sh (BOOT's extlinux.conf, DEFAULT and the labels a and b, r36slot.txt; a trial start goes back at once), bench-kernel.sh (what Image-bench is). 20 Dec 2026.
# THE MEASURING KERNEL, on a test card only, for ONE start. The usual kernel is always the one that starts by itself.
#   r36-kernel status       which kernel runs, and which starts next
#   r36-kernel bench        the next start, and only that one, uses Image-bench (the same system drive, the same settings)
#   r36-kernel normal       changed your mind before that start
#   r36-kernel back         (r36-kernel-back.service, early in every start) the usual kernel is the next one again
# If a measuring start never gets as far as that: copy extlinux/good.conf over extlinux/extlinux.conf on BOOT, on any computer.
set -u; X=${R36_ROOT:-}; B=$X/boot/firmware; E=$B/extlinux/extlinux.conf; K=$B/Image-bench
[ -s $X/etc/r36/test-key.pub ] && grep -q -- "-TEST" $X/etc/r36/version || { echo "not a test card"; exit 1; }
def() { sed -n 's/^DEFAULT \([a-z]*\).*/\1/p' "$E" | head -1; }
strip() { awk '/^LABEL /{skip=($2=="bench")} !skip' "$E"; }
put() { { echo "DEFAULT $1"; cat; } > "$E.new" && grep -q "^LABEL $1\$" "$E.new" && [ "$(grep -c '^LABEL ' "$E.new")" -ge 2 ] && sync "$E.new" && mv -f "$E.new" "$E" && sync "$B" || { rm -f "$E.new"; echo "BOOT was not changed"; exit 1; }; }
good() { local g; g=$(sed -n 's/^r36good=\([ab]\).*/\1/p' $B/r36slot.txt 2>/dev/null); echo "${g:-a}"; }
case "${1:-status}" in
  status) echo "running $(uname -r) next $([ "$(def)" = bench ] && echo bench || echo normal)";;
  bench) [ -s "$K" ] || { echo "no measuring kernel on this card"; exit 1; }; S=$(sed -n 's/.*r36slot=\([ab]\).*/\1/p' $X/proc/cmdline); S=${S:-$(good)}; [ "$(def)" = "$S" ] || [ "$(def)" = bench ] || { echo "an update is waiting for its first start: start the console once first"; exit 1; }
    { strip | grep -v '^DEFAULT '; strip | awk -v s="$S" '/^LABEL /{on=($2==s); if (on) print "LABEL bench"; next} on' | sed 's#LINUX /Image$#LINUX /Image-bench#'; } > "$E.b"; grep -q 'LINUX /Image-bench$' "$E.b" || { rm -f "$E.b"; echo "BOOT was not changed"; exit 1; }
    put bench < "$E.b"; rm -f "$E.b"; echo "the next start, and only that one, uses the measuring kernel";;
  normal|back) [ "$(def)" = bench ] || { [ "$1" = back ] || echo "the next start is the usual kernel"; exit 0; }; strip | grep -v '^DEFAULT ' > "$E.b"; put "$(good)" < "$E.b"; rm -f "$E.b"; echo "the next start is the usual kernel"; logger -t r36-kernel "running $(uname -r); the next start is the usual kernel" 2>/dev/null; true;;
  *) echo "status | bench | normal"; exit 2;;
esac
