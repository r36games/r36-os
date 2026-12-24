#!/bin/bash
# Checked-against: the R36 Ultra's factory tree (ramoops at 0x110000, 960 KB, 128 KB records, a 512 KB console), fs/pstore/ram.c of 6.12.79 (ramoops_parse_dt), battery-dtb.sh (same way of reading back). 20 Dec 2026, 0.3.10.
# THE CRASH MEMORY. 20 Dec: an Ultra buzzed and restarted when a charger went in, and nothing was left to say why: the kernel can keep its last words through a restart, but our trees set no memory aside for them.
# The factory's own place for it, below everything the loaders and the kernel use. It lasts through a restart, not through a power-off. Three records (the rest of the factory's is for Android's log, which we do not have).
#   bash crash-dtb.sh <folder of .dtb>      (needs fdtput, fdtget)     CRASH_MEMORY=0: leaves every tree alone
set -euo pipefail; [ "${CRASH_MEMORY:-1}" = 1 ] || { echo "crash memory: off (CRASH_MEMORY=0)"; exit 0; }
N=/reserved-memory/ramoops@110000; n=0; skip=0
for f in "$1"/*.dtb; do
  case " $(fdtget "$f" / compatible 2>/dev/null) " in *rk3326*|*px30*) ;; *) skip=$((skip + 1)); continue;; esac
  [ "$(fdtget -t u "$f" / '#address-cells')" = 2 ] && [ "$(fdtget -t u "$f" / '#size-cells')" = 2 ] || { echo "addresses of another kind: $f"; exit 1; }
  fdtput -p -t s "$f" $N compatible ramoops; fdtput -t u "$f" /reserved-memory '#address-cells' 2; fdtput -t u "$f" /reserved-memory '#size-cells' 2; fdtget "$f" /reserved-memory ranges >/dev/null 2>&1 || fdtput "$f" /reserved-memory ranges
  fdtput -t x "$f" $N reg 0 110000 0 f0000; fdtput -t x "$f" $N record-size 20000; fdtput -t x "$f" $N console-size 80000; fdtput -t x "$f" $N ftrace-size 0; fdtput -t x "$f" $N pmsg-size 0
  [ "$(fdtget -t x "$f" $N reg)" = "0 110000 0 f0000" ] && [ "$(fdtget -t s "$f" $N compatible)" = ramoops ] && [ "$(fdtget -t x "$f" $N console-size)" = 80000 ] && [ "$(fdtget -t x "$f" $N record-size)" = 20000 ] && [ "$(fdtget -t u "$f" /reserved-memory '#size-cells')" = 2 ] || { echo "crash memory read back wrong: $f"; exit 1; }
  n=$((n + 1)); done
echo "crash memory: $n board files keep 960 KB at 0x110000 ($skip of another chip left alone)"; [ $n -gt 0 ] || { echo "no RK3326 tree to set"; exit 1; }
