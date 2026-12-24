#!/bin/bash
# Checked-against: patch-image.sh (the low steps, plain voltages only), battery-dtb.sh (the same shape: write, read back, stop on a miss) and the maker's own board file from
# the backup of the stock system (cpu0-opp-table, rows L1 to L3). 23 Dec 2026.
# THE PROCESSOR'S VOLTAGE BY GRADE. The maker times each chip and gives a good one less voltage; every console of ours ran on the poorest chip's. These are the maker's rows, beside
# the plain ones. Kernel patch 0007 (px30-cpu-grade.c) times the chip at each start and names the row; without it, or when it is unsure, the plain voltage holds as before.
#   bash cpu-grade-dtb.sh [--kernel <Image>] <folder of .dtb | one .dtb>      (needs fdtput, fdtget)
# --kernel (24 Dec 2026): the rows go on only when that kernel has the driver, the same words image-gate.sh looks for. a tested R36S card was refused at the very end: its kernel is an older
# one with no driver, and the rows had gone on all the same. (Rows and no driver do nothing: the kernel's opp/of.c reads a named row only when a driver names it.)
set -euo pipefail
if [ "${1:-}" = --kernel ]; then [ -s "$2" ] || { echo "no kernel to look at: $2"; exit 1; }; K=$2; shift 2
  [ "$(grep -c 'px30 grade' "$K" || true)" != 0 ] || { echo "processor voltage by grade: this kernel has no driver for it, so no rows: the plain voltage"; exit 0; }; fi
n=0; skip=0; MAX=1350000
if [ -d "$1" ]; then set -- "$1"/*.dtb; fi
for f in "$@"; do T=/opp-table-0
  fdtget "$f" $T/opp-1008000000 opp-hz > /dev/null 2>&1 || { skip=$((skip + 1)); continue; }
  for r in 408000000:950000:950000:950000 600000000:950000:950000:950000 816000000:1000000:1000000:950000 1008000000:1125000:1125000:1050000; do
    IFS=: read -r hz l1 l2 l3 <<< "$r"; N=$T/opp-$hz; plain=$(fdtget -t u "$f" $N opp-microvolt 2>/dev/null | cut -d' ' -f1) || true
    [ -n "$plain" ] || { echo "no $hz step in $f"; exit 1; }
    k=0; for v in $l1 $l2 $l3; do k=$((k + 1)); [ "$v" -le "$plain" ] || { echo "row L$k of $hz is above the plain voltage in $f"; exit 1; }
      fdtput -t u "$f" $N opp-microvolt-L$k $v $v $MAX; [ "$(fdtget -t u "$f" $N opp-microvolt-L$k)" = "$v $v $MAX" ] || { echo "row L$k of $hz read back wrong in $f"; exit 1; }; done; done
  n=$((n + 1)); done
echo "processor voltage by grade: $n board files with rows L1 to L3, $skip without a 1008 MHz step"
[ "$n" -gt 0 ]
