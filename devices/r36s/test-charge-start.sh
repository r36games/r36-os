#!/bin/bash
# Checked-against: devices/r36s/overlay/usr/local/lib/r36/charge-start.sh and usr/local/lib/r36/r36s-charge.py (the charge-only start),
# build/r36s-image/overlay/usr/local/lib/r36/pmic.py (the charger chip), r36-keys.py (empty_policy), devreport.py (early, charging),
# devices/r36-ultra/test-charge-start.sh (the same fake sysfs method). 17 Dec 2026.
# CHARGING THAT ALWAYS WORKS (0.3.6.2), no hardware: a made-up /sys, /etc and charger chip (pmic.json) for each case.
#   off / on x wall charger / computer port, low, critical, brown-out, unreadable parts; input limits and the charger after an
#   unplug or a pause; the empty-battery stop; the early report within 3 s and the charging samples in it.
# The shell answer (charge-start.sh, the unit's ExecCondition) and r36s-charge's decide() must agree on every case.
#   bash devices/r36s/test-charge-start.sh
set -u; T=$(cd "$(dirname "$0")/../.." && pwd); O=$T/build/r36s-image/overlay; D=$T/devices/r36s/overlay; bad=0
SH=$D/usr/local/lib/r36/charge-start.sh; PY=$D/usr/local/lib/r36/r36s-charge.py; W=$(mktemp -d /tmp/r36-charge-test.XXXXXX)
trap 'find "$W" -type f -delete; find "$W" -depth -type d -exec rmdir {} \;' EXIT
for f in "$SH" "$PY" "$O/usr/local/lib/r36/pmic.py"; do [ -f "$f" ] || { echo "FAIL missing $f"; exit 1; }; done
grep -q "^ExecCondition=/bin/sh /usr/local/lib/r36/charge-start.sh$" $D/etc/systemd/system/r36-charge.service || { echo "FAIL r36-charge.service does not ask charge-start.sh"; bad=1; }
grep -q "^WantedBy=sysinit.target$" $D/etc/systemd/system/r36-charge.service || { echo "FAIL r36-charge.service not in sysinit"; bad=1; }
mkroot() { # mkroot DIR ONLINE F5 MV: the charger, the battery, the chip
  local R=$1; mkdir -p $R/sys/class/power_supply/rk817-charger $R/sys/class/power_supply/battery $R/sys/kernel/debug/regmap/0-0020 $R/etc/r36
  cp $T/devices/r36s/device.json $R/etc/r36/device.json; echo Mains > $R/sys/class/power_supply/rk817-charger/type
  echo $2 > $R/sys/class/power_supply/rk817-charger/online; echo Battery > $R/sys/class/power_supply/battery/type
  [ -n "$4" ] && echo $(( $4 * 1000 )) > $R/sys/class/power_supply/battery/voltage_avg; echo 20 > $R/sys/class/power_supply/battery/capacity
  [ -n "$3" ] && printf 'e4: 07\ne5: db\ne6: 40\nf0: %s\nf5: %s\nf6: 00\n' $([ $2 = 1 ] && echo 40 || echo 00) $3 > $R/sys/kernel/debug/regmap/0-0020/registers; true; }
n=0
run() { local name=$1 online=$2 f5=$3 mv=$4 wsh=$5 wkind=$6 R got kind; n=$((n + 1)); R=$W/c$n; mkroot $R $online "$f5" "$mv"
  R36_CHARGE_ROOT=$R sh $SH; got=$?
  kind=$(R36_CHARGE_ROOT=$R R36_LIB=$O/usr/local/lib/r36 python3 -I -B $PY | sed -n 's/^charge: \([a-z]*\):.*/\1/p')
  if [ $got = $wsh ] && [ "$kind" = "$wkind" ] && { { [ $got = 0 ] && [ "$kind" != start ]; } || { [ $got = 1 ] && [ "$kind" = start ]; }; }; then echo "ok   $name ($kind)"
  else echo "FAIL $name: charge-start.sh exit $got (want $wsh), r36s-charge $kind (want $wkind)"; bad=1; fi; }
run "off, wall charger plugged in: charging screen"                      1 40 3900 0 charge
# (0.3.7) the charger plugged into a RUNNING console (the system has started: /run/r36-stage), the chip reading a charger start, even a
# low battery: the fast answer says no, so no charging screen over the menu (0.3.6.2: black, the charging screen, the link gone)
R=$W/up; mkroot $R 1 40 3300; mkdir -p $R/run; echo 4 > $R/run/r36-stage; R36_CHARGE_ROOT=$R sh $SH; g=$?
[ $g = 1 ] && echo "ok   plugged in while running (charger start, 3300 mV): no charging screen, the menu stays" || { echo "FAIL plugged in while running: charge-start.sh exit $g (want 1)"; bad=1; }
grep -qx "ConditionPathExists=!/run/r36-stage" $D/etc/systemd/system/r36-charge.service && grep -qx "RemainAfterExit=yes" $D/etc/systemd/system/r36-charge.service && echo "ok   r36-charge.service never runs once started (!/run/r36-stage, once per boot)" || { echo "FAIL r36-charge.service lacks the started-system guard"; bad=1; }
run "off, computer port plugged in: charging screen"                     1 40 3700 0 charge
run "forced off or flat, then the charger (0xF5 0x41): charging screen"  1 41 3500 0 charge
run "on by power, wall charger, good battery: normal start"              1 c0 3900 1 start
run "on by power, computer port, good battery: normal start"             1 80 3800 1 start
run "low: on by power with a charger, 3400 mV: held charging"            1 80 3400 0 low
run "low: on by the charger, 3300 mV: held charging"                     1 40 3300 0 low
run "critical: no charger, 3300 mV: Battery empty, then off"             0 80 3300 0 empty
run "no charger, 3700 mV: normal start"                                  0 80 3700 1 start
run "brown-out: the charger restarted it at 3260 mV: held charging"      1 41 3260 0 low
run "charger in, no register, good battery: normal start"                1 "" 3900 1 start
run "charger start, battery unreadable: charging screen"                 1 40 "" 0 charge
run "no charger, battery unreadable: normal start"                       0 80 "" 1 start
# the rest: pure functions and the fake chip
R36_CHARGE_ROOT=$W/c1 R36_LIB=$O/usr/local/lib/r36 python3 -I -B - "$O" "$D" "$W" <<'PY' || bad=1
import importlib.machinery, importlib.util, json, os, sys, time
O, D, W = sys.argv[1:4]; sys.path.insert(0, O + '/usr/local/lib/r36'); import pmic
bad = 0
def ok(c, name):
    global bad
    print(('ok   ' if c else 'FAIL ') + name); bad |= not c
def load(name, path):
    s = importlib.util.spec_from_loader(name, importlib.machinery.SourceFileLoader(name, path)); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
c = pmic.power_cfg()
ok(c['charge_ua'] == 500000 and c['safe_start_mv'] == 3450 and c['critical_mv'] == 3350, 'R36S board numbers: 500 mA charge, safe start 3450 mV, critical 3350 mV')
ok(pmic.chg_in_value(1500000, 4500000) == 0xDB, 'input: 1.5 A limit over a 4.5 V floor is 0xDB, as the driver writes (wall charger and computer alike)')
ok(pmic.chg_in_value(500000, 4500000) == 0xD9, 'input: a 500 mA limit is the 450 mA step (never over a computer port)')
ok([pmic.chg_cur_sel(u) for u in (500000, 1000000, 1500000, 3500000, 100)] == [7, 0, 1, 6, 7], 'charge current: 500 mA 7, 1 A 0, 1.5 A 1, 3.5 A 6, never under 500 mA')
json.dump({'e5': 0x00, 'e6': 0x00, 'e4': 0x01}, open(pmic.R + '/pmic.json', 'w'))
ok(c['input_ua'] == 500000, 'R36S board: 500 mA from the charger (0.3.10, as the factory tree; 1.5 A before)')
ok(pmic.hold_limits(c) and pmic.read(0xE5) == 0xD9, 'after an unplug cleared 0xE5 (the chip forgets it): the floor and limit are back')
ok(pmic.charge_on(c) and pmic.read(0xE6) & 0x40 and pmic.read(0xE4) == 0x07, 'charging paused (smart charge) and at 1.5 A: back on at 500 mA for the time off')
s = pmic.snapshot(); ok(s.get('input') == 'floor 4.5 V, limit 450 mA' and s.get('charging_enabled') is True and s.get('charge_ma') == 500, 'the report reads the chip back in words: ' + json.dumps({k: s.get(k) for k in ('input', 'charge_ma', 'switched_on_by')}))
ch = load('r36s_charge', D + '/usr/local/lib/r36/r36s-charge.py')
ok(not ch.may_start(c, 3260) and not ch.may_start(c, 3449) and ch.may_start(c, 3450) and ch.may_start(c, None), 'power held: no start under 3450 mV (brown-out), a start at 3450 mV or with no reading')
ok(ch.level(0) == 0 and ch.level(3) == 1 and ch.level(50) == 3 and ch.level(100) == 5, 'battery picture: 0, 3, 50, 100 % show 0, 1, 3, 5 bars')
for k in ('charge', 'low', 'empty'):
    f = ch.frame(k, 30); ok(f is not None and len(f) == 640 * 480 * 4, 'picture %s: 640x480, 32 bits' % k)
dg = ch.sheet(); ok(dg is not None and ch.with_percent(ch.frame('charge', 47), 47, dg) != ch.frame('charge', 47), 'the percent is drawn on the picture')
k = load('r36_keys', O + '/usr/local/lib/r36/r36-keys.py')
def seq(rs, menu=False):
    n, out = 0, []
    for pl, pct, mv in rs: n, off, _ = k.empty_policy(n, pl, pct, mv, c, menu); out.append(off)
    return out
ok(c['empty_percent'] == 2, 'one floor: empty_percent 2 %, the runtime\'s criticalBattery')
ok(seq([(0, 2, 3500)] * 3) == [False, False, True], 'empty stop, no runtime up: at 2 %, three readings (30 s), then a clean power off')
ok(seq([(0, 2, 3500)] * 9, True) == [False] * 8 + [True], 'empty stop, runtime up: the runtime owns it (8 readings, 16 s); this waits 9 readings (90 s) as the backstop')
ok(seq([(0, 3, 3500)] * 5) == [False] * 5, 'empty stop: not at 3 % (the runtime\'s 2 % floor first)')
ok(seq([(0, 40, 3300)] * 3) == [False, False, True], 'empty stop: under 3350 mV whatever the gauge says')
ok(not any(seq([(1, 1, 3300)] * 12)), 'empty stop: never on a charger')
ok(not any(seq([(0, 2, 3900)] * 12)), 'empty stop: not on a gauge glitch (2 % at 3.9 V)')
ok(seq([(0, 2, 3500), (0, 2, 3500), (0, 9, 3700), (0, 2, 3500), (0, 2, 3500)]) == [False] * 5, 'empty stop: one good reading starts the count again')
# Charge to 100% (runtime Settings > Battery writes settings.json power.smartCharge) honoured when the console is off
st = pmic.R + '/opt/ultra-run/state'; os.makedirs(st, exist_ok=True)
def chip_after(smart, pct, was):
    json.dump({'power': {'smartCharge': smart}}, open(st + '/settings.json', 'w')); json.dump({'e6': 0x40 if was else 0, 'e4': 7, 'e5': 0xDB}, open(pmic.R + '/pmic.json', 'w'))
    pmic.charge_on(c, pct); return bool(pmic.read(0xE6) & 0x40)
ok(chip_after(True, 85, True) is False, 'smart charging on, 85 %: the charger held off while the console is off (stops at 80 %)')
ok(chip_after(True, 60, False) is True, 'smart charging on, 60 %: charging while off (goes on at 75 %)')
ok(chip_after(True, 77, False) is False and chip_after(True, 77, True) is True, 'smart charging on, 77 %: as it was (the 75-80 band)')
ok(chip_after(False, 85, False) is True and chip_after(False, 99, False) is True, 'Charge to 100% (smartCharge false): always charging while off')
# (0.3.7) r36-keys changes only the bits it means to: a tested R36S on 0.3.6.2 had 0xE6 0xf1 before r36-keys and 0x24 after
json.dump({'e6': 0xF1, 'e4': 0x2F, 'e5': 0xDB}, open(pmic.R + '/pmic.json', 'w'))
ok(k.chg_en(False) and pmic.read(0xE6) == 0xB1 and k.chg_en(True) and pmic.read(0xE6) == 0xF1, 'r36-keys pause and resume: 0xE6 0xf1 -> 0xb1 -> 0xf1, only CHRG_EN moves')
k.CHG['cur0'] = None; open(pmic.R + '/r36-charge-default', 'w').close(); k.DEF = pmic.R + '/r36-charge-default'
ok(k.cur_set(True) and pmic.read(0xE4) == 0x2F and k.cur_set(False) and pmic.read(0xE4) == 0x2F, 'r36-keys current: 0xE4 0x2f keeps its upper bits (500 mA is already 7)')
ok(k.restore() is None and pmic.read(0xE6) == 0xF1, 'restore leaves 0xE6 as the chip had it, charging on')
dr = load('devreport', O + '/usr/local/lib/r36/devreport.py')
dr.BOOT = W + '/boot'; dr.D = dr.BOOT + '/r36-reports'; os.makedirs(dr.D, exist_ok=True)
t0 = time.time(); dr.mark(); took = time.time() - t0; r = json.load(open(dr.D + '/1.json'))
ok(took < 3 and r['stage'] == 'early' and 'power' in r and os.path.exists(dr.BOOT + '/R36-REPORT.txt') and 'EARLY' in open(dr.BOOT + '/R36-REPORT.txt').read(), 'early report: written %.2f s after the marker, power section and BOOT/R36-REPORT.txt' % took)
dr.charging('charge', 'test'); dr.charging('charge', 'test'); r = json.load(open(dr.D + '/1.json'))
ok(r['stage'] == 'charging' and len(r['charge_log']) == 2 and open(dr.D + '/1.txt').read().count('(charging screen)') == 2, 'charging samples: two in the json and the text')
sys.exit(1 if bad else 0)
PY
[ $bad = 0 ] && echo "charge start: all passed" || { echo "charge start: FAILED"; exit 1; }
