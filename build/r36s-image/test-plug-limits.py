#!/usr/bin/env python3
# Checked-against: r36-keys.py (limits_tick, power_tick, charge_tick, cur_set), pmic.py (R36_CHARGE_ROOT: a pretend chip), the factory trees of both consoles (max_input_current 500, max_chrg_current 500), rk817_charger.c
# (1.5 A written into 0xE5 at probe and at every unplug). 20 Dec 2026.   python3 test-plug-limits.py <folder with r36-keys.py and pmic.py> [device.json]
# What the charger chip holds at the moment a charger goes in: never more than the board's own numbers.
import importlib.util, json, os, sys, tempfile
src, dev = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else None); T = tempfile.mkdtemp(); R = os.environ['R36_CHARGE_ROOT'] = T; fails = 0
def ok(c, m):
    global fails; print(('ok   ' if c else 'FAIL ') + m); fails += not c
def put(f, s): os.makedirs(os.path.dirname(T + f), exist_ok=True); open(T + f, 'w').write(str(s))
board = json.load(open(dev)) if dev else {};  put('/etc/r36/device.json', json.dumps(board))
P = '/sys/class/power_supply/'; put(P + 'battery/type', 'Battery'); put(P + 'battery/capacity', 60); put(P + 'battery/voltage_avg', 3900000); put(P + 'battery/status', 'Discharging'); put(P + 'rk817-charger/type', 'USB'); put(P + 'rk817-charger/online', 0)
chip = lambda **k: json.dump({x[1:]: v for x, v in k.items()}, open(T + '/pmic.json', 'w')); get = lambda r: json.load(open(T + '/pmic.json'))[r]
chip(_e4=0x21, _e5=0xdb, _e6=0x61, _f0=0x82, _f5=0x10, _f6=0x08)   # (an R36 Ultra's own reading of 20 Dec 05:36, unplugged: 1.5 A in, 1.5 A to the battery)
sys.path.insert(0, src); sys.argv = ['r36-keys.py']; spec = importlib.util.spec_from_file_location('keys', os.path.join(src, 'r36-keys.py')); k = importlib.util.module_from_spec(spec); spec.loader.exec_module(k)
k.BAT = T + P + 'battery/'; k.RUN = T + '/charge.json'; k.DEF = T + '/cur0'; k.host_role = lambda: False; k.game = lambda: False; k.smart = lambda: True; k.soc_temp = lambda: 50000; k.runtime_up = lambda: True; k.syslog.syslog = lambda *a: None
g = k.glob.glob; k.glob.glob = lambda p: g(T + p) if p.startswith('/sys/class/power_supply') else g(p)
ilim = lambda: k.pmic.ILIM_MA[get('e5') & 7]; cur = lambda: k.pmic.CUR_MA[get('e4') & 7]
if hasattr(k.pmic, 'board_limits'): k.pmic.board_limits(); ok(ilim() <= 500 and cur() <= 500 and get('e6') == 0x61, 'the early step at start, before r36-keys: %d mA in, %d mA to the battery, charging left as it was' % (ilim(), cur())); chip(_e4=0x21, _e5=0xdb, _e6=0x61, _f0=0x82, _f5=0x10, _f6=0x08)
else: ok(False, 'there is an early step at start')
k.charge_tick(1000.0); ok(ilim() <= 500 and get('e5') & 0x88 == 0x88, 'unplugged, before any charger: the input limit is already the board\'s (%d mA), both switches on' % ilim()); ok(cur() <= 500, 'and the battery\'s current (%d mA)' % cur()); ok((get('e5') >> 4) & 7 == 5, 'the 4.5 V floor is as it was')
chip(_e4=get('e4'), _e5=0xdb, _e6=get('e6'), _f0=0x82, _f5=0x10, _f6=0x08); k.charge_tick(1001.1); ok(ilim() <= 500, 'the driver writes 1.5 A again at an unplug: put right within about a second (%d mA), not at the 10 s look' % ilim())
put(P + 'rk817-charger/online', 1); k.charge_tick(1012.0); ok(ilim() <= 500 and cur() <= 500 and get('e6') & 0x40, 'plugged in at 60 %%: it charges, %d mA in, %d mA to the battery' % (ilim(), cur()))
put(P + 'battery/capacity', 89); k.charge_tick(1023.0); ok(not get('e6') & 0x40, 'at 89 % it pauses as before'); put(P + 'rk817-charger/online', 0); k.charge_tick(1034.0); ok(get('e6') & 0x40 and ilim() <= 500 and cur() <= 500, 'unplugged: on again, still at the board\'s numbers')
k.restore(); ok(cur() <= 500 and get('e6') & 0x40, 'at the end of the program the charger is left on, at the board\'s current')
print('PLUG LIMITS TEST', 'FAILED (%d)' % fails if fails else 'PASSED'); sys.exit(bool(fails))
