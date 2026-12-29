#!/usr/bin/python3
# Checked-against: kernel 6.12.79 include/linux/mfd/rk808.h (RK817_PMIC_CHRG_OUT 0xe4 CHRG_CUR_SEL bits 2:0, RK817_PMIC_CHRG_IN 0xe5
# USB_VLIM_EN bit 7, USB_VLIM_SEL bits 6:4, USB_ILIM_EN bit 3, USB_ILIM_SEL bits 2:0, RK817_PMIC_CHRG_TERM 0xe6 CHRG_EN bit 6,
# RK817_SYS_STS 0xf0 PLUG_IN_STS bit 6, RK817_ON_SOURCE_REG 0xf5, RK817_OFF_SOURCE_REG 0xf6), drivers/power/supply/rk817_charger.c
# (rk817_chg_cur_to_reg: 500 mA is 7, 1000..3500 mA are 0..6; the input limit it writes at probe and on every unplug: 4.5 V, 1.5 A,
# because "the bits of RK817_PMIC_CHRG_IN reset whenever the power cord is unplugged"), the ArkOS tree for the clone type 2 with
# amplifier (rk817 charger: min_input_voltage 4500, max_input_current 1500; battery power_off_thresd 3300), r36-keys.py (the same
# chip over /dev/i2c with I2C_SLAVE_FORCE). 17 Dec 2026.
# THE CHARGER CHIP (0.3.6.2), one place for every program that reads or sets it: r36s-charge (the charge-only start), r36-keys.py
# (input limits held, the empty-battery stop), devreport.py (the PMIC lines in every report) and r36-charge-on.service (the charger on at every power off).
# Reads are one combined write-read transaction (I2C_RDWR), so the driver can never slip a transfer between choosing the register
# and reading it (0.3.7: r36-keys' two-transfer reads did, and wrote wrong bits into 0xE6 and 0xE4); the regmap in debugfs only
# when there is no i2c-dev (it reads all 256 registers each time).
# Tests: R36_CHARGE_ROOT=<folder> reads <folder>/sys/... and reads and writes <folder>/pmic.json ({"e5": 219, ...}), not the chip.
import ctypes, fcntl, glob, json, os, re
R = os.environ.get('R36_CHARGE_ROOT', '')
CHRG_OUT, CHRG_IN, CHRG_TERM, SYS_STS, ON_SRC, OFF_SRC = 0xE4, 0xE5, 0xE6, 0xF0, 0xF5, 0xF6
ILIM_MA = (80, 450, 850, 1500, 1750, 2000, 2500, 3000)   # USB_ILIM_SEL 0..7 (Rockchip's rk817 table; the driver's 0x03 is its 1.5 A)
CUR_MA = {7: 500, 0: 1000, 1: 1500, 2: 2000, 3: 2500, 4: 2750, 5: 3000, 6: 3500}   # CHRG_CUR_SEL (rk817_charger.c enum rk817_chg_cur)
DEFAULTS = {'input_ua': 1500000, 'input_min_uv': 4500000, 'safe_start_mv': 3450, 'critical_mv': 3350, 'empty_percent': 2}


def rd(p):
    try:
        with open(p) as f: return f.read().strip()
    except OSError: return ''


def power_cfg():
    """the board's power numbers: device.json "power" over the defaults, and its charge_ua (the most current the battery takes)"""
    c = dict(DEFAULTS)
    try:
        d = json.load(open(R + '/etc/r36/device.json')); c.update(d.get('power') or {})
        if d.get('charge_ua'): c['charge_ua'] = int(d['charge_ua'])
    except (OSError, ValueError): pass
    return c


def chg_in_value(input_ua, input_min_uv):
    """0xE5: the input floor (4.0 V + 0.1 V a step) and the input limit, both switched on. A port that cannot give the limit (a
    computer's 500 mA) is held at the floor: the chip takes less from it instead of pulling it down and browning the console out."""
    v = max(0, min(7, int(round((input_min_uv - 4000000) / 100000))))
    i = max([n for n, ma in enumerate(ILIM_MA) if ma * 1000 <= input_ua] or [0])
    return 0x80 | (v << 4) | 0x08 | i


def chg_cur_sel(ua):
    """CHRG_CUR_SEL for the most charge current at or under ua (never under 500 mA, the chip's least)"""
    fit = [(ma, s) for s, ma in CUR_MA.items() if ma * 1000 <= ua]
    return max(fit)[1] if fit else 7


# ---- the chip
class _Msg(ctypes.Structure): _fields_ = [('addr', ctypes.c_uint16), ('flags', ctypes.c_uint16), ('len', ctypes.c_uint16), ('buf', ctypes.POINTER(ctypes.c_uint8))]
class _Rdwr(ctypes.Structure): _fields_ = [('msgs', ctypes.POINTER(_Msg)), ('nmsgs', ctypes.c_uint32)]
_I2C = {}


def _fd():
    if 'fd' not in _I2C:
        _I2C['fd'] = None
        for d in glob.glob('/sys/bus/i2c/drivers/rk8*/*-00*'):
            b, a = os.path.basename(d).split('-')
            try: f = os.open('/dev/i2c-' + b, os.O_RDWR); fcntl.ioctl(f, 0x0706, int(a, 16)); _I2C['fd'], _I2C['addr'] = f, int(a, 16); break   # I2C_SLAVE_FORCE
            except OSError: continue
    return _I2C['fd']


def _fake():
    try: return {int(k, 16): v for k, v in json.load(open(R + '/pmic.json')).items()}
    except (OSError, ValueError): return {}


def regmap():
    """every register the driver's regmap shows (debugfs, read only), {} when it is not there"""
    for p in glob.glob(R + '/sys/kernel/debug/regmap/*-0020/registers'):
        return {int(a, 16): int(v, 16) for a, v in re.findall(r'^([0-9a-f]+): ([0-9a-f]{2})', rd(p), re.M)}
    return {}


def read(reg):
    if R: return _fake().get(reg, regmap().get(reg))
    try:
        fd = _fd()
        if fd is not None:
            w, r = (ctypes.c_uint8 * 1)(reg), (ctypes.c_uint8 * 1)()
            msgs = (_Msg * 2)(_Msg(_I2C['addr'], 0, 1, w), _Msg(_I2C['addr'], 1, 1, r))   # (flags 1 = I2C_M_RD)
            fcntl.ioctl(fd, 0x0707, _Rdwr(msgs, 2)); return r[0]   # I2C_RDWR: the register and its value in one transaction
    except OSError: pass
    return regmap().get(reg)   # (no i2c-dev: the driver's regmap, which reads every register, so only as the fallback)


def write(reg, val):
    if R:
        f = _fake(); f[reg] = val & 0xFF
        with open(R + '/pmic.json', 'w') as o: json.dump({'%02x' % k: v for k, v in f.items()}, o)
        return True
    try:
        fd = _fd()
        if fd is None: return False
        os.write(fd, bytes([reg, val & 0xFF])); return True
    except OSError: return False


def bits(reg, mask, val):
    v = read(reg)
    if v is None: return False
    w = (v & ~mask) | (val & mask)
    return w == v or (write(reg, w) and read(reg) == w)


def hold_limits(c=None):
    """the input floor and limit as the board's numbers say (the driver's own 4.5 V and 1.5 A unless device.json says otherwise);
    True when they hold. The chip forgets them at every unplug; the driver puts them back then, this keeps them whatever happens."""
    c = c or power_cfg(); want = chg_in_value(c['input_ua'], c['input_min_uv'])
    return read(CHRG_IN) == want or (write(CHRG_IN, want) and read(CHRG_IN) == want)


def board_limits(c=None):
    """(0.3.10, 20 Dec 2026) the board's input limit AND its battery current, before anything else of ours: setup.sh calls this through hardware.py, some seconds before r36-keys is up. The kernel does it from the
    start on a card with our patch 0003; this is for a kernel without it. True when both hold"""
    c = c or power_cfg(); ok = hold_limits(c)
    if c.get('charge_ua'): ok = bits(CHRG_OUT, 0x07, chg_cur_sel(c['charge_ua'])) and ok
    return ok


SETS = ['/opt/ultra-run/state/settings.json', '/opt/r36/state/settings.json', '/opt/r36/pack/state/settings.json']   # (r36-keys.py's list)
SMART_STOP, SMART_GO = 80, 75   # (r36-keys.py policy(), the runtime's ultra_battery.mjs SMART_STOP and SMART_GO)


def smart_on():
    """settings.json power.smartCharge: on unless the player chose Charge to 100% (Settings > Battery, runtime 0.3.6.2)"""
    for p in SETS:
        try: return (json.load(open(R + p)).get('power') or {}).get('smartCharge', True) is not False
        except (OSError, ValueError): continue
    return True


def want_charging(pct, smart, was_on=True):
    """the smart charge rule without the console running: stop at 80 %, go on at 75 %, in between as it was; Charge to 100% (smart
    off) or an unreadable battery: always charging"""
    if not smart or pct is None: return True
    if pct >= SMART_STOP: return False
    if pct <= SMART_GO: return True
    return was_on


def charge_on(c=None, pct=None):
    """the charger at the board's current, on or held as the player's charge setting says: what the chip keeps while the console is off
    (r36-keys may have paused it for heat, or slowed it for a game, and the chip holds its registers for as long as the battery is in).
    With smart charging (the default) it stops at 80 % and goes on at 75 %; with Charge to 100% it always charges."""
    c = c or power_cfg(); t = read(CHRG_TERM)
    if pct is None: pct = battery()[1]
    on = want_charging(pct, smart_on(), True if t is None else bool(t & 0x40))
    ok = bits(CHRG_TERM, 0x40, 0x40 if on else 0)
    if c.get('charge_ua'): ok = bits(CHRG_OUT, 0x07, chg_cur_sel(c['charge_ua'])) and ok
    return ok


def snapshot():
    """the charger chip in words, for the reports"""
    r = {k: read(v) for k, v in (('sys_sts', SYS_STS), ('on_source', ON_SRC), ('off_source', OFF_SRC), ('chrg_out', CHRG_OUT), ('chrg_in', CHRG_IN), ('chrg_term', CHRG_TERM))}
    out = {k: ('0x%02x' % v if v is not None else None) for k, v in r.items()}
    s, i, t, o = r['on_source'], r['chrg_in'], r['chrg_term'], r['chrg_out']
    if s is not None: out['switched_on_by'] = 'power key' if s & 0x80 else 'charger' if s & 0x40 else 'other (0x%02x)' % s
    if r['sys_sts'] is not None: out['charger_in'] = bool(r['sys_sts'] & 0x40)
    if i is not None: out['input'] = '%s, %s' % ('floor %.1f V' % (4.0 + ((i >> 4) & 7) / 10) if i & 0x80 else 'no floor', 'limit %d mA' % ILIM_MA[i & 7] if i & 0x08 else 'no limit')
    if t is not None: out['charging_enabled'] = bool(t & 0x40)
    if o is not None: out['charge_ma'] = CUR_MA[o & 7]
    return out


# ---- the battery and the charger, as the kernel sees them
def plugged():
    return any(rd(p) == '1' and rd(p[:-6] + 'scope') != 'Device' for p in glob.glob(R + '/sys/class/power_supply/*/online'))   # (27 Dec 2026) a pad's own battery is a device's, not the console's


def write_run(reg, data):
    """several registers in a row in one transaction (the charge counter is taken over as a whole). True when the chip answered"""
    if R:
        f = _fake()
        for i, v in enumerate(data): f[reg + i] = v & 0xFF
        with open(R + '/pmic.json', 'w') as o: json.dump({'%02x' % k: v for k, v in f.items()}, o)
        return True
    try:
        fd = _fd()
        if fd is None: return False
        b = (ctypes.c_uint8 * (len(data) + 1))(reg, *data); fcntl.ioctl(fd, 0x0707, _Rdwr((_Msg * 1)(_Msg(_I2C['addr'], 0, len(data) + 1, b)), 1)); return True
    except OSError: return False


def current():
    """microamps, into the battery positive (the driver's sign), or None"""
    for p in sorted(glob.glob(R + '/sys/class/power_supply/*')):
        if rd(p + '/type') == 'Battery' and rd(p + '/scope') != 'Device':
            v = rd(p + '/current_avg'); return int(v) if v.lstrip('-').isdigit() else None
    return None


def charge():
    """microamp-hours the chip counts in the battery (charge_now), or None"""
    for p in sorted(glob.glob(R + '/sys/class/power_supply/*')):
        if rd(p + '/type') == 'Battery' and rd(p + '/scope') != 'Device':
            v = rd(p + '/charge_now'); return int(v) if v.isdigit() else None
    return None


def battery():
    """(millivolts or None, percent or None, status): voltage_avg (the rk817 battery has no voltage_now), else voltage_now"""
    for p in sorted(glob.glob(R + '/sys/class/power_supply/*')):
        if rd(p + '/type') != 'Battery' or rd(p + '/scope') == 'Device': continue
        v = rd(p + '/voltage_avg') or rd(p + '/voltage_now'); c = rd(p + '/capacity')
        mv = int(v) // 1000 if v.isdigit() and int(v) > 0 else None
        return mv, (max(0, min(100, int(c))) if c.isdigit() else None), rd(p + '/status')
    return None, None, ''
