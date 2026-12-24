#!/bin/bash
# Checked-against: battery-dtb.sh. Two small trees (one with a simple-battery node and a charger at the 0.3.6 values, one without) are made with
# dtc; the script must set the gauge's three values and the charger's two on the first, leave the second alone, and say so.   bash test-battery-dtb.sh
set -uo pipefail; D=$(cd "$(dirname "$0")" && pwd); T=$(mktemp -d); bad=0
cat > $T/a.dts <<'D'
/dts-v1/; / { model = "a"; battery { compatible = "simple-battery"; voltage-min-design-microvolt = <3300000>; voltage-max-design-microvolt = <4100000>; charge-full-design-microamp-hours = <3000000>; constant-charge-current-max-microamp = <1500000>; };
  i2c@ff180000 { pmic@20 { charger { monitored-battery = <1>; }; }; }; };
D
cat > $T/b.dts <<'D'
/dts-v1/; / { model = "b"; leds { compatible = "gpio-leds"; }; };
D
mkdir $T/t; dtc -q -I dts -O dtb -o $T/t/a.dtb $T/a.dts && dtc -q -I dts -O dtb -o $T/t/b.dtb $T/b.dts; cp $T/t/b.dtb $T/b.before
out=$(bash $D/battery-dtb.sh $T/t) || { echo "FAIL the script stopped: $out"; bad=1; }
for p in "voltage-min-design-microvolt 3000000" "charge-full-design-microamp-hours 3124000" "voltage-max-design-microvolt 4200000" "constant-charge-current-max-microamp 500000"; do set -- $p
  [ "$(fdtget -t u $T/t/a.dtb /battery $1)" = $2 ] && echo "ok   $1 = $2" || { echo "FAIL $1 is $(fdtget -t u $T/t/a.dtb /battery $1)"; bad=1; }; done
[ "$(fdtget -t u $T/t/a.dtb /i2c@ff180000/pmic@20/charger input-current-limit-microamp)" = 500000 ] && echo "ok   the charger's input limit = 500000" || { echo "FAIL the charger's input limit"; bad=1; }
grep -q "charger: 1 board files at 500 mA to the battery, 1 of them at 500 mA from the charger" <<< "$out" && echo "ok   it says that too" || { echo "FAIL its charger line: $out"; bad=1; }
cmp -s $T/t/b.dtb $T/b.before && echo "ok   a tree with no battery node is left as it was" || { echo "FAIL the tree with no battery node changed"; bad=1; }
grep -q "1 board files at min 3000 mV, full 3124 mAh, max 4200 mV (1 with no simple-battery node)" <<< "$out" && echo "ok   it says so: $out" || { echo "FAIL its line: $out"; bad=1; }
rm -f $T/t/*.dtb $T/*.dts $T/b.before; rmdir $T/t $T; [ $bad = 0 ] && echo "battery dtb: all passed" || { echo "battery dtb: FAILED"; exit 1; }
