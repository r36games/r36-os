#!/bin/bash
# Checked-against: cpu-grade-dtb.sh, patch-image.sh (its one call), image-gate.sh (the voltage rows and the kernel go together), devices/*/components.lock (the kernel line). 24 Dec 2026
# THE VOLTAGE ROWS AND THE KERNEL OF EACH CONSOLE GO TOGETHER, known before a build and not at the end of one. For every console whose lock names a kernel: the real kernel out of the parts store and
# a small board file through the real script, then the finished image's own rule. Then a kernel with the driver and one without.
#   ARTIFACTS=$HOME/r36os-build/artifacts bash build/r36s-image/test-cpu-grade.sh        needs dtc, fdtget, fdtput
set -uo pipefail; H=$(cd "$(dirname "$0")" && pwd); R=$(cd "$H/../.." && pwd); A=${ARTIFACTS:-$HOME/r36os-build/artifacts}; T=$(mktemp -d); bad=0; n=0; ok() { echo "ok   $*"; }; no() { echo "FAIL $*"; bad=1; }
for c in dtc fdtget fdtput; do command -v $c > /dev/null || { echo "FAIL no $c"; exit 1; }; done
board() { { echo '/dts-v1/; / { opp-table-0 {'; for r in 408000000:950000 600000000:950000 816000000:1050000 1008000000:1175000; do echo "opp-${r%:*} { opp-hz = /bits/ 64 <${r%:*}>; opp-microvolt = <${r#*:} ${r#*:} 1350000>; };"; done; echo '}; };'; } | dtc -q -I dts -O dtb -o $1 -; }
rows() { fdtget $1 /opp-table-0/opp-1008000000 opp-microvolt-L1 > /dev/null 2>&1 && echo 1 || echo 0; }; plain() { fdtget -t u $1 /opp-table-0/opp-1008000000 opp-microvolt | cut -d' ' -f1; }
one() { local name=$1 K=$2 d; board $T/b.dtb; bash $H/cpu-grade-dtb.sh --kernel $K $T/b.dtb > $T/out 2>&1 || { no "$name: $(cat $T/out)"; return; }
  d=$(grep -c 'px30 grade' $K || true); [ "$d" = 0 ] || d=1; [ "$(rows $T/b.dtb)" = $d ] && [ "$(plain $T/b.dtb)" = 1175000 ] && ok "$name: driver $d, rows $(rows $T/b.dtb), the plain voltage untouched" || no "$name: driver $d but rows $(rows $T/b.dtb)"; }
echo "nothing here" > $T/without; echo "px30 grade L2" > $T/with; one "a kernel without the driver" $T/without; one "a kernel with it" $T/with
for L in $R/devices/*/components.lock; do k=$(awk '$1=="kernel"{print $2}' $L); [ -n "$k" ] || continue; n=$((n+1)); [ -s $A/$k ] || { no "$L: no $A/$k"; continue; }; one "$(basename $(dirname $L)), $k" $A/$k; done
board $T/b.dtb; bash $H/cpu-grade-dtb.sh --kernel $T/none $T/b.dtb > /dev/null 2>&1 && no "no kernel to look at, and it went on" || ok "no kernel to look at: it stops"
grep -q 'cpu-grade-dtb.sh --kernel \$T/Image.on-card' $R/build/patch-image.sh && ok "the build asks with the kernel that is on the card" || no "the build puts rows on without looking at the kernel"
[ -z "${KERNEL:-}" ] || one "the kernel this build is given" $KERNEL/Image; [ $n -gt 0 ] || echo "note: no lock names a kernel yet, so only the two made-up ones were tried"; [ $bad = 0 ] && echo "voltage rows and kernels go together: passed" || { echo "voltage rows and kernels: FAILED"; exit 1; }
