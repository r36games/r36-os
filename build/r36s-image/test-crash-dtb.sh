#!/bin/bash
# Checked-against: crash-dtb.sh. Small trees made with dtc: one of ours, one that has a reserved-memory node already, one of another chip. 20 Dec 2026.   bash test-crash-dtb.sh [a real .dtb]
set -uo pipefail; D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); bad=0; ok() { if [ "$1" = "$2" ]; then echo "ok   $3"; else echo "FAIL $3: $1"; bad=1; fi; }; mkdir $T/t $T/off
echo '/dts-v1/; / { #address-cells = <2>; #size-cells = <2>; compatible = "gameconsole,r36u", "rockchip,rk3326"; chosen { }; };' | dtc -q -I dts -O dtb -o $T/t/a.dtb
echo '/dts-v1/; / { #address-cells = <2>; #size-cells = <2>; compatible = "x,y", "rockchip,rk3326"; reserved-memory { #address-cells = <2>; #size-cells = <2>; ranges; cma { size = <0 0x4000000>; }; }; };' | dtc -q -I dts -O dtb -o $T/t/b.dtb
echo '/dts-v1/; / { #address-cells = <1>; #size-cells = <1>; compatible = "other,chip"; };' | dtc -q -I dts -O dtb -o $T/t/c.dtb; cp $T/t/c.dtb $T/c.was; [ -n "${1:-}" ] && cp "$1" $T/t/real.dtb
cp $T/t/a.dtb $T/off/; CRASH_MEMORY=0 bash $D/crash-dtb.sh $T/off >/dev/null; ok "$(cmp $T/off/a.dtb $T/t/a.dtb && echo same)" same "switched off: the tree is left as it was"
out=$(bash $D/crash-dtb.sh $T/t) || { echo "FAIL it stopped: $out"; bad=1; }; N=/reserved-memory/ramoops@110000
for f in $T/t/a.dtb $T/t/b.dtb $([ -n "${1:-}" ] && echo $T/t/real.dtb); do ok "$(fdtget -t x $f $N reg)" "0 110000 0 f0000" "$(basename $f): the place"; ok "$(dtc -q -I dtb -O dts $f >/dev/null && echo reads)" reads "$(basename $f): still a whole tree"; done
ok "$(fdtget -t x $T/t/b.dtb /reserved-memory/cma size)" "0 4000000" "what was set aside before is still there"; ok "$(cmp $T/t/c.dtb $T/c.was && echo same)" same "a tree of another chip is left alone"
bash $D/crash-dtb.sh $T/t >/dev/null; ok "$(fdtget -l $T/t/a.dtb /reserved-memory | wc -l)" 1 "run twice: one place, not two"; echo "$out"; [ $bad = 0 ] && echo "crash dtb: all passed" || { echo "crash dtb: FAILED"; exit 1; }
