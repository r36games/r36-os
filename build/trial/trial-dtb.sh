#!/bin/bash
# Checked-against: cpu-grade-dtb.sh (write, read back, stop on a miss), the maker's own board file (gpu-opp-table: rows L0 to L3, highest voltage 1.175 V; dmc-opp-table: 786 MHz at 1.10 V, there but switched off) and
# raw (fdt.dts, devfreq.txt, regulator_summary.txt): the older system ran this very console for 12 hours with the memory at 786 MHz (1.10 V, no timing table) and the graphics at 600 MHz (1.15 V). 23 Dec 2026.
# THE BOARD FILES OF THE FAST SETTINGS, beside the plain one and never instead of it (r36-trial.sh starts them, one start at a time).
#   best  graphics 600 MHz at 1.175 V (the maker has no 600 row: his highest graphics voltage, the same for every grade), the maker's graphics voltages by chip grade for the steps he has, memory 786 MHz
#   mem   best without the memory's 786 MHz      gpu   best without the graphics' 600 MHz
#   The memory's timing: our table was never run at 786, and the older system had none (the start-up firmware's own were used, the same firmware interface 0x106), so a file with 786 has no table either.
#   bash trial-dtb.sh <board file> <folder>      writes <folder>/trial-best/<name>, trial-mem/<name>, trial-gpu/<name>      (needs fdtput, fdtget)
set -euo pipefail; F=$1; O=$2; N=$(basename "$F"); MAX=1350000; TOP=1175000
die() { echo "trial board file: $*"; exit 1; }
num() { fdtget -t u "$1" "$2" "$3" 2>/dev/null | xargs; }
put() { local f=$1 n=$2 p=$3; shift 3; fdtput -t u "$f" "$n" "$p" "$@"; [ "$(num "$f" "$n" "$p")" = "$*" ] || die "$n $p read back wrong"; }
G=/opp-table-1; M=/dmc_opp_table; num "$F" $G/opp-600000000 opp-hz | grep -q . && die "$N has a 600 MHz graphics step already"; num "$F" $M/opp-786000000 opp-hz | grep -q . && die "$N has a 786 MHz memory step already"
[ "$(num "$F" $G/opp-520000000 opp-microvolt)" = "$TOP $TOP $MAX" ] || die "the 520 MHz graphics step is not as expected in $N"; [ "$(num "$F" $M/opp-666000000 opp-microvolt | cut -d' ' -f1)" = 1050000 ] || die "the 666 MHz memory step is not as expected in $N"
[ -n "$(num "$F" /dmc ddr_timing)" ] || die "no memory timing table in $N"
grade() { local r hz v k plain; for r in 200000000:950000:950000:950000 300000000:950000:950000:950000 400000000:1025000:975000:950000 480000000:1100000:1050000:1000000 520000000:1150000:1100000:1050000; do IFS=: read -r hz v <<< "$r"
    plain=$(num "$1" $G/opp-$hz opp-microvolt | cut -d' ' -f1); [ -n "$plain" ] || die "no $hz graphics step in $N"; k=0
    for v in ${v//:/ }; do k=$((k + 1)); [ "$v" -le "$plain" ] || die "row L$k of $hz is above the plain voltage"; put "$1" $G/opp-$hz opp-microvolt-L$k $v $v $MAX; done; done; }
gpu600() { fdtput -c "$1" $G/opp-600000000; put "$1" $G/opp-600000000 opp-hz 0 600000000; put "$1" $G/opp-600000000 opp-microvolt $TOP $TOP $MAX; }
mem786() { fdtput -c "$1" $M/opp-786000000; put "$1" $M/opp-786000000 opp-hz 0 786000000; put "$1" $M/opp-786000000 opp-microvolt 1100000; fdtput -d "$1" /dmc ddr_timing; [ -z "$(num "$1" /dmc ddr_timing)" ] || die "the timing table is still named"; }
for t in best mem gpu; do mkdir -p "$O/trial-$t"; D=$O/trial-$t/$N; cp "$F" "$D"; grade "$D"; [ $t = gpu ] || gpu600 "$D"; [ $t = mem ] || mem786 "$D"; done
echo "trial board files: $N, best (graphics 600, memory 786, graphics voltage by grade), and best without each of the two"
