#!/usr/bin/python3
# Checked-against: the kernel's rk817_charger.c (capacity is the chip's charge counter, Q_PRES, over the full charge kept at DATA3; a write to Q_INIT sets the counter, as the driver does itself when the battery is full; after 30 minutes
# off the driver sets it from the voltage alone; CHARGE_TO_ADC), the battery node of the board files, the factory system's own board file (stock.dts: ocv_table, design_capacity 3124, bat_res 119), r36-keys.py power_tick (asks this every
# 10 s), pmic.py. 25 Dec 2026, 0.3.12.
# THE BATTERY'S NUMBER IS COUNTED CHARGE BETWEEN TWO ANCHORS. Until 0.3.12 the voltage set it: an R36 Ultra went from 65 to 15 % in three seconds in a game, and on its charger from 42 to 84 % in minutes, with a battery that had really
# gone from about 34 to 64 %. Two causes: a line under load (3.52 V) that pinned the number, and a resting curve that belongs to another console (the Odroid Go 2, 3.97 V = 90 %) where the factory's own says 69 %.
# Now:
#  COUNT    the current, added up every 10 s, over the full charge: 3,124 mAh until this console has measured its own.
#  ANCHOR 1 the start: the voltage before the load. The number of the last time stays when that voltage allows it; else the voltage's own number, before the menu shows one.
#  ANCHOR 2 the charger says full: 100. Without that word never more than 99. With smart charging, which stops at 80 %: ten minutes at rest on the charger, by the voltage.
#  BETWEEN  the voltage has a say only outside what it can mean (band(): the load is taken off with the least and the most resistance this battery can have), and only after a minute, three minutes in a game.
#  SHOWN    the number itself never moves faster than one point in 30 s, up or down, whatever was found out. It is written into the chip's own counter, so everything that reads the battery shows the same one.
# The low warnings and the switch-off do NOT wait for the number: they act on the real voltage (ultra_battery.mjs, r36-keys.py empty_policy).
# THE BATTERY ITSELF: the resistance is measured whenever the load changes; the true full charge once the console has gone from full down to 30 % or less, however many evenings that takes. Both are in /run/r36-battery.json and the report.
# Off: an empty file r36-gauge-off on BOOT.
import glob, hashlib, json, os, secrets, statistics, struct, time
R = os.environ.get('R36_PMIC_ROOT', '')
_MV = (3400, 3445, 3502, 3552, 3598, 3637, 3679, 3733, 3782, 3823, 3865, 3890, 3904, 3929, 3977, 4017, 4022, 4038, 4067, 4123, 4177)   # (the factory's ocv_table: 0 to 100 % in steps of 5)
REST = [(mv * 1000, i * 5) for i, mv in enumerate(_MV)][::-1]
DESIGN, OHM = 3124, 0.2   # (mAh; ohm at the chip, leads and all, until it is measured: 0.17 to 0.36 on our consoles)
LEAST, MOST_OHM, SPREAD = 0.05, 0.4, (0.6, 1.5)   # (not measured: anything from LEAST to MOST_OHM; measured: that value times SPREAD)
SLACK, NEED, NEED_LOAD, LOAD_UA, LOW, REST_UA = 4, 6, 18, 450000, 20, 40000
RATE, LAG = 30.0, 10   # (seconds for one point on the screen)
FIRST, WAIT, NOW, KEEP, WHO = '/run/r36-gauge-first', '/run/r36-gauge-wait', '/run/r36-battery.json', '/var/lib/r36/battery.json', '/var/lib/r36/console.json'


def cap(uv, table=REST):
    if uv >= table[0][0]: return 100.0
    for (a, p), (b, q) in zip(table, table[1:]):
        if uv >= b: return q + (p - q) * (uv - b) / (a - b)
    return 0.0


def rest(mv, ua, ohm): return mv * 1000 - ua * ohm   # (the voltage with the load, or the charger, taken off; ua into the battery is positive)


def band(mv, ua, ohm=None):
    """the least and the most charge (percent) that this voltage can mean"""
    v = [rest(mv, ua, o) for o in ((ohm * SPREAD[0], ohm * SPREAD[1]) if ohm else (LEAST, MOST_OHM))]
    return max(0.0, cap(min(v)) - SLACK), min(100.0, cap(max(v)) + SLACK)


def board():
    """the sense resistor divider from the board file the kernel started with"""
    for f in glob.glob(R + '/proc/device-tree/i2c@*/pmic@20/charger/rockchip,resistor-sense-micro-ohms'):
        try: return 2 if struct.unpack('>I', open(f, 'rb').read())[0] == 20000 else 1
        except (OSError, struct.error): pass
    return 1


def counter(mah, div): return mah * div * 3600 // 172 * 1000   # (CHARGE_TO_ADC, with its whole divisions)


FCC, Q_INIT, Q_PRES = 0xA0, 0x70, 0x74   # (RK817_GAS_GAUGE_DATA3, little end first; Q_INIT_H3 and Q_PRES_H3, big end first)


def put(pmic, pct, div):
    """the counter set to this percent of the full charge the chip keeps. True when it reads back"""
    b = [pmic.read(FCC + i) for i in range(3)]
    if None in b: return False
    fcc = b[0] | b[1] << 8 | b[2] << 16
    if not 500 <= fcc <= 6000: return False
    want = counter(round(fcc * pct / 100), div)
    if not pmic.write_run(Q_INIT, want.to_bytes(4, 'big')): return False
    got = [pmic.read(Q_PRES + i) for i in range(4)]
    return None not in got and abs(int.from_bytes(bytes(got), 'big') - want) <= counter(max(30, fcc // 50), div)


class Book:
    """what is known of one battery. All of it plain numbers, so that a night can be played through it (test-gauge-nights.py)"""

    def __init__(s, old=None):
        o = old or {}; num = lambda k, lo, hi: o[k] if isinstance(o.get(k), (int, float)) and lo <= o[k] <= hi else None
        s.full = num('full', 800, 4500); s.ohm = num('ohm', .04, .7); s.used = num('used', -500, 6000); s.top = num('top', 50, 100); s.est = num('est', 0, 100); s.rest = num('rest', 3000000, 4400000)
        s.shown = None; s.at = None; s.prev = None; s.steps = []; s.out = []; s.low = []; s.mark = 30; s.quiet = 0; s.why = ''

    def keep(s): return {k: v for k, v in (('full', s.full and round(s.full)), ('ohm', s.ohm and round(s.ohm, 3)), ('used', s.used if s.used is None else round(s.used, 1)), ('top', s.top and round(s.top, 1)), ('est', s.est if s.est is None else round(s.est, 1)), ('rest', s.rest and round(s.rest))) if v is not None}

    def start(s, mv, ua, pct, status=''):
        """ANCHOR 1. pct: what the chip says"""
        if mv is None or ua is None or not 2800 <= mv <= 4400: s.est = s.shown = pct if s.est is None else s.est; return s.shown
        v = rest(mv, ua, s.ohm or OHM); lo, hi = band(mv, ua, s.ohm); by_volt = min(95.0, cap(v)); x = s.est
        if x is None: x, s.why = (pct, '') if pct is not None and abs(pct - by_volt) <= 5 else (by_volt, 'the voltage')   # (a console this card has not met: the chip's number may be a guess from the wrong curve)
        elif s.rest and abs(v - s.rest) > 60000 and not lo <= x <= hi: x, s.why, s.used = by_volt, 'charged or emptied while off', None
        elif not lo <= x <= hi: x, s.why = min(max(x, lo), hi), 'the voltage does not allow the last number'
        else: s.why = 'the number of the last time'
        if status == 'Full' and mv >= 4050: x = 100.0
        s.est = s.shown = float(min(x, 100)); s.rest = v; return s.shown

    def step(s, now, mv, ua, status='', gone=None):
        """one reading. gone: the charge (mAh, into the battery positive) the chip counted since the last reading, used only after a long gap. Returns the number to show"""
        if mv is None or ua is None or not 2800 <= mv <= 4400: return s.shown
        dt = 0 if s.at is None else max(0, now - s.at); s.at = now; full = s.full or DESIGN
        if s.est is None: s.start(mv, ua, None, status)
        d = ua / 1000 * dt / 3600 if dt <= 60 else gone if gone is not None and abs(gone) <= 3500 * dt / 3600 else 0
        s.est = min(100.0, max(0.0, s.est + d * 100 / full))
        if s.used is not None: s.used -= d
        # the resistance: the load changed between two readings
        if s.prev and dt <= 60 and abs(ua - s.prev[1]) >= 150000:
            o = (mv - s.prev[0]) * 1000 / (ua - s.prev[1])
            if .04 <= o <= .7: s.steps = (s.steps + [o])[-9:]
            if len(s.steps) >= 3: s.ohm = statistics.median(s.steps)
        s.prev = (mv, ua); v = rest(mv, ua, s.ohm or OHM); s.rest = v; lo, hi = band(mv, ua, s.ohm)
        # what the voltage cannot mean, for long enough
        side = 1 if s.est < lo else -1 if s.est > hi else 0
        s.out = (s.out + [(side, lo if side > 0 else hi)])[-NEED_LOAD:] if side and (not s.out or s.out[-1][0] == side) else [(side, lo if side > 0 else hi)] if side else []
        if len(s.out) >= (NEED if abs(ua) < LOAD_UA else NEED_LOAD if ua < 0 else NEED):
            to = (min if side > 0 else max)(x[1] for x in s.out); s.why = 'counted %.0f %%, but %d mV with %d mA means %.0f to %.0f %%' % (s.est, mv, ua // 1000, lo, hi); s.est = to; s.out = []
        # near empty the curve is steep and the voltage knows best: half a point every 10 s towards it
        s.low = (s.low + [cap(v)])[-NEED:] if ua < 0 and dt else []; low = statistics.median(s.low) if len(s.low) == NEED else 100
        if low < LOW and max(s.low) < LOW and s.est > low: s.est = max(low, s.est - dt / 20)
        # THE TRUE FULL CHARGE: from full down to 30 %, and again at every five points under it (a console goes off in a game with 15 to 20 % left at rest)
        if low <= s.mark and s.ohm and s.top and s.top - low >= 40 and s.used and s.used > 300:
            m = s.used / (s.top - low) * 100; s.mark = low // 5 * 5
            if 800 <= m <= 4500: s.full = m; s.why = 'measured: %d mAh from %.0f to %.0f %%, so %d mAh in all' % (s.used, s.top, low, m)
        # ANCHOR 2
        if status == 'Full' and mv >= 4050 and ua > -50000: s.est = s.top = 100.0; s.used = 0.0; s.mark = 30
        elif ua > 0: s.est = min(99.0, s.est)
        # (smart charging stops at 80 % and never says full. Held there the console runs from the charger and the battery rests: ten minutes of that is as good an anchor)
        s.quiet = s.quiet + 1 if abs(ua) < REST_UA and status != 'Full' and dt else 0
        if s.quiet and s.quiet % 60 == 0 and 50 <= cap(v) <= 95: s.est = s.top = cap(v); s.used = 0.0; s.mark = 30
        lim = dt / RATE
        s.shown = s.est if s.shown is None or dt > 120 else s.shown + max(-lim, min(lim, s.est - s.shown))   # (over two minutes without a reading it was asleep: nobody saw the number)
        return s.shown


S = {'book': None, 'id': None, 'kept': None, 'charge': None, 'div': None, 'why': ''}


def off(): return os.path.exists((os.environ.get('R36_BOOT') or '/boot/firmware') + '/r36-gauge-off')


def write(f, o):
    try:
        os.makedirs(os.path.dirname(R + f), exist_ok=True)
        with open(R + f + '.new', 'w') as h: json.dump(o, h)
        os.replace(R + f + '.new', R + f)
    except OSError: pass


def met(f=WHO):
    """is this the console the card was in last? The chip's own number is kept only as a sum with a word made up here, and never said. A console that gives no number is always a new one. Leaves the sum in S['id']"""
    S['id'] = None
    try: n = open(R + '/proc/device-tree/serial-number', 'rb').read().strip(b'\0\n ')
    except OSError: n = b''
    if not n: return False
    mix = lambda w: hashlib.sha256(w.encode() + n).hexdigest()
    try:
        d = json.load(open(R + f))
        if d['id'] == mix(d['word']): S['id'] = d['id']; return True
    except (OSError, ValueError, KeyError, TypeError, AttributeError): pass
    w = secrets.token_hex(8); S['id'] = mix(w); write(f, {'word': w, 'id': S['id']}); return False


def load():
    known = met(); old = None
    if known:
        try: old = json.load(open(R + KEEP)); old = old if isinstance(old, dict) and old.get('id') == S['id'] else None
        except (OSError, ValueError): pass
    S.update(book=Book(old), kept=None, charge=None, div=S['div'] or board(), why=''); return known


def note(say):
    b = S['book']
    if b.why and b.why != S['why']: say('battery: ' + b.why, flush=True)
    S['why'] = b.why
    k = (round(b.est), b.full, b.used == 0)   # (written when the number moves by one: every few minutes)
    if S['id'] and k != S['kept']: S['kept'] = k; write(KEEP, dict(b.keep(), id=S['id']))


def tell(now, b): write(NOW, {'pct': round(b.shown, 1), 'counted': round(b.est, 1), 'full_mah': round(b.full or DESIGN), 'measured': b.full is not None, 'mohm': b.ohm and round(b.ohm * 1000), 'at': round(now, 1)})


def first(pmic, up, say=print):
    """once in every start. Leaves FIRST: {"pct": the number to show, or null for the chip's own, "until": seconds since power-on}: the driver reads the chip only every 8 s, so for that long the number is said here"""
    if os.path.exists(R + FIRST): return None
    to = None
    try:
        if not off():
            load(); mv, pct, st = pmic.battery(); b = S['book']; x = b.start(mv, pmic.current(), pct, st)
            if x is not None and pct is not None and abs(round(x) - pct) >= 1:
                ok = put(pmic, x, S['div']); to = round(x) if ok else None
                say('battery: the chip says %s %%, %s mV: %s' % (pct, mv, 'shown as %d %% (%s)' % (round(x), b.why) if ok else 'could not be set'), flush=True)
                if not ok: b.shown = float(pct)
            if x is not None: S['why'] = b.why; note(say); tell(up, b)
    finally:
        write(FIRST, {'pct': to, 'until': round(up + LAG, 1)})
        try: os.unlink(R + WAIT)
        except OSError: pass
    return to


def tick(now, pmic, mv, pct, ua, status='', say=print):
    """every 10 s (now: seconds that go on in sleep). Returns the number written into the chip, or None"""
    if off() or mv is None or ua is None: return None
    if S['book'] is None: load(); S['book'].start(mv, ua, pct, status)   # (r36-keys was started again)
    b = S['book']; q = pmic.charge() if hasattr(pmic, 'charge') else None; gone = (q - S['charge']) / 1000 if None not in (q, S['charge']) else None; S['charge'] = q
    x = b.step(now, mv, ua, status, gone); note(say); tell(now, b)
    if pct is None or abs(x - pct) < 1: return None
    S['charge'] = None   # (the counter is about to be moved by us)
    return round(x) if put(pmic, x, S['div']) else None
